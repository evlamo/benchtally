/** What a locked year promises: its figures stay, wherever the shop is opened, until the maker unlocks it. */
import { expect, test } from 'vitest';
import { Db } from '../../backend/db.ts';
import { openBackup } from '../../backend/restore.ts';
import { M } from '../../shared/money.ts';
import type { RecordsOut } from '../../shared/types.ts';
import { c, Maker, maker } from './maker.ts';

const TODAY = '2026-06-15';
const text = async (x: Maker) => JSON.stringify(await x.get('/export/everything.json'));
const opened = (json: string) => { const o = openBackup(new TextEncoder().encode(json)); const x = new Maker(TODAY, o.db); return { x, o }; };
const figures = (r: RecordsOut) => ({ sum: r.sum, status: r.status, checks: r.checks, soldBy: r.soldBy, locked: r.locked });

/** 2025: one candle sold before its wax had a price, then locked at $0.00. The wax is bought in 2026 for $12.00. */
const late = async () => {
  const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2024-01-01' });
  const wax = await x.material('Wax', 'each'); const { product } = await x.recipe('Candle', 1, 20, [[wax, 1, 'each']]);
  await x.sell('2025-05-01', product, 1, 20);
  await x.post('/records/2025/lock');
  await x.post('/purchases', { date: '2026-02-01', supplier: '', note: '', delivery: 0, lines: [{ itemId: wax, packs: M, size: M, unit: 'each', cost: c(12) }] });
  return x;
};

test('BTT14: the JSON file carries the figures a year was locked with', async () => {
  const x = await late(); const was = await x.get('/records/2025');
  expect(was.sum.cost).toBe(0);
  const { x: y } = opened(await text(x));
  expect(figures(await y.get('/records/2025'))).toEqual(figures(was));
  // Unlocked, it is worked out from the entries again, in both.
  for (const z of [x, y]) { await z.post('/records/2025/unlock', await z.get('/records/2025/unlock')); expect((await z.get('/records/2025')).sum.cost).toBe(c(12)); }
});

test('BTT14: a file from an earlier version, or with figures that make no sense, is locked with the figures as they are now', async () => {
  const x = await late();
  for (const spoil of [(l: any) => { delete l.figures; }, (l: any) => { l.figures = { sum: 3 }; }]) {
    const d = JSON.parse(await text(x)); d.lockedYears.forEach(spoil);
    const r = await opened(JSON.stringify(d)).x.get('/records/2025');
    expect(r.locked).toBe(TODAY); expect(r.sum.cost).toBe(c(12));
  }
});

/** The file the live version, 1.0.1, makes: it says which years are locked, not with what figures. */
const fromLive = async (x: Maker) => { const d = JSON.parse(await text(x)); d.lockedYears = d.lockedYears.map((l: any) => ({ year: l.year, locked: l.locked })); return JSON.stringify(d); };
const again = (x: Maker) => new Maker(TODAY, new Db(x.db.image()));
const years = async (x: Maker) => { const [a, b] = [await x.get('/records/2025'), await x.get('/records/2026')]; return { 2025: a.sum, 2026: b.sum }; };

test('a year whose locked figures were not in the file says so, also after a reload, in both backups, and until it is unlocked', async () => {
  const x = await late(); const { x: y, o } = opened(await fromLive(x));
  expect(o.reworked).toEqual([2025]); expect(opened(await text(x)).o.reworked).toEqual([]); expect(openBackup(x.db.image()).reworked).toEqual([]);
  expect((await x.get('/records/2025')).reworked).toBeUndefined();
  for (const z of [y, again(y), opened(await text(y)).x, new Maker(TODAY, openBackup(y.db.image()).db)]) expect(await z.get('/records/2025')).toMatchObject({ locked: TODAY, reworked: true });
  await y.post('/records/2025/unlock', await y.get('/records/2025/unlock')); await y.post('/records/2025/lock'); expect((await y.get('/records/2025')).reworked).toBeUndefined();
});

test('a shelf counted after the lock gives one and the same figure before and after a reload, the one of the .db backup', async () => {
  const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2025-01-01' });
  const wax = await x.material('Wax', 'each', { cost: c(2), qty: M }, '2025-01-01'); const { product } = await x.recipe('Candle', 1, 20, [[wax, 1, 'each']]);
  await x.sell('2025-05-01', product, 3, 20); await x.post('/records/2025/lock');
  await x.post('/counts', { date: '2026-03-01', lines: [{ itemId: wax, qty: 40 * M }] }); await x.sell('2026-04-01', product, 5, 20);
  const was = await years(x); const { x: y } = opened(await fromLive(x));
  const first = await years(y); expect(await years(again(y))).toEqual(first); expect(first).toEqual(was);
});

