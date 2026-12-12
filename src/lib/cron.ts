/**
 * Scheduled jobs (Cron Triggers, UTC — see wrangler.jsonc):
 *   "30 3 * * *"  → 09:00 IST daily digest (+ notification health heartbeat)
 *   "0 21 * * *"  → retention cleanup
 */
import { readConfig } from './config';
import { logError, utcDay } from './ingest';
import { sendDigest } from './notify';

export const CRON_DIGEST = '30 3 * * *';
export const CRON_RETENTION = '0 21 * * *';

export async function runScheduled(cron: string, env: Env): Promise<void> {
  const cfg = readConfig(env as unknown as Record<string, unknown>);
  try {
    if (cron === CRON_RETENTION) await runRetention(env.DB, cfg.retentionDays, new Date());
    else if (cron === CRON_DIGEST) await sendDigest(env, cfg, new Date());
    else console.warn(`[cron] unknown schedule ${cron}`);
  } catch (err) {
    await logError(env.DB, `cron:${cron}`, err);
  }
}

/**
 * Delete detailed rows older than `days`, keeping per-day aggregates.
 * Works on whole UTC days so aggregates are complete.
 */
export async function runRetention(db: D1Database, days: number, now: Date) {
  const cutoffDay = utcDay(new Date(now.getTime() - days * 86_400_000)); // rows before this day go
  const cutoff = `${cutoffDay}T00:00:00.000Z`;
  const counterCutoff = utcDay(new Date(now.getTime() - 3 * 86_400_000));

  const res = await db.batch([
    db
      .prepare(
        `INSERT INTO daily_stats (day, sessions, visitors, pageviews)
         SELECT substr(started_at, 1, 10), COUNT(*), COUNT(DISTINCT visitor_id), SUM(pageviews)
         FROM sessions WHERE started_at < ?1 GROUP BY substr(started_at, 1, 10)
         ON CONFLICT(day) DO UPDATE SET sessions = excluded.sessions, visitors = excluded.visitors, pageviews = excluded.pageviews`,
      )
      .bind(cutoff),
    db.prepare('DELETE FROM events WHERE ts < ?1').bind(cutoff),
    db.prepare('DELETE FROM sessions WHERE started_at < ?1').bind(cutoff),
    db.prepare('DELETE FROM alerts_log WHERE ts < ?1').bind(cutoff),
    db.prepare('DELETE FROM errors_log WHERE ts < ?1').bind(cutoff),
    db.prepare('DELETE FROM messages WHERE ts < ?1').bind(cutoff),
    db.prepare('DELETE FROM visitors WHERE last_seen < ?1').bind(cutoff),
    db.prepare('DELETE FROM counters WHERE key < ?1').bind(counterCutoff),
  ]);
  const deleted = res.slice(1).reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  console.log(`[retention] removed ${deleted} rows older than ${cutoffDay}`);
  return { cutoffDay, deleted };
}
