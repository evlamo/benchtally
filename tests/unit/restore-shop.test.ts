import { expect, test } from 'vitest';
import { openBackup } from '../../backend/restore.ts';
import { exportAll } from '../../backend/export.ts';
import { Maker, maker, c } from './maker.ts';

const today = '2026-06-15';
const restore = (data: unknown) => new Maker(today, openBackup(new TextEncoder().encode(JSON.stringify(data))).db);
const buy = (x: Maker, itemId: number) => x.post('/purchases', { date: '2026-01-02', supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: c(1), size: c(10), unit: 'each', cost: c(25) }] });

for (const locks of [1, 2, 3]) test(`a changed price cancels the entire unlock of ${locks} years`, async () => {
  const x = await maker(today); await x.patch('/shop', { recordsStart: '2023-01-01' });
  const jar = await x.material('Jar', 'each'); const { product } = await x.recipe('Candle', 1, 18, [[jar, 1, 'each']]);
  const url = '/records/2023/unlock';
  for (let n = 1; n <= locks; n++) { await x.sell(`${2022 + n}-02-01`, product, n, 18); await x.post(`/records/${2022 + n}/lock`); }
  const was = await x.get(url); await buy(x, jar);
  const before = x.db.image(); await x.post(url, was, 409); expect(x.db.image()).toEqual(before);
  const next = await x.get(url); expect(next.costs.map((v: {now: number}) => v.now)).toEqual([c(2.5), c(5), c(7.5)].slice(0, locks));
  await x.post('/records/2026/lock'); await x.post(url, next, 409); await x.post(url, {}, 409);
  const final = await x.get(url); expect(final.costs).toHaveLength(locks + 1);
  expect((await x.post(url, final)).opened).toEqual(final.costs.map((v: {year: number}) => v.year));
});

test('both files flag locked totals that do not add up', async () => {
  const x = await maker(today); await x.post('/records/2025/lump', { kind: 'purchases', value: c(40) }); await x.post('/records/2025/lock');
  const doc = await x.get('/export/everything.json'); const figures = doc.lockedYears[0].figures;
  figures.sum.cost = c(999); x.db.run('UPDATE year_locks SET snapshot = ?', JSON.stringify(figures));
  for (const z of [restore(doc), new Maker(today, openBackup(x.db.image()).db), x]) {
    expect(await z.get('/records/2025')).toMatchObject({ reworked: true, inconsistent: true, sum: { cost: c(40) } });
    expect((await z.get('/records/2025/unlock')).costs[0].was).toBe(c(40));
  }
});

const shop = async () => {
  const x = await maker(today); await x.patch('/shop', { recordsStart: '2025-01-01' });
  const tin = await x.material('Tin', 'each'); await buy(x, tin);
  const { product, id } = await x.recipe('Balm', 1, 18, [[tin, 1, 'each']]);
  const body = { fingerprint: 'sheet', columns: { price: 2 }, channel: 'Stall', feeId: null, match: [{ label: 'Balm', itemId: product }], orders: [{ key: 'o:91', order: '91', date: '2026-02-02', postage: c(6), discount: c(3), fee: null, refund: 0, lines: [{ label: 'Balm', qty: 2, price: c(9) }] }] };
  await x.post('/imports/sales', body); await x.patch('/shop', { autoMake: false });
  return { x, body, tin, product, id };
};

test('a restored imported sale is a repeat', async () => {
  const { x, body } = await shop(); const y = restore(exportAll(x.db, 1));
  expect(await y.post('/imports/sales', body)).toMatchObject({ added: 0, repeats: 1 });
  expect((await y.get('/sales')).sales).toMatchObject([{ total: c(21) }]);
});

test('old JSON has no import keys but still identifies numbered orders by shop', async () => {
  const { x, body } = await shop(); const d = exportAll(x.db, 1);
  const y = restore({ ...d, format: undefined, records: undefined, shop: { ...d.settings, autoMake: true, recordsStart: '2025-01-01' } });
  expect(await y.post('/imports/sales', body)).toMatchObject({ added: 0, repeats: 1 });
  const other = { ...body, channel: 'Other' };
  const { version, possible } = await y.post('/imports/sales/check', other);
  expect(possible).toHaveLength(1);
  expect(await y.post('/imports/sales', { ...other, version, different: true })).toMatchObject({ added: 1, repeats: 0 });
});

