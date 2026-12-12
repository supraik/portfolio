/**
 * Pure formatting for alerts and the digest (email HTML + plain text, Telegram).
 * Kept free of I/O so it is easy to unit-test.
 */
import type { SessionRow } from './ingest';

/** `replyTo` lets the owner answer a contact message straight from the alert email. */
export type Message = { subject: string; text: string; html: string; replyTo?: string };

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "12 Dec 2026, 3:04 pm IST" */
export function istTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return (
    d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }) + ' IST'
  );
}

const FLAG_BASE = 0x1f1e6;
export function flag(country: string | null): string {
  if (!country || !/^[A-Z]{2}$/.test(country) || country === 'XX' || country === 'T1') return '';
  return String.fromCodePoint(FLAG_BASE + country.charCodeAt(0) - 65, FLAG_BASE + country.charCodeAt(1) - 65);
}

export function place(s: Pick<SessionRow, 'city' | 'region' | 'country'>): string {
  const parts = [s.city, s.region && s.region !== s.city ? s.region : null, s.country].filter(Boolean);
  return parts.length ? `${flag(s.country)} ${parts.join(', ')}`.trim() : 'Unknown location';
}

function rows(pairs: [string, string][]): Message['html'] {
  return `<table cellpadding="4" style="border-collapse:collapse;font:14px/1.4 -apple-system,Segoe UI,Roboto,Arial,sans-serif">${pairs
    .map(([k, v]) => `<tr><td style="color:#6b7280;padding-right:12px;vertical-align:top">${esc(k)}</td><td>${v}</td></tr>`)
    .join('')}</table>`;
}

function wrap(title: string, body: string, footer: string, dashboardUrl?: string) {
  const link = dashboardUrl ? `<p><a href="${esc(dashboardUrl)}" style="color:#0b6e4f">Open dashboard →</a></p>` : '';
  return `<div style="font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#16191f;max-width:560px">
<h2 style="font-size:17px;margin:0 0 12px">${esc(title)}</h2>${body}${link}
<p style="color:#9ca3af;font-size:12px;margin-top:20px">${esc(footer)}</p></div>`;
}

export type VisitAlertInput = {
  session: SessionRow;
  visitorSessions: number;
  intentLabels: string[];
  dashboardUrl?: string;
};

export function visitAlert({ session: s, visitorSessions, intentLabels, dashboardUrl }: VisitAlertInput): Message {
  const who = s.repeat_visitor ? `Returning visitor (visit #${visitorSessions})` : 'New visitor';
  const hot = intentLabels.length > 0;
  const from = s.referrer ? `${s.referrer_source ?? s.referrer_domain} — ${s.referrer}` : s.utm_source ? `utm: ${s.utm_source}` : 'Direct / unknown';
  const subject = `${hot ? '🔥 ' : '👀 '}${hot ? 'High-intent visit' : 'New visit'} from ${place(s)} — ${s.landing_path}`;
  const pairs: [string, string][] = [
    ['When', istTime(s.started_at)],
    ['Page', s.landing_path],
    ['From', from],
    ['Where', place(s)],
    ['Device', `${s.device ?? '?'} · ${s.browser ?? '?'} · ${s.os ?? '?'}`],
    ['Visitor', who],
  ];
  if (hot) pairs.push(['Signals', intentLabels.join(', ')]);
  const text = [subject, '', ...pairs.map(([k, v]) => `${k}: ${v}`), dashboardUrl ? `\nDashboard: ${dashboardUrl}` : ''].join('\n');
  const html = wrap(
    hot ? 'High-intent visit' : 'Someone is looking at your portfolio',
    rows(pairs.map(([k, v]) => [k, k === 'Signals' ? `<strong style="color:#b45309">${esc(v)}</strong>` : esc(v)])),
    'One alert per visit · bots and your own browsers are filtered out.',
    dashboardUrl,
  );
  return { subject, text, html };
}

export function intentAlert(input: VisitAlertInput & { action: string }): Message {
  const s = input.session;
  const subject = `🔥 Someone ${input.action} — ${place(s)}`;
  const pairs: [string, string][] = [
    ['When', istTime(new Date())],
    ['Action', input.action],
    ['Landed on', s.landing_path],
    ['From', s.referrer ? `${s.referrer_source ?? s.referrer_domain} — ${s.referrer}` : 'Direct / unknown'],
    ['Where', place(s)],
    ['Device', `${s.device ?? '?'} · ${s.browser ?? '?'} · ${s.os ?? '?'}`],
    ['Session so far', `${s.pageviews} page(s), ${Math.round(s.visible_ms / 1000)}s visible, ${s.project_views} project click(s)`],
  ];
  const text = [subject, '', ...pairs.map(([k, v]) => `${k}: ${v}`), input.dashboardUrl ? `\nDashboard: ${input.dashboardUrl}` : ''].join('\n');
  const html = wrap('High-intent action', rows(pairs.map(([k, v]) => [k, esc(v)])), 'Sent once per action per visit.', input.dashboardUrl);
  return { subject, text, html };
}

export type ContactAlertInput = {
  name: string;
  email: string;
  message: string;
  country: string | null;
  session: SessionRow | null;
  dashboardUrl?: string;
};

