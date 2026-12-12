/**
 * Dashboard queries (read-only). All day buckets are IST calendar days.
 * Reads are cheap on D1's free tier (5M rows read/day), but queries are
 * still bounded by the selected range and LIMITs.
 */
import { scoreIntent } from './intent';
import { esc, flag, istTime, place } from './format';
import type { SessionRow } from './ingest';

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];
export const parseRange = (v: string | null): Range => (RANGES.includes(Number(v) as Range) ? (Number(v) as Range) : 30);

const IST = "'+5 hours', '+30 minutes'";
export const istDay = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10);

export type Count = { label: string; n: number };
export type DashboardData = {
  range: Range;
  since: string;
  totals: { visitors: number; sessions: number; pageviews: number; highIntent: number; avgVisibleSec: number; newVisitors: number };
  daily: { day: string; visitors: number; sessions: number }[];
  topPages: Count[];
  referrers: Count[];
  countries: Count[];
  devices: Count[];
  browsers: Count[];
  ctas: Count[];
  highIntent: (SessionRow & { reasons: string[] })[];
  recent: SessionRow[];
  messages: { id: number; ts: string; name: string; email: string; message: string; country: string | null; session_id: string | null }[];
  health: {
    alertsToday: number;
    ingestToday: number;
    failedAlerts7d: number;
    lastAlert: { ts: string; kind: string; channel: string; ok: number } | null;
    lastDigest: { ts: string; ok: number } | null;
    errors: { ts: string; source: string; message: string }[];
  };
};

const counts = (rows: unknown[]) => rows as Count[];

