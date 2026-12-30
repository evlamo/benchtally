import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { planNeeds, type Stocked } from '../../shared/plan.ts';
import type { RecipeLike } from '../../shared/recipe.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { headingRole } from '../../shared/import/layout.ts';
import { SHEETS } from './more-sheets-3.ts';
import { answerCost, NO_FIXES, readSheet, type Draft, type Fixes } from '../../shared/import/read.ts';

// The third independent review. Costs were worked out by hand there, or here for the variations.

const load = (text: string): Grid => { const s = splitText(text.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n')); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const asks = (d: Draft) => d.questions.map((q) => q.kind);
const quiet = (d: Draft) => { expect(d.questions.map((q) => q.text)).toEqual([]); expect(d.unread).toEqual([]); expect(d.recipes.every((r) => r.complete)).toBe(true); };

const FIG = `Product|Makes|Material|Used|Unit|Price|Per
Fig candle|6|Soy wax|3|lb|$32.00|10 lb
||Fragrance|3|oz|$24.00|16 oz
||Jar|6|ea|$36.00|24`;
const LIST = `Material|Price|Per
Wax|$32.00|10 lb
Scent|$24.00|16 oz
Jar|$36.00|24
||
Fig (makes 6)||
Wax|3 lb|
Scent|3 oz|
Jar|6|`;
const CARDS = `Item|Component|Used|Price|Per
Card set|Cardstock sheet|2|$12.00|100 sheets
|Envelope|4|$22.00|100
|Kraft band|1|$3.00|10
|Sticker|1|$4.00|100`;

describe('F1: what a price is for', () => {
  it.each(['Per', 'For', 'Quantity purchased', 'Sold by', 'Pack size', 'Price per', 'Per how many', 'You get'])('reads the pack beside the price under "%s"', (heading) => {
    const d = read(FIG.replace('|Per\n', `|${heading}\n`)); quiet(d); expect(got(d)).toEqual([['Fig candle', 6, 23.1]]);
  });
  it('reads it in a price list above the recipes', () => { const d = read(LIST); quiet(d); expect(got(d)).toEqual([['Fig', 6, 23.1]]); });
  it('still reads a plain unit under Per', () => {
    const d = read(FIG.replace('$32.00|10 lb', '$3.20|lb').replace('$24.00|16 oz', '$1.50|oz').replace('$36.00|24', '$1.50|ea')); quiet(d); expect(got(d)).toEqual([['Fig candle', 6, 23.1]]);
  });
  it.each(['Per', 'Qty in pack', 'Pack of', 'Count'])('counts "100 sheets" as 100 pieces under "%s"', (heading) => {
    const d = read(CARDS.replace('|Per\n', `|${heading}\n`)); expect(asks(d)).toEqual(['makes']); expect(got(d)).toEqual([['Card set', 1, 1.46]]);
    expect(d.recipes[0]!.lines.every((l) => l.ok)).toBe(true);
  });
  it('asks how much is in "a box" and never takes the price for one', () => {
    const d = read(FIG.replace('|10 lb', '|box')); expect(asks(d)).toEqual(['price']); expect(d.recipes[0]!.complete).toBe(false);
    const q = d.questions[0]!; expect(q.kind === 'price' && q.cost).toBe(32_000_000);
  });
  it('tells packs bought from what is in a pack', () => {
    const t = 'Product|Material|Qty used|Packs|Per pack|Pack price\nBracelet|Beads|20|2|100|$10.00\n|Cord|1|1|10|$10.00';
    const d = read(t); expect(got(d)).toEqual([['Bracelet', 1, 3]]);
    expect(d.notices.join()).toContain('Column 4 ("Packs") was not used');
    // Paid for both packs together, a bead costs half as much.
    const paid = read(t.replace('Pack price', 'Total paid')); expect(got(paid)).toEqual([['Bracelet', 1, 2]]); expect(paid.notices.join()).not.toContain('Packs');
  });
  it('trusts the pack over a "cost per unit" that names no unit', () => {
    const d = read('Product|Makes|Material|Used|Unit|Pack cost|Pack size|Cost per unit\nFig|6|Wax|3|lb|$32.00|10 lb|$0.20\n||Scent|3|oz|$24.00|16 oz|$1.50'); expect(got(d)).toEqual([['Fig', 6, 14.1]]);
  });
  it('names any column of figures it did not use', () => {
    const d = read('Product|Makes|Material|Used|Pack price|Pack size|Tax|Blend\nFig|6|Wax|3 lb|$32.00|10 lb|$2.60|7\n||Scent|3 oz|$24.00|16 oz|$1.10|2');
    expect(got(d)).toEqual([['Fig', 6, 14.1]]); expect(d.notices).toEqual([expect.stringMatching(/Column 7 \("Tax"\) and column 8 \("Blend"\) were not used/)]);
  });
  it('says nothing about a column that only repeats another', () => {
    expect(read('Salve|makes 10||\nIngredient|oz|grams|price per oz\nOil|8|226.8|$0.30\nWax|2|56.7|$1.05').notices).toEqual([]);
  });
});

const block = (line: string) => `Rose Bar||\n${line}\nOlive oil|16 oz|$0.25/oz\nLye|3 oz|$0.40/oz`;
const head = (line: string) => `Rose Bar||||\n${line}\nIngredient|Amount|Unit|Unit price|Cost\nOlive oil|16|oz|$0.25|$4.00\nLye|3|oz|$0.40|$1.20`;
describe('F2: a batch size with a product word', () => {
  const lines: [string, number][] = [['Yield|10 bars', 10], ['Yield|10', 10], ['Makes|12 candles', 12], ['Makes:|12 jars', 12], ['Makes|12 pcs', 12], ['Batch size|8 tins', 8], ['Yields|24 lip balms', 24], ['Batch makes|10 bars', 10], ['Servings|10', 10], ['Makes|about 9 soaps', 9], ['Makes|2 dozen', 24], ['Bars|10', 10]];
  it.each(lines)('%s with no heading row', (line, n) => { const d = read(block(`${line}|`)); quiet(d); expect(got(d)).toEqual([['Rose Bar', n, 5.2]]); });
  it.each(lines)('%s above a heading row', (line, n) => { const d = read(head(`${line}|||`)); quiet(d); expect(got(d)).toEqual([['Rose Bar', n, 5.2]]); });
  it('reads it beside the name', () => { const d = read(block('||').replace('Rose Bar||\n||', 'Rose Bar|Makes|10 bars')); quiet(d); expect(got(d)).toEqual([['Rose Bar', 10, 5.2]]); });
  const goat = 'Goat Milk Soap||\nYield|10 bars|\nOlive oil|1 lb 4 oz|$4.00/lb\nCoconut oil|12 oz|$3.20/lb\nLye|4 1/2 oz|$0.40/oz\nGoat milk powder|½ oz|$0.60/oz';
  it('reads the goat milk soap, once and twice', () => {
    const d = read(goat); quiet(d); expect(got(d)).toEqual([['Goat Milk Soap', 10, 9.5]]);
    expect(got(read(`${goat}\n||\n${goat.replace('Goat Milk Soap', 'Plain Soap').replace('10 bars', '9 bars')}`))).toEqual([['Goat Milk Soap', 10, 9.5], ['Plain Soap', 9, 9.5]]);
    expect(got(read(goat.replace('Olive oil|', 'Ingredient|Amount|Price\nOlive oil|')))).toEqual([['Goat Milk Soap', 10, 9.5]]);
  });
  it('keeps products named by size as products', () => {
    expect(got(read('Material|8 oz candle|16 oz candle|Price per oz\nWax|8|16|$0.20\nScent|1|2|$1.00\nMakes|1|1|')).map((x) => [x[0], x[2]])).toEqual([['8 oz candle', 2.6], ['16 oz candle', 5.2]]);
  });
});

const AB = `|Lavender Soap||Mint Soap||
Material|oz|cost|oz|cost
Olive oil|16|$4.00|14|$3.50
Lye|3|$1.20|3|$1.20
Lavender oil|1.5|$1.80||
Mint oil|||1|$1.40
Bars|10||9|`;
const AC = `Product|Material 1|Qty 1|Cost 1|Material 2|Qty 2|Cost 2|Material 3|Qty 3|Cost 3|Price
Luna studs|Silver posts|2|$0.15|Moonstone|2|$1.10|Card|1|$0.08|$22
Rain drops|Ear wires|2|$0.18|Blue glass|2|$1.65|Card|1|$0.08|$26`;
const AD = `Fig Candle||||
Ingredient|Per jar|Batch of 12|Unit|Price per unit
Soy wax|8|96|oz|$0.15
Fig oil|0.75|9|oz|$1.60
Jar|1|12|ea|$0.80
Wick|1|12|ea|$0.10`;
const AJ = `Supply|Pack|Cost|Shipping
Soy wax|10 lb|$20.00|$5.00
Jars|12|$18.00|$2.00
||||
Fig candle|makes 6||
Soy wax|4 lb||
Jars|6||
Wick|6|$0.60|
Fragrance|1.5 oz|$2.25|`;
const AL = `Material cost|Studs|Hoops
Silver|$1.50|$3.00
Beads|$0.70|$0.70
Card|$0.20|$0.20
Total|$2.40|$3.90
Selling price|$18|$24`;

describe('F3: five more shapes', () => {
  it('AB: product names over "oz, cost, oz, cost"', () => {
    const d = read(AB); quiet(d); expect(got(d)).toEqual([['Lavender Soap', 10, 7], ['Mint Soap', 9, 6.1]]);
    expect(d.materials.map((m) => m.name)).not.toContain('Bars'); expect(d.recipes[0]!.lines[0]!.unit).toBe('oz');
    const flat = read('Material|Lavender oz|Lavender cost|Mint oz|Mint cost\nOlive oil|16|$4.00|14|$3.50\nLye|3|$1.20|3|$1.20\nBars|10||9|'); quiet(flat); expect(got(flat)).toEqual([['Lavender', 10, 5.2], ['Mint', 9, 4.7]]);
  });
  it('AC: numbered columns', () => {
    const d = read(AC); expect(got(d)).toEqual([['Luna studs', 1, 2.58], ['Rain drops', 1, 3.74]]); expect(d.unread).toEqual([]);
    expect(d.recipes.map((r) => r.price)).toEqual([22_000_000, 26_000_000]);
    // 2 posts and $0.15 could be either, so it asks once, with both answers worked out.
    expect(asks(d)).toEqual(['costMeaning', 'makes', 'makes']);
    const q = d.questions[0]!; if (q.kind !== 'costMeaning') throw new Error('wrong question');
    const as = (role: 'lineCost' | 'unitPrice') => got(readSheet(load(AC), { ...NO_FIXES, sections: answerCost(load(AC), d.sections, q.section, q.col, role, '.') })).map((r) => r[2]);
    expect(as('unitPrice')).toEqual([2.58, 3.74]); expect(as('lineCost')).toEqual([1.33, 1.91]);
  });
  it('AC: the same headings again, grouped by kind, and with units', () => {
    expect(got(read(AC.replace(/(Material|Qty|Cost) \d/g, '$1'))).map((r) => r[2])).toEqual([2.58, 3.74]);
    const d = read('Recipe|Makes|Ingredient 1|Ingredient 2|Oz 1|Oz 2|Price per lb 1|Price per lb 2\nRose|10|Olive|Lye|16|3|$4.00|$6.40\nMint|9|Olive|Lye|14|3|$4.00|$6.40');
    quiet(d); expect(got(d)).toEqual([['Rose', 10, 5.2], ['Mint', 9, 4.7]]);
  });
  it('AD: an amount for one beside an amount for the batch', () => {
    const d = read(AD); quiet(d); expect(got(d)).toEqual([['Fig Candle', 12, 39.6]]); expect(d.notices).toEqual([]);
    const only = read(AD.split('\n').map((r) => r.split('|').filter((_, i) => i !== 1).join('|')).join('\n')); quiet(only); expect(got(only)).toEqual([['Fig Candle', 12, 39.6]]);
  });
  it('AJ: a supply list with a delivery column, and a recipe below', () => {
    // Wax 25/10 x 4, jars 20/12 x 6, wick 0.60, fragrance 2.25.
    const d = read(AJ); expect(got(d)).toEqual([['Fig candle', 6, 22.85]]); expect(asks(d)).toEqual(['costMeaning']);
    expect(d.notices).toEqual([expect.stringContaining('"Shipping"')]);
    // An unknown column of money is named, and never turns the list into a grid.
    const tax = read(AJ.replace('Shipping', 'Tax')); expect(got(tax)).toEqual([['Fig candle', 6, 19.85]]); expect(tax.notices).toEqual([expect.stringContaining('"Tax"')]);
  });
  it('AL: a grid of costs', () => {
    for (const t of [AL, AL.replace('Material cost', 'Material')]) {
      const d = read(t); expect(got(d)).toEqual([['Studs', 1, 2.4], ['Hoops', 1, 3.9]]); expect(asks(d)).toEqual([]);
      expect(d.recipes.map((r) => r.price)).toEqual([18_000_000, 24_000_000]); expect(d.notices).toEqual([expect.stringContaining('not how much is used')]);
      expect(d.materials.map((m) => m.name).sort()).toEqual(['Beads', 'Card', 'Silver for Hoops', 'Silver for Studs']);
    }
  });
  it('AL: the same grid the other way', () => {
    const d = read('Product|Silver|Beads|Card|Sells for\nStuds|$1.50|$0.70|$0.20|$18\nHoops|$3.00|$0.70|$0.20|$24'); expect(got(d).map((r) => r[2])).toEqual([2.4, 3.9]);
  });
  it('names every column when a shape still is not read', () => {
    const d = read('Product|Material|Qty|Price each|Then|How much|Extra\nLuna|Silver|2|$0.15|Moonstone|2|$1.10\nRain|Wires|2|$0.18|Glass|2|$1.65');
    expect(d.unread).toHaveLength(1); for (const c of ['5', '6', '7']) expect(d.unread[0]!.text).toContain(c);
  });
});

describe('headings from this round', () => {
  it.each([['Batch of 12', 'amount'], ['For 12 jars', 'amount'], ['Per', 'perUnit'], ['Packs', 'packs'], ['Pack', 'packSize'], ['Per pack', 'packSize'], ['Pack $', 'packPrice'], ['Shipping', 'delivery'], ['Length', 'amount'], ['Total paid', 'packPrice'], ['Per batch', 'makes']] as const)('%s is %s', (text, role) => expect(headingRole(text)?.role).toBe(role));
});

describe('more layouts, with costs worked out first', () => {
  it('says when a second batch size is left out', () => {
    const d = read('Rose Bar|||\nIngredient|Batch of 12|Batch of 24|Price\nOlive|16 oz|32 oz|$4.00/lb\nLye|3 oz|6 oz|$0.40/oz'); expect(got(d)).toEqual([['Rose Bar', 12, 5.2]]); expect(d.notices.join()).toContain('Batch of 24');
  });
  it('raises no false alarm about a cost per bar', () => { expect(read(SHEETS['cost per bar beside the line']!.text).notices).toEqual([]); });
  it.each(Object.entries(SHEETS))('%s', (_, { want, asks: fair, text }) => {
    const d = read(text); expect(got(d)).toEqual(want); expect(asks(d)).toEqual(fair);
    if (!fair.length) expect(d.recipes.every((r) => r.complete)).toBe(true);
  });
});

describe('a sheet turned on its side', () => {
  it('is explained, never costed with "Amount" as a material', () => {
    for (const text of ['Rose Bar|Olive|Lye\nAmount|16 oz|3 oz\nPrice|$0.25/oz|$0.40/oz', 'Ingredient|Olive|Lye|Total\nAmount (oz)|16|3|19\nCost per oz|0.25|0.40|\nCost|4.00|1.20|5.20']) {
      const d = read(text); expect(d.recipes).toEqual([]); expect(d.unread).toHaveLength(1); expect(d.unread[0]!.text).toContain('Transpose');
    }
  });
  it('is not confused with products down the side and a row of prices', () => {
    expect(got(read('Product|Olive (oz)|Lye (oz)|Makes\nRose|16|3|10\nMint|14|3|9\nPrice per oz|0.25|0.40|'))).toEqual([['Rose', 10, 5.2], ['Mint', 9, 4.7]]);
  });
});

describe('what to buy', () => {
  const item = (id: number, over: Partial<Stocked>): [number, Stocked] => [id, { id, name: `M${id}`, dim: 'count', density: null, price: { cost: 2 * M, qty: M }, onHand: 0, tracked: true, ...over }];
  const recipe = (lines: [number, number][], waste = 0): RecipeLike => ({ makes: 6, waste, minutes: null, price: null, postage: 0, lines: lines.map(([itemId, n]) => ({ itemId, amount: n * M, unit: 'each' })) });
  it('adds up batches across recipes and takes off what is there', () => {
    const items = new Map([item(1, { onHand: 5 * M }), item(2, { onHand: 100 * M }), item(3, { tracked: false, onHand: 0 })]);
    const out = planNeeds([{ recipe: recipe([[1, 4], [2, 1]]), batches: 2 }, { recipe: recipe([[1, 1], [3, 2]]), batches: 3 }], items);
    // 8 + 3 needed, 5 there. The uncounted one is listed whole.
    expect(out.map((n) => [n.itemId, n.need / M, n.buy / M, n.cost! / M])).toEqual([[1, 11, 6, 12], [3, 6, 6, 12], [2, 2, 0, 0]]);
  });
  it('never asks for more than the batches need because stock is below zero, and says when there is no price', () => {
    const items = new Map([item(1, { onHand: -7 * M, price: null })]);
    expect(planNeeds([{ recipe: recipe([[1, 2]]), batches: 1 }], items)).toEqual([{ itemId: 1, need: 2 * M, buy: 2 * M, cost: null }]);
    expect(planNeeds([{ recipe: recipe([[1, 2]]), batches: 0 }], items)).toEqual([]);
  });
});
