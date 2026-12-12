import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { freshDb } from '../helpers/d1';
import { ingest, _resetIngestMemo } from '../../src/lib/ingest';
import { afterIngest, sendDigest, makeSender, deliver, type Sender } from '../../src/lib/notify';
import { readConfig, type AppConfig } from '../../src/lib/config';
import type { TrackEvent } from '../../src/lib/events';
import type { Message } from '../../src/lib/format';

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => { ctx = await freshDb(); }, 60_000);
afterAll(async () => { await ctx?.dispose(); });
beforeEach(async () => {
  _resetIngestMemo();
  // isolate caps between tests
  await ctx.db.prepare('DELETE FROM counters').run();
  await ctx.db.prepare('DELETE FROM alerts_log').run();
  await ctx.db.prepare('DELETE FROM errors_log').run();
});

const OWNER = 'owner@example.com';
const env = () => ({ DB: ctx.db, SITE_URL: 'https://me.dev' }) as unknown as Env;
const cfg = (o: Partial<AppConfig> = {}): AppConfig => ({ ...readConfig({}), ...o });
const meta = () => ({
  now: new Date(), selfHost: 'me.dev',
  ua: { device: 'desktop' as const, browser: 'Chrome', os: 'Windows' },
  country: 'IN', city: 'Bengaluru', region: 'Karnataka', timezone: 'Asia/Kolkata',
});
const icfg = { ingestMaxPerDay: 100_000, intent: { minSeconds: 90, minProjectViews: 3 } };
const ev = (o: Partial<TrackEvent> & Pick<TrackEvent, 'type' | 'visitorId' | 'sessionId'>): TrackEvent => ({ path: '/', newVisitor: false, newSession: false, ...o });

function recorder(ok = true) {
  const sent: Message[] = [];
  const send: Sender = async (m) => { sent.push(m); return [{ channel: 'email', ok, error: ok ? undefined : 'boom' }]; };
  return { sent, send };
}

async function visit(send: Sender, c = cfg(), opts: { referrer?: string } = {}) {
  const v = randomUUID(), s = randomUUID();
  await afterIngest(env(), c, await ingest(ctx.db, ev({ type: 'pageview', visitorId: v, sessionId: s, referrer: opts.referrer }), meta(), icfg), send);
  await afterIngest(env(), c, await ingest(ctx.db, ev({ type: 'engaged', visitorId: v, sessionId: s, visibleMs: 3200 }), meta(), icfg), send);
  return { v, s };
}

describe('visit alerts', () => {
  it('no alert until engaged; exactly one alert per session after', async () => {
    const { sent, send } = recorder();
    const v = randomUUID(), s = randomUUID();
    await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'pageview', visitorId: v, sessionId: s }), meta(), icfg), send);
    expect(sent).toHaveLength(0);
    await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'engaged', visitorId: v, sessionId: s, visibleMs: 3200 }), meta(), icfg), send);
    await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'engagement', visitorId: v, sessionId: s, visibleMs: 20_000 }), meta(), icfg), send);
    await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'pageview', visitorId: v, sessionId: s, path: '/privacy' }), meta(), icfg), send);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toContain('New visit from');
    expect(sent[0].subject).toContain('Bengaluru');
    expect(sent[0].text).toContain('IST');
    expect(sent[0].text).toContain('Dashboard: https://me.dev/dashboard');
    const log = await ctx.db.prepare('SELECT kind, ok FROM alerts_log WHERE session_id = ?').bind(s).all();
    expect(log.results).toEqual([{ kind: 'visit', ok: 1 }]);
  });

  it('parallel processing of the same session cannot double-send', async () => {
    const { sent, send } = recorder();
    const v = randomUUID(), s = randomUUID();
    await ingest(ctx.db, ev({ type: 'pageview', visitorId: v, sessionId: s }), meta(), icfg);
    const r = await ingest(ctx.db, ev({ type: 'engaged', visitorId: v, sessionId: s, visibleMs: 3200 }), meta(), icfg);
    await Promise.all([afterIngest(env(), cfg(), r, send), afterIngest(env(), cfg(), r, send), afterIngest(env(), cfg(), r, send)]);
    expect(sent).toHaveLength(1);
  });

  it('LinkedIn referral is flagged high-intent in the alert', async () => {
    const { sent, send } = recorder();
    await visit(send, cfg(), { referrer: 'https://www.linkedin.com/feed/' });
    expect(sent[0].subject).toMatch(/^🔥 High-intent visit/);
    expect(sent[0].text).toContain('Signals: came from LinkedIn');
    expect(sent[0].text).toContain('From: LinkedIn — linkedin.com/feed/');
  });

  it('returning visitors are labelled with their visit number', async () => {
    const { sent, send } = recorder();
    const v = randomUUID();
    for (let i = 0; i < 2; i++) {
      const s = randomUUID();
      await ingest(ctx.db, ev({ type: 'pageview', visitorId: v, sessionId: s }), meta(), icfg);
      await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'engaged', visitorId: v, sessionId: s, visibleMs: 3200 }), meta(), icfg), send);
    }
    expect(sent.map((m) => m.text.match(/Visitor: (.*)/)?.[1])).toEqual(['New visitor', 'Returning visitor (visit #2)']);
  });

  it('digest mode sends no real-time alerts', async () => {
    const { sent, send } = recorder();
    await visit(send, cfg({ alertMode: 'digest' }));
    expect(sent).toHaveLength(0);
  });
});

