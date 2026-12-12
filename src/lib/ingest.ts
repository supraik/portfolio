/**
 * Persist a validated tracking event to D1 and return what changed, so the
 * notifier (notify.ts) can decide whether to alert.
 *
 * Write budget per event: event row + session update (+ visitor/session insert
 * on a new session) + 1 counter — roughly 6 D1 "rows written" including index
 * updates. Free tier = 100k rows written/day, so the daily ingest cap
 * (INGEST_MAX_EVENTS_PER_DAY, default 12k) keeps us far below it.
 */
import type { TrackEvent } from './events';
import { scoreIntent, type IntentConfig, type IntentInput } from './intent';
import { cleanReferrer } from './referrer';
import type { UAInfo } from './ua';

export type RequestMeta = {
  now: Date;
  selfHost: string;
  ua: UAInfo;
  country: string | null;
  city: string | null;
  region: string | null;
  timezone: string | null;
};

export type SessionRow = IntentInput & {
  id: string;
  visitor_id: string;
  started_at: string;
  last_seen: string;
  landing_path: string;
  referrer: string | null;
  referrer_domain: string | null;
  country: string | null;
  city: string | null;
  region: string | null;
  timezone: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  repeat_visitor: number;
  pageviews: number;
  max_scroll: number;
  engaged: number;
  linkedin_click: number;
  github_click: number;
  intent_score: number;
  high_intent: number;
  alerted: number;
  intent_alerted: string;
};

export type IngestResult =
  | { status: 'dropped'; reason: 'daily_cap' | 'session_mismatch' }
  | {
      status: 'stored';
      session: SessionRow;
      /** visit count for this visitor (sessions) */
      visitorSessions: number;
      /** this event made the session "engaged" (visible >= 3 s) for the first time */
      becameEngaged: boolean;
      /** intent reason ids that fired for the first time with this event */
      newIntentReasons: string[];
      intentLabels: string[];
    };

export const ENGAGED_MIN_MS = 3000;
const DAY_MS = 86_400_000;

let capHitDay: string | null = null; // per-isolate memo: skip D1 entirely once over the cap

export function utcDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Increment a counter and return its new value (1 D1 write). */
export async function bumpCounter(db: D1Database, key: string, by = 1): Promise<number> {
  const row = await db
    .prepare('INSERT INTO counters (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = value + ?2 RETURNING value')
    .bind(key, by)
    .first<{ value: number }>();
  return row?.value ?? by;
}

