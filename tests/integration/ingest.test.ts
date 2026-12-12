/**
 * Integration tests: ingest + retention against a real local D1 (SQLite in workerd).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { freshDb } from '../helpers/d1';
import { ingest, _resetIngestMemo, type IngestResult } from '../../src/lib/ingest';
import { runRetention } from '../../src/lib/cron';
import type { TrackEvent } from '../../src/lib/events';
import { randomUUID } from 'node:crypto';

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => { ctx = await freshDb(); }, 60_000);
afterAll(async () => { await ctx?.dispose(); });
beforeEach(() => _resetIngestMemo());

const meta = (now = new Date('2026-12-12T10:00:00Z')) => ({
  now, selfHost: 'me.dev',
  ua: { device: 'mobile' as const, browser: 'Chrome', os: 'Android 14' },
  country: 'IN', city: 'Noida', region: 'Uttar Pradesh', timezone: 'Asia/Kolkata',
});
const cfg = { ingestMaxPerDay: 1000, intent: { minSeconds: 90, minProjectViews: 3 } };
const mk = (o: Partial<TrackEvent> & Pick<TrackEvent, 'type' | 'visitorId' | 'sessionId'>): TrackEvent => ({ path: '/', newVisitor: false, newSession: false, ...o });
const stored = (r: IngestResult) => { if (r.status !== 'stored') throw new Error(`expected stored, got ${r.reason}`); return r; };

describe('ingest', () => {
  it('creates visitor + session on first pageview with geo/device/referrer', async () => {
    const v = randomUUID(), s = randomUUID();
    const r = stored(await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: s, referrer: 'https://www.linkedin.com/feed/?x=1' }), meta(), cfg));
    expect(r.session).toMatchObject({ visitor_id: v, landing_path: '/', pageviews: 1, country: 'IN', city: 'Noida', device: 'mobile', referrer_source: 'LinkedIn', referrer: 'linkedin.com/feed/', repeat_visitor: 0 });
    expect(r.visitorSessions).toBe(1);
    expect(r.becameEngaged).toBe(false);
    // LinkedIn referral is a high-intent signal immediately
    expect(r.session.high_intent).toBe(1);
    expect(r.newIntentReasons).toEqual(['linkedin']);
    const ev = await ctx.db.prepare('SELECT type, path FROM events WHERE session_id = ?').bind(s).all();
    expect(ev.results).toEqual([{ type: 'pageview', path: '/' }]);
  });

  it('marks engagement once, accumulates visible time and scroll', async () => {
    const v = randomUUID(), s = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: s }), meta(), cfg);
    const e1 = stored(await ingest(ctx.db, mk({ type: 'engaged', visitorId: v, sessionId: s, visibleMs: 3100, scroll: 20 }), meta(), cfg));
    expect(e1.becameEngaged).toBe(true);
    expect(e1.session.engaged).toBe(1);
    const e2 = stored(await ingest(ctx.db, mk({ type: 'engagement', visitorId: v, sessionId: s, visibleMs: 45_000, scroll: 80 }), meta(), cfg));
    expect(e2.becameEngaged).toBe(false);
    const e3 = stored(await ingest(ctx.db, mk({ type: 'engagement', visitorId: v, sessionId: s, visibleMs: 50_000, scroll: 60 }), meta(), cfg));
    expect(e3.session.visible_ms).toBe(95_000);
    expect(e3.session.max_scroll).toBe(80);
    expect(e3.newIntentReasons).toEqual(['time']);
  });

  it('short visit never becomes engaged', async () => {
    const v = randomUUID(), s = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: s }), meta(), cfg);
    const r = stored(await ingest(ctx.db, mk({ type: 'engagement', visitorId: v, sessionId: s, visibleMs: 1200 }), meta(), cfg));
    expect(r.session.engaged).toBe(0);
  });

  it('counts CTA clicks and fires resume / project intent once', async () => {
    const v = randomUUID(), s = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: s }), meta(), cfg);
    const r1 = stored(await ingest(ctx.db, mk({ type: 'click', visitorId: v, sessionId: s, target: 'resume_download' }), meta(), cfg));
    expect(r1.newIntentReasons).toEqual(['resume']);
    const r2 = stored(await ingest(ctx.db, mk({ type: 'click', visitorId: v, sessionId: s, target: 'resume_download' }), meta(), cfg));
    expect(r2.newIntentReasons).toEqual([]);
    for (const name of ['a', 'b']) await ingest(ctx.db, mk({ type: 'click', visitorId: v, sessionId: s, target: `project_link:${name}` }), meta(), cfg);
    const r3 = stored(await ingest(ctx.db, mk({ type: 'click', visitorId: v, sessionId: s, target: 'project_link:c' }), meta(), cfg));
    expect(r3.newIntentReasons).toEqual(['projects']);
    expect(r3.session).toMatchObject({ resume_download: 2, project_views: 3, high_intent: 1 });
    const gh = stored(await ingest(ctx.db, mk({ type: 'click', visitorId: v, sessionId: s, target: 'github' }), meta(), cfg));
    expect(gh.session.github_click).toBe(1);
  });

  it('detects returning visitors (and recent returns)', async () => {
    const v = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: randomUUID() }), meta(new Date('2026-12-01T10:00:00Z')), cfg);
    const recent = stored(await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: randomUUID() }), meta(new Date('2026-12-05T10:00:00Z')), cfg));
    expect(recent.session).toMatchObject({ repeat_visitor: 1, returning_recent: 1 });
    expect(recent.visitorSessions).toBe(2);
    const late = stored(await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: randomUUID() }), meta(new Date('2026-12-30T10:00:00Z')), cfg));
    expect(late.session).toMatchObject({ repeat_visitor: 1, returning_recent: 0 });
    expect(late.visitorSessions).toBe(3);
  });

  it('rejects a session id reused by another visitor', async () => {
    const s = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: randomUUID(), sessionId: s }), meta(), cfg);
    const r = await ingest(ctx.db, mk({ type: 'pageview', visitorId: randomUUID(), sessionId: s }), meta(), cfg);
    expect(r).toEqual({ status: 'dropped', reason: 'session_mismatch' });
  });

  it('stops writing once the daily ingest cap is reached', async () => {
    const day = new Date('2027-01-15T10:00:00Z');
    const small = { ...cfg, ingestMaxPerDay: 3 };
    const v = randomUUID(), s = randomUUID();
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: s }), meta(day), small)).status);
    expect(results).toEqual(['stored', 'stored', 'stored', 'dropped', 'dropped']);
    const c = await ctx.db.prepare("SELECT value FROM counters WHERE key = '2027-01-15|ingest'").first<{ value: number }>();
    expect(c?.value).toBe(4); // 5th event short-circuits in memory: no DB write at all
  });

  it('never stores raw IPs (schema has no ip column)', async () => {
    const cols = await ctx.db.prepare("SELECT name FROM pragma_table_info('sessions') UNION SELECT name FROM pragma_table_info('events') UNION SELECT name FROM pragma_table_info('visitors')").all<{ name: string }>();
    expect(cols.results.map((c) => c.name).filter((n) => /ip/i.test(n))).toEqual([]);
  });
});

describe('retention', () => {
  it('deletes old rows, keeps daily aggregates, keeps recent rows', async () => {
    const now = new Date('2027-06-01T21:00:00Z');
    const oldDay = new Date('2027-01-02T10:00:00Z');
    const v = randomUUID(), sOld = randomUUID(), sNew = randomUUID();
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: v, sessionId: sOld }), meta(oldDay), cfg);
    await ingest(ctx.db, mk({ type: 'pageview', visitorId: randomUUID(), sessionId: sNew }), meta(new Date('2027-05-30T10:00:00Z')), cfg);

    const { deleted } = await runRetention(ctx.db, 90, now);
    expect(deleted).toBeGreaterThan(0);
    expect(await ctx.db.prepare('SELECT id FROM sessions WHERE id = ?').bind(sOld).first()).toBeNull();
    expect(await ctx.db.prepare('SELECT id FROM events WHERE session_id = ?').bind(sOld).first()).toBeNull();
    expect(await ctx.db.prepare('SELECT id FROM sessions WHERE id = ?').bind(sNew).first()).not.toBeNull();
    const stat = await ctx.db.prepare("SELECT sessions, pageviews FROM daily_stats WHERE day = '2027-01-02'").first();
    expect(stat).toEqual({ sessions: 1, pageviews: 1 });
  });
});
