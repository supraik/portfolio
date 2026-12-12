import { test, expect } from '@playwright/test';

test.describe('SEO + static essentials', () => {
  test.skip(({ isMobile }) => isMobile, 'runs on desktop project');

  test('home page has canonical, Open Graph, Twitter and Person JSON-LD', async ({ page }) => {
    await page.goto('/');
    const head = page.locator('head');
    await expect(head.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/$/);
    await expect(head.locator('meta[name="description"]')).toHaveAttribute('content', /Supratik Mukherjee/);
    await expect(head.locator('meta[property="og:title"]')).toHaveAttribute('content', /Supratik Mukherjee/);
    await expect(head.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og\.png$/);
    await expect(head.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
    await expect(head.locator('link[rel="icon"][type="image/svg+xml"]')).toHaveCount(1);

    const ld = JSON.parse((await head.locator('script[type="application/ld+json"]').textContent()) ?? '{}');
    expect(ld).toMatchObject({ '@type': 'Person', name: 'Supratik Mukherjee' });
    expect(ld.sameAs).toEqual(expect.arrayContaining([expect.stringContaining('github.com/'), expect.stringContaining('linkedin.com/')]));
    expect(JSON.stringify(ld)).not.toContain('TODO');
  });

  test('private and error pages are noindex and have no canonical', async ({ page }) => {
    for (const path of ['/dashboard', '/does-not-exist']) {
      await page.goto(path);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    }
  });

  test('robots.txt blocks private routes and points at the sitemap', async ({ request }) => {
    const res = await request.get('/robots.txt');
    expect(res.ok()).toBe(true);
    const txt = await res.text();
    for (const line of ['Disallow: /dashboard', 'Disallow: /api/', 'Disallow: /optout/']) expect(txt).toContain(line);
    expect(txt).toMatch(/^Sitemap: https?:\/\/.+\/sitemap-index\.xml$/m);
  });

  test('sitemap lists public pages only', async ({ request }) => {
    const index = await (await request.get('/sitemap-index.xml')).text();
    const loc = /<loc>([^<]+)<\/loc>/.exec(index)![1];
    const sm = await (await request.get(new URL(loc).pathname)).text();
    expect(sm).toContain('/privacy/');
    expect(sm).not.toMatch(/dashboard|optout|\/api\//);
  });

  test('icons and social image are served', async ({ request }) => {
    for (const [path, type] of [['/favicon.svg', 'image/svg+xml'], ['/favicon.ico', 'image/'], ['/apple-touch-icon.png', 'image/png'], ['/og.png', 'image/png']]) {
      const res = await request.get(path);
      expect(res.status(), path).toBe(200);
      expect(res.headers()['content-type'], path).toContain(type);
    }
  });

  test('static responses carry security headers', async ({ request }) => {
    const h = (await request.get('/')).headers();
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['x-frame-options']).toBe('DENY');
    expect(h['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});
