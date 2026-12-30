import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { readCell, splitText, type Grid } from '../../shared/import/grid.ts';
import { headingRole, nameAndUnit } from '../../shared/import/layout.ts';
import { answerCost, NO_FIXES, readSheet, setAmountUnit, type Draft, type Fixes } from '../../shared/import/read.ts';
import { SHEETS } from './more-sheets.ts';

// The second independent review: twelve sheets and their small variations, with costs worked out by hand there.

const tabs = (text: string): string => text.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n');
const load = (text: string): Grid => { const s = splitText(tabs(text)); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const quiet = (d: Draft) => { expect(d.questions.map((q) => q.text)).toEqual([]); expect(d.unread).toEqual([]); };

const H = `Ingredient|Lavender Bar (oz)|Oatmeal Bar (oz)|Price per lb
Olive oil|16|14|$4.00
Coconut oil|8|8|$3.20
Lye|3|3|$6.40
Fragrance|1.5||$32.00
Oats||2|$1.60
Bars per batch|10|9|
Sells for|$7.00|$6.50|`;

describe('F1: a unit in a heading or a name counts', () => {
  const want = [['Lavender Bar', 10, 9.8], ['Oatmeal Bar', 9, 6.5]];
  it('reads ounces in the product headings beside a price per pound', () => { const d = read(H); quiet(d); expect(got(d)).toEqual(want); expect(d.notices).toEqual([]); });
  it('reads ounces in the ingredient heading', () => { const d = read(H.replace('Ingredient', 'Ingredient (oz)').replaceAll(' Bar (oz)', ' Bar')); quiet(d); expect(got(d)).toEqual(want); });
  it('reads a unit after a comma, or in square brackets', () => { const d = read(H.replace('Lavender Bar (oz)', 'Lavender Bar, oz').replace('Oatmeal Bar (oz)', 'Oatmeal Bar [oz]')); quiet(d); expect(got(d)).toEqual(want); });
  it('asks once when an amount has no unit beside a price per pound, and never guesses', () => {
    const bare = H.replaceAll(' Bar (oz)', ' Bar');
    const d = read(bare);
    expect(d.questions.map((q) => q.kind)).toEqual(['amountUnit']);
    expect(d.questions[0]!.text).toContain('Olive oil');
    expect(d.recipes.every((r) => !r.complete)).toBe(true);
    const set = (u: string) => read(bare, { sections: setAmountUnit(d.sections, 0, u) });
    quiet(set('oz')); expect(got(set('oz'))).toEqual(want);
    expect(got(set('lb')).map((r) => r[2])).toEqual([156.8, 104]);
  });
  it('asks the same in a plain list, by the pound and by the kilo', () => {
    const list = 'Product|Makes|Ingredient|Amount|Price per lb\nLavender Bar|10|Olive oil|16|$4.00\n||Lye|3|$6.40';
    const d = read(list);
    expect(d.questions.map((q) => q.kind)).toEqual(['amountUnit']);
    expect(got(read(list, { sections: setAmountUnit(d.sections, 0, 'oz') }))).toEqual([['Lavender Bar', 10, 5.2]]);
    expect(read(list.replace('per lb', 'per kg')).questions.map((q) => q.kind)).toEqual(['amountUnit']);
    expect(read(list.replace('per lb', 'per oz')).questions).toEqual([]);
    quiet(read(list.replace('Amount', 'Amount (oz)')));
  });
  it('keeps the unit written after a material', () => {
    const d = read(V); expect(d.questions).toEqual([]);
    expect(got(d)).toEqual([['Fig Candle', 6, 24.32]]);
    const wax = d.recipes[0]!.lines[0]!; expect(wax).toMatchObject({ unit: 'lb', amount: 3 * M });
    expect(d.materials[0]).toMatchObject({ name: 'Soy wax', unit: 'lb', dim: 'weight' });
    expect(d.recipes[0]!.lines.find((l) => l.material === 'fig fragrance')!.unit).toBe('oz');
    expect(d.recipes[0]!.minutes).toBe(45 * M);
  });
  it('does not take a shirt size for a metre or a litre', () => {
    expect(nameAndUnit('Tee shirt (M)')).toEqual({ name: 'Tee shirt (M)', unit: null });
    expect(nameAndUnit('Tee shirt (L)')).toEqual({ name: 'Tee shirt (L)', unit: null });
    expect(nameAndUnit('Ribbon (m)')).toEqual({ name: 'Ribbon', unit: 'm' });
    expect(nameAndUnit('Candle (8 oz)')).toEqual({ name: 'Candle (8 oz)', unit: null });
  });
  it('counts jars as jars in a column of ounces', () => {
    const d = read('Ingredient|Rose Candle (oz)|Price per lb\nSoy wax|32|$4.00\nGlass jars|4|$1.25 each\nMakes|4|'); quiet(d);
    expect(got(d)).toEqual([['Rose Candle', 4, 13]]);
  });
});

const V = `Fig Candle|||
Batch yield|6||
Labor time (min)|45||
Item|Used|Cost each|Line total
Soy wax (lb)|3|$3.20|$9.60
8 oz jar|6|$1.50|$9.00
Wick|6|$0.12|$0.72
Fig fragrance (oz)|3|$1.50|$4.50
Labor|0.75|$20.00|$15.00
Electricity|1|$0.50|$0.50
Etsy fees|6|$1.96|$11.76
Total cost|||$51.08
Cost per candle|||$8.51`;

const J = `CALENDULA SOAP||||
Makes 12 bars||||
Ingredient|Qty|Unit|Unit price|Cost
OILS||||
Olive oil|20|oz|$0.30|$6.00
Palm oil|8|oz|$0.15|$1.20
ADDITIVES||||
Calendula petals|0.5|oz|$2.00|$1.00
PACKAGING||||
Soap band|12|ea|$0.05|$0.60
TOTAL||||$8.80`;

describe('F3: groups inside a recipe', () => {
  const want = [['CALENDULA SOAP', 12, 8.8]];
  it('keeps one recipe, its name and its batch size', () => { const d = read(J); quiet(d); expect(got(d)).toEqual(want); expect(d.notices).toEqual([]); });
  it('does so with no headings, in title case, and with no batch size', () => {
    for (const t of [J.replace('Ingredient|Qty|Unit|Unit price|Cost\n', ''), J.replace('OILS', 'Oils').replace('ADDITIVES', 'Additives').replace('PACKAGING', 'Packaging'), J.replace('ADDITIVES', 'Colorants & Botanicals:').replace('OILS', 'Phase A')]) {
      const d = read(t); quiet(d); expect(got(d), t.slice(0, 80)).toEqual(want);
    }
    expect(got(read(J.replace('Makes 12 bars||||\n', ''), { makes: { 'calendula soap': 12 } }))).toEqual(want);
  });
  it('reads groups in a name column', () => {
    const d = read('Calendula Soap|makes 12||\nOils|||\nOlive oil|20 oz|$0.30/oz|\nPalm oil|8 oz|$0.15/oz|\nPackaging|||\nSoap band|12|$0.05|'); quiet(d);
    expect(got(d)).toEqual([['Calendula Soap', 12, 7.8]]);
  });
  it('reads two recipes that each have groups, and group names nobody could list when they repeat', () => {
    const block = (name: string) => `${name}|makes 6|\nSwirl top|| \nMica|1 oz|$2.00/oz\nMiddle bit||\nOil|10 oz|$0.30/oz\n||`;
    const d = read(`${block('Rose Soap')}\n${block('Mint Soap')}`); quiet(d);
    expect(got(d)).toEqual([['Rose Soap', 6, 5], ['Mint Soap', 6, 5]]);
  });
  it('lets one tap turn a name into a group, or a group into a product', () => {
    const t = 'Rose Soap|makes 6|\nOil|10 oz|$0.30/oz\nSprinkle||\nMica|1 oz|$2.00/oz';
    expect(read(t).recipes.map((r) => [r.name, r.nameRows])).toEqual([['Rose Soap', [0]], ['Sprinkle', [2]]]);
    const d = read(t, { groups: { 2: true } }); quiet(d);
    expect(got(d)).toEqual([['Rose Soap', 6, 5]]);
    expect(d.marks['2,0']).toBe('group');
    expect(read(t.replace('Sprinkle', 'Additives'), { groups: { 2: false } }).recipes).toHaveLength(2);
  });
  it('still takes a second product for a product', () => {
    expect(got(read('Fig Soap|makes 8|\nOil|1 lb|$4.00/lb\nMint Soap|makes 8|\nOil|2 lb|$4.00/lb'))).toEqual([['Fig Soap', 8, 4], ['Mint Soap', 8, 8]]);
  });
});

const S = `Material|On hand|Pack size|Pack cost|Supplier
Soy wax|22 lb|50 lb|$75.00|CandleSci
Jar|40|24|$30.00|Uline
||||
Rose candle||||
Makes|6|||
Soy wax|3 lb|||
Jar|6|||`;

describe('F4: stock columns', () => {
  it('never become a recipe, whatever they are called', () => {
    for (const h of ['On hand', 'In stock', 'Qty on hand', 'Stock', 'Quantity in stock', 'Qty left', 'Inventory']) {
      const d = read(S.replace('On hand', h)); quiet(d);
      expect(got(d), h).toEqual([['Rose candle', 6, 12]]);
      expect(d.stock.map((x) => [x.key, x.unit, two(x.amount)]), h).toEqual([['soy wax', 'lb', 22], ['jar', 'each', 40]]);
    }
  });
  it('are read the same in a price list on its own', () => {
    for (const h of ['On hand', 'Qty on hand']) {
      const d = read(S.replace('On hand', h).split('\n').slice(0, 3).join('\n'));
      expect(d.recipes, h).toEqual([]); expect(d.sections.map((s) => s.kind)).toEqual(['prices']);
      expect(d.why).toContain('price list');
    }
  });
  it('do not count what the stock is worth, or when to buy more', () => {
    const d = read('Material|Reorder at|On hand|Value on hand|Pack size|Pack cost\nSoy wax|10 lb|22 lb|$33.00|50 lb|$75.00\nJar|12|40|$50.00|24|$30.00');
    expect(d.materials.map((m) => two((m.price!.cost / m.price!.qty) * (m.unit === 'lb' ? 453.59237 * M : M)))).toEqual([1.5, 1.25]);
    expect(d.stock).toHaveLength(2); expect(d.unread).toEqual([]);
  });
});

const I = `Product|Material|Per candle|Unit|I paid|For|Unit
Amber candle 8oz|Soy wax|6.5|oz|$58.00|45|lb
|Fragrance oil|0.6|oz|$28.00|16|oz
|Amber jar|1|ea|$18.00|12|ea
|Wick|1|ea|$9.99|100|ea`;

describe('F5: everyday words for an amount, a price and a pack', () => {
  it('reads "Per candle", "I paid" and "For"', () => {
    for (const h of ['Per candle', 'Qty per candle', 'Amount', 'Each candle', 'For one candle']) {
      const d = read(I.replace('Per candle', h)); expect(d.unread).toEqual([]);
      expect(d.recipes.map((r) => [r.name, two(r.batch)]), h).toEqual([['Amber candle 8oz', 3.17]]);
      expect(d.questions.map((q) => q.kind), h).toEqual(h === 'Amount' ? ['makes'] : []);
    }
  });
  it('keeps the cost of one the same when the maker says how many a batch makes', () => {
    const d = read(I, { makes: { 'amber candle 8oz': 6 } });
    expect(d.recipes[0]).toMatchObject({ makes: 6 }); expect(two(d.recipes[0]!.batch)).toBe(19.04); expect(two(d.recipes[0]!.each)).toBe(3.17);
  });
  it('never reads products across the top when there is a product column', () => {
    const d = read('Product|Material|Candle|Zed\nAmber|Wax|6 oz|$1.00/oz\nAmber|Jar|1|$2.00 each');
    expect(d.sections[0]!.kind).toBe('recipes'); expect(d.recipes.map((r) => [r.name, two(r.batch)])).toEqual([['Amber', 8]]);
  });
  it('offers "price of the pack", finds the pack size, and asks for it when there is none', () => {
    const t = 'Ring Set, makes 2|||\nItem|Used|Cost|Zed\nBead|4|$16.00|100\nHook|2|$18.00|12';
    const d = read(t); const q = d.questions.find((x) => x.kind === 'costMeaning')!;
    if (q.kind !== 'costMeaning') throw new Error('wrong question');
    const done = read(t, { sections: answerCost(load(t), d.sections, q.section, q.col, 'packPrice', '.') }); quiet(done);
    expect(got(done)).toEqual([['Ring Set', 2, 3.64]]);
    const u = 'Amber Candle, makes 2||\nItem|Used|Cost\nWax|8 oz|$16.00\nJar|2|$18.00';
    const e = read(u); const p = read(u, { sections: answerCost(load(u), e.sections, 0, 2, 'packPrice', '.') });
    expect(p.questions.map((x) => (x.kind === 'price' ? [x.text, x.cost] : x.kind))).toEqual([['How much Wax is in the pack?', 16 * M], ['How much Jar is in the pack?', 18 * M]]);
  });
});

describe('F10: more than one thing in a cell', () => {
  const U = `Recipe: Mint Bar|Batch: 8|Price: $6.50
Olive oil - 16 oz @ $0.25/oz||
Lye - 3 oz @ $0.40/oz||
Mint oil - 0.5 oz @ $1.00/oz||
||
Recipe: Clay Bar|Batch: 8|Price: $6.00
Olive oil - 14 oz @ $0.25/oz||
Lye - 3 oz @ $0.40/oz||
Clay - 1 oz @ $0.30/oz||`;
  it('splits a name, an amount and a price written in one cell', () => {
    const d = read(U); quiet(d);
    expect(got(d)).toEqual([['Mint Bar', 8, 5.7], ['Clay Bar', 8, 5]]);
    expect(d.recipes.map((r) => r.price)).toEqual([6.5 * M, 6 * M]);
    const s = splitText(tabs(U)); expect(s).toMatchObject({ ok: true, unpacked: 6 });
  });
  it('splits other ways of writing the same line', () => {
    for (const line of ['16 oz Olive oil @ $0.25/oz', 'Olive oil: 16 oz at $0.25 per oz', 'Olive oil (16 oz) @ $0.25/oz', '- Olive oil 16oz @ $0.25/oz']) {
      const s = splitText(`Mint Bar\nmakes 8\n${line}\nMint - 1 oz @ $1.00/oz`.replaceAll(',', '‚').replaceAll('‚', ','));
      if (!s.ok) throw new Error(s.reason);
      if (line.includes(',')) continue; // a comma with no quotes is a new cell, which is read anyway
      expect(got(readSheet(s.grid, NO_FIXES)), line).toEqual([['Mint Bar', 8, 5]]);
    }
  });
  it('leaves product names that hold a size alone', () => {
    const d = read('Rose Soap - 8 oz||\nOil|4 oz|$1.00/oz\nMakes|2|\nMint Soap - 8 oz||\nOil|5 oz|$1.00/oz\nMakes|2|');
    expect(got(d)).toEqual([['Rose Soap - 8 oz', 2, 4], ['Mint Soap - 8 oz', 2, 5]]);
  });
  it('reads a price for a number of pieces', () => {
    expect(readCell('£2.50 per 10', '.')).toEqual({ kind: 'rate', n: 2.5 * M, per: 10 * M, unit: null });
    const d = read('Lip Balm (10 tubes)||\nBeeswax|50g|£12.00 per kg\nCoconut oil|75 g|£6.00/kg\nPeppermint oil|2ml|£4.50 for 10ml\nTubes|10|£2.50 per 10');
    expect(d.questions.map((q) => q.kind)).toEqual(['makes']);
    expect(d.recipes[0]!.lines.every((l) => l.ok)).toBe(true); expect(two(d.recipes[0]!.batch)).toBe(4.45);
  });
  it('says to use separate cells when it cannot split them', () => {
    expect(read('Product|Materials used|Total cost|Price\nPearl drops|2 ear wires, 2 pearls, 2 head pins|$3.40|$24\nMoss ring|1 band, 1 moss agate 6mm|$5.10|$38').why).toContain('separate cells');
  });
});

describe('percentages of a batch', () => {
  const L = 'Shea Balm||\nBatch size 500 g||\nMakes|10|\nIngredient|%|Price per kg\nShea butter|60%|$14.00\nSunflower oil|30%|$10.00\nBeeswax|10%|$20.00';
  it('works out the amounts from the weight of the batch', () => {
    for (const t of [L, L.replaceAll('0%|', '0|'), L.replace('Batch size 500 g|', 'Batch weight|500 g')]) { const d = read(t); quiet(d); expect(got(d)).toEqual([['Shea Balm', 10, 6.7]]); }
  });
  it('asks what the batch weighs when the sheet does not say', () => {
    const t = L.replace('Batch size 500 g||\n', ''); const d = read(t);
    expect(d.questions.map((q) => q.kind)).toEqual(['weight']); expect(d.recipes[0]!.complete).toBe(false);
    const done = read(t, { weight: { 'shea balm': { n: 500 * M, unit: 'g' } } }); quiet(done); expect(got(done)).toEqual([['Shea Balm', 10, 6.7]]);
  });
  it('uses real weights when the sheet has both', () => {
    expect(got(read('Balm|makes 6||\ningredient|%|grams|price per kg\nTallow|70%|420|$18.00\nJojoba oil|30%|180|$32.00'))).toEqual([['Balm', 6, 13.32]]);
  });
});

describe('checks against the sheet itself', () => {
  it('says when a line costs something else in the sheet', () => {
    const d = read('Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00');
    // Round 4: a question that has to be answered, where it used to be a notice.
    expect(d.questions).toEqual([expect.objectContaining({ kind: 'differs', text: expect.stringMatching(/Rose Bar: Oil is 4\.00 in your sheet and 64\.00 here/) })]);
  });
  it('says when something costs more to make than it sells for', () => {
    const d = read('Product|Makes|Material|Amount|Price|Sells for\nRose Bar|2|Oil|16 lb|$4.00/lb|$7.00\nRose Bar|2|Clay|1 lb|$2.00/lb|$7.00');
    expect(d.notices).toEqual([expect.stringMatching(/Rose Bar costs 33\.00 each in materials and sells for 7\.00/)]);
  });
  it('compares the cost of one when that is all the sheet gives', () => {
    expect(read('Rose Bar|makes 4|\nOil|2 lb|$4.00/lb\nClay|1 lb|$2.00/lb\nCost per bar||$2.50').notices).toEqual([]);
    expect(read('Rose Bar|makes 4|\nOil|2 lb|$4.00/lb\nClay|1 lb|$2.00/lb\nCost per bar||$0.50').questions).toEqual([expect.objectContaining({ kind: 'total', text: expect.stringContaining('0.50') })]);
  });
});

describe('headings', () => {
  it.each([['On hand', 'stock', null], ['Per candle', 'amount', null], ['For', 'packSize', null], ['I paid', 'packPrice', null], ['Per lb', 'unitPrice', 'lb'], ['Qty per batch', 'amount', null], ['Per batch', 'makes', null], ['Per', 'perUnit', null], ['Stock value', 'note', null]] as const)('%s is %s', (text, role, unit) => expect(headingRole(text)).toEqual({ role, unit }));
});

describe('more layouts nobody had tried', () => {
  it.each(Object.entries(SHEETS))('%s', (_, { want, asks, text }) => {
    const s = splitText(text); if (!s.ok) throw new Error(s.reason);
    const d = readSheet(s.grid, NO_FIXES);
    expect(got(d)).toEqual(want); expect(d.questions.map((q) => q.kind)).toEqual(asks);
    // A cost shown with no question and no notice has to be the right one, and complete.
    if (!asks.length) expect(d.recipes.every((r) => r.complete)).toBe(true);
  });
  it('asks what a bare price means, and takes any of the three answers', () => {
    const s = splitText(SHEETS['cents without a zero']!.text); if (!s.ok) throw new Error(s.reason);
    const d = readSheet(s.grid, NO_FIXES); const q = d.questions[0]!; if (q.kind !== 'costMeaning') throw new Error('wrong question');
    const as = (role: 'lineCost' | 'unitPrice') => got(readSheet(s.grid, { ...NO_FIXES, sections: answerCost(s.grid, d.sections, q.section, q.col, role, '.') }))[0]![2];
    expect([as('lineCost'), as('unitPrice')]).toEqual([0.06, 6]);
  });
  it('takes a stationery name for a product, not for a remark', () => {
    expect(got(read('Note Cards|makes 5|\nPaper|5|$0.20 each'))).toEqual([['Note Cards', 5, 1]]);
  });
});
