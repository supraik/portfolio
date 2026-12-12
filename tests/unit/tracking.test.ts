import { describe, expect, it } from 'vitest';
import { parseEvent, MAX_BODY_BYTES } from '../../src/lib/events';
import { isBotUserAgent, isVerifiedBot } from '../../src/lib/bot';
import { parseUA } from '../../src/lib/ua';
import { cleanReferrer } from '../../src/lib/referrer';
import { RateLimiter } from '../../src/lib/ratelimit';
import { hashIp, safeEqual, sha256Hex, hmacHex } from '../../src/lib/hash';
import { scoreIntent, DEFAULT_INTENT_CONFIG } from '../../src/lib/intent';
import { readConfig } from '../../src/lib/config';

const V = '3b1f8f8e-7a52-4d0c-9a1e-2f4b6c8d0e1f';
const S = '9c2e4a6b-1d3f-4e5a-8b7c-6d5e4f3a2b1c';
const ev = (o: Record<string, unknown>) => JSON.stringify({ v: V, s: S, p: '/', ...o });

describe('parseEvent', () => {
  it('accepts a valid pageview and normalises the path', () => {
    const e = parseEvent(ev({ t: 'pageview', p: '/privacy?x=1#y', r: 'https://www.linkedin.com/feed/', u: 'linkedin' }));
    expect(e).toMatchObject({ type: 'pageview', visitorId: V, sessionId: S, path: '/privacy', referrer: 'https://www.linkedin.com/feed/', utmSource: 'linkedin' });
  });
  it('accepts valid click targets', () => {
    expect(parseEvent(ev({ t: 'click', k: 'resume_download' }))?.target).toBe('resume_download');
    expect(parseEvent(ev({ t: 'click', k: 'project_link:http-server-cpp' }))?.target).toBe('project_link:http-server-cpp');
  });
  it('clamps engagement numbers', () => {
    const e = parseEvent(ev({ t: 'engagement', ms: 99e9, sc: 250 }));
    expect(e?.visibleMs).toBe(6 * 60 * 60 * 1000);
    expect(e?.scroll).toBe(100);
    expect(parseEvent(ev({ t: 'engaged', ms: -5, sc: 'x' }))).toMatchObject({ visibleMs: 0, scroll: 0 });
  });
  it.each([
    ['empty', ''],
    ['not json', '{nope'],
    ['array', '[]'],
    ['unknown type', ev({ t: 'purchase' })],
    ['bad visitor id', JSON.stringify({ t: 'pageview', v: 'abc', s: S, p: '/' })],
    ['bad session id', JSON.stringify({ t: 'pageview', v: V, s: '1', p: '/' })],
    ['relative path', ev({ t: 'pageview', p: 'evil' })],
    ['click without target', ev({ t: 'click' })],
    ['unknown click target', ev({ t: 'click', k: 'buy_now' })],
    ['project link without name', ev({ t: 'click', k: 'project_link:' })],
    ['project link with injection', ev({ t: 'click', k: 'project_link:<script>' })],
    ['oversized body', ev({ t: 'pageview', r: 'x'.repeat(MAX_BODY_BYTES) })],
  ])('rejects %s', (_name, body) => {
    expect(parseEvent(body)).toBeNull();
  });
  it('drops unsafe utm values instead of storing them', () => {
    expect(parseEvent(ev({ t: 'pageview', u: '<img>' }))?.utmSource).toBeUndefined();
  });
});

describe('bot filter', () => {
  const real = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  ];
  const bots = [
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Mozilla/5.0 (compatible; LinkedInBot/1.0; +http://www.linkedin.com)',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'Twitterbot/1.0',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'WhatsApp/2.23.20.0 A',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome-Lighthouse',
    'curl/8.5.0',
    'python-requests/2.32.3',
    'Go-http-client/2.0',
    '',
    'short',
  ];
  it.each(real)('lets real browsers through: %s', (ua) => expect(isBotUserAgent(ua)).toBe(false));
  it.each(bots)('blocks bots: %s', (ua) => expect(isBotUserAgent(ua)).toBe(true));
  it('blocks null UA and honours verified bot flag', () => {
    expect(isBotUserAgent(null)).toBe(true);
    expect(isVerifiedBot({ botManagement: { verifiedBot: true } })).toBe(true);
    expect(isVerifiedBot({})).toBe(false);
  });
});

