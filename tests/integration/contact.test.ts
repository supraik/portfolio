import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { freshDb } from '../helpers/d1';
import { ingest, _resetIngestMemo } from '../../src/lib/ingest';
import { afterIngest, type Sender } from '../../src/lib/notify';
import { readConfig } from '../../src/lib/config';
import { parseContact, reserveContactSlot, storeAndNotify } from '../../src/lib/contact';
import type { Message } from '../../src/lib/format';

let ctx: Awaited<ReturnType<typeof freshDb>>;
beforeAll(async () => {
  ctx = await freshDb();
}, 60_000);
afterAll(async () => {
  await ctx?.dispose();
});
beforeEach(async () => {
  _resetIngestMemo();
  for (const t of ['counters', 'alerts_log', 'messages']) await ctx.db.prepare(`DELETE FROM ${t}`).run();
});

const intent = { minSeconds: 90, minProjectViews: 3 };
const icfg = { ingestMaxPerDay: 100_000, intent };
const meta = () => ({
  now: new Date(),
  selfHost: 'me.dev',
  ua: { device: 'desktop' as const, browser: 'Chrome', os: 'Windows' },
  country: 'IN',
  city: 'Pune',
  region: 'Maharashtra',
  timezone: 'Asia/Kolkata',
});
function recorder() {
  const sent: Message[] = [];
  const send: Sender = async (m) => {
    sent.push(m);
    return [{ channel: 'email', ok: true }];
  };
  return { sent, send };
}
const input = (o: Record<string, unknown> = {}) => {
  const r = parseContact({ name: 'Ada', email: 'ada@example.com', message: 'Hello there, nice portfolio!', token: 't', elapsed: 8000, ...o });
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const pageview = (v: string, s: string) =>
  ingest(ctx.db, { type: 'pageview', visitorId: v, sessionId: s, path: '/', newVisitor: true, newSession: true }, meta(), icfg);

describe('storeAndNotify', () => {
  it('stores the message and sends one contact alert (no session)', async () => {
    const { sent, send } = recorder();
    const id = await storeAndNotify(ctx.db, send, input(), { now: new Date(), country: 'DE', intent });
    expect(id).toBeGreaterThan(0);
    const rows = await ctx.db.prepare('SELECT name, email, message, country, session_id FROM messages').all();
    expect(rows.results).toEqual([{ name: 'Ada', email: 'ada@example.com', message: 'Hello there, nice portfolio!', country: 'DE', session_id: null }]);
    expect(sent).toHaveLength(1);
    expect(sent[0].replyTo).toBe('ada@example.com');
    const log = await ctx.db.prepare('SELECT kind, ok FROM alerts_log').all();
    expect(log.results).toEqual([{ kind: 'contact', ok: 1 }]);
  });

  it('credits the visitor session: contact_submit, high intent, no duplicate intent alert', async () => {
    const { sent, send } = recorder();
    const v = randomUUID(),
      s = randomUUID();
    await pageview(v, s);
    await storeAndNotify(ctx.db, send, input({ sid: s, vid: v }), { now: new Date(), country: 'IN', intent });

    const row = await ctx.db
      .prepare('SELECT contact_submit, high_intent, intent_alerted FROM sessions WHERE id = ?')
      .bind(s)
      .first<Record<string, unknown>>();
    expect(row).toMatchObject({ contact_submit: 1, high_intent: 1 });
    expect(String(row!.intent_alerted)).toContain('contact,');
    expect(await ctx.db.prepare('SELECT session_id FROM messages').first('session_id')).toBe(s);
    expect(await ctx.db.prepare("SELECT COUNT(*) AS n FROM events WHERE session_id = ? AND type = 'contact_submit'").bind(s).first('n')).toBe(1);
    expect(sent[0].text).toContain('Pune');

    // A later tracked event must not re-send a generic "sent you a message" intent alert.
    const r = await ingest(ctx.db, { type: 'engaged', visitorId: v, sessionId: s, path: '/', visibleMs: 4000, newVisitor: false, newSession: false }, meta(), icfg);
    await afterIngest({ DB: ctx.db } as unknown as Env, readConfig({}), r, send);
    expect(sent.filter((m) => m.subject.includes('sent you a message'))).toHaveLength(0);
  });

  it('does not link a session that belongs to another visitor', async () => {
    const { send } = recorder();
    const v = randomUUID(),
      s = randomUUID();
    await pageview(v, s);
    await storeAndNotify(ctx.db, send, input({ sid: s, vid: randomUUID() }), { now: new Date(), country: null, intent });
    expect(await ctx.db.prepare('SELECT contact_submit FROM sessions WHERE id = ?').bind(s).first('contact_submit')).toBe(0);
    expect(await ctx.db.prepare('SELECT session_id FROM messages').first('session_id')).toBeNull();
  });
});

describe('reserveContactSlot', () => {
  it('enforces the global daily cap', async () => {
    const now = new Date();
    const results: boolean[] = [];
    for (let i = 0; i < 4; i++) results.push(await reserveContactSlot(ctx.db, 3, now));
    expect(results).toEqual([true, true, true, false]);
  });
});
