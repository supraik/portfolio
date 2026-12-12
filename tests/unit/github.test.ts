import { describe, expect, it } from 'vitest';
import { selectShowcase, validateConfig, findRepo, monthLabel, type GitHubData, type Repo } from '../../src/lib/github';
import cached from '../../src/data/github.json';
import { github, featuredProjects } from '../../src/content/site';

const repo = (name: string, extra: Partial<Repo> = {}): Repo => ({
  name, description: `${name} desc`, language: 'Go', stars: 0, pushedAt: '2026-11-01T00:00:00Z',
  url: `https://github.com/u/${name}`, fork: false, archived: false, ...extra,
});
const data: GitHubData = {
  fetchedAt: '2026-12-01T00:00:00Z', username: 'u',
  repos: [repo('a'), repo('b', { fork: true }), repo('c', { archived: true }), repo('d'), repo('feat')],
};
const cfg = { showcase: ['d', 'a', 'b', 'c', 'missing', 'feat', 'a'], hidden: [] as string[], excludeForks: true, excludeArchived: true };

describe('selectShowcase', () => {
  it('keeps showcase order and drops forks, archived, missing, featured and duplicates', () => {
    expect(selectShowcase(data, cfg, ['feat']).map((r) => r.name)).toEqual(['d', 'a']);
  });
  it('respects hidden', () => {
    expect(selectShowcase(data, { ...cfg, hidden: ['d'] }, []).map((r) => r.name)).toEqual(['a', 'feat']);
  });
  it('can include forks/archived when configured', () => {
    const all = selectShowcase(data, { ...cfg, excludeForks: false, excludeArchived: false }, []);
    expect(all.map((r) => r.name)).toEqual(['d', 'a', 'b', 'c', 'feat']);
  });
  it('returns nothing when there is no data (fetch failed, no cache)', () => {
    expect(selectShowcase({ fetchedAt: null, username: 'u', repos: [] }, cfg, [])).toEqual([]);
  });
});

describe('validateConfig', () => {
  const msgs = validateConfig(data, cfg, ['feat', 'ghost']).map((i) => i.message);
  it('warns about duplicates, missing repos, featured overlap', () => {
    expect(msgs.some((m) => m.includes('"a" is listed 2 times'))).toBe(true);
    expect(msgs.some((m) => m.includes('"missing" not found'))).toBe(true);
    expect(msgs.some((m) => m.includes('"feat" is both a featured project'))).toBe(true);
    expect(msgs.some((m) => m.includes('featured repo "ghost" not found'))).toBe(true);
  });
  it('does not report "not found" when there is no data at all', () => {
    const empty = validateConfig({ fetchedAt: null, username: 'u', repos: [] }, cfg, ['ghost']);
    expect(empty.some((i) => i.message.includes('not found'))).toBe(false);
  });
});

describe('helpers', () => {
  it('findRepo', () => {
    expect(findRepo(data, 'a')?.name).toBe('a');
    expect(findRepo(data, undefined)).toBeUndefined();
  });
  it('monthLabel', () => {
    expect(monthLabel('2026-11-29T10:00:00Z')).toBe('Nov 2026');
    expect(monthLabel('garbage')).toBe('');
  });
});

describe('real site config against cached GitHub data', () => {
  const featured = featuredProjects.flatMap((p) => (p.repo ? [p.repo] : []));
  it('has no configuration warnings', () => {
    expect(validateConfig(cached as GitHubData, github, featured)).toEqual([]);
  });
  it('shows every configured showcase repo', () => {
    expect(selectShowcase(cached as GitHubData, github, featured).map((r) => r.name)).toEqual(github.showcase);
  });
  it('cached data contains no private repos or forks in the showcase', () => {
    for (const r of selectShowcase(cached as GitHubData, github, featured)) expect(r.fork).toBe(false);
  });
});
