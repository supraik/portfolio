import { describe, expect, it, vi } from 'vitest';
import { CONTACT_LIMITS, MIN_FILL_MS, TURNSTILE_DUMMY_TOKEN, looksAutomated, parseContact, verifyTurnstile } from '../../src/lib/contact';
import { contactAlert } from '../../src/lib/format';

const SID = '11111111-2222-4333-8444-555555555555';
const VID = '66666666-7777-4888-9999-aaaaaaaaaaaa';
const good = { name: 'Ada Lovelace', email: 'ada@example.com', message: 'Hello, I would like to chat about a role.', token: 't', elapsed: 9000 };

describe('parseContact', () => {
  it('accepts a normal submission and normalises fields', () => {
    const r = parseContact({ ...good, name: '  Ada   Lovelace ', email: ' Ada@Example.COM ', message: 'Hi there!\r\nLine two\u0007' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.name).toBe('Ada Lovelace');
    expect(r.value.email).toBe('ada@example.com');
    expect(r.value.message).toBe('Hi there!\nLine two');
    expect(r.value.elapsedMs).toBe(9000);
  });

  it.each([
    [{ name: '' }, 'name'],
    [{ name: 'x'.repeat(CONTACT_LIMITS.name + 1) }, 'name'],
    [{ email: 'not-an-email' }, 'email'],
    [{ email: 'a@b' }, 'email'],
    [{ email: 'a b@c.com' }, 'email'],
    [{ email: `${'a'.repeat(250)}@x.com` }, 'email'],
    [{ message: 'short' }, 'message'],
    [{ message: 'x'.repeat(CONTACT_LIMITS.message + 1) }, 'message'],
  ])('rejects %j (field %s)', (patch, field) => {
    const r = parseContact({ ...good, ...patch });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.field).toBe(field);
  });

  it('rejects non-objects', () => {
    expect(parseContact(null).ok).toBe(false);
    expect(parseContact('hi').ok).toBe(false);
  });

  it('keeps analytics ids only when both are valid UUIDs', () => {
    const both = parseContact({ ...good, sid: SID, vid: VID });
    expect(both.ok && both.value.sessionId).toBe(SID);
    expect(both.ok && both.value.visitorId).toBe(VID);
    const onlyOne = parseContact({ ...good, sid: SID });
    expect(onlyOne.ok && onlyOne.value.sessionId).toBeNull();
    const bad = parseContact({ ...good, sid: "x' OR 1=1", vid: VID });
    expect(bad.ok && bad.value.sessionId).toBeNull();
  });
});

describe('looksAutomated', () => {
  const base = () => {
    const r = parseContact(good);
    if (!r.ok) throw new Error('fixture');
    return r.value;
  };
  it('honeypot filled → bot', () => expect(looksAutomated({ ...base(), honeypot: 'http://spam' })).toBe(true));
  it('submitted faster than a human can type → bot', () => expect(looksAutomated({ ...base(), elapsedMs: MIN_FILL_MS - 1 })).toBe(true));
  it('normal human submission passes', () => expect(looksAutomated(base())).toBe(false));
});

describe('verifyTurnstile', () => {
  it('missing token fails without calling the API', async () => {
    const fetcher = vi.fn();
    expect(await verifyTurnstile('', { secret: 's', fetcher })).toEqual({ ok: false, reason: 'missing-token' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('dummy token passes only in TEST_MODE', async () => {
    const fetcher = vi.fn(async () => Response.json({ success: false, 'error-codes': ['invalid-input-response'] }));
    expect((await verifyTurnstile(TURNSTILE_DUMMY_TOKEN, { testMode: true, fetcher })).ok).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await verifyTurnstile(TURNSTILE_DUMMY_TOKEN, { secret: 's', fetcher })).ok).toBe(false);
  });
  it('no secret configured → not-configured (fail closed)', async () => {
    expect(await verifyTurnstile('tok', {})).toEqual({ ok: false, reason: 'not-configured' });
  });
  it('posts secret, token and IP to siteverify', async () => {
    const fetcher = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = init!.body as FormData;
      expect(body.get('secret')).toBe('sec');
      expect(body.get('response')).toBe('tok');
      expect(body.get('remoteip')).toBe('203.0.113.9');
      return Response.json({ success: true });
    });
    expect(await verifyTurnstile('tok', { secret: 'sec', ip: '203.0.113.9', fetcher: fetcher as unknown as typeof fetch })).toEqual({ ok: true });
    expect(String(fetcher.mock.calls[0][0])).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  });
  it('network failure fails closed with a reason', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('down');
    });
    const r = await verifyTurnstile('tok', { secret: 's', fetcher: fetcher as unknown as typeof fetch });
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('siteverify');
  });
});

describe('contactAlert', () => {
  it('includes the message, sets reply-to, and escapes HTML', () => {
    const m = contactAlert({ name: 'Eve <script>', email: 'eve@example.com', message: '<img src=x onerror=alert(1)>\nhi', country: 'IN', session: null });
    expect(m.replyTo).toBe('eve@example.com');
    expect(m.subject).toContain('New message from Eve');
    expect(m.text).toContain('<img src=x onerror=alert(1)>');
    expect(m.html).not.toContain('<img');
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;img');
    expect(m.text).toContain('IN');
  });
});
