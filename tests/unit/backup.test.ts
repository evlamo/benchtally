// Files saved by the earlier paid version must open here. The three "old-paid-version" files were made by that version's own
// code, from a made-up shop with three working recipes and two it had put to sleep.
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { Db } from '../../backend/db.ts';
import { openBackup } from '../../backend/restore.ts';
import { cents } from '../../shared/money.ts';
import { tab } from './tab.ts';

const read = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const oldFile = () => new Uint8Array(gunzipSync(Buffer.from(read('old-paid-version.txt').toString(), 'base64')));
const want = JSON.parse(read('old-paid-version-expected.json').toString());
const bytes = (text: string) => new TextEncoder().encode(text);
let key = 0;
const talk = (db: Db) => {
  const app = tab(createApp(db));
  return async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': new Date().toISOString().slice(0, 10), 'idempotency-key': `b${++key}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!res.ok) throw new Error(`${method} ${path}: ${await res.text()}`);
    return res.json();
  };
};
/** What a maker would notice: names, what is on the shelf, and every sum. */
const look = async (ask: ReturnType<typeof talk>) => {
  const s = await ask('GET', '/state'); const { sales } = await ask('GET', '/sales?limit=50');
  return {
    recipes: s.recipes.map((r: { name: string }) => r.name), items: s.items.map((i: { name: string; onHand: number }) => ({ name: i.name, onHand: i.onHand })),
    sales: sales.map((o: Record<string, unknown>) => ({ date: o.date, sales: o.sales, fee: o.fee, cost: o.cost, kept: o.kept, missing: o.missing })), cost: (await ask('GET', '/records/2026')).sum.cost,
  };
};
const expected = {
  recipes: want.recipes.map((r: { name: string }) => r.name), items: want.items,
  // The old version kept fractions of a cent on a sale. They are whole cents now.
  sales: want.sales.map((o: { cost: number; kept: number }) => ({ ...o, cost: cents(o.cost), kept: cents(o.kept) })), cost: want.cost,
};

describe('files saved by the old paid version', () => {
  it('opens its database: every recipe awake, every number the same', async () => {
    const raw = oldFile(); expect([raw[18], raw[19]], 'the file really is in the mode a server leaves it in').toEqual([2, 2]);
    const { db, shops } = openBackup(raw); expect(shops).toHaveLength(1);
    const got = await look(talk(db));
    expect({ ...got, cost: 0 }).toEqual({ ...expected, cost: 0 }); expect(Math.abs(got.cost - expected.cost)).toBeLessThanOrEqual(20_000);
    const names = db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
    for (const gone of ['users', 'sessions', 'checkouts', 'resets', 'mail_outbox']) expect(names).not.toContain(gone);
    // A backup saved from here says nothing about them either, not even in the parts of the file that are no longer used.
    for (const image of [db.image(), new Db().image()]) expect(Buffer.from(image).toString('latin1')).not.toMatch(/checkout|paid_until|first_paid|trial|mail_outbox|resets|sessions|user_id/i);
    expect(JSON.stringify(await talk(db)('GET', '/export/everything.json'))).not.toMatch(/trial|plan"|checkout|password|example\.com/i);
  });
  it('opens its "everything" file with the same numbers', async () => {
    const { db, shops } = openBackup(new Uint8Array(read('old-paid-version.json'))); expect(shops).toHaveLength(1);
    const got = await look(talk(db));
    expect({ ...got, cost: 0 }).toEqual({ ...expected, cost: 0 }); expect(Math.abs(got.cost - expected.cost)).toBeLessThanOrEqual(20_000);
  });
  it('takes the materials for a sale made while its recipe was asleep, once asked', async () => {
    const { db } = openBackup(oldFile()); const ask = talk(db);
    const before = await ask('GET', '/state'); const r = before.recipes.find((x: { waiting: number }) => x.waiting > 0); expect(r.waiting).toBe(1);
    await ask('POST', `/recipes/${r.id}/deduct`);
    const after = await ask('GET', '/state'); expect(after.recipes.find((x: { id: number }) => x.id === r.id).waiting).toBe(0);
    const on = (s: typeof before, name: string) => s.items.find((i: { name: string }) => i.name === name).onHand;
    expect(on(after, 'Jar')).toBeLessThan(on(before, 'Jar')); expect((await ask('GET', '/sales?limit=50')).sales.every((o: { missing: boolean }) => !o.missing)).toBe(true);
  });
});

describe('a backup saved now', () => {
  it('comes back the same from a database and from the "everything" file', async () => {
    const { db } = openBackup(oldFile()); const now = await look(talk(db));
    expect(await look(talk(openBackup(db.image()).db))).toEqual(now);
    expect(await look(talk(openBackup(bytes(JSON.stringify(await talk(db)('GET', '/export/everything.json')))).db))).toEqual(now);
  });
  it('is not mistaken for something else, and nothing is lost when it is damaged', () => {
    const { db } = openBackup(oldFile()); const good = db.image();
    const cutShort = good.slice(0, 5_000); const scrambled = good.slice(); scrambled.fill(0xff, 4_096, 20_000);
    for (const bad of [new Uint8Array(), bytes('hello'), bytes('{}'), bytes('[1,2]'), bytes('{"shop":{},"items":5,"recipes":[],"sales":[]}'), cutShort, scrambled]) expect(() => openBackup(bad)).toThrow(/isn't a Benchtally backup, or it is damaged/);
  });
  it('says so when the file only holds the sample shop', async () => {
    const db = new Db(); await talk(db)('POST', '/sample');
    expect(() => openBackup(db.image())).toThrow(/only holds the sample shop/);
  });
});
