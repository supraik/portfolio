import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';

/** A normal desktop Chrome UA (Playwright's headless UA is — correctly — treated as a bot). */
export const REAL_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Make the automated browser look like a real visitor to the tracker (test-only). */
export async function asRealVisitor(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => false });
  });
}

const D1_DIR = '.wrangler/e2e-state/v3/d1/miniflare-D1DatabaseObject';

/** Run a read-only SQL query directly against the local D1 SQLite file used by `wrangler dev`. */
export function query<T = Record<string, unknown>>(sql: string): T[] {
  const file = readdirSync(D1_DIR).find((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
  if (!file) throw new Error('local D1 database not found');
  // The Worker writes concurrently: retry briefly if SQLite reports the file busy/locked.
  for (let attempt = 0; ; attempt++) {
    const db = new DatabaseSync(join(D1_DIR, file), { readOnly: true, timeout: 2000 });
    try {
      return db.prepare(sql).all() as T[];
    } catch (err) {
      if (attempt >= 10 || !/busy|locked/i.test(String(err))) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    } finally {
      db.close();
    }
  }
}

/** Poll a query until it returns rows (beacons are processed asynchronously). */
export async function waitForRows<T = Record<string, unknown>>(sql: string, min = 1, timeoutMs = 15_000): Promise<T[]> {
  const start = Date.now();
  for (;;) {
    const rows = query<T>(sql);
    if (rows.length >= min || Date.now() - start > timeoutMs) return rows;
    await new Promise((r) => setTimeout(r, 750));
  }
}

export async function visitorId(page: Page): Promise<string> {
  await page.waitForFunction(() => !!localStorage.getItem('vid'), null, { timeout: 5000 }).catch(() => {});
  const id = await page.evaluate(() => localStorage.getItem('vid'));
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) throw new Error(`no visitor id: ${id}`);
  return id;
}
