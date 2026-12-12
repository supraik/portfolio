import type { AstroCookies } from 'astro';
import { SESSION_COOKIE, verifySession } from './auth';

type E = Record<string, string | undefined>;

export async function isAuthed(cookies: AstroCookies, env: unknown): Promise<boolean> {
  return verifySession(cookies.get(SESSION_COOKIE)?.value, (env as E).SESSION_SIGNING_SECRET);
}

export const noStore = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' };
export const unauthorized = () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401, headers: { 'content-type': 'application/json', ...noStore } });
export const redirect = (to: string) => new Response(null, { status: 303, headers: { location: to, ...noStore } });