test('unlocking says first what the locked cost of goods is and what it becomes, and that changes nothing', async () => {
  const x = await late(); await x.sell('2026-03-01', null, 1, 5); await x.post('/records/2026/lock');
  const was = [await x.get('/records/2025'), await x.get('/records/2026')]; const late26 = was[1].sum.cost;
  const say = await x.get('/records/2025/unlock');
  expect(say.costs[0]).toEqual({ year: 2025, was: 0, now: c(12) }); expect(say.costs[1]).toMatchObject({ year: 2026, was: late26 });
  expect([await x.get('/records/2025'), await x.get('/records/2026')]).toEqual(was);
  expect((await x.get('/records/2026/unlock')).costs).toHaveLength(1);
  await x.post('/records/2025/unlock', await x.get('/records/2025/unlock'));
  for (const { year, now } of say.costs) expect((await x.get(`/records/${year}`)).sum.cost).toBe(now);
});

/** An import with stock on the shelf, in a year that is locked afterwards. */
const counted = async () => {
  const x = await maker('2025-12-20');
  const { importId } = await x.post('/imports/recipes', { date: '2025-12-20', stock: [{ key: 'wax', qty: 5 * M }], materials: [{ key: 'wax', name: 'Wax', unit: 'each', price: { cost: c(2), qty: M }, density: null }], recipes: [{ name: 'Candle', makes: 1, minutes: null, price: null, lines: [{ key: 'wax', amount: M, unit: 'each' }] }] });
  await x.post('/records/2025/lock'); x.today = TODAY;
  return { x, importId: importId as number };
};

test('BTXT4: an import that counted the shelf in a locked year is not undone', async () => {
  const { x, importId } = await counted(); const was = await x.get('/records/2026');
  const no = await x.post(`/imports/${importId}/undo`, {}, 409);
  expect(no.error.message).toContain('Your 2025 records are locked');
  expect(await x.get('/records/2026')).toEqual(was); expect((await x.state()).recipes).toHaveLength(1);
  await x.post('/records/2025/unlock', await x.get('/records/2025/unlock')); await x.post(`/imports/${importId}/undo`);
  expect((await x.state()).recipes).toEqual([]);
});

test('BTXT4: so is one that changed the price of a material the shop already had', async () => {
  const x = await maker('2025-12-20'); await x.material('Wax', 'each', { cost: c(1), qty: M }, '2025-12-19');
  const { importId } = await x.post('/imports/recipes', { date: '2025-12-20', materials: [{ key: 'wax', name: 'Wax', unit: 'each', price: { cost: c(2), qty: M }, density: null, replace: true }], recipes: [{ name: 'Candle', makes: 1, minutes: null, price: null, lines: [{ key: 'wax', amount: M, unit: 'each' }] }] });
  await x.sell('2025-12-20', null, 1, 20);
  await x.post('/records/2025/lock');
  await x.post(`/imports/${importId}/undo`, {}, 409);
  expect((await x.state()).items.find((i) => i.name === 'Wax')!.price).toEqual({ cost: c(2), qty: M });
});

test('BTXT4: a file opens even when nothing is left in a year that was locked', async () => {
  // Version 1.0.1 let the undo take the only entries of a locked year away, and people may have such files.
  const { x } = await counted(); const was = await x.get('/records/2025');
  const d = JSON.parse(await text(x)); Object.assign(d, { items: [], recipes: [], shelfEntries: [], prices: [] });
  const { name, currency, units, hourly, auto_make, records_start } = d.settings;
  d.shop = { name, currency, units, hourly, autoMake: !!auto_make, recordsStart: records_start };
  delete d.settings; delete d.records; delete d.format;
  const now = opened(JSON.stringify(d)); expect(now.o.shops).toHaveLength(1);
  expect((await now.x.get('/records/2025')).sum.end).toBe(was.sum.end);
  d.lockedYears.forEach((l: any) => { delete l.figures; });
  const old = await opened(JSON.stringify(d)).x.get('/records/2025');
  expect(old.locked).toBeTruthy(); expect(old.status).toBe('empty');
});

test('BTT11: unlocking says every year that opened', async () => {
  const x = await maker(TODAY); await x.patch('/shop', { recordsStart: '2024-01-01' });
  for (const y of [2024, 2025]) { await x.sell(`${y}-05-01`, null, 1, 5); await x.post(`/records/${y}/lock`); }
  expect((await x.post('/records/2024/unlock', await x.get('/records/2024/unlock'))).opened).toEqual([2024, 2025]);
});

test('BTT14: a backup says how new its last entry is', async () => {
  const x = await late();
  expect(opened(await text(x)).o.shops[0]!.newest).toBe('2026-02-01');
  expect(openBackup(x.db.image()).shops[0]!.newest).toBe('2026-02-01');
});
