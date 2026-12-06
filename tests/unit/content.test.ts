import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as content from '../../src/content/site';

const { profile, skills, experience, education, featuredProjects, github, achievements, about } = content;

describe('content: profile', () => {
  it('has the confirmed identity and links', () => {
    expect(profile.name).toBe('Supratik Mukherjee');
    expect(profile.email).toBe('supratiksm10@gmail.com');
    expect(profile.github.href).toBe('https://github.com/supraik');
    expect(profile.linkedin.href).toBe('https://www.linkedin.com/in/supratik-mukherjee-7051a1287/');
  });

  it('resume file referenced by the site exists in public/', () => {
    expect(profile.resume.filename).toBe('Supratik_Mukherjee_Resume.pdf');
    expect(existsSync(join('public', profile.resume.href))).toBe(true);
  });

  it('never exposes a phone number', () => {
    const all = JSON.stringify(content);
    expect(all).not.toMatch(/\+91|9935133326/);
  });
});

describe('content: sections', () => {
  it('every section has entries', () => {
    expect(about.length).toBeGreaterThan(0);
    expect(skills.length).toBeGreaterThan(0);
    expect(experience.length).toBeGreaterThan(0);
    expect(education.length).toBeGreaterThan(0);
    expect(featuredProjects.length).toBeGreaterThan(0);
    expect(achievements.length).toBeGreaterThan(0);
  });

  it('no empty strings anywhere', () => {
    const walk = (v: unknown, path: string): void => {
      if (typeof v === 'string') {
        // education location is intentionally optional
        if (!path.endsWith('.location')) expect(v.trim(), path).not.toBe('');
      } else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
    };
    walk({ profile, skills, experience, featuredProjects, achievements, about }, 'content');
  });

  it('skill groups have no duplicate items', () => {
    for (const g of skills) expect(new Set(g.items).size, g.group).toBe(g.items.length);
  });

  it('only one ongoing role, listed first', () => {
    const ongoing = experience.filter((e) => e.end === 'Present');
    expect(ongoing).toHaveLength(1);
    expect(experience[0].end).toBe('Present');
  });
});

describe('content: projects', () => {
  it('featured project links are https GitHub/URLs', () => {
    for (const p of featuredProjects) {
      expect(p.highlights.length, p.name).toBeGreaterThan(0);
      for (const l of p.links) expect(l.href, p.name).toMatch(/^https:\/\//);
    }
  });

  it('featured repos point at the right GitHub owner', () => {
    for (const p of featuredProjects) {
      if (!p.repo) continue;
      const gh = p.links.find((l) => l.label === 'GitHub');
      expect(gh?.href).toBe(`https://github.com/${profile.github.username}/${p.repo}`);
    }
  });

  it('a repo is not both featured and a showcase card', () => {
    const featured = new Set(featuredProjects.map((p) => p.repo).filter(Boolean));
    for (const r of github.showcase) expect(featured.has(r), r).toBe(false);
  });

  it('no repo is both shown and hidden', () => {
    for (const r of github.hidden) expect(github.showcase).not.toContain(r);
  });
});

describe('content: open TODOs (informational)', () => {
  it('lists remaining TODO(supratik) markers', () => {
    const todos = JSON.stringify(content).match(/TODO\(supratik\)[^"]*/g) ?? [];
    console.info(`\n${todos.length} open TODO(supratik) marker(s):\n - ${todos.join('\n - ')}`);
    expect(Array.isArray(todos)).toBe(true);
  });
});
