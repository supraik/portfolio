import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { checkPassword, createSession, verifySession, sameOrigin, SESSION_TTL_MS } from '../../src/lib/auth';

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const SECRET = 'a-very-long-signing-secret-1234';

describe('checkPassword', () => {
  it('accepts the right password only', async () => {
    expect(await checkPassword('correct horse', hash('correct horse'))).toBe(true);
    expect(await checkPassword('correct horse', hash('correct horse').toUpperCase())).toBe(true);
    expect(await checkPassword('wrong', hash('correct horse'))).toBe(false);
  });
  it('fails closed on missing/garbage config and empty input', async () => {
    expect(await checkPassword('x', undefined)).toBe(false);
    expect(await checkPassword('x', 'not-a-hash')).toBe(false);
    expect(await checkPassword('', hash(''))).toBe(false);
    expect(await checkPassword('x'.repeat(201), hash('x'.repeat(201)))).toBe(false);
  });
});

describe('session cookie', () => {
  it('round-trips and expires', async () => {
    const now = 1_800_000_000_000;
    const v = await createSession(SECRET, now);
    expect(await verifySession(v, SECRET, now + 1000)).toBe(true);
    expect(await verifySession(v, SECRET, now + SESSION_TTL_MS + 1)).toBe(false);
  });
  it('rejects tampering, wrong secret, short secret, junk', async () => {
    const now = Date.now();
    const v = await createSession(SECRET, now);
    const [exp, sig] = v.split('.');
    expect(await verifySession(`${Number(exp) + 999999}.${sig}`, SECRET, now)).toBe(false);
    expect(await verifySession(`${exp}.${sig.slice(0, -1)}0`, SECRET, now)).toBe(false);
    expect(await verifySession(v, 'another-long-secret-123456', now)).toBe(false);
    expect(await verifySession(v, 'short', now)).toBe(false);
    for (const junk of [undefined, '', 'abc', '.', '123.', `${exp}`]) expect(await verifySession(junk, SECRET, now)).toBe(false);
  });
});

describe('sameOrigin', () => {
  const url = new URL('https://me.dev/api/auth/login');
  const req = (h: Record<string, string>) => new Request(url, { method: 'POST', headers: h });
  it('checks Origin, falls back to Referer, rejects when neither', () => {
    expect(sameOrigin(req({ origin: 'https://me.dev' }), url)).toBe(true);
    expect(sameOrigin(req({ origin: 'https://evil.dev' }), url)).toBe(false);
    expect(sameOrigin(req({ referer: 'https://me.dev/dashboard' }), url)).toBe(true);
    expect(sameOrigin(req({ referer: 'https://evil.dev/x' }), url)).toBe(false);
    expect(sameOrigin(req({}), url)).toBe(false);
  });
});
