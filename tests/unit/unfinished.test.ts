import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { exportAll, exportFile } from '../../backend/export.ts';
import { openBackup } from '../../backend/restore.ts';
import { createApp } from '../../backend/app.ts';
import { replay, type Entry } from '../../shared/engine.ts';
import { M, cents } from '../../shared/money.ts';
import { toBase } from '../../shared/units.ts';
import { c, maker, type Maker } from './maker.ts';

// A cost nobody can work out yet stays marked wherever it is shown, and fills in when the missing part is given.
beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-06-15T12:00:00Z')); });
afterAll(() => vi.useRealTimers());

const TODAY = '2026-06-15';
const dollars = (n: number) => cents(n) / 10_000 / 100;

/** The balm from the audit: 4 tins at $0.50 and 4 fl oz of an oil bought by weight, whose weight nobody gave. */
async function balm(makes = 4) {
  const x = await maker(TODAY);
  const tin = await x.material('Tin', 'each', { cost: c(5), qty: c(10) }, '2026-01-01');
  const oil = await x.material('Jojoba oil', 'g', { cost: c(16), qty: toBase(c(16), 'oz') }, '2026-01-01');
  const r = await x.recipe('Balm', makes, 10, [[tin, 4, 'each'], [oil, 4, 'floz']], {});
  return { x, tin, oil, ...r };
}
const weigh = (x: Maker, oil: number) => x.patch(`/materials/${oil}`, { density: { weight: toBase(c(0.95), 'oz'), volume: toBase(M, 'floz') } });
const make = (x: Maker, id: number, made = 4, date = '2026-03-01') => x.post('/batches', { date, recipeId: id, planned: made, made, note: '' });

// 4 tins at 0.50 = 2.00, and 4 fl oz at 0.95 oz each = 3.8 oz of oil at 1.00 an ounce = 3.80.
const FULL = 5.8;

describe('a batch from a recipe that is not finished', () => {
  it('marks the sales from it, the history and the file, not only itself', async () => {
    const { x, id, product } = await balm();
    await make(x, id);
    const sale = await x.sell('2026-03-02', product, 4, 10);
    expect((await x.sale(sale)).missing).toBe(true);
    const row = (await x.get('/history?type=batch')).rows[0];
    expect(row).toMatchObject({ kind: 'batch', missing: true });
    expect(exportFile(x.db, 1, 'batches', TODAY)).toContain('2026-03-01,Balm,4,4,missing,missing');
  });
  it('is named in the list for the year', async () => {
    const { x, id } = await balm();
    await make(x, id);
    const check = (await x.get('/records/2026')).checks.find((k: { id: string }) => k.id === 'unfinished');
    expect(check).toMatchObject({ blocking: true, detail: 'Balm' });
  });
  it('gets its cost, with the sales from it, when the weight is given', async () => {
    const { x, id, oil, product } = await balm();
    await make(x, id);
    const sale = await x.sell('2026-03-02', product, 4, 10);
    expect((await weigh(x, oil)).filled).toBe(2); // The batch, and the recipe written down with the sale.
    const s = await x.sale(sale);
    expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(FULL); expect(dollars(s.kept)).toBe(34.2);
    expect((await x.get('/records/2026')).checks.map((k: { id: string }) => k.id)).not.toContain('unfinished');
  });
  it('is filled in for the number that was planned, after an edit too', async () => {
    const { x, id, oil } = await balm();
    const b = (await make(x, id)).id;
    await x.patch(`/batches/${b}`, { date: '2026-03-01', recipeId: id, planned: 8, made: 8, note: '' });
    await weigh(x, oil);
    expect(dollars((await x.get('/history?type=batch')).rows[0].amount)).toBe(11.6);
  });
  it('deleted before the weight was given is finished when it is brought back', async () => {
    const { x, id, oil } = await balm();
    const b = (await make(x, id)).id;
    await x.del(`/entries/batch/${b}`); await weigh(x, oil); await x.post(`/entries/batch/${b}/restore`, {});
    expect((await x.get('/history?type=batch')).rows[0]).toMatchObject({ missing: false, amount: c(FULL) });
  });
  it('is finished without the material when that is taken out of the recipe', async () => {
    const { x, id, product, tin } = await balm();
    await make(x, id);
    await x.patch(`/recipes/${id}`, { name: 'Balm', makes: 4, waste: 0, minutes: null, price: c(10), postage: 0, feeId: null, note: '', lines: [{ itemId: tin, amount: c(4), unit: 'each' }] });
    const s = await x.sale(await x.sell('2026-03-03', product, 1, 10)); expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(0.5);
  });
  it('mixed with a finished one keeps the mark until the shelf is empty', () => {
    const day = (n: number) => `2026-03-0${n}`;
    const tins: Entry = { key: 'p1', date: day(1), seq: 1, type: 'purchase', item: 1, qty: 10 * M, value: 5 * M };
    const batch = (key: string, d: number, incomplete: boolean): Entry => ({ key, date: day(d), seq: d, type: 'batch', item: 2, qty: M, uses: [{ item: 1, qty: M }], incomplete });
    const sale = (key: string, d: number): Entry => ({ key, date: day(d), seq: d, type: 'sale', item: 2, qty: M, mode: 'stock', recipe: null });
    const { costs } = replay([{ id: 1, kind: 'material' }, { id: 2, kind: 'product' }],
      [tins, batch('b1', 2, true), batch('b2', 3, false), sale('s1', 4), sale('s2', 5), batch('b3', 6, false), sale('s3', 7)], { recordsStart: '2026-01-01', declaredYears: new Set() });
    expect(['s1', 's2', 's3'].map((k) => costs.get(k)!.missing)).toEqual([true, true, false]);
  });
});

