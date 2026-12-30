/** "Saved" is only said when what was typed is what the shop has. */
import { expect, test } from 'vitest';
import { M } from '../../shared/money.ts';
import { c, maker } from './maker.ts';

const TODAY = '2026-06-15';
const recipe = (name: string, cost: number, more: object = {}) => ({
  name, makes: 1, waste: 0, minutes: null, price: null, postage: 0, feeId: null, note: '',
  lines: [{ itemId: 0, add: { name: 'Fig oil', unit: 'each', price: { cost: c(cost), qty: M }, date: TODAY }, amount: M, unit: 'each' }], ...more,
});

test('BTC2: a new recipe and its new materials are saved together, or not at all', async () => {
  const x = await maker(TODAY);
  await x.recipe('Fig candle', 1, null, []);
  // Refused for its name, with the price typed ten times too high. Nothing of it stays behind.
  const no = await x.raw('POST', '/recipes', recipe('Fig candle', 300), { 'idempotency-key': 'one press' });
  expect(no.status).toBe(409);
  expect((await no.json() as { error: { message: string } }).error.message).toBe('You already have a product called Fig candle.');
  expect((await x.state()).items.filter((i) => i.kind === 'material')).toEqual([]);
  // Name and price are put right, and the same form is saved again.
  const yes = await x.raw('POST', '/recipes', recipe('Fig candle, large', 30), { 'idempotency-key': 'one press' });
  expect(yes.status).toBe(200);
  const s = await x.state(); const oil = s.items.find((i) => i.name === 'Fig oil')!;
  expect(oil.price).toEqual({ cost: c(30), qty: M });
  expect(s.recipes.find((r) => r.name === 'Fig candle, large')!.lines[0]!.itemId).toBe(oil.id);
});

test('BTC2: the same goes for a recipe that is changed', async () => {
  const x = await maker(TODAY);
  await x.recipe('Fig candle', 1, null, []); const { id } = await x.recipe('Plain candle', 1, null, []);
  await x.patch(`/recipes/${id}`, recipe('Fig candle', 300), 409);
  expect((await x.state()).items.filter((i) => i.kind === 'material')).toEqual([]);
  await x.patch(`/recipes/${id}`, recipe('Plain candle', 30));
  expect((await x.state()).items.find((i) => i.name === 'Fig oil')!.price!.cost).toBe(c(30));
  await x.patch(`/recipes/${id}`, { ...recipe('Plain candle', 30), lines: [{ itemId: 0, amount: M, unit: 'each' }] }, 404);
});

test('BTC2: a second try with other numbers is not answered with the first one', async () => {
  const x = await maker(TODAY);
  const send = (value: number) => x.raw('POST', '/records/2026/lump', { kind: 'opening', value: c(value), extraOk: false }, { 'idempotency-key': 'one press-opening' });
  expect((await send(300)).status).toBe(200); expect((await send(30)).status).toBe(200);
  expect((await x.get('/records/2026')).sum.start).toBe(c(30));
  // The very same request twice is still one entry.
  const buy = { itemId: await x.material('Wax', 'each'), type: 'waste', date: TODAY, qty: M, note: '' };
  for (let i = 0; i < 2; i++) expect((await x.raw('POST', '/moves', buy, { 'idempotency-key': 'twice' })).status).toBe(200);
  expect((await x.state()).counts.moves).toBe(1);
});

test('BTC3: a price that came from a purchase is not "corrected" by changing an older one', async () => {
  const x = await maker(TODAY);
  const wax = await x.material('Wax', 'each', { cost: c(5), qty: M }, '2026-01-02');
  const { id } = await x.post('/purchases', { date: '2026-02-01', supplier: '', note: '', delivery: 0, lines: [{ itemId: wax, packs: M, size: M, unit: 'each', cost: c(200) }] });
  const item = async () => (await x.state()).items.find((i) => i.id === wax)!;
  expect((await item()).priceFrom).toEqual({ kind: 'purchase', id });
  const no = await x.patch(`/materials/${wax}`, { price: { cost: c(20), qty: M, fix: true }, date: TODAY }, 409);
  expect(no.error.message).toContain('came from something you bought');
  // The older price is still what it was: a purchase taken away shows it.
  await x.del(`/entries/purchase/${id}`);
  expect((await item()).price).toEqual({ cost: c(5), qty: M }); expect((await item()).priceFrom).toBeNull();
  await x.patch(`/materials/${wax}`, { price: { cost: c(6), qty: M, fix: true }, date: TODAY });
  expect((await item()).price!.cost).toBe(c(6));
});

test('BTC3: a price that came from starting stock is corrected there too', async () => {
  const x = await maker(TODAY);
  const wax = await x.material('Wax', 'each');
  const { id } = await x.post('/openings', { itemId: wax, qty: 2 * M, value: c(400) });
  expect((await x.state()).items.find((i) => i.id === wax)!.priceFrom).toEqual({ kind: 'move', id });
  await x.patch(`/materials/${wax}`, { price: { cost: c(20), qty: M, fix: true }, date: TODAY }, 409);
});
