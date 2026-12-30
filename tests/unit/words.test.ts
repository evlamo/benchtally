/** Small faults of the full audit where the words, a limit or a refusal was wrong. */
import { expect, test } from 'vitest';
import { M } from '../../shared/money.ts';
import { c, maker } from './maker.ts';

const TODAY = '2026-06-15';

test('BTE3: a batch can be corrected after its recipe is deleted, but not moved to a deleted recipe', async () => {
  const x = await maker(TODAY); const wax = await x.material('Wax', 'each', { cost: c(2), qty: M });
  const pine = await x.recipe('Pine', 1, 20, [[wax, 1, 'each']]); const fig = await x.recipe('Fig', 1, 20, [[wax, 1, 'each']]);
  const batch = { date: TODAY, planned: 2, made: 2, note: '' };
  const { id } = await x.post('/batches', { ...batch, recipeId: pine.id }); const other = await x.post('/batches', { ...batch, recipeId: fig.id });
  await x.del(`/recipes/${pine.id}`);
  await x.patch(`/batches/${id}`, { ...batch, recipeId: pine.id, planned: 3, made: 3, note: 'Second pour' });
  expect(await x.get(`/batches/${id}`)).toMatchObject({ planned: 3, made: 3, note: 'Second pour', recipeId: pine.id });
  await x.patch(`/batches/${other.id}`, { ...batch, recipeId: pine.id }, 404);
});

test('BTXT12: a note that is too long is told how long it may be', async () => {
  const x = await maker(TODAY); const wax = await x.material('Wax', 'each', { cost: c(2), qty: M });
  const move = (note: string) => ({ type: 'waste', date: TODAY, itemId: wax, qty: M, note });
  await x.post('/moves', move('a'.repeat(500)));
  expect((await x.post('/moves', move('a'.repeat(501)), 400)).error.message).toBe('The note is too long. It can have 500 characters.');
});

test('BTXT12: a recipe that an import accepts can be edited afterwards', async () => {
  const x = await maker(TODAY); const many = Array.from({ length: 230 }, (_, i) => `m${i}`);
  const { recipes } = await x.post('/imports/recipes', {
    date: TODAY, materials: many.map((key) => ({ key, name: `Bead ${key}`, unit: 'each', price: { cost: c(1), qty: M }, density: null })),
    recipes: [{ name: 'Necklace', makes: 1, minutes: null, price: null, lines: many.map((key) => ({ key, amount: M, unit: 'each' })) }],
  });
  const r = (await x.state()).recipes.find((y) => y.id === recipes[0])!;
  await x.patch(`/recipes/${r.id}`, { name: 'Long necklace', makes: 1, waste: 0, minutes: null, price: null, postage: 0, feeId: null, note: '', lines: r.lines.map(({ itemId, amount, unit }) => ({ itemId, amount, unit })) });
  expect((await x.state()).recipes[0]!.name).toBe('Long necklace');
});

test('BTXT17: the year file says that discounts are not taken off the sales', async () => {
  const x = await maker(TODAY); await x.sell(TODAY, null, 1, 18, { discount: c(5) });
  const file = await (await x.raw('GET', '/export/year/2026/summary.csv')).text();
  expect(file).toContain('"Item sales before fees, postage, refunds and discounts",18');
});
