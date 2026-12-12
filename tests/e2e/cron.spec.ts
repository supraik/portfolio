import { test, expect } from '@playwright/test';
import { query, waitForRows } from './helpers';

/**
 * Trigger a cron locally with wrangler dev's built-in endpoint
 * (`/cdn-cgi/local/scheduled?cron=...`). Retries briefly in case the Worker is still booting.
 */
async function trigger(request: import('@playwright/test').APIRequestContext, cron: string) {
  const url = `/cdn-cgi/local/scheduled?cron=${encodeURIComponent(cron)}`;
  for (let i = 0; ; i++) {
    const res = await request.get(url, { timeout: 15_000 });
    if (res.ok() || i >= 5) return res;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

test.describe('scheduled jobs (triggered via the wrangler dev /cdn-cgi/local/scheduled endpoint)', () => {
  test.skip(({ isMobile }) => isMobile, 'runs on desktop project');
  test.describe.configure({ mode: 'serial', timeout: 60_000 });

  test('09:00 IST digest cron sends the daily digest', async ({ request }) => {
    const before = query<{ n: number }>("SELECT COUNT(*) AS n FROM alerts_log WHERE kind = 'digest'")[0].n;
    const res = await trigger(request, '30 3 * * *');
    expect(res.ok(), `trigger failed: ${res.status()} ${await res.text()}`).toBe(true);
    const rows = await waitForRows(`SELECT 1 FROM alerts_log WHERE kind = 'digest'`, before + 1);
    expect(rows.length).toBeGreaterThanOrEqual(before + 1);
    expect(query("SELECT message FROM errors_log WHERE source LIKE 'cron:%'")).toEqual([]);
  });

  test('retention cron runs without errors', async ({ request }) => {
    const res = await trigger(request, '0 21 * * *');
    expect(res.ok(), `trigger failed: ${res.status()} ${await res.text()}`).toBe(true);
    expect(query("SELECT message FROM errors_log WHERE source LIKE 'cron:%'")).toEqual([]);
  });
});
