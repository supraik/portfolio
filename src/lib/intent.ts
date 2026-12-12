/**
 * Recruiter / high-intent signals. All rules live here so they are easy to
 * tune and are covered by tests (tests/unit/intent.test.ts).
 *
 * A session is HIGH INTENT when any rule fires. The score is the sum of the
 * weights and is only used for sorting on the dashboard.
 */
export type IntentInput = {
  resume_download: number;
  contact_submit: number;
  referrer_source: string | null; // e.g. "LinkedIn"
  utm_source: string | null;
  project_views: number;
  visible_ms: number;
  returning_recent: number; // came back within 7 days
};

export type IntentRule = { id: string; label: string; weight: number; test: (s: IntentInput, cfg: IntentConfig) => boolean };
export type IntentConfig = { minSeconds: number; minProjectViews: number };

export const DEFAULT_INTENT_CONFIG: IntentConfig = { minSeconds: 90, minProjectViews: 3 };

export const INTENT_RULES: IntentRule[] = [
  { id: 'resume', label: 'downloaded resume', weight: 5, test: (s) => s.resume_download > 0 },
  { id: 'contact', label: 'sent a message', weight: 5, test: (s) => s.contact_submit > 0 },
  {
    id: 'linkedin',
    label: 'came from LinkedIn',
    weight: 3,
    test: (s) => s.referrer_source === 'LinkedIn' || /^linkedin$/i.test(s.utm_source ?? ''),
  },
  { id: 'projects', label: 'explored projects', weight: 3, test: (s, c) => s.project_views >= c.minProjectViews },
  { id: 'time', label: 'spent a while', weight: 2, test: (s, c) => s.visible_ms >= c.minSeconds * 1000 },
  { id: 'returning', label: 'returned within 7 days', weight: 2, test: (s) => s.returning_recent > 0 },
];

/** Rules that trigger an immediate follow-up alert (each once per session). */
export const ALERTABLE_RULES = new Set(['resume', 'contact']);

export function scoreIntent(s: IntentInput, cfg: IntentConfig = DEFAULT_INTENT_CONFIG) {
  const fired = INTENT_RULES.filter((r) => r.test(s, cfg));
  return {
    score: fired.reduce((n, r) => n + r.weight, 0),
    high: fired.length > 0,
    reasons: fired.map((r) => r.id),
    labels: fired.map((r) => r.label),
  };
}
