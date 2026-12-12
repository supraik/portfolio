/**
 * Tracking event schema + strict validation of the beacon payload.
 * The client sends compact keys to keep the beacon tiny.
 */
export const EVENT_TYPES = ['pageview', 'engaged', 'engagement', 'click'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const CLICK_TARGETS = ['resume_download', 'github', 'linkedin', 'email', 'project_link'] as const;
export type ClickTarget = (typeof CLICK_TARGETS)[number];

export type TrackEvent = {
  type: EventType;
  visitorId: string;
  sessionId: string;
  path: string;
  /** true when this browser created its visitor id during this session */
  newVisitor: boolean;
  /** true on the first event of a session */
  newSession: boolean;
  referrer?: string;
  utmSource?: string;
  target?: string; // click: "<ClickTarget>" or "project_link:<name>"
  visibleMs?: number;
  scroll?: number;
};

export const MAX_BODY_BYTES = 2048;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_NAME = /^[A-Za-z0-9._-]{1,100}$/;

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;
const int = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined;

/** Returns a validated event, or null if anything is off. */
export function parseEvent(raw: string): TrackEvent | null {
  if (raw.length === 0 || raw.length > MAX_BODY_BYTES) return null;
  let o: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    o = parsed as Record<string, unknown>;
  } catch {
    return null;
  }

  const type = o.t;
  if (typeof type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(type)) return null;
  const visitorId = o.v;
  const sessionId = o.s;
  if (typeof visitorId !== 'string' || !UUID.test(visitorId)) return null;
  if (typeof sessionId !== 'string' || !UUID.test(sessionId)) return null;
  const path = str(o.p, 200);
  if (!path || !path.startsWith('/')) return null;

  const ev: TrackEvent = {
    type: type as EventType,
    visitorId: visitorId.toLowerCase(),
    sessionId: sessionId.toLowerCase(),
    path: path.split(/[?#]/)[0],
    newVisitor: o.nv === 1 || o.nv === true,
    newSession: o.ns === 1 || o.ns === true,
  };
  const ref = str(o.r, 500);
  if (ref) ev.referrer = ref;
  const utm = str(o.u, 60);
  if (utm && SAFE_NAME.test(utm)) ev.utmSource = utm;

  if (ev.type === 'click') {
    const target = str(o.k, 120);
    if (!target) return null;
    const idx = target.indexOf(':');
    const kind = idx === -1 ? target : target.slice(0, idx);
    const name = idx === -1 ? '' : target.slice(idx + 1);
    if (!(CLICK_TARGETS as readonly string[]).includes(kind)) return null;
    if (kind === 'project_link') {
      if (!SAFE_NAME.test(name)) return null;
      ev.target = `project_link:${name}`;
    } else {
      ev.target = kind;
    }
  }
  if (ev.type === 'engagement' || ev.type === 'engaged') {
    ev.visibleMs = int(o.ms, 0, 6 * 60 * 60 * 1000) ?? 0;
    ev.scroll = int(o.sc, 0, 100) ?? 0;
  }
  return ev;
}
