/**
 * Best-effort in-memory sliding-window limiter (per Worker isolate).
 * Free and costs zero storage writes. The hard safety net is the
 * daily ingest cap stored in D1 (see ingest.ts).
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 5000,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    const since = now - this.windowMs;
    const arr = (this.hits.get(key) ?? []).filter((t) => t > since);
    if (arr.length >= this.limit) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(now);
    this.hits.delete(key); // re-insert to keep Map order = recency
    this.hits.set(key, arr);
    if (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest !== undefined) this.hits.delete(oldest);
    }
    return true;
  }
}
