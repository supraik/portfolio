// Fetch public repos for the configured GitHub user into src/data/github.json.
// - Runs before every build (npm run build).
// - Never fails the build: on any error it keeps the last saved file.
// - Set SKIP_GITHUB_FETCH=1 to use the cached file only (offline / tests).
// - Set GITHUB_TOKEN to raise the API rate limit (a token with no scopes is enough).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const OUT = 'src/data/github.json';
const siteTs = await readFile('src/content/site.ts', 'utf8');
const username = siteTs.match(/github:\s*\{\s*username:\s*'([^']+)'/)?.[1];
if (!username) {
  console.warn('[github] could not read profile.github.username from site.ts — skipping fetch');
  process.exit(0);
}

async function readCache() {
  try { return JSON.parse(await readFile(OUT, 'utf8')); } catch { return null; }
}

async function writeOut(data) {
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data, null, 2) + '\n');
}

if (process.env.SKIP_GITHUB_FETCH === '1') {
  if (!(await readCache())) await writeOut({ fetchedAt: null, username, repos: [] });
  console.log('[github] SKIP_GITHUB_FETCH=1 — using cached data');
  process.exit(0);
}

const headers = { 'User-Agent': 'portfolio-build', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

try {
  const repos = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.github.com/users/${username}/repos?per_page=100&type=owner&sort=pushed&page=${page}`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GitHub API ${res.status} ${res.statusText}`);
    const batch = await res.json();
    repos.push(...batch);
    if (batch.length < 100) break;
  }
  const data = {
    fetchedAt: new Date().toISOString(),
    username,
    repos: repos
      .filter((r) => !r.private)
      .map((r) => ({
        name: r.name,
        description: r.description,
        language: r.language,
        stars: r.stargazers_count,
        pushedAt: r.pushed_at,
        url: r.html_url,
        fork: r.fork,
        archived: r.archived,
      })),
  };
  await writeOut(data);
  console.log(`[github] saved ${data.repos.length} public repos for ${username}`);
} catch (err) {
  const cache = await readCache();
  if (!cache) await writeOut({ fetchedAt: null, username, repos: [] });
  console.warn(`[github] fetch failed (${err.message}) — using ${cache ? `cached data from ${cache.fetchedAt}` : 'empty data'}`);
}
