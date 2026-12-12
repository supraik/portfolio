import { test, expect } from '@playwright/test';
import { asRealVisitor, query, REAL_UA, visitorId, waitForRows } from './helpers';
import { E2E_OPTOUT_TOKEN } from '../../playwright.config';

// DB-backed checks are heavier; run them on one project only.
test.describe('visitor tracking (real worker + local D1)', () => {
  test.skip(({ isMobile }) => isMobile, 'runs on desktop project');
  test.use({ userAgent: REAL_UA });

  test('a real visit creates a session, becomes engaged after 3s, and records CTA clicks', async ({ page }) => {
    await asRealVisitor(page);
    await page.goto('/?utm_source=linkedin');
    const v = await visitorId(page);

    const [session] = await waitForRows<{ landing_path: string; device: string; browser: string; utm_source: string; high_intent: number }>(
      `SELECT landing_path, device, browser, utm_source, high_intent FROM sessions WHERE visitor_id = '${v}'`,
    );
    expect(session).toMatchObject({ landing_path: '/', device: 'desktop', browser: 'Chrome', utm_source: 'linkedin', high_intent: 1 });

    await page.waitForTimeout(3600);
    const engaged = await waitForRows(`SELECT 1 FROM sessions WHERE visitor_id = '${v}' AND engaged = 1`);
    expect(engaged).toHaveLength(1);

    // Resume download click (prevent the actual download navigation).
    await page.evaluate(() => document.addEventListener('click', (e) => e.preventDefault()));
    await page.locator('.hero__cta a[data-track="resume_download"]').click();
    await page.locator('.gh__card a').first().click();
    const clicks = await waitForRows<{ target: string }>(
      `SELECT e.target FROM events e JOIN sessions s ON s.id = e.session_id WHERE s.visitor_id = '${v}' AND e.type = 'click' ORDER BY e.id`,
      2,
    );
    expect(clicks.map((c) => c.target)).toEqual(['resume_download', 'project_link:http-server-cpp']);
    const [s2] = query<{ resume_download: number; project_views: number }>(`SELECT resume_download, project_views FROM sessions WHERE visitor_id = '${v}'`);
    expect(s2).toEqual({ resume_download: 1, project_views: 1 });
  });

  test('an engaged visit produces exactly one visit alert (TEST_MODE: logged, not emailed)', async ({ page }) => {
    await asRealVisitor(page);
    await page.goto('/');
    const v = await visitorId(page);
    const [{ id }] = await waitForRows<{ id: string }>(`SELECT id FROM sessions WHERE visitor_id = '${v}'`);
    // Not yet: the page has not been visible for 3 s.
    expect(query(`SELECT 1 FROM alerts_log WHERE session_id = '${id}'`)).toEqual([]);
    await page.waitForTimeout(3600);
    await page.goto('/privacy'); // more activity in the same session must not re-alert
    await page.waitForTimeout(3600);
    const alerts = await waitForRows<{ kind: string; channel: string; ok: number }>(`SELECT kind, channel, ok FROM alerts_log WHERE session_id = '${id}'`);
    await page.waitForTimeout(1000);
    expect(query(`SELECT kind, channel, ok FROM alerts_log WHERE session_id = '${id}'`)).toEqual([{ kind: 'visit', channel: 'test', ok: 1 }]);
    expect(alerts.length).toBe(1);
  });

  test('visible time and scroll depth are flushed when the tab is hidden', async ({ page }) => {
    await asRealVisitor(page);
    await page.goto('/');
    const v = await visitorId(page);
    await page.mouse.wheel(0, 100_000);
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const [s] = await waitForRows<{ visible_ms: number; max_scroll: number }>(
      `SELECT visible_ms, max_scroll FROM sessions WHERE visitor_id = '${v}' AND visible_ms > 0`,
    );
    expect(s.visible_ms).toBeGreaterThanOrEqual(2000);
    expect(s.max_scroll).toBeGreaterThan(90);
  });

  test('session id persists across page loads; visitor id persists', async ({ page }) => {
    await asRealVisitor(page);
    await page.goto('/');
    const v = await visitorId(page);
    await page.goto('/privacy');
    const rows = await waitForRows<{ pageviews: number }>(`SELECT pageviews FROM sessions WHERE visitor_id = '${v}' AND pageviews = 2`);
    expect(rows).toHaveLength(1);
    expect(await visitorId(page)).toBe(v);
  });

  test('Do Not Track: nothing is sent', async ({ page }) => {
    await asRealVisitor(page);
    await page.addInitScript(() => Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' }));
    const beacons: string[] = [];
    page.on('request', (r) => r.url().includes('/api/track') && beacons.push(r.url()));
    await page.goto('/');
    await page.waitForTimeout(3500);
    expect(beacons).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('vid'))).toBeNull();
  });

  test('Global Privacy Control: nothing is sent', async ({ page }) => {
    await asRealVisitor(page);
    await page.addInitScript(() => Object.defineProperty(navigator, 'globalPrivacyControl', { get: () => true }));
    const beacons: string[] = [];
    page.on('request', (r) => r.url().includes('/api/track') && beacons.push(r.url()));
    await page.goto('/');
    await page.waitForTimeout(1500);
    expect(beacons).toEqual([]);
  });

  test('owner opt-out URL stops tracking in this browser, and can be undone', async ({ page }) => {
    await asRealVisitor(page);
    await page.goto(`/optout/${E2E_OPTOUT_TOKEN}`);
    await expect(page.locator('h1')).toContainText('excluded from analytics');
    const beacons: string[] = [];
    page.on('request', (r) => r.url().includes('/api/track') && beacons.push(r.url()));
    await page.goto('/');
    await page.waitForTimeout(1500);
    expect(beacons).toEqual([]);

    await page.goto(`/optout/${E2E_OPTOUT_TOKEN}`);
    await page.getByRole('button', { name: 'Re-enable tracking in this browser' }).click();
    await expect(page.locator('#optout-status')).toContainText('re-enabled');
    await page.goto('/');
    await expect.poll(() => beacons.length, { timeout: 5000 }).toBeGreaterThan(0);
  });

  test('server drops events carrying the opt-out cookie even if the script is bypassed', async ({ page, request }) => {
    await page.goto('/');
    const v = crypto.randomUUID();
    const res = await request.post('/api/track', {
      headers: { 'user-agent': REAL_UA, cookie: 'nt=1', 'content-type': 'text/plain' },
      data: JSON.stringify({ t: 'pageview', v, s: crypto.randomUUID(), p: '/' }),
    });
    expect(res.status()).toBe(204);
    await page.waitForTimeout(1500);
    expect(query(`SELECT 1 FROM sessions WHERE visitor_id = '${v}'`)).toEqual([]);
  });

  test('wrong opt-out token is a plain 404', async ({ page }) => {
    const res = await page.goto('/optout/not-the-token');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toContainText("doesn't exist");
  });

  test('page works with the tracking endpoint blocked', async ({ page }) => {
    await asRealVisitor(page);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/api/track', (r) => r.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Switch color theme' }).click();
    await page.waitForTimeout(3500);
    await expect(page.locator('h1')).toHaveText('Supratik Mukherjee');
    expect(errors).toEqual([]);
  });
});

