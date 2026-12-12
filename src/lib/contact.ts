/**
 * Contact form: validation, spam checks, storage and the owner alert.
 *
 * Layers (cheapest first):
 *   1. honeypot field + minimum fill time  → silently "accepted", nothing stored
 *   2. per-IP in-memory limiter            → 429 (in the route)
 *   3. Cloudflare Turnstile                → 403 when the token is missing/invalid
 *   4. global daily cap in D1              → 429 (protects the email quota)
 */
import { bumpCounter, utcDay } from './ingest';
import { scoreIntent, type IntentConfig } from './intent';
import { deliver, type Sender } from './notify';
import { contactAlert } from './format';
import type { SessionRow } from './ingest';

export const CONTACT_LIMITS = { name: 100, email: 254, message: 5000, minMessage: 10 } as const;
export const MAX_CONTACT_BODY = 16_384;
/** Humans need a few seconds to fill the form; faster submissions are treated as bots. */
export const MIN_FILL_MS = 3000;
/** Cloudflare's documented dummy token produced by the always-pass test site key. */
export const TURNSTILE_DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

export type ContactInput = {
  name: string;
  email: string;
  message: string;
  honeypot: string;
  elapsedMs: number | null;
  token: string;
  sessionId: string | null;
  visitorId: string | null;
};

export type Parsed = { ok: true; value: ContactInput } | { ok: false; error: string; field?: string };

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Strip control characters except newline/tab; normalise line endings.
const clean = (v: unknown) =>
  typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim() : '';

export function parseContact(raw: unknown): Parsed {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid request.' };
  const r = raw as Record<string, unknown>;
  const name = clean(r.name).replace(/\s+/g, ' ');
  const email = clean(r.email).toLowerCase();
  const message = clean(r.message);

  if (!name) return { ok: false, error: 'Please enter your name.', field: 'name' };
  if (name.length > CONTACT_LIMITS.name) return { ok: false, error: `Name must be at most ${CONTACT_LIMITS.name} characters.`, field: 'name' };
  if (!email || email.length > CONTACT_LIMITS.email || !EMAIL_RE.test(email))
    return { ok: false, error: 'Please enter a valid email address.', field: 'email' };
  if (message.length < CONTACT_LIMITS.minMessage)
    return { ok: false, error: `Message must be at least ${CONTACT_LIMITS.minMessage} characters.`, field: 'message' };
  if (message.length > CONTACT_LIMITS.message)
    return { ok: false, error: `Message must be at most ${CONTACT_LIMITS.message} characters.`, field: 'message' };

  const elapsed = Number(r.elapsed);
  const sid = typeof r.sid === 'string' && UUID_RE.test(r.sid) ? r.sid.toLowerCase() : null;
  const vid = typeof r.vid === 'string' && UUID_RE.test(r.vid) ? r.vid.toLowerCase() : null;
  return {
    ok: true,
    value: {
      name,
      email,
      message,
      honeypot: typeof r.website === 'string' ? r.website : '',
      elapsedMs: Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : null,
      token: typeof r.token === 'string' ? r.token.slice(0, 4096) : '',
      sessionId: sid && vid ? sid : null,
      visitorId: sid && vid ? vid : null,
    },
  };
}

/** True when the submission looks automated (honeypot filled or filled impossibly fast). */
export function looksAutomated(c: ContactInput): boolean {
  return c.honeypot.trim() !== '' || (c.elapsedMs !== null && c.elapsedMs < MIN_FILL_MS);
}

/**
 * Verify a Turnstile token server-side.
 * In TEST_MODE the documented dummy token passes without a network call.
 */
export async function verifyTurnstile(
  token: string,
  opts: { secret?: string; ip?: string | null; testMode?: boolean; fetcher?: typeof fetch },
): Promise<{ ok: boolean; reason?: string }> {
  if (!token) return { ok: false, reason: 'missing-token' };
  if (opts.testMode && token === TURNSTILE_DUMMY_TOKEN) return { ok: true };
  if (!opts.secret) return { ok: false, reason: 'not-configured' };
  const body = new FormData();
  body.set('secret', opts.secret);
  body.set('response', token);
  if (opts.ip) body.set('remoteip', opts.ip);
  try {
    const res = await (opts.fetcher ?? fetch)('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    return data.success ? { ok: true } : { ok: false, reason: (data['error-codes'] ?? ['rejected']).join(',') };
  } catch (err) {
    return { ok: false, reason: `siteverify: ${(err as Error).message}` };
  }
}

/** Reserve one slot of the global daily contact cap. */
export async function reserveContactSlot(db: D1Database, maxPerDay: number, now: Date): Promise<boolean> {
  return (await bumpCounter(db, `${utcDay(now)}|contact`)) <= maxPerDay;
}

/**
 * Store the message, credit the visitor's session (intent rule "contact"),
 * and alert the owner. Returns the new message id.
 */
export async function storeAndNotify(
  db: D1Database,
  send: Sender,
  c: ContactInput,
  meta: { now: Date; country: string | null; intent: IntentConfig; dashboardUrl?: string },
): Promise<number> {
  const ts = meta.now.toISOString();

  // Link to the visitor's analytics session only if it exists and belongs to them.
  let session: SessionRow | null = null;
  if (c.sessionId && c.visitorId) {
    session = await db
      .prepare('UPDATE sessions SET contact_submit = contact_submit + 1, last_seen = ?3 WHERE id = ?1 AND visitor_id = ?2 RETURNING *')
      .bind(c.sessionId, c.visitorId, ts)
      .first<SessionRow>();
  }

  const inserted = await db
    .prepare('INSERT INTO messages (ts, session_id, name, email, message, country) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id')
    .bind(ts, session?.id ?? null, c.name, c.email, c.message, meta.country)
    .first<{ id: number }>();

  if (session) {
    const intent = scoreIntent(session, meta.intent);
    // Mark the "contact" intent as alerted: the contact alert below replaces the generic one.
    session = await db
      .prepare(
        `UPDATE sessions SET intent_score = ?2, high_intent = ?3,
           intent_alerted = CASE WHEN instr(',' || intent_alerted, ',contact,') = 0 THEN intent_alerted || 'contact,' ELSE intent_alerted END
         WHERE id = ?1 RETURNING *`,
      )
      .bind(session.id, intent.score, intent.high ? 1 : 0)
      .first<SessionRow>();
    await db
      .prepare('INSERT INTO events (ts, session_id, type, path, target, value) VALUES (?1, ?2, ?3, ?4, ?5, NULL)')
      .bind(ts, session!.id, 'contact_submit', '/', null)
      .run();
  }

  await deliver(
    db,
    send,
    'contact',
    contactAlert({ name: c.name, email: c.email, message: c.message, country: meta.country, session, dashboardUrl: meta.dashboardUrl }),
    session?.id ?? null,
  );
  return inserted?.id ?? 0;
}
