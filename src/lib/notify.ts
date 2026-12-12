/**
 * Alert pipeline.
 *
 * Channels: email to Gmail via Resend (primary) and optionally Telegram.
 * Throttling:
 *   - one visit alert per session, only after the page was visible >= 3 s
 *     (claimed atomically in D1, so parallel requests can't double-send)
 *   - one follow-up per high-intent action (resume download, contact) per session
 *   - global caps ALERT_MAX_PER_HOUR / ALERT_MAX_PER_DAY; overflow → daily digest,
 *     plus a single "cap reached" notice
 *   - ALERT_MODE=digest disables real-time alerts entirely
 * TEST_MODE=1: nothing leaves the Worker; alerts are only logged (used by e2e tests).
 */
import { opt, type AppConfig } from './config';
import { bumpCounter, logError, utcDay, type IngestResult, type SessionRow } from './ingest';
import { ALERTABLE_RULES, INTENT_RULES } from './intent';
import { capNotice, digest, intentAlert, visitAlert, type DigestData, type Message } from './format';

export type Delivery = { channel: 'email' | 'telegram' | 'test' | 'none'; ok: boolean; error?: string };
export type Sender = (msg: Message) => Promise<Delivery[]>;
export type AlertKind = 'visit' | 'intent' | 'contact' | 'digest' | 'cap_notice' | 'test';