test.describe('ingest endpoint hardening', () => {
  test.skip(({ isMobile }) => isMobile, 'runs on desktop project');

  const body = () => JSON.stringify({ t: 'pageview', v: crypto.randomUUID(), s: crypto.randomUUID(), p: '/' });

  test('bot user agents are accepted (204) but never stored', async ({ request }) => {
    const b = JSON.parse(body());
    for (const ua of ['LinkedInBot/1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'curl/8.5.0']) {
      expect((await request.post('/api/track', { headers: { 'user-agent': ua }, data: JSON.stringify(b) })).status()).toBe(204);
    }
    await new Promise((r) => setTimeout(r, 1500));
    expect(query(`SELECT 1 FROM sessions WHERE visitor_id = '${b.v}'`)).toEqual([]);
  });

  test('invalid payloads get 400, oversized 413, wrong method 405, foreign origin ignored', async ({ request }) => {
    const h = { 'user-agent': REAL_UA };
    expect((await request.post('/api/track', { headers: h, data: '{"t":"nope"}' })).status()).toBe(400);
    expect((await request.post('/api/track', { headers: h, data: 'x'.repeat(5000) })).status()).toBe(413);
    expect((await request.get('/api/track')).status()).toBe(405);
    const b = JSON.parse(body());
    expect((await request.post('/api/track', { headers: { ...h, origin: 'https://evil.example' }, data: JSON.stringify(b) })).status()).toBe(204);
    await new Promise((r) => setTimeout(r, 1500));
    expect(query(`SELECT 1 FROM sessions WHERE visitor_id = '${b.v}'`)).toEqual([]);
  });

  test('DNT / GPC headers are honoured server-side', async ({ request }) => {
    const b = JSON.parse(body());
    await request.post('/api/track', { headers: { 'user-agent': REAL_UA, dnt: '1' }, data: JSON.stringify(b) });
    await request.post('/api/track', { headers: { 'user-agent': REAL_UA, 'sec-gpc': '1' }, data: JSON.stringify(b) });
    await new Promise((r) => setTimeout(r, 1500));
    expect(query(`SELECT 1 FROM sessions WHERE visitor_id = '${b.v}'`)).toEqual([]);
  });
});
