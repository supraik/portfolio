/**
 * Scheduled jobs. Cron expressions are defined in wrangler.jsonc (UTC).
 * Filled in during Phase 5 (digest) and Phase 4 (retention).
 */
export async function runScheduled(cron: string, _env: Env): Promise<void> {
  console.log(`[cron] ${cron}: no jobs registered yet`);
}
