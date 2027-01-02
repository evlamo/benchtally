import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, type Draft, type Fixes } from '../../shared/import/read.ts';

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
// 4.00 + 3.00 + 1.20 = 8.20 a batch.
const BODY = 'Ingredient|Amount used|Cost per kg\nOlive oil|500 g|$8.00\nCoconut oil|300 g|$10.00\nLye|100 g|$12.00';
/** How many are made is asked, with nothing filled in. */
const asks = (text: string) => {
  const d = read(text); expect(kinds(d), text).toEqual(['makes']);
  expect(d.questions.map((q) => (q.kind === 'makes' ? q.suggest : 0)), text).toEqual(d.recipes.map(() => null));
  return d;
};
const both = (row: string) => [`Lavender soap\n${row}\n${BODY}`, `Lavender soap\n${BODY}\n${row}`];
const column = (head: string, a = '45', b = '30') => `Product|${head}|Ingredient|Amount used|Cost per kg\nLavender soap|${a}|Olive oil|500 g|$8.00\nLavender soap|${a}|Coconut oil|300 g|$10.00\nRose soap|${b}|Olive oil|400 g|$8.00\nRose soap|${b}|Lye|100 g|$12.00`;
const grid = (row: string) => `Ingredient|Rose soap|Mint soap|Cost per kg\nOlive oil|500 g|400 g|$8.00\nLye|100 g|50 g|$12.00\n${row}`;

describe('F9: only a number of products is how many a batch makes', () => {
  it('a measure in the label of a row is no count', () => {
    for (const row of ['Batch weight (g)|1000', 'Batch size (g)|1000', 'Yield (g)|1000', 'Yield [grams]|1000', 'Batch size in grams|1000', 'Batch size, g|1000', 'Yield (L)|2', 'Batch volume (ml)|500', 'Batch weight|1000', 'Yield (g): 1000', 'Batch weight (g): 1000'])
      for (const text of both(row)) expect(two(asks(text).recipes[0]!.batch), text).toBe(8.2);
  });
  it('a measure in the label is what the batch weighs', () => {
    const balm = (row: string) => `Shea balm (makes 10)\n${row}\nIngredient|%|Price per kg\nShea butter|60%|$14.00\nSunflower oil|30%|$10.00\nBeeswax|10%|$20.00`;
    // 300 g at 14.00, 150 g at 10.00 and 50 g at 20.00.
    for (const row of ['Batch weight (g)|500', 'Yield (g)|500', 'Total weight (g)|500', 'Batch size (kg)|0.5', 'Yield (g): 500', 'Batch weight (g): 500']) {
      const d = read(balm(row)); expect(kinds(d), row).toEqual([]); expect(two(d.recipes[0]!.batch), row).toBe(6.7);
    }
  });
  it('a percentage is no count', () => {
    for (const row of ['Yield: 90%', 'Yield 90 %', 'Yield: 90 percent', 'Yield (%)|90', 'Yield %|90', 'Yield percentage|90', 'Yield|90%']) for (const text of both(row)) asks(text);
    asks(`Lavender soap (yield 90%)\n${BODY}`);
  });
  it('fluid ounces and liters after "makes" are no count', () => {
    for (const size of ['32 fl oz', '32 fl. oz.', '16 fluid ounces', '2 L', '2L']) {
      asks(`Lavender spray (makes ${size})\n${BODY}`);
      for (const text of both(`Makes ${size}`)) asks(text);
    }
    for (const text of both('Yield: 32 fl oz')) asks(text);
  });
  it('time in the label of a row is labor', () => {
    for (const text of both('Batch time (min)|45')) expect(asks(text).recipes[0]!.minutes, text).toBe(45_000_000);
    for (const text of both('Hrs per batch|2')) expect(asks(text).recipes[0]!.minutes, text).toBe(120_000_000);
    asks(`Lavender soap\nBatch time|45\n${BODY}`);
  });
  it('time in a column heading is labor', () => {
    for (const head of ['Minutes per batch', 'Time per batch', 'Mins per batch', 'Labor per batch (min)']) expect(asks(column(head)).recipes.map((r) => r.minutes), head).toEqual([45_000_000, 30_000_000]);
    expect(asks(column('Hours per batch', '2', '1')).recipes.map((r) => r.minutes)).toEqual([120_000_000, 60_000_000]);
  });
  it('a measure or a percentage in a column heading is no count', () => {
    for (const head of ['Yield (g)', 'Batch size (g)', 'Makes (kg)', 'Yield in grams', 'Yield weight', 'Grams per batch', 'Yield (%)', 'Yield percentage']) asks(column(head));
    const d = read('Product|Yield (g)|Ingredient|%|Cost per kg\nBalm|500|Shea|60%|$10.00\nBalm|500|Oil|40%|$20.00\nScrub|1000|Shea|50%|$10.00\nScrub|1000|Oil|50%|$20.00', { makes: { balm: 10, scrub: 10 } });
    expect(kinds(d)).toEqual([]); expect(d.recipes.map((r) => two(r.batch))).toEqual([7, 15]);
  });
  it('the same holds for rows of a grid', () => {
    for (const row of ['Yield (g)|600|450|', 'Yield (%)|90|80|', 'Batch weight (g)|600|450|']) {
      const d = read(grid(row)); expect(d.recipes.map((r) => [r.makes, two(r.batch)]), row).toEqual([[1, 5.2], [1, 3.8]]);
    }
    expect(read(grid('Batch time (min)|60|45|')).recipes.map((r) => [r.makes, r.minutes])).toEqual([[1, 60_000_000], [1, 45_000_000]]);
  });
  it('counts written with their things still count', () => {
    for (const row of ['Yield (bars)|10', 'Batch size (units)|10', 'Makes 10 in total', 'Yield: 10 bars (100 g each)', 'Makes 10 (90% yield)']) expect(read(`Lavender soap\n${row}\n${BODY}`).recipes[0]!.makes, row).toBe(10);
    const d = read(column('Units per batch', '10', '4')); expect(kinds(d)).toEqual([]); expect(d.recipes.map((r) => two(r.each))).toEqual([0.7, 1.1]);
  });
});
