/**
 * Clean a referrer to "domain/path" (no query string, no fragment) and label
 * well-known sources. Self-referrals return null.
 */
export type Referrer = { domain: string; display: string; source: string };

const SOURCES: [RegExp, string][] = [
  [/(^|\.)linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/(^|\.)google\.[a-z.]+$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)(twitter|x)\.com$|^t\.co$/, 'X / Twitter'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
  [/(^|\.)(facebook|fb)\.com$/, 'Facebook'],
  [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)whatsapp\.com$|^wa\.me$/, 'WhatsApp'],
  [/^t\.me$|(^|\.)telegram\.org$/, 'Telegram'],
];

export function cleanReferrer(raw: string | undefined, selfHost: string): Referrer | null {
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const domain = u.hostname.toLowerCase().replace(/^www\./, '');
  if (domain === selfHost.toLowerCase().replace(/^www\./, '')) return null;
  const path = u.pathname === '/' ? '' : u.pathname.slice(0, 80);
  const source = SOURCES.find(([re]) => re.test(domain))?.[1] ?? domain;
  return { domain, display: `${domain}${path}`, source };
}
