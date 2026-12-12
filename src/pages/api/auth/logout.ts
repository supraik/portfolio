import type { APIRoute } from 'astro';
import { sameOrigin, SESSION_COOKIE } from '../../../lib/auth';
import { redirect } from '../../../lib/guard';

export const prerender = false;

export const POST: APIRoute = ({ request, cookies, url }) => {
  if (sameOrigin(request, url)) cookies.delete(SESSION_COOKIE, { path: '/' });
  return redirect('/dashboard');
};
