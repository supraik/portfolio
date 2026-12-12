import { describe, expect, it } from 'vitest';
import { esc, flag, istTime, place, visitAlert, digest, capNotice } from '../../src/lib/format';
import type { SessionRow } from '../../src/lib/ingest';

const session = (o: Partial<SessionRow> = {}): SessionRow => ({
  id: 's', visitor_id: 'v', started_at: '2026-12-12T09:30:00.000Z', last_seen: '2026-12-12T09:31:00.000Z',
  landing_path: '/', referrer: null, referrer_domain: null, referrer_source: null, utm_source: null,
  country: 'IN', city: 'Noida', region: 'Uttar Pradesh', timezone: 'Asia/Kolkata', device: 'mobile', browser: 'Chrome', os: 'Android 14',
  repeat_visitor: 0, returning_recent: 0, pageviews: 1, project_views: 0, max_scroll: 0, visible_ms: 0, engaged: 1,
  resume_download: 0, linkedin_click: 0, github_click: 0, contact_submit: 0, intent_score: 0, high_intent: 0, alerted: 0, intent_alerted: '',
  ...o,
});

describe('formatting helpers', () => {
  it('escapes HTML', () => expect(esc(`<a href="x">&'</a>`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;'));
  it('formats IST time', () => expect(istTime('2026-12-12T09:30:00.000Z')).toBe('12 Dec 2026, 3:00 pm IST'));
  it('country flags', () => {
    expect(flag('IN')).toBe('🇮🇳');
    expect(flag('XX')).toBe('');
    expect(flag(null)).toBe('');
  });
  it('place', () => {
    expect(place({ city: 'Noida', region: 'Uttar Pradesh', country: 'IN' })).toBe('🇮🇳 Noida, Uttar Pradesh, IN');
    expect(place({ city: null, region: null, country: null })).toBe('Unknown location');
  });
});

describe('visitAlert', () => {
  it('contains everything the owner wants to know', () => {
    const m = visitAlert({ session: session({ referrer: 'google.com/', referrer_source: 'Google' }), visitorSessions: 1, intentLabels: [] });
    expect(m.subject).toBe('👀 New visit from 🇮🇳 Noida, Uttar Pradesh, IN — /');
    for (const s of ['When: 12 Dec 2026, 3:00 pm IST', 'Page: /', 'From: Google — google.com/', 'Device: mobile · Chrome · Android 14', 'Visitor: New visitor']) {
      expect(m.text).toContain(s);
    }
  });
  it('never lets visitor-controlled text inject HTML', () => {
    const m = visitAlert({ session: session({ landing_path: '/<script>alert(1)</script>', referrer: '"><img src=x>' }), visitorSessions: 1, intentLabels: [] });
    expect(m.html).not.toContain('<script>');
    expect(m.html).not.toContain('<img');
  });
});

describe('digest + cap notice', () => {
  it('digest flags health problems', () => {
    const base = { since: '2026-12-11T03:30:00Z', until: '2026-12-12T03:30:00Z', sessions: 3, visitors: 2, newVisitors: 1, pageviews: 5, topPages: [], topReferrers: [], countries: [], devices: [], ctas: [], highIntent: [], realtimeAlerts: 2, failedAlerts: 0, errors: 0, droppedByCap: 0 };
    expect(digest(base).text).toContain('All systems normal');
    expect(digest({ ...base, failedAlerts: 2 }).text).toContain('⚠️ 2 failed alert(s)');
    expect(digest(base).subject).toBe('📊 Portfolio digest: 2 visitors, 0 high-intent — last 24h');
  });
  it('cap notice explains what happens', () => {
    expect(capNotice('hour', 15).text).toContain('daily digest');
  });
});
