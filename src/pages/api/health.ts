/**
 * GET  /api/health  — (auth) checks DB + notification config, JSON.
 * POST /api/health  — (auth) sends a test alert through the real channels.
 */
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { isAuthed, noStore, redirect, unauthorized } from '../../lib/guard';
import { sameOrigin } from '../../lib/auth';
import { deliver, makeSender } from '../../lib/notify';
import { opt, readConfig } from '../../lib/config';
import { istTime } from '../../lib/format';

export const prerender = false;
type E = Record<string, unknown>;

export const GET: APIRoute = async ({ cookies }) => {
  if (!(await isAuthed(cookies, env))) return unauthorized();
  const e = env as unknown as E;
  let db = false;
  try {
    db = (await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>())?.ok === 1;
  } catch { /* reported below */ }
  const body = {
    ok: db && !!opt(e, 'RESEND_API_KEY') && !!opt(e, 'ALERT_EMAIL_TO'),
    db,
    email: { configured: !!opt(e, 'RESEND_API_KEY') && !!opt(e, 'ALERT_EMAIL_TO') },
    telegram: { configured: !!opt(e, 'TELEGRAM_BOT_TOKEN') && !!opt(e, 'TELEGRAM_CHAT_ID') },
    config: readConfig(e),
    testMode: opt(e, 'TEST_MODE') === '1',
  };
  return new Response(JSON.stringify(body, null, 2), { status: body.db ? 200 : 503, headers: { 'content-type': 'application/json', ...noStore } });
};

export const POST: APIRoute = async ({ request, cookies, url }) => {
  if (!(await isAuthed(cookies, env))) return unauthorized();
  if (!sameOrigin(request, url)) return redirect('/dashboard?test=fail');
  const now = new Date();
  const ok = await deliver(
    env.DB,
    makeSender(env as unknown as E),
    'test',
    {
      subject: '✅ Test alert from your portfolio',
      text: `This is a test alert sent from the dashboard at ${istTime(now)}.\nIf you can read this, visit alerts will reach you.`,
      html: `<p>This is a test alert sent from the dashboard at ${istTime(now)}.</p><p>If you can read this, visit alerts will reach you.</p>`,
    },
    null,
  );
  return redirect(`/dashboard?test=${ok ? 'ok' : 'fail'}#health`);
};
