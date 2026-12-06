/**
 * Worker entrypoint.
 * - fetch: delegated to Astro (static assets + server routes).
 * - scheduled: daily digest + retention cleanup (implemented in src/lib/cron.ts).
 */
import { handle } from '@astrojs/cloudflare/handler';
import { runScheduled } from './lib/cron';

export default {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(controller.cron, env));
  },
} satisfies ExportedHandler<Env>;