describe('a sale recorded before its recipe was finished', () => {
  it('gets its cost by itself when the weight is given', async () => {
    const { x, oil, product } = await balm();
    const sale = await x.sell('2026-03-02', product, 4, 10);
    expect((await x.sale(sale)).missing).toBe(true);
    await weigh(x, oil);
    const s = await x.sale(sale); expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(FULL);
  });
  it('is worked out with the amount the recipe had that day', async () => {
    const { x, id, tin, oil, product } = await balm();
    const sale = await x.sell('2026-03-02', product, 4, 10);
    const body = { name: 'Balm', makes: 4, waste: 0, minutes: null, price: c(10), postage: 0, feeId: null, note: '' };
    await x.patch(`/recipes/${id}`, { ...body, lines: [{ itemId: tin, amount: c(8), unit: 'each' }, { itemId: oil, amount: c(8), unit: 'floz' }] });
    await weigh(x, oil);
    expect(dollars((await x.sale(sale)).cost)).toBe(FULL);
  });
  it('is filled in when the unit in the recipe is put right', async () => {
    const x = await maker(TODAY);
    const wick = await x.material('Wick', 'each', { cost: c(1), qty: c(10) }, '2026-01-01');
    const wax = await x.material('Wax', 'g', { cost: c(1), qty: c(100) }, '2026-01-01');
    const r = await x.recipe('Candle', 1, 10, [[wax, 100, 'g'], [wick, 5, 'g']], {});
    const sale = await x.sell('2026-03-02', r.product, 1, 10);
    expect((await x.sale(sale)).missing).toBe(true);
    const body = { name: 'Candle', makes: 1, waste: 0, minutes: null, price: c(10), postage: 0, feeId: null, note: '' };
    await x.patch(`/recipes/${r.id}`, { ...body, lines: [{ itemId: wax, amount: c(300), unit: 'g' }, { itemId: wick, amount: c(2), unit: 'each' }] });
    // The wax is what was used that day, 1.00. Two wicks at 0.10 come from the recipe as it reads now.
    const s = await x.sale(sale); expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(1.2);
  });
  it('counts what took the place of a material that had the wrong unit', async () => {
    const x = await maker(TODAY);
    const wick = await x.material('Wick', 'each', { cost: c(1), qty: c(10) }, '2026-01-01');
    const cord = await x.material('Cord', 'm', { cost: c(3), qty: c(1) }, '2026-01-01');
    const r = await x.recipe('Candle', 1, 10, [[wick, 5, 'g']], {});
    const sale = await x.sell('2026-03-02', r.product, 1, 10);
    const body = { name: 'Candle', makes: 1, waste: 0, minutes: null, price: c(10), postage: 0, feeId: null, note: '' };
    await x.patch(`/recipes/${r.id}`, { ...body, lines: [{ itemId: cord, amount: c(1), unit: 'm' }] });
    expect(dollars((await x.sale(sale)).cost)).toBe(3);
  });
  it('is filled in when the empty recipe gets its lines', async () => {
    const x = await maker(TODAY);
    const wick = await x.material('Wick', 'each', { cost: c(1), qty: c(10) }, '2026-01-01');
    const r = await x.recipe('Candle', 1, 10, [], {});
    const sale = await x.sell('2026-03-02', r.product, 3, 10);
    const body = { name: 'Candle', makes: 1, waste: 0, minutes: null, price: c(10), postage: 0, feeId: null, note: '' };
    await x.patch(`/recipes/${r.id}`, { ...body, lines: [{ itemId: wick, amount: c(1), unit: 'each' }] });
    const s = await x.sale(sale); expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(0.3);
  });
  it('leaves a locked year alone until it is unlocked', async () => {
    const { x, oil, product } = await balm();
    await x.patch('/shop', { recordsStart: '2025-01-01' });
    const old = await x.sell('2025-03-02', product, 4, 10); const now = await x.sell('2026-03-02', product, 4, 10);
    await x.post('/records/2025/lock', {});
    const kept = JSON.stringify((await x.get('/records/2025')).sum);
    await weigh(x, oil);
    expect((await x.sale(old)).missing).toBe(true); expect((await x.sale(now)).missing).toBe(false);
    expect(JSON.stringify((await x.get('/records/2025')).sum)).toBe(kept);
    await x.post('/records/2025/unlock', await x.get('/records/2025/unlock'));
    expect((await x.sale(old)).missing).toBe(false);
  });
  it('from finished goods that are only counted down says the cost is missing too', async () => {
    const { x, product } = await balm();
    await x.patch('/shop', { autoMake: false });
    expect((await x.sale(await x.sell('2026-03-02', product, 4, 10))).missing).toBe(true);
  });
});

