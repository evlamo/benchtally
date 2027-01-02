import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { headingRole } from '../../shared/import/layout.ts';
import { NO_FIXES, readSheet, type Draft, type Fixes } from '../../shared/import/read.ts';

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const quiet = (text: string, ...want: number[]) => { const d = read(text); expect(kinds(d), text).toEqual([]); expect(d.recipes.map((r) => two(r.batch)), text).toEqual(want); return d; };

// 500 g at 8.00, 200 g at 12.00 and 100 g at 20.00 come to 8.40 when the prices are for a kilo.
const candle = (head: string) => `Rose candle (makes 10)\nIngredient|Amount used|${head}\nSoy wax|500 g|8.00\nShea butter|200 g|12.00\nBeeswax|100 g|20.00`;

describe('F7: what a price heading says the price is for', () => {
  it('keeps the unit beside a note in brackets', () => {
    for (const head of ['Cost per kg ($)', 'Cost (USD) per kg', 'Cost per kg (incl. VAT)', 'Cost/kg [EUR]', 'Cost ($/kg)', 'Cost (USD) (per kg)']) quiet(candle(head), 8.4);
  });
  it('keeps the unit when more words follow it', () => {
    for (const head of ['Cost per kg incl VAT', 'Cost per kg, USD', 'Cost per kg - 2026', 'Cost per one kg', 'Cost per kg (average)']) quiet(candle(head), 8.4);
  });
  it('keeps the quantity beside a note', () => {
    quiet(candle('Cost per 100g ($)'), 84);
    quiet(candle('Cost ($) per 100 g'), 84);
    quiet(candle('Cost per 2 kg bag incl tax'), 4.2);
  });
  it('reads fractions and halves', () => {
    for (const head of ['Cost per 1/2 kg', 'Cost per ½ kg', 'Cost/1/2 kg', 'Cost per half kg', 'Cost (per 1/2 kg)']) quiet(candle(head), 16.8);
    quiet(candle('Cost per 1 1/4 kg'), 6.72);
    quiet(candle('Cost per 1/4 kg ($)'), 33.6);
  });
  it('reads units of two words after a quantity', () => {
    const spray = (head: string) => `Room spray (makes 4)\nIngredient|Amount used|${head}\nAlcohol|20 fl oz|$4.00\nWater|10 fl oz|$2.00`;
    // 20 at 0.40 and 10 at 0.20.
    for (const head of ['Cost per 10 fl oz', 'Cost per 10 fl. oz. bottle', 'Cost per 10 fluid ounces ($)']) quiet(spray(head), 10);
    quiet(spray('Cost per fl oz ($)'), 100);
  });
  it('still takes "Cost per bottle" for a pack when a note follows', () => {
    expect(headingRole('Cost per bottle incl tax')).toEqual({ role: 'packPrice', unit: null });
    expect(kinds(read(candle('Cost per bottle incl tax')))).toEqual(['costMeaning']);
  });
  it('reads the same headings on a row of prices in a grid', () => {
    const grid = (head: string) => `Product|Makes|Olive (g)|Lye (g)\n${head}||$8.00|$10.00\nRose|10|500|100\nMint|8|250|50`;
    quiet(grid('Price per kg'), 5, 2.5);
    quiet(grid('Cost per 100 g ($)'), 50, 25);
    quiet(grid('Price per 1/2 kg'), 10, 5);
  });
  it('asks what the price is for when the heading names an amount that cannot be read', () => {
    for (const head of ['Cost per 10-20 g', 'Cost per 2 tons', 'Cost per ton', 'Cost per 0 g', 'Cost per 1k', 'Cost per kg (per lb)']) {
      const d = read(candle(head)); expect(kinds(d), head).toEqual(['priceFor']);
      expect(d.questions[0]!.text).toContain(head); expect(d.recipes[0]!.complete).toBe(false);
    }
    const text = candle('Cost per 10-20 g'); const q = read(text).questions[0]!; if (q.kind !== 'priceFor') throw new Error('wrong question');
    expect(q.unit).toBe('g');
    // 500 g at 8.00 for 200 g is 20.00, then 12.00 and 10.00.
    const d = read(text, { priceFor: { [q.heading]: { n: 200_000_000, unit: 'g' } } });
    expect(kinds(d)).toEqual([]); expect(two(d.recipes[0]!.batch)).toBe(42);
  });
  it('asks the same for a row of prices in a grid', () => {
    const text = 'Product|Makes|Olive (g)|Lye (g)\nPrice per 10-20 g||$8.00|$10.00\nRose|10|500|100\nMint|8|250|50';
    const d = read(text); expect(kinds(d)).toEqual(['priceFor']); const q = d.questions[0]!; if (q.kind !== 'priceFor') throw new Error('wrong question');
    const done = read(text, { priceFor: { [q.heading]: { n: 1_000_000, unit: 'kg' } } });
    expect(kinds(done)).toEqual([]); expect(done.recipes.map((r) => two(r.batch))).toEqual([5, 2.5]);
  });
});
