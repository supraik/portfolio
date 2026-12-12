import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const SECTIONS = ['about', 'skills', 'projects', 'experience', 'achievements', 'contact'];

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test.describe('home page', () => {
  test('renders name, one h1, and all sections in order', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText('Supratik Mukherjee');
    const ids = await page.locator('main section[id]').evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(SECTIONS);
  });

  test('has landmarks and labelled sections', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('header.topbar')).toHaveCount(1);
    await expect(page.locator('main#main')).toHaveCount(1);
    await expect(page.locator('footer')).toHaveCount(1);
    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    for (const id of SECTIONS) {
      await expect(page.locator(`#${id}`)).toHaveAttribute('aria-labelledby', `${id}-title`);
    }
  });

  test('no accessibility violations (dark theme)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    expect(await axe(page)).toEqual([]);
  });

  test('no accessibility violations (light theme)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(await axe(page)).toEqual([]);
  });

  test('theme follows system preference on first visit', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  });

  test('theme toggle switches and persists across reloads', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.getByRole('button', { name: 'Switch color theme' }).click();
    await expect(html).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', 'light');
  });

  test('skip link is the first tab stop and moves focus to main', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard test runs on desktop');
    await page.goto('/');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
  });

  test('every interactive element is keyboard reachable with visible focus', async ({ page, isMobile }) => {
    test.skip(isMobile, 'keyboard test runs on desktop');
    // The Turnstile widget is a third-party iframe with its own focus styling; keep it (and the network) out of this test.
    await page.route('https://challenges.cloudflare.com/**', (r) => r.abort());
    await page.goto('/');
    const total = await page.locator('a[href], button').count();
    const seen = new Set<string>();
    for (let i = 0; i < total + 5; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || el.closest('#cf-turnstile')) return null;
        const s = getComputedStyle(el);
        return { key: el.outerHTML.slice(0, 120), outlined: s.outlineStyle !== 'none' && s.outlineWidth !== '0px' };
      });
      if (!info) continue;
      expect(info.outlined, `no focus outline on ${info.key}`).toBe(true);
      seen.add(info.key);
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  test('no horizontal overflow', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('no horizontal overflow at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('all nav links fit on a 360px screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/');
    const nav = await page.locator('.topbar__nav').boundingBox();
    const last = await page.locator('.topbar__nav li:last-child a').boundingBox();
    expect(last!.x + last!.width).toBeLessThanOrEqual(nav!.x + nav!.width + 0.5);
  });

  test('tap targets in header and CTAs are at least 44px tall', async ({ page }) => {
    await page.goto('/');
    const small = await page.locator('.topbar a, .topbar button, .hero__cta a, .contact__links a').evaluateAll((els) =>
      els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent?.trim()),
    );
    expect(small).toEqual([]);
  });

  test('resume download link serves the PDF', async ({ page, request }) => {
    await page.goto('/');
    const link = page.locator('.hero__cta a[download]');
    await expect(link).toHaveAttribute('download', 'Supratik_Mukherjee_Resume.pdf');
    const res = await request.get((await link.getAttribute('href'))!);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/pdf');
  });

  test('external profile links are correct', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.hero__cta a[data-track="github"]')).toHaveAttribute('href', 'https://github.com/supraik');
    await expect(page.locator('.hero__cta a[data-track="linkedin"]')).toHaveAttribute(
      'href',
      'https://www.linkedin.com/in/supratik-mukherjee-7051a1287/',
    );
  });

  test('no console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto('/');
    expect(errors).toEqual([]);
  });

  test('ships almost no JavaScript', async ({ page }) => {
    const scripts: number[] = [];
    page.on('response', async (r) => {
      if (r.request().resourceType() === 'script') scripts.push((await r.body()).length);
    });
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const inline = await page.locator('script:not([src])').evaluateAll((s) => s.reduce((n, el) => n + el.textContent!.length, 0));
    expect(scripts.reduce((a, b) => a + b, 0) + inline).toBeLessThan(8_000);
  });
});

test.describe('github integration', () => {
  test('renders showcase repo cards with links and metadata', async ({ page }) => {
    await page.goto('/');
    const cards = page.locator('.gh__card');
    await expect(cards).toHaveCount(6);
    await expect(cards.first().locator('a')).toHaveAttribute('href', 'https://github.com/supraik/http-server-cpp');
    await expect(cards.first()).toContainText('C++');
    for (const a of await page.locator('.gh__card a').all()) {
      await expect(a).toHaveAttribute('href', /^https:\/\/github\.com\/supraik\//);
    }
  });

  test('featured projects are not repeated as cards', async ({ page }) => {
    await page.goto('/');
    const names = await page.locator('.gh__name').allTextContents();
    for (const f of ['Mygit', 'RAG-based-Medical-Chatbot', 'SMART-ROCKET']) expect(names.map((n) => n.trim())).not.toContain(f);
  });
});

test.describe('other pages', () => {
  test('privacy page renders without a11y violations', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.locator('h1')).toHaveText('Privacy');
    expect(await axe(page)).toEqual([]);
  });

  test('unknown routes return 404 page', async ({ page }) => {
    const res = await page.goto('/does-not-exist');
    expect(res?.status()).toBe(404);
    await expect(page.locator('h1')).toContainText("doesn't exist");
  });
});