describe('a material counted with no price', () => {
  it('marks what is made from it, until the price is there', async () => {
    const x = await maker(TODAY);
    const wick = await x.material('Wick', 'each');
    const r = await x.recipe('Candle', 1, 10, [[wick, 1, 'each']], {});
    await x.post('/counts', { date: '2026-02-01', lines: [{ itemId: wick, qty: c(50) }] });
    const sale = await x.sell('2026-03-02', r.product, 2, 10);
    expect((await x.sale(sale)).missing).toBe(true);
    expect((await x.get('/records/2026')).checks.map((k: { id: string }) => k.id)).toContain('price');
    await x.patch(`/materials/${wick}`, { price: { cost: c(1), qty: c(10), fix: false } });
    const s = await x.sale(sale); expect(s.missing).toBe(false); expect(dollars(s.cost)).toBe(0.2);
  });
});

describe('a shop from the version before this one', () => {
  /** Takes out what only this version writes down, so the records look as an earlier one left them. */
  const asBefore = (x: Maker) => {
    for (const l of x.db.all('SELECT id, snap FROM sale_lines')) { const s = JSON.parse(l.snap); s.uses = s.uses.filter((u: { qty: number }) => u.qty > 0); x.db.run('UPDATE sale_lines SET snap = ? WHERE id = ?', JSON.stringify(s), l.id); }
    for (const b of x.db.all('SELECT id, uses FROM batches')) x.db.run('UPDATE batches SET uses = ? WHERE id = ?', JSON.stringify(JSON.parse(b.uses).filter((u: { qty: number }) => u.qty > 0)), b.id);
  };
  it('that gave the weight afterward offers to work the sale out', async () => {
    const { x, id, oil, product } = await balm();
    const sale = await x.sell('2026-03-02', product, 4, 10); await make(x, id, 4, '2026-03-05');
    asBefore(x);
    x.db.run('UPDATE items SET dens_w = ?, dens_v = ? WHERE id = ?', toBase(c(0.95), 'oz'), toBase(M, 'floz'), oil); x.db.run('UPDATE shops SET version = version + 1');
    const before = (await x.state()).recipes.find((r) => r.id === id)!;
    expect(before.unfinished).toBe(2); expect((await x.sale(sale)).missing).toBe(true);
    await x.post(`/recipes/${id}/deduct`, {});
    expect((await x.state()).recipes.find((r) => r.id === id)!.unfinished).toBe(0);
    expect(dollars((await x.sale(sale)).cost)).toBe(FULL);
  });
});

