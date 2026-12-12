/**
 * Pure helpers for GitHub repo data (fetched at build time by
 * scripts/fetch-github.mjs into src/data/github.json).
 */
export type Repo = {
  name: string;
  description: string | null;
  language: string | null;
  stars: number;
  pushedAt: string;
  url: string;
  fork: boolean;
  archived: boolean;
};

export type GitHubData = { fetchedAt: string | null; username: string; repos: Repo[] };

export type GitHubConfig = {
  showcase: string[];
  hidden: string[];
  excludeForks: boolean;
  excludeArchived: boolean;
};

export type Issue = { level: 'warn'; message: string };

/** Repos to show as cards, in showcase order, applying hidden/fork/archived rules. */
export function selectShowcase(data: GitHubData, cfg: GitHubConfig, featuredRepos: string[]): Repo[] {
  const byName = new Map(data.repos.map((r) => [r.name, r]));
  const hidden = new Set(cfg.hidden);
  const featured = new Set(featuredRepos);
  const out: Repo[] = [];
  const seen = new Set<string>();
  for (const name of cfg.showcase) {
    if (seen.has(name) || hidden.has(name) || featured.has(name)) continue;
    const r = byName.get(name);
    if (!r) continue;
    if (cfg.excludeForks && r.fork) continue;
    if (cfg.excludeArchived && r.archived) continue;
    seen.add(name);
    out.push(r);
  }
  return out;
}

/** Problems worth warning about at build time (never fatal). */
export function validateConfig(data: GitHubData, cfg: GitHubConfig, featuredRepos: string[]): Issue[] {
  const issues: Issue[] = [];
  const names = new Set(data.repos.map((r) => r.name));
  const haveData = data.repos.length > 0;
  const featured = new Set(featuredRepos);
  const counts = new Map<string, number>();
  for (const n of cfg.showcase) counts.set(n, (counts.get(n) ?? 0) + 1);
  for (const [n, c] of counts) if (c > 1) issues.push({ level: 'warn', message: `repo "${n}" is listed ${c} times in github.showcase` });
  for (const n of cfg.showcase) {
    if (featured.has(n)) issues.push({ level: 'warn', message: `repo "${n}" is both a featured project and in github.showcase — it is shown once, as featured` });
    if (cfg.hidden.includes(n)) issues.push({ level: 'warn', message: `repo "${n}" is in both github.showcase and github.hidden — it is hidden` });
    if (haveData && !names.has(n)) issues.push({ level: 'warn', message: `repo "${n}" not found on GitHub (check spelling/case and that it is public)` });
  }
  if (haveData) for (const n of featuredRepos) if (!names.has(n)) issues.push({ level: 'warn', message: `featured repo "${n}" not found on GitHub` });
  return issues;
}

export function findRepo(data: GitHubData, name: string | undefined): Repo | undefined {
  return name ? data.repos.find((r) => r.name === name) : undefined;
}

/** "Nov 2026" style month label. */
export function monthLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