test('JSON omits deleted entries and their lines, not current notes, locked costs or repeat checks', async () => {
  const { x, tin, product, id, body } = await shop(); const date = '2026-03-01'; const note = 'removed text';
  await x.sell(date, product, 1, 5, { note: 'kept text' });
  const sale = await x.sell(date, null, 1, 9, { note, orderNo: 'removed number', lines: [{ itemId: null, label: 'removed label', qty: 1, price: c(9) }] });
  const purchase = await x.post('/purchases', { date, supplier: 'removed supplier', delivery: 0, note, lines: [{ itemId: tin, packs: c(1), size: c(1), unit: 'each', cost: c(5) }] });
  const batch = await x.post('/batches', { date, recipeId: id, made: 1, planned: 1, note });
  const move = await x.post('/moves', { date, itemId: tin, type: 'gift', qty: c(1), note });
  for (const path of [`sale/${sale}`, `purchase/${purchase.id}`, `batch/${batch.id}`, `move/${move.id}`]) await x.del(`/entries/${path}`);
  const extra = await x.recipe('Cup', 1, 2, [[tin, 1, 'each']], { note }); await x.del(`/recipes/${extra.id}`);
  await x.post('/records/2026/lock');
  const doc = await x.get('/export/everything.json');
  expect(JSON.stringify(doc)).not.toContain('removed'); expect(JSON.stringify(doc)).toContain('kept text');
  expect(doc.purchaseLines).toHaveLength(1); expect(doc.records.purchase_lines).toHaveLength(1);
  const y = restore(doc); const db = new Maker(today, openBackup(x.db.image()).db);
  expect(db.db.get('SELECT note FROM sales WHERE id = ?', sale)?.note).toBe(note);
  for (const z of [db, y]) {
    expect((await z.state()).items).toEqual((await x.state()).items);
    expect(await z.get('/records/2026')).toEqual(await x.get('/records/2026'));
    expect(await z.get('/sales')).toEqual(await x.get('/sales'));
    expect((await z.post('/imports/sales/check', { keys: [body.orders[0]!.key] })).known).toEqual(['o:91']);
  }
});

test('undo after JSON restore cannot take a new count in place of a deleted one', async () => {
  const x = await maker(today);
  const { importId } = await x.post('/imports/recipes', {
    date: today, materials: [{ key: 'wax', name: 'Wax', unit: 'each', price: { cost: c(2), qty: c(1) }, density: null }],
    recipes: [{ name: 'Bar', makes: 1, minutes: null, price: null, lines: [{ key: 'wax', amount: c(1), unit: 'each' }] }],
    stock: [{ key: 'wax', qty: c(6) }],
  });
  const move = x.db.get('SELECT id, item_id FROM moves')!; await x.del(`/entries/move/${move.id}`);
  const y = restore(exportAll(x.db, 1));
  await y.post('/counts', { date: today, lines: [{ itemId: move.item_id, qty: c(4) }] });
  await y.post(`/imports/${importId}/undo`, {}, 409); expect((await y.state()).counts.moves).toBe(1);
});

test('making on a past sale is not decided by the current setting', async () => {
  const { x } = await shop(); const y = restore(exportAll(x.db, 1));
  expect((await y.state()).items).toEqual((await x.state()).items);
});

test('both backups give the same shop field by field, including the position of sales among counts', async () => {
  const { x, tin, id, product } = await shop();
  await x.post('/fees', { name: 'Market', pct: c(0.05), perOrder: c(1), perItem: 0 });
  await x.material('Wax', 'g', { cost: c(7), qty: c(15) }, '2026-01-01');
  await x.post('/batches', { date: '2026-02-02', recipeId: id, planned: 2, made: 2, note: 'Test' });
  await x.sell('2026-02-02', product, 1, 5, { refund: c(1) });
  await x.post('/counts', { date: '2026-02-02', lines: [{ itemId: tin, qty: c(6) }] });
  await x.post('/records/2025/lump', { kind: 'closing', value: c(5) }); await x.post('/records/2025/lock');
  const a = openBackup(x.db.image()).db; const b = restore(exportAll(x.db, 1)).db;
  for (const t of ['items', 'recipes', 'recipe_lines', 'purchases', 'purchase_lines', 'batches', 'moves', 'price_notes', 'fee_sets', 'lumps', 'listing_names', 'imports', 'column_maps', 'sales', 'sale_lines', 'year_locks']) {
    const rows = (db: typeof a) => db.all(`SELECT * FROM ${t} ORDER BY rowid`);
    expect(rows(a), t).not.toHaveLength(0); expect(rows(b), t).toEqual(rows(a));
  }
  const first = exportAll(a, 1); const second = exportAll(b, 1);
  expect(first).not.toHaveProperty('shop'); // 1.0.1 refuses this format.
  expect({ ...second, exported: first.exported }).toEqual(first);
});
