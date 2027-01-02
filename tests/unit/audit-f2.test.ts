import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Db } from '../../backend/db.ts';
import { openBackup } from '../../backend/restore.ts';
import { c, Maker, maker } from './maker.ts';

const DAY = '2026-06-15';
const sale = (itemId: number, qty: number, date = DAY) => ({ date, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId, label: '', qty, price: c(18) }] });
const buy = (itemId: number, qty: number, cost: number, date = DAY) => ({ date, supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: c(1), size: c(qty), unit: 'each', cost: c(cost) }] });
const batch = (recipeId: number, n: number, date = DAY) => ({ date, recipeId, planned: n, made: n, note: '' });
const file = (itemId: number, date = DAY) => ({ fingerprint: 'f', columns: {}, channel: '', feeId: null, match: [{ label: 'Candle', itemId }], orders: [{ key: 'o:1', order: '1', date, lines: [{ label: 'Candle', qty: 3, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null }] });

/** 100 jars worth $200 at the start. */
const shop = async () => {
  const x = await maker(DAY);
  const jar = await x.material('Jar', 'each'); await x.post('/openings', { itemId: jar, qty: c(100), value: c(200) });
  const { id, product } = await x.recipe('Candle', 10, 18, [[jar, 10, 'each']]);
  const on = async (item: number) => (await x.state()).items.find((i) => i.id === item)!.onHand / 1_000_000;
  const cost = async () => (await x.get('/records/2026')).sum.cost;
  const count = (itemId: number, qty: number, more = '', date = DAY) => x.post(`/counts${more}`, { date, lines: [{ itemId, qty: c(qty) }] });
  return { x, jar, id, product, on, cost, count };
};

describe('F2: entries recorded after a count on the same day', () => {
  it('a batch takes its materials off the counted shelf', async () => {
    const { x, jar, id, product, on, cost, count } = await shop();
    await count(jar, 100); await x.post('/batches', batch(id, 10));
    expect([await on(jar), await on(product)]).toEqual([90, 10]); expect(await cost()).toBe(0);
  });

  it('a purchase goes onto the counted shelf', async () => {
    const { x, jar, on, cost, count } = await shop();
    await count(jar, 100); await x.post('/purchases', buy(jar, 50, 100));
    expect(await on(jar)).toBe(150); expect(await cost()).toBe(0);
  });

  it('a sale comes off finished goods counted for the first time', async () => {
    const { x, product, on, cost } = await shop();
    await x.post('/counts', { date: DAY, lines: [{ itemId: product, qty: c(10), rate: { cost: c(3), qty: c(1) } }] });
    await x.post('/sales', sale(product, 4));
    expect(await on(product)).toBe(6); expect(await cost()).toBe(12_000_000);
  });

  it('waste comes off too, and a second count that day sees all of it', async () => {
    const { x, jar, id, on, cost, count } = await shop();
    await count(jar, 100); await x.post('/batches', batch(id, 10));
    await x.post('/moves', { type: 'waste', date: DAY, itemId: jar, qty: c(5), note: '' });
    expect(await on(jar)).toBe(85);
    await count(jar, 84); expect(await cost()).toBe(12_000_000);
  });

  it('keeps the jars of the sample shop right', async () => {
    const x = new Maker(DAY); await x.post('/sample'); const s = await x.state();
    const jars = s.items.find((i) => i.name === '9 oz glass jars')!; const r = s.recipes.find((k) => k.name === 'Black Fig Candle')!;
    await x.post('/counts', { date: DAY, lines: [{ itemId: jars.id, qty: jars.onHand }] });
    await x.post('/batches', batch(r.id, 8));
    expect((await x.state()).items.find((i) => i.id === jars.id)!.onHand).toBe(jars.onHand - 8_000_000);
  });
});

describe('F2: saying which side of the count an entry belongs on', () => {
  it('asks for every kind of entry that touches what was counted, and saves nothing meanwhile', async () => {
    const { x, jar, id, product, count } = await shop();
    await count(jar, 100); const before = (await x.state()).counts;
    for (const [path, body] of [['/batches', batch(id, 10)], ['/purchases', buy(jar, 5, 10)], ['/sales', sale(product, 2)],
      ['/moves', { type: 'gift', date: DAY, itemId: jar, qty: c(1), note: '' }], ['/imports/sales', file(product)]] as const) {
      const { error } = await x.post(`${path}?side=ask`, body, 409);
      expect(error, path).toMatchObject({ code: 'side', field: DAY }); expect(error.message).toContain('Jar');
    }
    expect((await x.state()).counts).toEqual(before);
    const other = await x.material('Wick', 'each');
    await x.post('/purchases?side=ask', buy(other, 5, 10)); await x.post('/batches?side=ask', batch(id, 10, '2026-06-14'));
  });

  it('puts an entry before the count when told so', async () => {
    const { x, jar, id, product, on, count } = await shop();
    await count(jar, 100); await x.post('/batches?side=before', batch(id, 10));
    expect([await on(jar), await on(product)]).toEqual([100, 10]);
    await x.post('/batches?side=after', batch(id, 10)); expect(await on(jar)).toBe(90);
    await x.post('/imports/sales?side=before', file(product)); expect(await on(product)).toBe(17);
  });

  it('can take a count as made before what was already recorded that day', async () => {
    const { x, jar, id, on, cost, count } = await shop();
    await x.post('/batches', batch(id, 10));
    const check = await x.post('/counts/check?side=before', { date: DAY, lines: [{ itemId: jar, qty: c(100) }] });
    expect(check.lines[0]).toMatchObject({ expected: 100_000_000, gap: 0 }); expect(check.sameDay).toBe(1);
    await count(jar, 100, '?side=before');
    expect(await on(jar)).toBe(90); expect(await cost()).toBe(0);
  });

  it('asks again when an entry is moved onto the day of a count', async () => {
    const { x, jar, id, on, count } = await shop();
    const b = await x.post('/batches', batch(id, 10, '2026-06-10')); await count(jar, 100);
    expect((await x.patch(`/batches/${b.id}?side=ask`, batch(id, 10), 409)).error.code).toBe('side');
    await x.patch(`/batches/${b.id}?side=after`, batch(id, 10)); expect(await on(jar)).toBe(90);
    await x.patch(`/batches/${b.id}?side=ask`, { ...batch(id, 10), note: 'Same day' }); expect(await on(jar)).toBe(90);
  });

  it('survives both kinds of backup', async () => {
    const { x, jar, id, count } = await shop();
    await count(jar, 100); await x.post('/batches?side=before', batch(id, 10)); await x.post('/batches?side=after', batch(id, 10));
    const json = new TextEncoder().encode(await (await x.raw('GET', '/export/everything.json')).text());
    for (const db of [openBackup(x.db.image()).db, openBackup(json).db]) {
      expect((await new Maker(DAY, db).state()).items.find((i) => i.id === jar)!.onHand).toBe(90_000_000);
    }
  });

  it('previews what a batch leaves on the shelf', async () => {
    const { x, jar, id, count } = await shop();
    await count(jar, 100, '', '2026-06-12');
    expect((await x.post('/batches?preview=1', batch(id, 10))).left).toEqual({ [jar]: 90_000_000 });
    // A later count already saw what this batch took.
    expect((await x.post('/batches?preview=1', batch(id, 10, '2026-06-11'))).left).toEqual({ [jar]: 100_000_000 });
  });
});

describe('F2: counts saved by version 1.1.0', () => {
  const read = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url));
  const image = () => new Uint8Array(gunzipSync(Buffer.from(read('version-1-1-0.txt').toString(), 'base64')));
  it('stay at the end of their day, after what was recorded then', async () => {
    for (const db of [new Db(image()), openBackup(image()).db, openBackup(new Uint8Array(read('version-1-1-0.json'))).db]) {
      const x = new Maker(DAY, db); const s = await x.state();
      const tin = s.items.find((i) => i.name === 'Tin')!; const r = s.recipes.find((k) => k.name === 'Tin candle')!;
      expect(tin.onHand).toBe(20_000_000); expect(tin.value).toBe(60_000_000);
      await x.post('/batches', batch(r.id, 4, '2026-03-01'));
      expect((await x.state()).items.find((i) => i.id === tin.id)!.onHand).toBe(16_000_000);
    }
  });
});
