/** What an undo or a delete takes away is said first, and nothing else goes with it. */
import { expect, test } from 'vitest';
import { needsLook } from '../../shared/edit.ts';
import { M } from '../../shared/money.ts';
import { c, maker, type Maker } from './maker.ts';

const TODAY = '2026-06-15';
const HEAD = { date: 0, product: 1, price: 2 };
const sales = (label: string, itemId: number | null, columns: object = HEAD, key = 'o:1') => ({
  fingerprint: 'heads', columns, channel: '', feeId: null, match: [{ label, itemId }],
  orders: [{ key, order: key, date: '2026-05-04', lines: [{ label, qty: 1, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null }],
});
async function different(x: Maker, body: ReturnType<typeof sales>) {
  const { version, possible } = await x.post('/imports/sales/check', body);
  expect(possible).toHaveLength(1);
  return x.post('/imports/sales', { ...body, version, different: true });
}
const sheet = (...names: string[]) => ({
  date: TODAY, materials: [{ key: 'wax', name: 'Wax', unit: 'each', price: { cost: c(2), qty: M }, density: null }],
  recipes: names.map((name) => ({ name, makes: 1, minutes: null, price: null, lines: [{ key: 'wax', amount: M, unit: 'each' }] })),
});
const kept = async (x: Maker) => ({ columns: (await x.get('/column-map/heads')).columns, names: x.db.all('SELECT label_key, item_id FROM listing_names') });

test('BTC1: the last sales import can be undone until the next one, not only right after it', async () => {
  const x = await maker(TODAY);
  expect((await x.state()).lastSales).toBeNull();
  const first = await x.post('/imports/sales', sales('Balm', null));
  await x.sell(TODAY, null, 1, 5);
  expect((await x.state()).lastSales).toEqual({ id: first.importId, sales: 1, date: TODAY });
  const second = await different(x, sales('Balm', null, HEAD, 'o:2'));
  expect((await x.state()).lastSales!.id).toBe(second.importId);
  await x.post(`/imports/${second.importId}/undo`); await x.post(`/imports/${first.importId}/undo`);
  expect((await x.state()).lastSales).toBeNull(); expect((await x.state()).counts.sales).toBe(1);
});

test('BTE2: an undone sales import is not remembered, and what was remembered before it comes back', async () => {
  const x = await maker(TODAY); const a = await x.recipe('Balm', 1, 18, []); const b = await x.recipe('Soap', 1, 18, []);
  const wrong = await x.post('/imports/sales', sales('Tin', b.product, { date: 1, product: 0, price: 2 }));
  await x.post(`/imports/${wrong.importId}/undo`);
  expect(await kept(x)).toEqual({ columns: null, names: [] });
  await x.post('/imports/sales', sales('Tin', a.product));
  const again = await different(x, sales('Tin', b.product, { date: 1, product: 0, price: 2 }, 'o:2'));
  await x.post(`/imports/${again.importId}/undo`);
  expect(await kept(x)).toEqual({ columns: HEAD, names: [{ label_key: 'tin', item_id: a.product }] });
  // A match the maker has changed by hand since then is theirs, and stays.
  const third = await different(x, sales('Tin', b.product, HEAD, 'o:3'));
  x.db.run('UPDATE listing_names SET item_id = ?', a.product);
  await x.post(`/imports/${third.importId}/undo`);
  expect((await kept(x)).names).toEqual([{ label_key: 'tin', item_id: a.product }]);
});

test('BTT13: the state says how many of the imported recipes were changed since', async () => {
  const x = await maker(TODAY); const { recipes } = await x.post('/imports/recipes', sheet('One', 'Two', 'Three'));
  expect((await x.state()).lastImport).toMatchObject({ recipes: 3, changed: 0 });
  await x.post(`/recipes/${recipes[0]}/price`, { price: c(9) });
  expect((await x.state()).lastImport).toMatchObject({ recipes: 3, changed: 1 });
  // An import from an earlier version did not write down how its recipes looked.
  x.db.run("UPDATE imports SET detail = json_remove(detail, '$.marks')");
  expect((await x.state()).lastImport).toMatchObject({ recipes: 3, changed: null });
});

test('BTT13: undoing an import leaves a fee set that another recipe uses', async () => {
  const x = await maker(TODAY); const s = sheet('One');
  const { importId } = await x.post('/imports/recipes', { ...s, recipes: [{ ...s.recipes[0], fee: { name: 'Market', pct: 100_000, perOrder: 0, perItem: 0 } }] });
  const fee = (await x.state()).fees.find((f) => f.name === 'Market')!.id;
  const mine = await x.recipe('Mine', 1, 10, [], { feeId: fee });
  await x.post(`/imports/${importId}/undo`);
  expect((await x.state()).recipes.find((r) => r.id === mine.id)!.feeId).toBe(fee);
});

test('NEW1: a fee set in use is not deleted before the maker has seen which recipes lose it', async () => {
  const x = await maker(TODAY); const { id: fee } = await x.post('/fees', { name: 'Market', pct: 100_000, perOrder: 0, perItem: 0, isDefault: false });
  await x.recipe('Balm', 1, 18, [], { feeId: fee });
  const no = await x.del(`/fees/${fee}`, 409);
  expect(no.error.message).toBe('Balm uses these fees and would have none.');
  expect((await x.state()).recipes[0]!.feeId).toBe(fee);
  await x.recipe('Soap', 1, 18, [], { feeId: fee });
  // Told about one recipe, while there are two by now.
  expect((await x.do('DELETE', `/fees/${fee}`, { recipes: 1 }, 409)).error.message).toBe('Balm and Soap use these fees and would have none.');
  await x.do('DELETE', `/fees/${fee}`, { recipes: 2 });
  expect((await x.state()).recipes.map((r) => r.feeId)).toEqual([null, null]);
});

test('BTT12: an entry that moves an earlier year is shown before it is saved', () => {
  const none = { salesChanged: 0, costBefore: 0, costAfter: 0, below: [] };
  expect(needsLook({ ...none, years: [{ year: 2025, before: 0, after: 3 }] }, TODAY)).toBe(true);
  expect(needsLook({ ...none, years: [{ year: 2026, before: 0, after: 3 }] }, TODAY)).toBe(false);
  expect(needsLook({ ...none, years: [] }, TODAY)).toBe(false);
  expect(needsLook({ ...none, salesChanged: 1, years: [] }, TODAY)).toBe(true);
  expect(needsLook({ ...none, below: ['Wax'], years: [] }, TODAY)).toBe(true);
});
