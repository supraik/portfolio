/** Typed view over Worker env vars, with safe defaults. */
export type AlertMode = 'realtime' | 'digest' | 'both';

export type AppConfig = {
  alertMode: AlertMode;
  alertMaxPerHour: number;
  alertMaxPerDay: number;
  ingestMaxPerDay: number;
  retentionDays: number;
  highIntentMinSeconds: number;
  contactMaxPerDay: number;
};

const num = (v: unknown, d: number, min = 0, max = 1_000_000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : d;
};

export function readConfig(env: Record<string, unknown>): AppConfig {
  const mode = String(env.ALERT_MODE ?? 'realtime');
  return {
    alertMode: mode === 'digest' || mode === 'both' ? mode : 'realtime',
    alertMaxPerHour: num(env.ALERT_MAX_PER_HOUR, 15, 0, 1000),
    alertMaxPerDay: num(env.ALERT_MAX_PER_DAY, 60, 0, 10_000),
    ingestMaxPerDay: num(env.INGEST_MAX_EVENTS_PER_DAY, 12_000, 0, 90_000),
    retentionDays: num(env.RETENTION_DAYS, 90, 1, 3650),
    highIntentMinSeconds: num(env.HIGH_INTENT_MIN_SECONDS, 90, 5, 3600),
    contactMaxPerDay: num(env.CONTACT_MAX_PER_DAY, 20, 0, 1000),
  };
}

/** Optional string env var: undefined when unset or blank. */
export function opt(env: Record<string, unknown>, key: string): string | undefined {
  const v = env[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}