export async function dashboardData(db: D1Database, range: Range, now = new Date()): Promise<DashboardData> {
  const since = new Date(now.getTime() - range * 86_400_000).toISOString();
  const today = now.toISOString().slice(0, 10);
  const q = (sql: string) => db.prepare(sql).bind(since);
  const [totals, daily, pages, refs, countries, devices, browsers, ctas, hi, recent, messages] = await db.batch([
    q(`SELECT COUNT(DISTINCT visitor_id) AS visitors, COUNT(*) AS sessions, COALESCE(SUM(pageviews), 0) AS pageviews,
              COALESCE(SUM(high_intent), 0) AS highIntent, COALESCE(ROUND(AVG(visible_ms) / 1000.0), 0) AS avgVisibleSec,
              COALESCE(SUM(CASE WHEN repeat_visitor = 0 THEN 1 ELSE 0 END), 0) AS newVisitors
       FROM sessions WHERE started_at >= ?1`),
    q(`SELECT date(started_at, ${IST}) AS day, COUNT(DISTINCT visitor_id) AS visitors, COUNT(*) AS sessions
       FROM sessions WHERE started_at >= ?1 GROUP BY day ORDER BY day`),
    q(`SELECT path AS label, COUNT(*) AS n FROM events WHERE type = 'pageview' AND ts >= ?1 GROUP BY path ORDER BY n DESC LIMIT 8`),
    q(`SELECT COALESCE(referrer_source, 'Direct / unknown') AS label, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 GROUP BY label ORDER BY n DESC LIMIT 8`),
    q(`SELECT COALESCE(country, '??') AS label, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 GROUP BY label ORDER BY n DESC LIMIT 8`),
    q(`SELECT COALESCE(device, '?') AS label, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 GROUP BY label ORDER BY n DESC`),
    q(`SELECT COALESCE(browser, '?') AS label, COUNT(*) AS n FROM sessions WHERE started_at >= ?1 GROUP BY label ORDER BY n DESC LIMIT 6`),
    q(`SELECT CASE WHEN target LIKE 'project_link:%' THEN substr(target, 14) ELSE target END AS label, COUNT(*) AS n
       FROM events WHERE type = 'click' AND ts >= ?1 GROUP BY label ORDER BY n DESC LIMIT 12`),
    q(`SELECT * FROM sessions WHERE high_intent = 1 AND started_at >= ?1 ORDER BY started_at DESC LIMIT 25`),
    db.prepare('SELECT * FROM sessions ORDER BY last_seen DESC LIMIT 25'),
    q(`SELECT id, ts, name, email, message, country, session_id FROM messages WHERE ts >= ?1 ORDER BY id DESC LIMIT 20`),
  ]);

  const [alertsToday, ingestToday, failed, lastAlert, lastDigest, errors] = await db.batch([
    db.prepare('SELECT COALESCE(value, 0) AS n FROM counters WHERE key = ?1').bind(`${today}|alerts`),
    db.prepare('SELECT COALESCE(value, 0) AS n FROM counters WHERE key = ?1').bind(`${today}|ingest`),
    db.prepare('SELECT COUNT(*) AS n FROM alerts_log WHERE ok = 0 AND ts >= ?1').bind(new Date(now.getTime() - 7 * 86_400_000).toISOString()),
    db.prepare("SELECT ts, kind, channel, ok FROM alerts_log WHERE kind != 'digest' ORDER BY id DESC LIMIT 1"),
    db.prepare("SELECT ts, ok FROM alerts_log WHERE kind = 'digest' ORDER BY id DESC LIMIT 1"),
    db.prepare('SELECT ts, source, message FROM errors_log ORDER BY id DESC LIMIT 10'),
  ]);
  const first = <T>(r: D1Result) => (r.results[0] as T | undefined) ?? null;

  // Fill missing days so the chart has a bar slot for every day in range.
  const byDay = new Map((daily.results as DashboardData['daily']).map((d) => [d.day, d]));
  const days: DashboardData['daily'] = [];
  for (let i = range - 1; i >= 0; i--) {
    const day = istDay(new Date(now.getTime() - i * 86_400_000));
    days.push(byDay.get(day) ?? { day, visitors: 0, sessions: 0 });
  }

  return {
    range,
    since,
    totals: totals.results[0] as DashboardData['totals'],
    daily: days,
    topPages: counts(pages.results),
    referrers: counts(refs.results),
    countries: counts(countries.results),
    devices: counts(devices.results),
    browsers: counts(browsers.results),
    ctas: counts(ctas.results),
    highIntent: (hi.results as SessionRow[]).map((s) => ({ ...s, reasons: scoreIntent(s).labels })),
    recent: recent.results as SessionRow[],
    messages: messages.results as DashboardData['messages'],
    health: {
      alertsToday: first<{ n: number }>(alertsToday)?.n ?? 0,
      ingestToday: first<{ n: number }>(ingestToday)?.n ?? 0,
      failedAlerts7d: first<{ n: number }>(failed)?.n ?? 0,
      lastAlert: first(lastAlert),
      lastDigest: first(lastDigest),
      errors: errors.results as DashboardData['health']['errors'],
    },
  };
}

export const duration = (ms: number) => {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
};

/** Rows for the "recent visits" table; shared by the page and the live-refresh API. */
export function recentRowsHtml(rows: SessionRow[]): string {
  if (rows.length === 0) return '<tr><td colspan="7" class="empty">No visits yet.</td></tr>';
  return rows
    .map((s) => {
      const intent = scoreIntent(s);
      const badges = [
        s.repeat_visitor ? '<span class="badge">returning</span>' : '<span class="badge badge--new">new</span>',
        intent.high ? `<span class="badge badge--hot" title="${esc(intent.labels.join(', '))}">high intent</span>` : '',
        s.alerted ? '' : '<span class="badge badge--muted" title="No alert: not visible for 3s yet, or alert capped">no alert</span>',
      ].join(' ');
      return `<tr>
  <td class="mono nowrap">${esc(istTime(s.last_seen).replace(' IST', ''))}</td>
  <td>${esc(place(s))}</td>
  <td class="mono">${esc(s.landing_path)}</td>
  <td>${esc(s.referrer_source ?? (s.utm_source ? `utm:${s.utm_source}` : 'Direct'))}</td>
  <td>${esc(`${s.device ?? '?'} · ${s.browser ?? '?'}`)}</td>
  <td class="num">${s.pageviews} pg · ${esc(duration(s.visible_ms))}</td>
  <td>${badges}</td>
</tr>`;
    })
    .join('\n');
}

export { flag };
