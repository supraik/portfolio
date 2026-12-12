import { getPlatformProxy } from 'wrangler';
import { readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Split a migration file into individual statements (comments stripped). */
export function statements(sql: string): string[] {
  return sql
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/** A fresh local D1 database (real SQLite via workerd) with all migrations applied. */
export async function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), 'pf-d1-'));
  const proxy = await getPlatformProxy<{ DB: D1Database }>({
    configPath: 'tests/helpers/wrangler.test.jsonc',
    persist: { path: dir },
  });
  const db = proxy.env.DB;
  for (const f of readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort()) {
    for (const s of statements(readFileSync(join('migrations', f), 'utf8'))) await db.prepare(s).run();
  }
  return {
    db,
    env: proxy.env,
    dispose: async () => {
      await proxy.dispose();
      try { rmSync(dir, { recursive: true, force: true }); } catch { /* windows file locks */ }
    },
  };
}
