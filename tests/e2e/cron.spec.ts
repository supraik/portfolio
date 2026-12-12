import { test, expect } from '@playwright/test';
import { query, waitForRows } from './helpers';

/** Trigger a cron locally. The first call after startup can race the Worker boot, so warm up + retry. */
async function trigger(request: import('@playwright/test').APIRequestContext, cron: string) {
  await request.get('/');
  for (let i = 0; ; i++) {
    const res = await request.post('/cdn-cgi/local/explorer/api/local/scheduled?worker=supratik-portfolio', { data: { cron } });
    if (res.ok() || i >= 5) return res;
    await new Promise((r) => setTimeout(r, 1000));
  }
}

test.describe('scheduled jobs (triggered via the local wrangler explorer API)', () => {
  test.skip(({ isMobile }) => isMobile, 'runs on desktop project');
  test.describe.configure({ mode: 'serial' });

  test('09:00 IST digest cron sends the daily digest', async ({ request }) => {
    const before = query<{ n: number }>("SELECT COUNT(*) AS n FROM alerts_log WHERE kind = 'digest'")[0].n;
    const res = await trigger(request, '30 3 * * *');
    expect(res.ok()).toBe(true);
    const rows = await waitForRows(`SELECT 1 FROM alerts_log WHERE kind = 'digest'`, before + 1);
    expect(rows.length).toBe(before + 1);
  });

  test('retention cron runs without errors', async ({ request }) => {
    const res = await trigger(request, '0 21 * * *');
    expect(res.ok()).toBe(true);
    await new Promise((r) => setTimeout(r, 1500));
    expect(query("SELECT message FROM errors_log WHERE source LIKE 'cron:%'")).toEqual([]);
  });
});