describe('caps', () => {
  it('hourly cap: extra visits are not alerted; one cap notice is sent', async () => {
    const { sent, send } = recorder();
    for (let i = 0; i < 5; i++) await visit(send, cfg({ alertMaxPerHour: 2 }));
    const subjects = sent.map((m) => m.subject);
    expect(subjects.filter((s) => s.includes('New visit'))).toHaveLength(2);
    expect(subjects.filter((s) => s.includes('Alert limit reached'))).toEqual(['⚠️ Alert limit reached (2/hour) — switching to digest']);
  });

  it('daily cap is enforced too', async () => {
    const { sent, send } = recorder();
    for (let i = 0; i < 4; i++) await visit(send, cfg({ alertMaxPerDay: 1 }));
    expect(sent.filter((m) => m.subject.includes('New visit'))).toHaveLength(1);
    expect(sent.filter((m) => m.subject.includes('(1/day)'))).toHaveLength(1);
  });
});

describe('high-intent follow-ups', () => {
  it('resume download triggers one follow-up per session', async () => {
    const { sent, send } = recorder();
    const { v, s } = await visit(send);
    for (let i = 0; i < 3; i++) {
      await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'click', visitorId: v, sessionId: s, target: 'resume_download' }), meta(), icfg), send);
    }
    const follow = sent.filter((m) => m.subject.includes('downloaded your resume'));
    expect(follow).toHaveLength(1);
    expect(follow[0].text).toContain('Session so far:');
  });

  it('non-alertable intent (project browsing) does not send a follow-up', async () => {
    const { sent, send } = recorder();
    const { v, s } = await visit(send);
    for (const n of ['a', 'b', 'c']) {
      await afterIngest(env(), cfg(), await ingest(ctx.db, ev({ type: 'click', visitorId: v, sessionId: s, target: `project_link:${n}` }), meta(), icfg), send);
    }
    expect(sent).toHaveLength(1); // just the visit alert
  });
});

describe('failures are visible', () => {
  it('failed delivery is logged to alerts_log and errors_log', async () => {
    const { send } = recorder(false);
    const { s } = await visit(send);
    expect(await ctx.db.prepare('SELECT ok, error FROM alerts_log WHERE session_id = ?').bind(s).first()).toEqual({ ok: 0, error: 'boom' });
    expect(await ctx.db.prepare("SELECT source FROM errors_log WHERE message = 'boom'").first()).toEqual({ source: 'alert:email' });
  });
});

describe('daily digest', () => {
  it('summarises the last 24h including high-intent visits and health', async () => {
    const quiet = recorder();
    await visit(quiet.send, cfg(), { referrer: 'https://www.linkedin.com/in/x' });
    await visit(quiet.send);
    const { sent, send } = recorder();
    await sendDigest(env(), cfg(), new Date(Date.now() + 1000), send);
    expect(sent).toHaveLength(1);
    const m = sent[0];
    expect(m.subject).toMatch(/^📊 Portfolio digest: \d+ visitors?, \d+ high-intent/);
    expect(m.text).toContain('Referrers:');
    expect(m.text).toContain('LinkedIn');
    expect(m.text).toContain('High-intent visits:');
    expect(m.html).toContain('<table');
    expect(await ctx.db.prepare("SELECT kind FROM alerts_log WHERE kind = 'digest'").first()).toEqual({ kind: 'digest' });
  });

  it('is sent even with zero visits (daily heartbeat)', async () => {
    const { sent, send } = recorder();
    await sendDigest(env(), cfg(), new Date('2030-01-01T03:30:00Z'), send);
    expect(sent[0].subject).toContain('0 visitors, 0 high-intent');
    expect(sent[0].text).toContain('All systems normal');
  });
});

describe('real channels (fetch mocked)', () => {
  afterEach(() => vi.restoreAllMocks());
  const msg: Message = { subject: 'Hi', text: 'hello', html: '<p>hello</p>' };

  it('sends email through Resend to the configured address; Telegram only when configured', async () => {
    const calls: { url: string; body: Record<string, unknown>; auth?: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)), auth: (init?.headers as Record<string, string>)?.authorization });
      return new Response('{}', { status: 200 });
    });
    const emailOnly = await makeSender({ RESEND_API_KEY: 're_test', ALERT_EMAIL_TO: OWNER })(msg);
    expect(emailOnly).toEqual([{ channel: 'email', ok: true }]);
    expect(calls[0]).toMatchObject({ url: 'https://api.resend.com/emails', auth: 'Bearer re_test', body: { to: [OWNER], from: 'Portfolio Alerts <onboarding@resend.dev>', subject: 'Hi' } });

    const both = await makeSender({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: OWNER, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '42' })(msg);
    expect(both.map((d) => d.channel)).toEqual(['email', 'telegram']);
    expect(calls[2]).toMatchObject({ url: 'https://api.telegram.org/bott/sendMessage', body: { chat_id: '42', text: 'hello' } });
  });

  it('reports provider errors and missing config instead of throwing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('rate limited', { status: 429 }));
    expect(await makeSender({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: OWNER })(msg)).toEqual([{ channel: 'email', ok: false, error: 'Resend 429: rate limited' }]);
    expect((await makeSender({})(msg))[0]).toMatchObject({ channel: 'email', ok: false, error: 'RESEND_API_KEY / ALERT_EMAIL_TO not set' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network down'));
    expect((await makeSender({ RESEND_API_KEY: 'k', ALERT_EMAIL_TO: OWNER })(msg))[0].error).toBe('Resend: network down');
  });

  it('TEST_MODE never calls the network', async () => {
    const spy = vi.spyOn(globalThis, 'fetch');
    expect(await makeSender({ TEST_MODE: '1', RESEND_API_KEY: 'k', ALERT_EMAIL_TO: OWNER })(msg)).toEqual([{ channel: 'test', ok: true }]);
    expect(spy).not.toHaveBeenCalled();
    await deliver(ctx.db, makeSender({ TEST_MODE: '1' }), 'test', msg, null);
  });
});