type Env_ = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Channels
// ---------------------------------------------------------------------------
async function sendEmail(env: Env_, msg: Message): Promise<Delivery> {
  const key = opt(env, 'RESEND_API_KEY');
  const to = opt(env, 'ALERT_EMAIL_TO');
  if (!key || !to) return { channel: 'email', ok: false, error: 'RESEND_API_KEY / ALERT_EMAIL_TO not set' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: opt(env, 'ALERT_EMAIL_FROM') ?? 'Portfolio Alerts <onboarding@resend.dev>',
        to: [to],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { channel: 'email', ok: false, error: `Resend ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { channel: 'email', ok: true };
  } catch (err) {
    return { channel: 'email', ok: false, error: `Resend: ${(err as Error).message}` };
  }
}

async function sendTelegram(env: Env_, msg: Message): Promise<Delivery | null> {
  const token = opt(env, 'TELEGRAM_BOT_TOKEN');
  const chat = opt(env, 'TELEGRAM_CHAT_ID');
  if (!token || !chat) return null; // optional channel
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: msg.text.slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return { channel: 'telegram', ok: false, error: `Telegram ${res.status}: ${(await res.text()).slice(0, 200)}` };
    return { channel: 'telegram', ok: true };
  } catch (err) {
    return { channel: 'telegram', ok: false, error: `Telegram: ${(err as Error).message}` };
  }
}

export function makeSender(env: Env_): Sender {
  if (opt(env, 'TEST_MODE') === '1') return async () => [{ channel: 'test', ok: true }];
  return async (msg) => {
    const [email, tg] = await Promise.all([sendEmail(env, msg), sendTelegram(env, msg)]);
    return tg ? [email, tg] : [email];
  };
}

/** Send + record in alerts_log; failures also go to errors_log. Returns true if any channel succeeded. */
export async function deliver(db: D1Database, send: Sender, kind: AlertKind, msg: Message, sessionId: string | null): Promise<boolean> {
  const results = await send(msg);
  const ts = new Date().toISOString();
  await db.batch(
    results.map((r) =>
      db
        .prepare('INSERT INTO alerts_log (ts, session_id, kind, channel, ok, error) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
        .bind(ts, sessionId, kind, r.channel, r.ok ? 1 : 0, r.error ?? null),
    ),
  );
  for (const r of results) if (!r.ok) await logError(db, `alert:${r.channel}`, r.error ?? 'unknown error');
  return results.some((r) => r.ok);
}

// ---------------------------------------------------------------------------
// Throttling
// ---------------------------------------------------------------------------
export type CapCheck = { allowed: true } | { allowed: false; kind: 'hour' | 'day'; limit: number; firstOverflow: boolean };

/** Reserve one real-time alert slot (counts even if the send later fails — fail safe). */
export async function reserveAlertSlot(db: D1Database, cfg: AppConfig, now: Date): Promise<CapCheck> {
  const day = utcDay(now);
  const hour = now.toISOString().slice(0, 13);
  const perDay = await bumpCounter(db, `${day}|alerts`);
  if (perDay > cfg.alertMaxPerDay) {
    const n = await bumpCounter(db, `${day}|cap_notice`);
    return { allowed: false, kind: 'day', limit: cfg.alertMaxPerDay, firstOverflow: n === 1 };
  }
  const perHour = await bumpCounter(db, `${hour}|alerts`);
  if (perHour > cfg.alertMaxPerHour) {
    const n = await bumpCounter(db, `${hour}|cap_notice`);
    return { allowed: false, kind: 'hour', limit: cfg.alertMaxPerHour, firstOverflow: n === 1 };
  }
  return { allowed: true };
}

async function claimVisitAlert(db: D1Database, sessionId: string): Promise<boolean> {
  const r = await db.prepare('UPDATE sessions SET alerted = 1 WHERE id = ?1 AND alerted = 0').bind(sessionId).run();
  return (r.meta.changes ?? 0) === 1;
}

async function claimIntentAlert(db: D1Database, sessionId: string, reason: string): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE sessions SET intent_alerted = intent_alerted || ?2 || ','
       WHERE id = ?1 AND instr(',' || intent_alerted, ',' || ?2 || ',') = 0`,
    )
    .bind(sessionId, reason)
    .run();
  return (r.meta.changes ?? 0) === 1;
}

const ACTION_TEXT: Record<string, string> = { resume: 'downloaded your resume', contact: 'sent you a message' };

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------
export async function afterIngest(env: Env, cfg: AppConfig, result: IngestResult, send: Sender = makeSender(env as unknown as Env_)): Promise<void> {
  if (result.status !== 'stored' || cfg.alertMode === 'digest') return;
  const db = env.DB;
  const s = result.session;
  const dashboardUrl = dashboardLink(env as unknown as Env_);
  const now = new Date();

  // 1) One visit alert per engaged session.
  if (s.engaged && !s.alerted && (await claimVisitAlert(db, s.id))) {
    const slot = await reserveAlertSlot(db, cfg, now);
    if (slot.allowed) {
      await deliver(db, send, 'visit', visitAlert({ session: s, visitorSessions: result.visitorSessions, intentLabels: result.intentLabels, dashboardUrl }), s.id);
    } else if (slot.firstOverflow) {
      await deliver(db, send, 'cap_notice', capNotice(slot.kind, slot.limit, dashboardUrl), null);
    }
  }

  // 2) Follow-ups for high-intent actions, once each per session.
  for (const reason of result.newIntentReasons) {
    if (!ALERTABLE_RULES.has(reason)) continue;
    if (!(await claimIntentAlert(db, s.id, reason))) continue;
    const slot = await reserveAlertSlot(db, cfg, now);
    if (!slot.allowed) {
      if (slot.firstOverflow) await deliver(db, send, 'cap_notice', capNotice(slot.kind, slot.limit, dashboardUrl), null);
      continue;
    }
    const action = ACTION_TEXT[reason] ?? INTENT_RULES.find((r) => r.id === reason)?.label ?? reason;
    await deliver(db, send, 'intent', intentAlert({ session: s, visitorSessions: result.visitorSessions, intentLabels: result.intentLabels, action, dashboardUrl }), s.id);
  }
}

export function dashboardLink(env: Env_): string | undefined {
  const site = opt(env, 'SITE_URL');
  return site ? `${site.replace(/\/$/, '')}/dashboard` : undefined;
}

/** Gather the last-24h digest numbers (all real visits: bots never reach the DB). */
export async function digestData(db: D1Database, now: Date): Promise<DigestData> {
  const until = now.toISOString();
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const q = (sql: string) => db.prepare(sql).bind(since, until);
  const [totals, pages, refs, countries, devices, ctas, hi, alerts, errors] = await db.batch([
    q(`SELECT COUNT(*) AS sessions, COUNT(DISTINCT visitor_id) AS visitors,
              COALESCE(SUM(CASE WHEN repeat_visitor = 0 THEN 1 ELSE 0 END), 0) AS newVisitors,
              COALESCE(SUM(pageviews), 0) AS pageviews
       FROM sessions WHERE started_at >= ?1 AND started_at < ?2`),
    q(`SELECT path, COUNT(*) AS n FROM events WHERE type = 'pageview' AND ts >= ?1 AND ts < ?2 GROUP BY path ORDER BY n DESC LIMIT 5`),
    q(`SELECT COALESCE(referrer_source, 'Direct') AS source, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 AND started_at < ?2 GROUP BY source ORDER BY n DESC LIMIT 5`),
    q(`SELECT COALESCE(country, '??') AS country, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 AND started_at < ?2 GROUP BY country ORDER BY n DESC LIMIT 5`),
    q(`SELECT COALESCE(device, '?') AS device, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 AND started_at < ?2 GROUP BY device ORDER BY n DESC`),
    q(`SELECT CASE WHEN target LIKE 'project_link:%' THEN 'project links' ELSE target END AS target, COUNT(*) AS n
       FROM events WHERE type = 'click' AND ts >= ?1 AND ts < ?2 GROUP BY 1 ORDER BY n DESC`),
    q(`SELECT * FROM sessions WHERE high_intent = 1 AND started_at >= ?1 AND started_at < ?2 ORDER BY intent_score DESC, started_at DESC LIMIT 10`),
    q(`SELECT COALESCE(SUM(CASE WHEN ok = 1 AND kind IN ('visit','intent') THEN 1 ELSE 0 END), 0) AS sent,
              COALESCE(SUM(CASE WHEN ok = 0 THEN 1 ELSE 0 END), 0) AS failed
       FROM alerts_log WHERE ts >= ?1 AND ts < ?2`),
    q(`SELECT COUNT(*) AS n FROM errors_log WHERE ts >= ?1 AND ts < ?2`),
  ]);
  const t = totals.results[0] as { sessions: number; visitors: number; newVisitors: number; pageviews: number };
  const a = alerts.results[0] as { sent: number; failed: number };
  return {
    since,
    until,
    ...t,
    topPages: pages.results as DigestData['topPages'],
    topReferrers: refs.results as DigestData['topReferrers'],
    countries: countries.results as DigestData['countries'],
    devices: devices.results as DigestData['devices'],
    ctas: ctas.results as DigestData['ctas'],
    highIntent: hi.results as SessionRow[],
    realtimeAlerts: a.sent,
    failedAlerts: a.failed,
    errors: (errors.results[0] as { n: number }).n,
    droppedByCap: 0, // filled in by sendDigest (needs the configured cap)
  };
}

/** Daily digest + health heartbeat. Sent every day, even with zero visits. */
export async function sendDigest(env: Env, cfg: AppConfig, now: Date, send: Sender = makeSender(env as unknown as Env_)): Promise<void> {
  const data = await digestData(env.DB, now);
  const yesterday = utcDay(new Date(now.getTime() - 86_400_000));
  const cap = await env.DB.prepare('SELECT value FROM counters WHERE key = ?1').bind(`${yesterday}|ingest`).first<{ value: number }>();
  data.droppedByCap = Math.max(0, (cap?.value ?? 0) - cfg.ingestMaxPerDay);
  await deliver(env.DB, send, 'digest', digest(data, dashboardLink(env as unknown as Env_)), null);
}
