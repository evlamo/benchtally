import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Db } from '../../backend/db.ts';
import { recordsOut } from '../../backend/ledger.ts';
import { openBackup } from '../../backend/restore.ts';
import type { RecordsOut } from '../../shared/types.ts';
import { c, Maker, maker } from './maker.ts';

const TODAY = '2027-01-02';
const count = (x: Maker, date: string, itemId: number, qty: number) => x.post('/counts', { date, lines: [{ itemId, qty: c(qty) }] });
const buy = (x: Maker, date: string, itemId: number, qty: number, cost: number) =>
  x.post('/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: c(1), size: c(qty), unit: 'each', cost: c(cost) }] });
const three = ({ sum }: RecordsOut) => ({ start: sum.start, end: sum.end, cost: sum.cost });
const year = async (x: Maker, y: number) => three(await x.get(`/records/${y}`));

const shop = async () => {
  const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2025-01-01' });
  const jar = await x.material('Jar', 'each', { cost: c(2), qty: c(1) }, '2025-01-01');
  const { product } = await x.recipe('Candle', 1, 20, [[jar, 1, 'each']]);
  await x.sell('2025-03-01', product, 10, 20); await buy(x, '2025-04-01', jar, 10, 40); await count(x, '2025-12-31', jar, 50);
  await x.sell('2026-05-01', product, 10, 20); await count(x, '2026-12-31', jar, 40);
  return { x, jar, product };
};

describe('F4: locking a year', () => {
  it('leaves the starting stock a first count worked out where it was', async () => {
    const { x } = await shop();
    const was = await year(x, 2025); expect(was.end).toBe(120_000_000);
    expect(await year(x, 2026)).toEqual({ start: 120_000_000, end: 96_000_000, cost: 24_000_000 });
    await x.post('/records/2025/lock');
    expect(await year(x, 2026)).toEqual({ start: 120_000_000, end: 96_000_000, cost: 24_000_000 });
    expect(three(recordsOut(x.db, 1, 2025, TODAY, true))).toEqual(was);
  });

  it('keeps that stock in both kinds of backup and after a reload', async () => {
    const { x } = await shop(); await x.post('/records/2025/lock');
    const json = new TextEncoder().encode(await (await x.raw('GET', '/export/everything.json')).text());
    for (const db of [new Db(x.db.image()), openBackup(x.db.image()).db, openBackup(json).db]) {
      expect(await year(new Maker(TODAY, db), 2026)).toEqual({ start: 120_000_000, end: 96_000_000, cost: 24_000_000 });
    }
  });

  it('holds starting stock that a count made before the lock, but dated after it, worked out', async () => {
    const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2025-01-01' });
    const jar = await x.material('Jar', 'each', { cost: c(2), qty: c(1) }, '2025-01-01');
    const { product } = await x.recipe('Candle', 1, 20, [[jar, 1, 'each']]);
    await x.sell('2025-03-01', product, 10, 20); await count(x, '2026-02-01', jar, 30);
    expect(await year(x, 2025)).toEqual({ start: 80_000_000, end: 60_000_000, cost: 20_000_000 });
    await x.post('/records/2025/lock');
    expect(await year(x, 2026)).toEqual({ start: 60_000_000, end: 60_000_000, cost: 0 });
    // The count itself is in the open year and can go. What the locked year started with stays.
    const [move] = (await x.get('/history?type=move')).rows; await x.del(`/entries/move/${move.id}`);
    expect(three(recordsOut(x.db, 1, 2025, TODAY, true))).toEqual({ start: 80_000_000, end: 60_000_000, cost: 20_000_000 });
    expect((await year(x, 2026)).start).toBe(60_000_000);
  });

  it('still keeps starting stock found after the lock out of the locked year', async () => {
    const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2025-01-01' });
    const jar = await x.material('Jar', 'each', { cost: c(2), qty: c(1) }, '2025-01-01');
    const { product } = await x.recipe('Candle', 1, 20, [[jar, 1, 'each']]);
    await x.sell('2025-03-01', product, 10, 20); await x.post('/records/2025/lock');
    await count(x, '2026-02-01', jar, 30);
    expect(three(recordsOut(x.db, 1, 2025, TODAY, true))).toEqual({ start: 0, end: 0, cost: 20_000_000 });
    expect((await year(x, 2026)).start).toBe(80_000_000);
  });

  it('changes no figure in any year, and each year starts where the one before ended', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = seed * 7919; const int = (n: number) => { s = (s * 48271) % 2147483647; return 1 + (s % n); };
      const day = () => `${2023 + int(4) - 1}-${String(int(12)).padStart(2, '0')}-${String(int(28)).padStart(2, '0')}`;
      const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2023-01-01' });
      const a = await x.material('A', 'each', { cost: c(3), qty: c(1) }, '2023-01-01'); const b = await x.material('B', 'each', { cost: c(5), qty: c(2) }, '2023-01-01');
      const one = await x.recipe('One', 2, 20, [[a, 2, 'each'], [b, 4, 'each']]); const two = await x.recipe('Two', 1, 20, [[b, 1, 'each']]);
      for (let i = 0; i < 14; i++) {
        const k = int(6); const d = day();
        if (k === 1) await buy(x, d, int(2) === 1 ? a : b, int(20), int(60));
        else if (k === 2) await x.post('/batches', { date: d, recipeId: one.id, planned: 4, made: 4, note: '' });
        else if (k <= 4) await x.sell(d, int(2) === 1 ? one.product : two.product, int(5), 20);
        else await count(x, d, [a, b, one.product, two.product][int(4) - 1]!, int(30));
      }
      const years = [2023, 2024, 2025, 2026];
      const all = () => years.map((y) => recordsOut(x.db, 1, y, TODAY, true).sum);
      const before = all();
      for (const y of [2023, 2024, 2025]) {
        if ((await x.get(`/records/${y}`)).status === 'empty') continue;
        await x.post(`/records/${y}/lock`);
        const after = all();
        expect(after, `seed ${seed}, locked ${y}`).toEqual(before);
        for (let i = 1; i < years.length; i++) expect(after[i]!.start, `seed ${seed}, ${years[i]}`).toBe((await x.get(`/records/${years[i - 1]}`)).sum.end);
      }
    }
  });
});

// The "version-1-1-0" files were made by the code of version 1.1.0: 2025 locked after a first count, and a count in 2026.
describe('F4: a year locked by version 1.1.0', () => {
  const read = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
  const image = () => new Uint8Array(gunzipSync(Buffer.from(read('version-1-1-0.txt').toString(), 'base64')));
  it('starts the next year with what the locked year ended with', async () => {
    for (const db of [new Db(image()), openBackup(image()).db, openBackup(new Uint8Array(read('version-1-1-0.json'))).db]) {
      const x = new Maker('2026-06-15', db);
      expect(await year(x, 2025)).toEqual({ start: 100_000_000, end: 120_000_000, cost: 20_000_000 });
      // $120 carried over and $75 of tins found by the count in 2026.
      expect(await year(x, 2026)).toEqual({ start: 195_000_000, end: 179_400_000, cost: 10_600_000 });
    }
  });
});