export function contactAlert(c: ContactAlertInput): Message {
  const s = c.session;
  const where = s ? place(s) : c.country ? place({ city: null, region: null, country: c.country }) : 'Unknown location';
  const subject = `✉️ New message from ${c.name.slice(0, 60)}`;
  const pairs: [string, string][] = [
    ['When', istTime(new Date())],
    ['From', `${c.name} <${c.email}>`],
    ['Where', where],
  ];
  if (s) {
    pairs.push(['Arrived via', s.referrer ? `${s.referrer_source ?? s.referrer_domain} — ${s.referrer}` : 'Direct / unknown']);
    pairs.push(['Session so far', `${s.pageviews} page(s), ${Math.round(s.visible_ms / 1000)}s visible, ${s.project_views} project click(s)`]);
  }
  const text = [subject, '', ...pairs.map(([k, v]) => `${k}: ${v}`), '', c.message, '', 'Reply to this email to answer them.', c.dashboardUrl ? `Dashboard: ${c.dashboardUrl}` : '']
    .join('\n')
    .trim();
  const body =
    rows(pairs.map(([k, v]) => [k, esc(v)])) +
    `<blockquote style="margin:12px 0;padding:10px 14px;border-left:3px solid #0b6e4f;background:#f6f7f9;white-space:pre-wrap">${esc(c.message)}</blockquote>`;
  return { subject, text, html: wrap('New contact message', body, 'Reply to this email to answer them directly.', c.dashboardUrl), replyTo: c.email };
}

export function capNotice(kind: 'hour' | 'day', limit: number, dashboardUrl?: string): Message {
  const subject = `⚠️ Alert limit reached (${limit}/${kind}) — switching to digest`;
  const text = `${subject}\n\nMore visits than usual: real-time alerts are paused for the rest of this ${kind} to protect the free email quota. Visits are still recorded and will appear in the daily digest and on the dashboard.`;
  return { subject, text, html: wrap('Alert limit reached', `<p>${esc(text.split('\n\n')[1])}</p>`, `Limit: ${limit} alerts per ${kind}.`, dashboardUrl) };
}

export type DigestData = {
  since: string;
  until: string;
  sessions: number;
  visitors: number;
  newVisitors: number;
  pageviews: number;
  topPages: { path: string; n: number }[];
  topReferrers: { source: string; n: number }[];
  countries: { country: string; n: number }[];
  devices: { device: string; n: number }[];
  ctas: { target: string; n: number }[];
  highIntent: SessionRow[];
  realtimeAlerts: number;
  failedAlerts: number;
  errors: number;
  droppedByCap: number;
};

export function digest(d: DigestData, dashboardUrl?: string): Message {
  const subject = `📊 Portfolio digest: ${d.visitors} visitor${d.visitors === 1 ? '' : 's'}, ${d.highIntent.length} high-intent — last 24h`;
  const list = (items: { label: string; n: number }[]) =>
    items.length ? items.map((i) => `${i.label} (${i.n})`).join(', ') : '—';
  const health =
    d.failedAlerts || d.errors || d.droppedByCap
      ? `⚠️ ${d.failedAlerts} failed alert(s), ${d.errors} error(s), ${d.droppedByCap} event(s) over the daily cap — check the dashboard`
      : '✅ All systems normal (this email is also your daily health check)';
  const pairs: [string, string][] = [
    ['Visitors', `${d.visitors} (${d.newVisitors} new) · ${d.sessions} sessions · ${d.pageviews} page views`],
    ['Top pages', list(d.topPages.map((p) => ({ label: p.path, n: p.n })))],
    ['Referrers', list(d.topReferrers.map((r) => ({ label: r.source, n: r.n })))],
    ['Countries', list(d.countries.map((c) => ({ label: `${flag(c.country)} ${c.country}`.trim(), n: c.n })))],
    ['Devices', list(d.devices.map((x) => ({ label: x.device, n: x.n })))],
    ['Clicks', list(d.ctas.map((c) => ({ label: c.target, n: c.n })))],
    ['Alerts sent', String(d.realtimeAlerts)],
    ['Health', health],
  ];
  const hi = d.highIntent
    .map((s) => `• ${istTime(s.started_at)} — ${place(s)} — from ${s.referrer_source ?? 'direct'} — score ${s.intent_score}`)
    .join('\n');
  const text = [subject, `${istTime(d.since)} → ${istTime(d.until)}`, '', ...pairs.map(([k, v]) => `${k}: ${v}`), '', 'High-intent visits:', hi || '—', dashboardUrl ? `\nDashboard: ${dashboardUrl}` : ''].join('\n');
  const hiHtml = d.highIntent.length
    ? `<h3 style="font-size:15px;margin:16px 0 6px">High-intent visits</h3><ul style="padding-left:18px;margin:0">${d.highIntent
        .map((s) => `<li>${esc(istTime(s.started_at))} — ${esc(place(s))} — from ${esc(s.referrer_source ?? 'direct')} — score ${s.intent_score}</li>`)
        .join('')}</ul>`
    : '';
  return { subject, text, html: wrap('Daily digest (last 24h)', rows(pairs.map(([k, v]) => [k, esc(v)])) + hiHtml, `${istTime(d.since)} → ${istTime(d.until)}`, dashboardUrl) };
}