export async function ingest(db: D1Database, ev: TrackEvent, meta: RequestMeta, cfg: { ingestMaxPerDay: number; intent: IntentConfig }): Promise<IngestResult> {
  const nowIso = meta.now.toISOString();
  const day = utcDay(meta.now);

  // ---- global daily safety cap ------------------------------------------------
  if (capHitDay === day) return { status: 'dropped', reason: 'daily_cap' };
  const count = await bumpCounter(db, `${day}|ingest`);
  if (count > cfg.ingestMaxPerDay) {
    capHitDay = day;
    return { status: 'dropped', reason: 'daily_cap' };
  }

  // ---- create session (and visitor) on first sight ----------------------------
  let session = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(ev.sessionId).first<SessionRow>();
  if (session && session.visitor_id !== ev.visitorId) return { status: 'dropped', reason: 'session_mismatch' };

  let visitorSessions = 1;
  if (!session) {
    const visitor = await db.prepare('SELECT last_seen, sessions FROM visitors WHERE id = ?').bind(ev.visitorId).first<{ last_seen: string; sessions: number }>();
    const repeatVisitor = visitor ? 1 : 0;
    const returningRecent = visitor && meta.now.getTime() - Date.parse(visitor.last_seen) <= 7 * DAY_MS ? 1 : 0;
    const ref = cleanReferrer(ev.referrer, meta.selfHost);
    visitorSessions = (visitor?.sessions ?? 0) + 1;

    await db.batch([
      db
        .prepare(
          `INSERT INTO visitors (id, first_seen, last_seen, sessions) VALUES (?1, ?2, ?2, 1)
           ON CONFLICT(id) DO UPDATE SET last_seen = ?2, sessions = sessions + 1`,
        )
        .bind(ev.visitorId, nowIso),
      db
        .prepare(
          `INSERT OR IGNORE INTO sessions
            (id, visitor_id, started_at, last_seen, landing_path, referrer, referrer_domain, referrer_source, utm_source,
             country, city, region, timezone, device, browser, os, repeat_visitor, returning_recent)
           VALUES (?1, ?2, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`,
        )
        .bind(
          ev.sessionId, ev.visitorId, nowIso, ev.path,
          ref?.display ?? null, ref?.domain ?? null, ref?.source ?? null, ev.utmSource ?? null,
          meta.country, meta.city, meta.region, meta.timezone,
          meta.ua.device, meta.ua.browser, meta.ua.os, repeatVisitor, returningRecent,
        ),
    ]);
  } else {
    const v = await db.prepare('SELECT sessions FROM visitors WHERE id = ?').bind(ev.visitorId).first<{ sessions: number }>();
    visitorSessions = v?.sessions ?? 1;
  }

  // ---- record event + update session aggregates -------------------------------
  const isProject = ev.type === 'click' && ev.target?.startsWith('project_link:');
  const target = ev.type === 'click' ? ev.target : undefined;
  const engagedNow = (ev.type === 'engaged' || ev.type === 'engagement') && (ev.visibleMs ?? 0) >= ENGAGED_MIN_MS ? 1 : 0;

  const updated = await db.batch<SessionRow>([
    db
      .prepare('INSERT INTO events (ts, session_id, type, path, target, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(nowIso, ev.sessionId, ev.type, ev.path, target ?? null, ev.visibleMs ?? ev.scroll ?? null),
    db
      .prepare(
        `UPDATE sessions SET
           last_seen       = ?2,
           pageviews       = pageviews + ?3,
           project_views   = project_views + ?4,
           max_scroll      = MAX(max_scroll, ?5),
           visible_ms      = visible_ms + ?6,
           engaged         = MAX(engaged, ?7),
           resume_download = resume_download + ?8,
           linkedin_click  = linkedin_click + ?9,
           github_click    = github_click + ?10
         WHERE id = ?1
         RETURNING *`,
      )
      .bind(
        ev.sessionId,
        nowIso,
        ev.type === 'pageview' ? 1 : 0,
        isProject ? 1 : 0,
        ev.scroll ?? 0,
        ev.type === 'engagement' ? (ev.visibleMs ?? 0) : 0,
        engagedNow,
        target === 'resume_download' ? 1 : 0,
        target === 'linkedin' ? 1 : 0,
        target === 'github' ? 1 : 0,
      ),
  ]);
  const before = session;
  session = updated[1].results[0];
  if (!session) return { status: 'dropped', reason: 'session_mismatch' };

  // `engagement` events carry the page's total visible time; `engaged` is the 3 s ping.
  // A session also counts as engaged once total visible time passes the threshold.
  if (!session.engaged && session.visible_ms >= ENGAGED_MIN_MS) session.engaged = 1;

  // ---- intent --------------------------------------------------------------------
  const prevReasons = before ? scoreIntent(before, cfg.intent).reasons : [];
  const intent = scoreIntent(session, cfg.intent);
  if (intent.score !== session.intent_score || Number(intent.high) !== session.high_intent || (session.engaged && !before?.engaged)) {
    await db
      .prepare('UPDATE sessions SET intent_score = ?2, high_intent = ?3, engaged = ?4 WHERE id = ?1')
      .bind(session.id, intent.score, intent.high ? 1 : 0, session.engaged)
      .run();
    session.intent_score = intent.score;
    session.high_intent = intent.high ? 1 : 0;
  }

  return {
    status: 'stored',
    session,
    visitorSessions,
    becameEngaged: Boolean(session.engaged) && !before?.engaged,
    newIntentReasons: intent.reasons.filter((r) => !prevReasons.includes(r)),
    intentLabels: intent.labels,
  };
}

/** Test hook: reset the per-isolate cap memo. */
export function _resetIngestMemo() {
  capHitDay = null;
}

/** Record a server-side error for the dashboard; never throws. */
export async function logError(db: D1Database | undefined, source: string, err: unknown): Promise<void> {
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  console.error(`[${source}] ${message}`);
  try {
    await db?.prepare('INSERT INTO errors_log (ts, source, message) VALUES (?1, ?2, ?3)').bind(new Date().toISOString(), source, message).run();
  } catch {
    /* logging must never throw */
  }
}