it('a balm with an unknown weight is marked on the batch, the sale and the year, before and after the file is opened, and the weight corrects all three', async () => {
  const { x, oil, id, product } = await balm();
  await make(x, id); await x.sell('2026-03-02', product, 4, 10);
  const opened = async () => {
    const o = openBackup(new TextEncoder().encode(JSON.stringify(exportAll(x.db, 1)))); const app = createApp(o.db); const mark = String(o.db.get('SELECT mark FROM shops')!.mark);
    const ask = async (method: string, path: string, body?: unknown) => (await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-shop': mark, 'x-today': TODAY }, ...(body ? { body: JSON.stringify(body) } : {}) })).json() as Promise<any>;
    return { get: (p: string) => ask('GET', p), patch: (p: string, b: unknown) => ask('PATCH', p, b) };
  };
  const look = async (y: { get: (p: string) => Promise<any> }) => {
    const [batch] = (await y.get('/history?type=batch')).rows; const [sale] = (await y.get('/sales')).sales; const year = await y.get('/records/2026');
    return { batch: batch.missing ? 'missing' : dollars(batch.amount), sale: sale.missing ? 'missing' : dollars(sale.cost), sold: year.soldBy[0].missing, listed: year.checks.some((k: { id: string }) => k.id === 'unfinished') };
  };
  const marked = { batch: 'missing', sale: 'missing', sold: 4, listed: true }; const right = { batch: FULL, sale: FULL, sold: 0, listed: false };
  const y = await opened();
  expect(await look(x)).toEqual(marked); expect(await look(y)).toEqual(marked);
  const weight = { density: { weight: toBase(c(0.95), 'oz'), volume: toBase(M, 'floz') } };
  const oilThere = (await y.get('/state')).items.find((i: { name: string }) => i.name === 'Jojoba oil').id;
  await weigh(x, oil); await y.patch(`/materials/${oilThere}`, weight);
  expect(await look(x)).toEqual(right); expect(await look(y)).toEqual(right);
});

describe('the file with everything', () => {
  const open = async (text: string) => { const o = openBackup(new TextEncoder().encode(text)); return { o, app: createApp(o.db), sale: async () => { const mark = o.db.get('SELECT mark FROM shops')!.mark; return (await (await createApp(o.db).request('/api/sales', { headers: { 'x-shop': mark, 'x-today': TODAY } })).json()).sales[0]; } }; };
  it('keeps the mark on a sale whose cost is missing', async () => {
    const { x, product } = await balm();
    await x.sell('2026-03-02', product, 4, 10);
    const { sale, o } = await open(JSON.stringify(exportAll(x.db, 1)));
    expect((await sale()).missing).toBe(true); expect(o.changed).toBe(0);
  });
  it('from the version before this one keeps it too', async () => {
    const { x, oil, product } = await balm();
    await x.sell('2026-03-02', product, 4, 10);
    const d = JSON.parse(JSON.stringify(exportAll(x.db, 1)));
    const { name, currency, units, hourly, auto_make, records_start } = d.settings;
    d.shop = { name, currency, units, hourly, autoMake: !!auto_make, recordsStart: records_start };
    delete d.format; delete d.settings; delete d.records;
    for (const s of d.sales) for (const l of s.lines) delete l.unfinished;
    // Its weight was given later, so nothing but the mark says that the cost is too low.
    d.items.find((i: { id: number }) => i.id === oil).density = { weight: toBase(c(0.95), 'oz'), volume: toBase(M, 'floz') };
    const { sale } = await open(JSON.stringify(d));
    expect((await sale()).missing).toBe(true);
  });
});
