import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { asRealVisitor, query, REAL_UA, visitorId, waitForRows } from './helpers';

const DUMMY = 'XXXX.DUMMY.TOKEN.XXXX';

/** Replace Cloudflare's Turnstile script with a local stub (no network, deterministic). */
async function stubTurnstile(page: Page, { fail = false } = {}) {
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.turnstile = {
        render(el, o) { el.textContent = 'verification stub'; ${fail ? "o['error-callback']();" : `setTimeout(() => o.callback('${DUMMY}'), 50);`} return 'w1'; },
        reset() {},
      };
      const cb = new URL(document.currentScript.src).searchParams.get('onload');
      if (cb && window[cb]) window[cb]();`,
    }),
  );
}

const unique = () => `E2E ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

test.describe('contact form', () => {
  test.use({ userAgent: REAL_UA });

  test('client-side validation marks invalid fields and sends nothing', async ({ page }) => {
    await stubTurnstile(page);
    let posted = false;
    page.on('request', (r) => { if (r.url().endsWith('/api/contact')) posted = true; });
    await page.goto('/#contact');
    const form = page.locator('#contact-form');
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(form.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
    await expect(form.locator('#cf-name-err')).toHaveText('Please enter your name.');
    await expect(form.getByLabel('Name')).toBeFocused();

    await form.getByLabel('Name').fill('Someone');
    await form.getByLabel('Email').fill('nope');
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(form.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(posted).toBe(false);

    const results = await new AxeBuilder({ page }).include('#contact').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
  });

  test('a real submission is stored, alerts the owner and credits the visit session', async ({ page }) => {
    await asRealVisitor(page);
    await stubTurnstile(page);
    await page.goto('/#contact');
    const v = await visitorId(page);
    const name = unique();
    const form = page.locator('#contact-form');
    await form.getByLabel('Name').fill(name);
    await form.getByLabel('Email').fill('recruiter@example.com');
    await form.getByLabel('Message').fill('Hi! We have a backend role you might like.\nCan we talk?');
    await expect(form.locator('#cf-count')).toHaveText(/^5\d \/ 5000$/);
    await page.waitForTimeout(3200); // humans take a few seconds; faster is treated as a bot
    await form.getByRole('button', { name: 'Send message' }).click();
    await expect(form.locator('#cf-status')).toHaveText(/Thanks! Your message was sent/);
    await expect(form.getByLabel('Name')).toHaveValue('');

    const [msg] = await waitForRows<{ email: string; message: string; session_id: string | null }>(
      `SELECT email, message, session_id FROM messages WHERE name = '${name}'`,
    );
    expect(msg.email).toBe('recruiter@example.com');
    expect(msg.message).toBe('Hi! We have a backend role you might like.\nCan we talk?');
    expect(msg.session_id).not.toBeNull();
    const [s] = query<{ visitor_id: string; contact_submit: number; high_intent: number }>(
      `SELECT visitor_id, contact_submit, high_intent FROM sessions WHERE id = '${msg.session_id}'`,
    );
    expect(s).toEqual({ visitor_id: v, contact_submit: 1, high_intent: 1 });
    expect(query(`SELECT ok FROM alerts_log WHERE kind = 'contact' AND session_id = '${msg.session_id}'`)).toEqual([{ ok: 1 }]);
  });

  test('turnstile load failure shows a helpful message', async ({ page }) => {
    await stubTurnstile(page, { fail: true });
    await page.goto('/#contact');
    await page.locator('#contact-form').getByLabel('Name').focus();
    await expect(page.locator('#cf-status')).toHaveText(/email me instead/);
  });
});

test.describe('contact API', () => {
  test.skip(({ isMobile }) => isMobile, 'API checks run on desktop project');
  const body = (o: Record<string, unknown> = {}) => ({
    name: unique(), email: 'a@example.com', message: 'Hello there, this is a test.', token: DUMMY, elapsed: 9000, ...o,
  });

  test('honeypot and too-fast submissions get a fake success and are not stored', async ({ request, baseURL }) => {
    for (const extra of [{ website: 'http://spam.example' }, { elapsed: 200 }]) {
      const b = body(extra);
      const res = await request.post('/api/contact', { data: b, headers: { origin: baseURL!, 'user-agent': REAL_UA } });
      expect(res.status()).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(query(`SELECT 1 FROM messages WHERE name = '${b.name}'`)).toEqual([]);
    }
  });

  test('rejects bad input, missing verification, cross-site posts and bots', async ({ request, baseURL }) => {
    const post = (data: unknown, headers: Record<string, string> = {}) =>
      request.post('/api/contact', { data, headers: { origin: baseURL!, 'user-agent': REAL_UA, ...headers } });

    const bad = await post(body({ email: 'x@y' }));
    expect(bad.status()).toBe(400);
    expect(await bad.json()).toMatchObject({ ok: false, field: 'email' });

    const noToken = await post(body({ token: '' }));
    expect(noToken.status()).toBe(403);

    const forged = await post(body({ token: 'forged-token' }));
    expect(forged.status()).toBe(503); // test env has no secret → fails closed

    const cross = await post(body(), { origin: 'https://evil.example' });
    expect(cross.status()).toBe(403);

    const bot = await post(body(), { 'user-agent': 'python-requests/2.31' });
    expect(bot.status()).toBe(403);

    const notJson = await request.post('/api/contact', { form: { name: 'x' }, headers: { origin: baseURL!, 'user-agent': REAL_UA } });
    expect([403, 415]).toContain(notJson.status());

    expect((await request.get('/api/contact')).status()).toBe(405);
  });
});