describe('parseUA', () => {
  it('detects device, browser and os', () => {
    expect(parseUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toEqual({ device: 'mobile', browser: 'Safari', os: 'iOS 18' });
    expect(parseUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toEqual({ device: 'desktop', browser: 'Chrome', os: 'Windows' });
    expect(parseUA('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1').device).toBe('tablet');
  });
});

describe('cleanReferrer', () => {
  it('strips query and labels known sources', () => {
    expect(cleanReferrer('https://www.linkedin.com/in/someone/?trk=abc', 'me.dev')).toEqual({ domain: 'linkedin.com', display: 'linkedin.com/in/someone/', source: 'LinkedIn' });
    expect(cleanReferrer('https://www.google.co.in/', 'me.dev')?.source).toBe('Google');
    expect(cleanReferrer('https://lnkd.in/xyz', 'me.dev')?.source).toBe('LinkedIn');
    expect(cleanReferrer('https://blog.example.com/post', 'me.dev')).toEqual({ domain: 'blog.example.com', display: 'blog.example.com/post', source: 'blog.example.com' });
  });
  it('ignores self referrals, junk and non-http', () => {
    expect(cleanReferrer('https://www.me.dev/privacy', 'me.dev')).toBeNull();
    expect(cleanReferrer('not a url', 'me.dev')).toBeNull();
    expect(cleanReferrer('android-app://com.linkedin.android/', 'me.dev')).toBeNull();
    expect(cleanReferrer(undefined, 'me.dev')).toBeNull();
  });
});

describe('RateLimiter', () => {
  it('allows up to the limit per window, then blocks, then recovers', () => {
    const rl = new RateLimiter(3, 1000);
    expect([rl.allow('a', 0), rl.allow('a', 1), rl.allow('a', 2), rl.allow('a', 3)]).toEqual([true, true, true, false]);
    expect(rl.allow('b', 3)).toBe(true);
    expect(rl.allow('a', 1500)).toBe(true);
  });
  it('isLimited/record count only what is recorded (e.g. failed logins)', () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.isLimited('ip', 0)).toBe(false);
    rl.record('ip', 1);
    rl.record('ip', 2);
    expect(rl.isLimited('ip', 3)).toBe(true);
    expect(rl.isLimited('ip', 1500)).toBe(false);
  });
  it('bounds memory', () => {
    const rl = new RateLimiter(1, 1000, 10);
    for (let i = 0; i < 100; i++) rl.allow(`k${i}`, i);
    expect((rl as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(10);
  });
});

describe('hashing', () => {
  it('hashIp is stable per day, rotates daily, never contains the IP', async () => {
    const a = await hashIp('203.0.113.7', 'salt', '2026-12-12');
    expect(a).toBe(await hashIp('203.0.113.7', 'salt', '2026-12-12'));
    expect(a).not.toBe(await hashIp('203.0.113.7', 'salt', '2026-12-13'));
    expect(a).not.toBe(await hashIp('203.0.113.7', 'other', '2026-12-12'));
    expect(a).not.toContain('203');
    expect(a).toMatch(/^[0-9a-f]{32}$/);
  });
  it('sha256Hex / hmacHex / safeEqual', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await hmacHex('k', 'a')).not.toBe(await hmacHex('k', 'b'));
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('intent scoring', () => {
  const base = { resume_download: 0, contact_submit: 0, referrer_source: null, utm_source: null, project_views: 0, visible_ms: 0, returning_recent: 0 };
  it('casual visit is not high intent', () => {
    expect(scoreIntent(base)).toMatchObject({ score: 0, high: false, reasons: [] });
  });
  it.each([
    ['resume', { resume_download: 1 }],
    ['contact', { contact_submit: 1 }],
    ['linkedin', { referrer_source: 'LinkedIn' }],
    ['linkedin', { utm_source: 'LinkedIn' }],
    ['projects', { project_views: 3 }],
    ['time', { visible_ms: DEFAULT_INTENT_CONFIG.minSeconds * 1000 }],
    ['returning', { returning_recent: 1 }],
  ])('rule %s fires', (id, patch) => {
    const r = scoreIntent({ ...base, ...patch });
    expect(r.high).toBe(true);
    expect(r.reasons).toEqual([id]);
  });
  it('thresholds are exclusive below the limit', () => {
    expect(scoreIntent({ ...base, project_views: 2, visible_ms: 89_999 }).high).toBe(false);
  });
  it('scores add up', () => {
    expect(scoreIntent({ ...base, resume_download: 1, referrer_source: 'LinkedIn' }).score).toBe(8);
  });
});

describe('readConfig', () => {
  it('uses defaults and rejects garbage', () => {
    expect(readConfig({})).toEqual({ alertMode: 'realtime', alertMaxPerHour: 15, alertMaxPerDay: 60, ingestMaxPerDay: 12000, retentionDays: 90, highIntentMinSeconds: 90, contactMaxPerDay: 20 });
    expect(readConfig({ ALERT_MODE: 'digest', ALERT_MAX_PER_DAY: 'lots', RETENTION_DAYS: '-1' })).toMatchObject({ alertMode: 'digest', alertMaxPerDay: 60, retentionDays: 90 });
    expect(readConfig({ ALERT_MODE: 'weird' }).alertMode).toBe('realtime');
  });
});
