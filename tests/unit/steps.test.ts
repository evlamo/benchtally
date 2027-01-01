/** "Show the math": the printed steps, done again with a calculator, give the printed results. */
import { expect, test, vi } from 'vitest';
import { money } from '../../shared/money.ts';
import type { Item, State } from '../../shared/types.ts';
import { toBase } from '../../shared/units.ts';
import type { View } from '../../client/store.tsx';
import { c, Maker, maker } from './maker.ts';

vi.stubGlobal('window', { addEventListener: () => {} }); // all the pages' code asks for when it is loaded
const { batchSteps, paySteps, viewRecipe } = await import('../../client/store.tsx');

const TODAY = '2026-06-15';
/** "1.25 lb x $47.00 / 15 lb" without its words, worked out. */
const again = (work: string): number => Number(new Function(`return ${work.replace(/(\d),(?=\d{3})/g, '$1').replace(/ x /g, ' * ').replace(/[^\d.*/ +-]/g, '')}`)());
const amount = (text: string): number => Number(text.replace(/[^\d.-]/g, ''));
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.00501;

/** Every step a calculator does not confirm. */
function wrong(v: View, byId: Map<number, Item>, hourly: number): string[] {
  const $ = (n: number, fine = false) => money(n, 'USD', { fine }); const off: string[] = [];
  const check = (what: string, got: number, value: string) => { if (!near(got, amount(value))) off.push(`${v.recipe.name}, ${what}: ${got} is not ${value}`); };
  const batch = batchSteps(v, byId, $); const lines = batch.slice(0, -2); const [one, each] = batch.slice(-2);
  for (const l of lines) check(l.label, again(l.work!), l.value!);
  check('One batch', lines.reduce((a, l) => a + amount(l.value!), 0), one!.value!);
  check('Materials for each', again(each!.work!), each!.value!);
  const pay = paySteps(v, $, hourly); const hour = pay.find((s) => s.label === 'Pay per hour');
  const kept = pay.findIndex((s) => s.label.endsWith('before your time'));
  check('Kept', Math.abs(pay.slice(0, kept).reduce((a, s) => a + amount(s.value!), 0)), pay[kept]!.value!);
  if (hour) check(`Pay per hour, ${hour.work}`, again(hour.work!), hour.value!);
  return off;
}
const all = (s: State) => { const byId = new Map(s.items.map((i) => [i.id, i])); return s.recipes.flatMap((r) => wrong(viewRecipe(r, s, byId), byId, s.shop.hourly)); };
const pack = (cost: number, size: number, unit: string) => ({ cost: c(cost), qty: toBase(c(size), unit) });

test('the steps of every sample product give the printed results', async () => {
  const x = new Maker(TODAY); await x.post('/sample');
  const s = await x.state(); expect(s.recipes.length).toBe(5);
  expect(all(s)).toEqual([]);
});

test('so do those of small, quick pieces: lip balm, 120 a batch', async () => {
  const x = await maker(TODAY);
  const balm = await x.material('Balm base', 'lb', pack(24.37, 2, 'lb')); const tube = await x.material('Tube', 'each', pack(23.99, 100, 'each'));
  await x.recipe('Lip balm', 120, 4, [[balm, 1.3, 'lb'], [tube, 120, 'each']], { minutes: c(50) });
  // The one a review found: $3.23 x 60 / 0.42 was printed for $464.58, and a calculator gives $461.43.
  const base = await x.material('Base', 'lb', pack(41.25, 50, 'lb')); const { id: feeId } = await x.post('/fees', { name: 'Craftplace', pct: c(0.065), perOrder: c(0.3), perItem: c(0.2) });
  await x.recipe('Lip balm 120', 120, 4, [[base, 2, 'lb']], { minutes: c(50), feeId });
  const s = await x.state(); expect(all(s)).toEqual([]);
  const v = viewRecipe(s.recipes.at(-1)!, s, new Map(s.items.map((i) => [i.id, i]))); expect(money(v.pay!.perHour!, 'USD')).toBe('$464.58');
  expect(paySteps(v, (n) => money(n, 'USD'), 0).find((l) => l.label === 'Pay per hour')!.work).toBe('$3.22625 x 60 / 0.416667 minutes');
});

test('and those of 300 made-up recipes', async () => {
  const x = await maker(TODAY); let seed = 7;
  const int = (a: number, b: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return a + (Math.floor(seed / 65536) % (b - a + 1)); };
  const wax = await x.material('Wax', 'lb', pack(47.13, 15, 'lb')); const oil = await x.material('Oil', 'oz', pack(24.49, 16, 'oz')); const jar = await x.material('Jar', 'each', pack(31.07, 24, 'each'));
  for (let i = 0; i < 300; i++) await x.recipe(`Made up ${i}`, int(3, 48), int(8, 80) / 2, [[wax, int(1, 60) / 8, 'lb'], [oil, int(1, 90) / 4, 'oz'], [jar, int(3, 48), 'each']], { minutes: c(int(4, 36) * 5) });
  expect(all(await x.state())).toEqual([]);
});
