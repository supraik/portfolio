/**
 * POST /api/track — receives beacons from public/t.js.
 * Always answers 204 immediately; all storage/alert work runs in waitUntil
 * so tracking can never slow down or break the page.
 */
import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { MAX_BODY_BYTES, parseEvent } from '../../lib/events';
import { isBotUserAgent, isVerifiedBot } from '../../lib/bot';
import { RateLimiter } from '../../lib/ratelimit';
import { parseUA } from '../../lib/ua';
import { ingest, logError } from '../../lib/ingest';
import { readConfig } from '../../lib/config';
import { afterIngest } from '../../lib/notify';

export const prerender = false;

const perClient = new RateLimiter(60, 60_000); // 60 events / minute / client (per isolate)
const NO_CONTENT = () => new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });

export const POST: APIRoute = async ({ request, locals, url }) => {
  try {
    const h = request.headers;
    // Privacy: honour DNT / GPC and the owner's opt-out cookie server-side too.
    if (h.get('dnt') === '1' || h.get('sec-gpc') === '1') return NO_CONTENT();
    if (/(?:^|;\s*)nt=1(?:;|$)/.test(h.get('cookie') ?? '')) return NO_CONTENT();

    const ua = h.get('user-agent');
    const cf = (request as Request & { cf?: Record<string, unknown> }).cf;
    if (isBotUserAgent(ua) || isVerifiedBot(cf)) return NO_CONTENT();

    // Same-origin only (beacons from our own pages).
    const origin = h.get('origin');
    if (origin && origin !== url.origin) return NO_CONTENT();

    const len = Number(h.get('content-length') ?? '0');
    if (len > MAX_BODY_BYTES) return new Response(null, { status: 413 });
    const body = await request.text();
    const ev = parseEvent(body);
    if (!ev) return new Response(null, { status: 400 });

    const clientKey = h.get('cf-connecting-ip') ?? ev.visitorId;
    if (!perClient.allow(clientKey)) return new Response(null, { status: 429 });

    const db = env.DB;
    const cfg = readConfig(env as unknown as Record<string, unknown>);
    const meta = {
      now: new Date(),
      selfHost: url.hostname,
      ua: parseUA(ua!),
      country: (cf?.country as string) ?? null,
      city: (cf?.city as string) ?? null,
      region: (cf?.region as string) ?? null,
      timezone: (cf?.timezone as string) ?? null,
    };

    const work = (async () => {
      try {
        const result = await ingest(db, ev, meta, { ingestMaxPerDay: cfg.ingestMaxPerDay, intent: { minSeconds: cfg.highIntentMinSeconds, minProjectViews: 3 } });
        await afterIngest(env, cfg, result);
      } catch (err) {
        await logError(db, 'track', err);
      }
    })();
    locals.cfContext.waitUntil(work);
    return NO_CONTENT();
  } catch (err) {
    // Never surface errors to the visitor.
    try { locals.cfContext.waitUntil(logError(env.DB, 'track', err)); } catch { /* ignore */ }
    return NO_CONTENT();
  }
};

export const ALL: APIRoute = () => new Response(null, { status: 405, headers: { allow: 'POST' } });
