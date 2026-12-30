// The three "version-1-0-1" files were made by the code of version 1.0.1, from a made-up shop with a locked year, fees, waste, a
// purchase with delivery, a discount and a refund. Shops like it are saved in browsers now, so every figure must stay what it was.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openBackup } from '../../backend/restore.ts';
import { Db } from '../../backend/db.ts';
import { Maker } from './maker.ts';

const read = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
const image = () => new Uint8Array(gunzipSync(Buffer.from(read('version-1-0-1.txt').toString(), 'base64')));
const want = JSON.parse(read('version-1-0-1-expected.json').toString());

/** Everything the old version showed about money and stock, asked of this one. */
const look = async (db: Db) => {
  const x = new Maker('2026-06-15', db); const s = await x.state(); const { sales } = await x.get('/sales?limit=50');
  const year = async (y: number) => { const r = await x.get(`/records/${y}`); return { locked: r.locked, sum: Object.fromEntries(Object.keys(want.years[y].sum).map((k) => [k, r.sum[k]])) }; };
  return {
    items: s.items.map((i) => ({ name: i.name, onHand: i.onHand, value: i.value })), recipes: s.recipes.map((r) => r.name),
    sales: sales.map((o: Record<string, unknown>) => ({ date: o.date, sales: o.sales, fee: o.fee, cost: o.cost, kept: o.kept, missing: o.missing })),
    years: { 2025: await year(2025), 2026: await year(2026) },
  };
};

describe('a shop saved by version 1.0.1', () => {
  it('has the figures a person would expect', () => {
    expect(want.sales).toHaveLength(4); expect(want.years[2025].locked).toBe('2026-06-15'); expect(want.years[2025].sum.cost).toBeGreaterThan(0); expect(want.years[2026].sum.cost).toBeGreaterThan(0);
  });
  it('opens from the browser it was made in, unchanged', async () => { expect(await look(new Db(image()))).toEqual(want); });
  it('opens from its backup, unchanged', async () => { expect(await look(openBackup(image()).db)).toEqual(want); });
  it('opens from its JSON file, unchanged', async () => { expect(await look(openBackup(new Uint8Array(read('version-1-0-1.json'))).db)).toEqual(want); });
  it('goes through this version\'s two files and comes back unchanged', async () => {
    const { db } = openBackup(image()); const json = await (await new Maker('2026-06-15', db).raw('GET', '/export/everything.json')).text();
    expect(await look(openBackup(db.image()).db)).toEqual(want); expect(await look(openBackup(new TextEncoder().encode(json)).db)).toEqual(want);
  });
});
