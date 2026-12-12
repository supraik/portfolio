import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { freshDb } from '../helpers/d1';
import { ingest, _resetIngestMemo } from '../../src/lib/ingest';
import { dashboardData, parseRange, recentRowsHtml, duration, istDay } from '../../src/lib/stats';
import type { TrackEvent } from '../../src/lib/events';

let ctx: Awaited<ReturnType<typeof freshDb>>;
const NOW = new Date('2026-12-12T12:00:00Z');
beforeAll(async () => {
  ctx = await freshDb();
  _resetIngestMemo();
  const cfg = { ingestMaxPerDay: 100_000, intent: { minSeconds: 90, minProjectViews: 3 } };
  const ev = (o: Partial<TrackEvent> & Pick<TrackEvent, 'type' | 'visitorId' | 'sessionId'>): TrackEvent => ({ path: '/', newVisitor: false, newSession: false, ...o });
  const meta = (now: Date, country = 'IN', device: 'mobile' | 'desktop' = 'mobile') => ({
    now, selfHost: 'me.dev', ua: { device, browser: 'Chrome', os: 'Android' }, country, city: 'Noida', region: null, timezone: null,
  });
  // 3 visits today (one from LinkedIn that downloads the resume), 1 visit 3 days ago from the US, 1 visit 40 days ago.
  const a = randomUUID(), sa = randomUUID();
  await ingest(ctx.db, ev({ type: 'pageview', visitorId: a, sessionId: sa, referrer: 'https://www.linkedin.com/in/x' }), meta(NOW), cfg);
  await ingest(ctx.db, ev({ type: 'click', visitorId: a, sessionId: sa, target: 'resume_download' }), meta(NOW), cfg);
  await ingest(ctx.db, ev({ type: 'engagement', visitorId: a, sessionId: sa, visibleMs: 60_000, scroll: 90 }), meta(NOW), cfg);
  await ingest(ctx.db, ev({ type: 'pageview', visitorId: randomUUID(), sessionId: randomUUID(), path: '/privacy' }), meta(NOW, 'IN', 'desktop'), cfg);
  await ingest(ctx.db, ev({ type: 'pageview', visitorId: randomUUID(), sessionId: randomUUID(), referrer: 'https://www.google.com/' }), meta(NOW), cfg);
  await ingest(ctx.db, ev({ type: 'pageview', visitorId: randomUUID(), sessionId: randomUUID() }), meta(new Date(NOW.getTime() - 3 * 86_400_000), 'US', 'desktop'), cfg);
  await ingest(ctx.db, ev({ type: 'pageview', visitorId: randomUUID(), sessionId: randomUUID(), path: '/<b>x</b>' }), meta(new Date(NOW.getTime() - 40 * 86_400_000)), cfg);
}, 60_000);
afterAll(async () => { await ctx?.dispose(); });

describe('dashboardData', () => {
  it('7-day totals and breakdowns', async () => {
    const d = await dashboardData(ctx.db, 7, NOW);
    expect(d.totals).toMatchObject({ visitors: 4, sessions: 4, pageviews: 4, highIntent: 1 });
    expect(d.daily).toHaveLength(7);
    expect(d.daily.at(-1)).toEqual({ day: istDay(NOW), visitors: 3, sessions: 3 });
    expect(d.daily.reduce((n, x) => n + x.visitors, 0)).toBe(4);
    expect(d.countries).toEqual([{ label: 'IN', n: 3 }, { label: 'US', n: 1 }]);
    expect(d.referrers.map((r) => r.label).sort()).toEqual(['Direct / unknown', 'Google', 'LinkedIn']);
    expect(d.topPages[0]).toEqual({ label: '/', n: 3 });
    expect(d.ctas).toEqual([{ label: 'resume_download', n: 1 }]);
    expect(d.devices).toHaveLength(2);
    expect(d.devices).toEqual(expect.arrayContaining([{ label: 'mobile', n: 2 }, { label: 'desktop', n: 2 }]));
    expect(d.highIntent).toHaveLength(1);
    expect(d.highIntent[0].reasons).toEqual(['downloaded resume', 'came from LinkedIn']);
  });

  it('90-day range includes older visits', async () => {
    const d = await dashboardData(ctx.db, 90, NOW);
    expect(d.totals.sessions).toBe(5);
    expect(d.daily).toHaveLength(90);
  });

  it('health section reads counters', async () => {
    const d = await dashboardData(ctx.db, 7, NOW);
    expect(d.health.ingestToday).toBeGreaterThan(0);
    expect(d.health.errors).toEqual([]);
  });
});

describe('helpers', () => {
  it('parseRange defaults to 30 and only accepts known ranges', () => {
    expect(parseRange('7')).toBe(7);
    expect(parseRange('90')).toBe(90);
    expect(parseRange('365')).toBe(30);
    expect(parseRange(null)).toBe(30);
  });
  it('duration', () => {
    expect(duration(4_000)).toBe('4s');
    expect(duration(125_000)).toBe('2m 05s');
  });
  it('recent rows escape visitor-controlled values', async () => {
    const rows = (await ctx.db.prepare('SELECT * FROM sessions').all()).results as never[];
    const html = recentRowsHtml(rows);
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('high intent');
    expect(recentRowsHtml([])).toContain('No visits yet.');
  });
});
