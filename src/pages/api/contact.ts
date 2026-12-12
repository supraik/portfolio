/**
 * POST /api/contact — contact form submissions (JSON).
 * See src/lib/contact.ts for the spam-protection layers.
 * Responses: 200 {ok:true} | 4xx/5xx {ok:false, error, field?}
 */
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { sameOrigin } from '../../lib/auth';
import { isBotUserAgent } from '../../lib/bot';
import { readConfig, opt } from '../../lib/config';
import { logError } from '../../lib/ingest';
import { makeSender, dashboardLink } from '../../lib/notify';
import { RateLimiter } from '../../lib/ratelimit';
import { MAX_CONTACT_BODY, looksAutomated, parseContact, reserveContactSlot, storeAndNotify, verifyTurnstile } from '../../lib/contact';

export const prerender = false;

const perClient = new RateLimiter(3, 10 * 60_000); // 3 messages / 10 min / IP (per isolate)

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status: number, error: string, field?: string) => json(status, { ok: false, error, ...(field ? { field } : {}) });
const EMAIL_ME = 'Please email me directly instead.';

export const POST: APIRoute = async ({ request, url }) => {
  const e = env as unknown as Record<string, unknown>;
  try {
    const h = request.headers;
    if (!sameOrigin(request, url)) return fail(403, 'Cross-site request refused.');
    if (!(h.get('content-type') ?? '').includes('application/json')) return fail(415, 'Expected JSON.');
    if (isBotUserAgent(h.get('user-agent'))) return fail(403, `Automated requests are not accepted. ${EMAIL_ME}`);
    if (Number(h.get('content-length') ?? '0') > MAX_CONTACT_BODY) return fail(413, 'Message is too long.');

    const text = await request.text();
    if (text.length > MAX_CONTACT_BODY) return fail(413, 'Message is too long.');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return fail(400, 'Invalid request.');
    }
    const parsed = parseContact(raw);
    if (!parsed.ok) return fail(400, parsed.error, parsed.field);
    const c = parsed.value;

    // Bots get a fake success so they learn nothing; nothing is stored or sent.
    if (looksAutomated(c)) return json(200, { ok: true });

    const ip = h.get('cf-connecting-ip');
    const ts = await verifyTurnstile(c.token, {
      secret: opt(e, 'TURNSTILE_SECRET_KEY'),
      ip,
      testMode: opt(e, 'TEST_MODE') === '1',
    });
    if (!ts.ok) {
      if (ts.reason === 'not-configured' || ts.reason?.startsWith('siteverify:')) {
        await logError(env.DB, 'contact', `Turnstile ${ts.reason}`);
        return fail(503, `The form is unavailable right now. ${EMAIL_ME}`);
      }
      return fail(403, 'Verification failed. Please complete the check and try again.');
    }

    // Only verified submissions use up the per-IP budget.
    if (!perClient.allow(ip ?? 'unknown')) return fail(429, `Too many messages in a short time. ${EMAIL_ME}`);

    const cfg = readConfig(e);
    const now = new Date();
    if (!(await reserveContactSlot(env.DB, cfg.contactMaxPerDay, now))) return fail(429, `The form is busy today. ${EMAIL_ME}`);

    const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
    await storeAndNotify(env.DB, makeSender(e), c, {
      now,
      country: (cf?.country as string) ?? null,
      intent: { minSeconds: cfg.highIntentMinSeconds, minProjectViews: 3 },
      dashboardUrl: dashboardLink(e),
    });
    return json(200, { ok: true });
  } catch (err) {
    await logError(env.DB, 'contact', err);
    return fail(500, `Something went wrong. ${EMAIL_ME}`);
  }
};

export const ALL: APIRoute = () => new Response(null, { status: 405, headers: { allow: 'POST' } });
