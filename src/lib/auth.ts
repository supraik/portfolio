/**
 * Dashboard auth: password (SHA-256 hash in DASHBOARD_PASSWORD_HASH) → signed,
 * HttpOnly, SameSite=Strict session cookie "<expiresMs>.<hmac>".
 * No user data in the cookie, nothing secret in client code.
 */
import { hmacHex, safeEqual, sha256Hex } from './hash';

export const SESSION_COOKIE = 'dash';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function checkPassword(password: string, expectedHash: string | undefined): Promise<boolean> {
  if (!expectedHash || !/^[0-9a-f]{64}$/i.test(expectedHash) || password.length === 0 || password.length > 200) return false;
  return safeEqual(await sha256Hex(password), expectedHash.toLowerCase());
}

export async function createSession(secret: string, now = Date.now()): Promise<string> {
  const exp = String(now + SESSION_TTL_MS);
  return `${exp}.${await hmacHex(secret, `dash|${exp}`)}`;
}

export async function verifySession(value: string | undefined, secret: string | undefined, now = Date.now()): Promise<boolean> {
  if (!value || !secret || secret.length < 16) return false;
  const [exp, sig] = value.split('.');
  if (!exp || !sig || !/^\d{10,16}$/.test(exp) || Number(exp) < now) return false;
  return safeEqual(sig, await hmacHex(secret, `dash|${exp}`));
}

/** Same-origin check for state-changing POSTs (defence in depth on top of SameSite=Strict). */
export function sameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('origin');
  if (origin) return origin === url.origin;
  const referer = request.headers.get('referer');
  return !!referer && new URL(referer).origin === url.origin;
}
