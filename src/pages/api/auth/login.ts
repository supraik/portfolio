/** POST /api/auth/login — form post from the dashboard login page. */
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { checkPassword, createSession, sameOrigin, SESSION_COOKIE, SESSION_TTL_MS } from '../../../lib/auth';
import { RateLimiter } from '../../../lib/ratelimit';
import { bumpCounter, logError } from '../../../lib/ingest';
import { redirect } from '../../../lib/guard';

export const prerender = false;

const failures = new RateLimiter(5, 15 * 60_000); // 5 failed attempts / 15 min / IP (per isolate)
const GLOBAL_FAILS_PER_HOUR = 30; // across all clients, stored in D1

export const POST: APIRoute = async ({ request, cookies, url, clientAddress }) => {
  if (!sameOrigin(request, url)) return redirect('/dashboard?error=origin');
  const e = env as unknown as Record<string, string | undefined>;
  const ip = request.headers.get('cf-connecting-ip') ?? clientAddress ?? 'unknown';
  if (failures.isLimited(ip)) return redirect('/dashboard?error=locked');

  const hourKey = `${new Date().toISOString().slice(0, 13)}|login_fail`;
  const fails = await env.DB.prepare('SELECT value FROM counters WHERE key = ?1').bind(hourKey).first<{ value: number }>();
  if ((fails?.value ?? 0) >= GLOBAL_FAILS_PER_HOUR) return redirect('/dashboard?error=locked');

  const form = await request.formData().catch(() => null);
  const password = String(form?.get('password') ?? '');
  if (!e.SESSION_SIGNING_SECRET || e.SESSION_SIGNING_SECRET.length < 16) {
    await logError(env.DB, 'auth', 'SESSION_SIGNING_SECRET is not set (or shorter than 16 chars)');
    return redirect('/dashboard?error=config');
  }
  if (!(await checkPassword(password, e.DASHBOARD_PASSWORD_HASH))) {
    failures.record(ip);
    await bumpCounter(env.DB, hourKey);
    return redirect('/dashboard?error=1');
  }
  cookies.set(SESSION_COOKIE, await createSession(e.SESSION_SIGNING_SECRET), {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: url.protocol === 'https:',
    maxAge: SESSION_TTL_MS / 1000,
  });
  return redirect('/dashboard');
};
