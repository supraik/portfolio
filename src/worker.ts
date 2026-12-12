/**
 * Worker entrypoint.
 * - fetch: delegated to Astro (static assets + server routes).
 * - scheduled: daily digest + retention cleanup (implemented in src/lib/cron.ts).
 */
import { handle } from '@astrojs/cloudflare/handler';
import { runScheduled } from './lib/cron';

export default {
  fetch: handle,
  // Awaited (not waitUntil) so the invocation ends only after the job has finished.
  async scheduled(controller, env) {
    await runScheduled(controller.cron, env);
  },
} satisfies ExportedHandler<Env>;
