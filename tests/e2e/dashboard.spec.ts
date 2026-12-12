import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { asRealVisitor, query, REAL_UA, visitorId, waitForRows } from './helpers';
import { E2E_DASHBOARD_PASSWORD } from '../../playwright.config';

async function login(page: Page, password = E2E_DASHBOARD_PASSWORD) {
  await page.goto('/dashboard');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('dashboard access control', () => {
  test('shows only a login form when signed out; data endpoints are 401', async ({ page, request }) => {
    const res = await page.goto('/dashboard');
    expect(res?.status()).toBe(200);
    expect(res?.headers()['x-robots-tag']).toContain('noindex');
    expect(res?.headers()['cache-control']).toContain('no-store');
    await expect(page.getByLabel('Password')).toBeVisible();
    await expect(page.locator('text=Recent visits')).toHaveCount(0);
    expect((await request.get('/api/stats/recent')).status()).toBe(401);
    expect((await request.get('/api/health')).status()).toBe(401);
    expect((await request.post('/api/health', { headers: { origin: 'http://localhost:4321' } })).status()).toBe(401);
  });

  test('wrong password is rejected', async ({ page }) => {
    await login(page, 'not-the-password');
    await expect(page.getByRole('alert')).toHaveText('Wrong password.');
    await expect(page.locator('text=Recent visits')).toHaveCount(0);
  });

  test('cross-site login POST is refused even with the right password', async ({ request }) => {
    const res = await request.post('/api/auth/login', {
      headers: { origin: 'https://evil.example' },
      form: { password: E2E_DASHBOARD_PASSWORD },
      maxRedirects: 0,
    });
    // Refused either by Astro's built-in CSRF origin check (403) or by our own check (303 → ?error=origin).
    expect([403, 303]).toContain(res.status());
    if (res.status() === 303) expect(res.headers()['location']).toBe('/dashboard?error=origin');
    expect(res.headers()['set-cookie']).toBeUndefined();
  });

  test('session cookie is HttpOnly + SameSite=Strict; forged cookies do not work', async ({ page, context }) => {
    await login(page);
    await expect(page.getByRole('heading', { name: 'Visitors', level: 1 })).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === 'dash')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
    await context.clearCookies();
    await context.addCookies([{ name: 'dash', value: `${Date.now() + 1e9}.deadbeef`, url: 'http://localhost:4321' }]);
    await page.goto('/dashboard');
    await expect(page.getByLabel('Password')).toBeVisible();
  });

  test('page source contains no secrets', async ({ page }) => {
    await login(page);
    const html = await page.content();
    for (const secret of ['e2e-session-secret', 'e2e-salt', 'e2e-optout-token', '3ad6ba4e23eb2d6f']) expect(html).not.toContain(secret);
  });
});

test.describe('dashboard content', () => {
  test.skip(({ isMobile }) => isMobile, 'data checks run on desktop; layout is checked in a11y test');

  test('a real visit shows up in recent visits, tiles and charts', async ({ browser, page }) => {
    // A visitor from LinkedIn downloads the resume.
    const ctx = await browser.newContext({ userAgent: REAL_UA });
    const visitor = await ctx.newPage();
    await asRealVisitor(visitor);
    await visitor.goto('/?utm_source=linkedin');
    const v = await visitorId(visitor);
    await visitor.evaluate(() => document.addEventListener('click', (e) => e.preventDefault()));
    await visitor.locator('.hero__cta a[data-track="resume_download"]').click();
    await waitForRows(`SELECT 1 FROM sessions WHERE visitor_id = '${v}' AND resume_download = 1`);
    await ctx.close();

    await login(page);
    await expect(page.locator('#recent-rows tr').first()).toContainText('utm:linkedin');
    await expect(page.locator('#recent-rows tr').first()).toContainText('high intent');
    await expect(page.locator('.tile').first()).toContainText(/Visitors\s*[1-9]/);
    await expect(page.locator('.chart__mark').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: /High-intent visits/ })).toBeVisible();
    await expect(page.locator('.hi li').first()).toContainText('downloaded resume');
    await expect(page.locator('section[aria-labelledby^="rl-clicks"]')).toContainText('resume_download');
  });

  test('range filter switches and is reflected in the UI', async ({ page }) => {
    await login(page);
    await page.getByRole('link', { name: '7d' }).click();
    await expect(page).toHaveURL(/range=7/);
    await expect(page.getByRole('link', { name: '7d' })).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('.chart__bar')).toHaveCount(7);
    await page.goto('/dashboard?range=999');
    await expect(page.locator('.chart__bar')).toHaveCount(30);
  });

  test('live refresh endpoint returns rows for a signed-in owner', async ({ page }) => {
    await login(page);
    const res = await page.request.get('/api/stats/recent');
    expect(res.status()).toBe(200);
    expect(await res.text()).toContain('<tr>');
  });

  test('health: JSON check and test alert button', async ({ page }) => {
    await login(page);
    const health = await (await page.request.get('/api/health')).json();
    expect(health).toMatchObject({ db: true, testMode: true, config: { alertMode: 'realtime' } });
    await page.getByRole('button', { name: 'Send a test alert' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Test alert sent' })).toBeVisible();
    expect(query("SELECT channel, ok FROM alerts_log WHERE kind = 'test' ORDER BY id DESC LIMIT 1")).toEqual([{ channel: 'test', ok: 1 }]);
  });

  test('sign out ends the session', async ({ page }) => {
    await login(page);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByLabel('Password')).toBeVisible();
    expect((await page.request.get('/api/stats/recent')).status()).toBe(401);
  });
});

test.describe('dashboard accessibility', () => {
  for (const scheme of ['dark', 'light'] as const) {
    test(`no axe violations when signed in (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await login(page);
      await expect(page.getByRole('heading', { name: 'Visitors', level: 1 })).toBeVisible();
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  test('login page has no axe violations', async ({ page }) => {
    await page.goto('/dashboard');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });
});
