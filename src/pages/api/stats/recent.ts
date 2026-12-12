/** GET /api/stats/recent — HTML rows for the dashboard's live "recent visits" table. */
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { isAuthed, noStore, unauthorized } from '../../../lib/guard';
import { recentRowsHtml } from '../../../lib/stats';
import type { SessionRow } from '../../../lib/ingest';

export const prerender = false;

export const GET: APIRoute = async ({ cookies }) => {
  if (!(await isAuthed(cookies, env))) return unauthorized();
  const rows = await env.DB.prepare('SELECT * FROM sessions ORDER BY last_seen DESC LIMIT 25').all<SessionRow>();
  return new Response(recentRowsHtml(rows.results), { headers: { 'content-type': 'text/html; charset=utf-8', ...noStore } });
};
