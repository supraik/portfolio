/**
 * Structured data (schema.org JSON-LD) built only from src/content/site.ts.
 * Unconfirmed values (anything still containing "TODO") are left out.
 */
import { education, experience, profile, site } from '../content/site';

const known = (v: string | undefined) => (v && !v.includes('TODO') ? v : undefined);

export function personJsonLd(siteUrl: string) {
  const current = experience.find((e) => e.end === 'Present');
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: profile.name,
    url: siteUrl,
    jobTitle: current ? known(current.role) : undefined,
    worksFor: current ? { '@type': 'Organization', name: current.org } : undefined,
    description: site.description,
    email: `mailto:${profile.email}`,
    sameAs: [profile.github.href, profile.linkedin.href],
    alumniOf: education.slice(0, 1).map((e) => ({ '@type': 'CollegeOrUniversity', name: e.school })),
  };
}

/** Serialise JSON-LD safely for embedding in a <script> tag. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
