import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { answerCost, answerReading, NO_FIXES, readSheet, resection, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { judge, makeSheet, type Words } from './sheet-maker.ts';

// The sixth independent review: sheets it found misread, with the costs worked out by hand there, and thousands of made-up ones with known answers.

const tabs = (text: string): string => text.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n');
const load = (text: string): Grid => { const s = splitText(tabs(text)); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const kinds = (d: Draft) => d.questions.map((q) => q.kind);
const ask = <K extends Question['kind']>(d: Draft, kind: K) => { const q = d.questions.find((x) => x.kind === kind); if (!q) throw new Error(`no ${kind} question`); return q as Extract<Question, { kind: K }>; };
/** Read right, with nothing to ask. */
const right = (text: string, name: string, makes: number, batch: number) => { const d = read(text); expect(got(d)).toEqual([[name, makes, batch]]); expect(kinds(d)).toEqual([]); expect(d.recipes[0]!.complete).toBe(true); return d; };

describe('made-up sheets with known answers', () => {
  // Every set has its own headings, materials, figures and units, in any order, with and without costs, delivery, notes and totals.
  it.each<Words>(['first', 'fresh', 'later', 'last', 'fifth', 'sixth'])('never shows a wrong cost without asking: %s', (words) => {
    const wrong: string[] = []; let right = 0; const many = 1500;
    for (let seed = 1; seed <= many; seed++) { const { verdict } = judge(makeSheet(seed, words)); if (verdict === 'right') right++; if (verdict === 'wrong') wrong.push(`${words} ${seed}`); }
    expect(wrong).toEqual([]); expect(right / many).toBeGreaterThan(0.98);
  });
});

describe('F1: a unit column belongs to the amount beside it', () => {
  const ROWS = [['Olive oil', '7', 'lb', '$28.00', '1', 'lb', '$4.00'], ['Oats', '32', 'oz', '$8.00', '4', 'oz', '$1.00'], ['Lye', '2', 'lb', '$12.00', '4', 'oz', '$1.50']];
  const ORDERS = [[0, 1, 2, 3, 4, 5, 6], [0, 3, 1, 2, 4, 5, 6], [0, 4, 5, 1, 2, 3, 6], [0, 4, 5, 3, 1, 2, 6]];
  it.each(['Ingredient|Purchase size|Unit|Purchase price|Recipe qty|Unit|Cost', 'Ingredient|Pack size|Unit|Pack price|Amount|Unit|Cost', 'Material|Qty bought|Unit|Price paid|Qty used|Unit|Cost', 'Material|Size|Unit|Price|Used|Unit|Cost',
    'Material|Package qty|Unit|Package cost|Batch qty|Unit|Batch cost', 'Item|Purchased|UOM|Total price|Needed|UOM|Total', 'Supply|Bulk qty|Unit|Bulk price|Qty per batch|Unit|Cost per batch'])('%s', (line) => {
    const h = line.split('|');
    for (const order of ORDERS) for (const columns of [order, order.slice(0, -1)]) {
      const d = right(['Oat Bar|yield 10', ...[h, ...ROWS].map((r) => columns.map((c) => r[c]).join('|'))].join('\n'), 'Oat Bar', 10, 6.5);
      expect(d.recipes[0]!.lines.map((l) => [l.amount / M, l.unit])).toEqual([[1, 'lb'], [4, 'oz'], [4, 'oz']]);
      expect(d.materials.find((m) => m.name === 'Olive oil')!.unit).toBe('lb');
    }
  });
  it.each([
    ['the same unit on both sides', 8, ['Oil|7|lb|$28.00|1|lb|$4.00', 'Coconut|10|lb|$20.00|2|lb|$4.00']],
    ['one row in another unit', 9.5, ['Oil|7|lb|$28.00|1|lb|$4.00', 'Coconut|10|lb|$20.00|2|lb|$4.00', 'Lye|2|lb|$12.00|4|oz|$1.50']],
    ['every row bought in pounds and used in ounces', 10, ['Oil|5|lb|$20.00|16|oz|$4.00', 'Wax|10|lb|$40.00|24|oz|$6.00']],
    ['with pieces', 7, ['Wax|10|lb|$20.00|48|oz|$6.00', 'Jars|24|each|$24.00|1|each|$1.00']],
    ['kilos and grams', 3, ['Sugar|5|kg|$10.00|1000|g|$2.00', 'Oil|1|kg|$10.00|100|g|$1.00']],
  ] as [string, number, string[]][])('%s', (_, want, rows) => {
    const t = ['Oat Bar|yield 10', 'Ingredient|Purchase size|Unit|Purchase price|Recipe qty|Unit|Cost', ...rows].join('\n');
    right(t, 'Oat Bar', 10, want); right(`${t}\nTotal||||||$${want.toFixed(2)}`, 'Oat Bar', 10, want);
  });
  it.each([
    'Oat Bar|yield 10|||||\nIngredient|Recipe qty|Recipe unit|Purchase qty|Purchase unit|Purchase price\nOlive oil|1|lb|7|lb|$28.00\nOats|4|oz|32|oz|$8.00\nLye|4|oz|2|lb|$12.00',
    'Oat Bar|yield 10||||||\nIngredient|Recipe amount|Recipe unit|Pack size|Pack unit|Pack price|Cost\nOlive oil|1|lb|7|lb|$28.00|$4.00\nOats|4|oz|32|oz|$8.00|$1.00\nLye|4|oz|2|lb|$12.00|$1.50',
    'Oat Bar|yield 10||||||\nIngredient|Pack size|Pack unit|Pack price|Used|Unit used|Cost\nOlive oil|7|lb|$28.00|1|lb|$4.00\nOats|32|oz|$8.00|4|oz|$1.00\nLye|2|lb|$12.00|4|oz|$1.50',
    'Product|Makes|Ingredient|Bought|Unit|Paid|Used|Unit\nOat Bar|10|Olive oil|7|lb|$28.00|1|lb\nOat Bar|10|Oats|32|oz|$8.00|4|oz\nOat Bar|10|Lye|2|lb|$12.00|4|oz',
  ])('units with a heading of their own: %s', (t) => { right(t, 'Oat Bar', 10, 6.5); });

  it('asks one question when two readings are as likely, and each answer gives its own cost', () => {
    // Nothing says which of the two is the pack: 40 oz of oil for $20.00, or 60 oz.
    const t = 'Bar|makes 4|||\nMaterial|Qty|Amount|Total\nOil|40 oz|60 oz|$20.00\nLye|30 oz|10 oz|$6.00';
    const d = read(t); const q = ask(d, 'reading'); expect(kinds(d)).toEqual(['reading']); expect(q.options.length).toBeGreaterThan(1);
    const costs = q.options.map((o) => { const x = read(t, { sections: answerReading(d.sections, q.section, o.roles) }); expect(kinds(x)).not.toContain('reading'); expect(x.recipes[0]!.lines[0]!.cost).toBe(o.cost); return x.recipes[0]!.batch; });
    expect(new Set(costs).size).toBe(costs.length);
  });
});

describe('F2: a price written per pound is not what the line costs', () => {
  it('reads the cost column, and leaves the mixed price column to say what things cost', () => {
    right('Balm|makes 10||\nMaterial|Amount|Price|Cost\nBeeswax|8 oz|$4.80/lb|$2.40\nTin|10|$0.35|$3.50', 'Balm', 10, 5.9);
    const s = splitText('Balm;makes 10;;\nMaterial;Amount;Price;Cost\nWax;200 g;12,00 €/kg;2,40 €\nTin;10;0,35 €;3,50 €'); if (!s.ok) throw new Error(s.reason);
    const d = readSheet(s.grid, NO_FIXES); expect(got(d)).toEqual([['Balm', 10, 5.9]]); expect(kinds(d)).toEqual([]);
  });
  it('asks once what a bare price means, and no answer gives $8.30', () => {
    const t = 'Balm|makes 10|\nMaterial|Amount|Price\nBeeswax|8 oz|$4.80/lb\nTin|10|$0.35';
    const d = read(t); expect(kinds(d)).toEqual(['costMeaning']); const q = ask(d, 'costMeaning');
    const after = (role: 'lineCost' | 'unitPrice' | 'packPrice') => read(t, { sections: answerCost(load(t), d.sections, q.section, q.col, role, '.') });
    expect(got(after('unitPrice'))).toEqual([['Balm', 10, 5.9]]); expect(got(after('lineCost'))).toEqual([['Balm', 10, 2.75]]);
    for (const role of ['lineCost', 'unitPrice', 'packPrice'] as const) expect(two(after(role).recipes[0]!.batch)).not.toBe(8.3);
  });
});

describe('F3: time, delivery and batch sizes in headings', () => {
  const TOTE = 'Canvas tote|makes 1||';
  it.each([
    `${TOTE}\nCanvas|1 yd|$8.00/yd|$8.00\nThread|1|$0.50|$0.50\nHandle|2|$0.50|$1.00\nSewing time|45 min|$20/hr|$15.00\nTotal|||$24.50`,
    `${TOTE}\nMaterial|Qty|Price|Cost\nCanvas|1|$8.00|$8.00\nThread|1|$0.50|$0.50\nHandle|2|$0.50|$1.00\nSewing time|0.75|$20.00|$15.00`,
    `${TOTE}\nMaterial|Qty|Price|Cost\nCanvas|1|$8.00|$8.00\nThread|1|$0.50|$0.50\nHandle|2|$0.50|$1.00\nTime to sew (hrs)|0.75|$20.00|$15.00`,
    `${TOTE}\nMaterial|Amount|Rate|Cost\nCanvas|1 yd|$8.00|$8.00\nThread|1|$0.50|$0.50\nHandle|2|$0.50|$1.00\nSewing|0.75 hr|$20.00|$15.00`,
  ])('time is not a material: %#', (t) => { expect(right(t, 'Canvas tote', 1, 9.5).recipes[0]!.minutes).toBe(45 * M); });
  it('gives the time in a long list to the product on its own row', () => {
    const d = read('Product|Makes|Material|Amount|Cost\nTote|1|Canvas|1 yd|$8.00\nPouch|1|Sewing time|30 min|$10.00\nPouch|1|Cotton|1 yd|$4.00');
    expect(d.recipes.map((r) => [r.name, r.minutes])).toEqual([['Tote', null], ['Pouch', 30 * M]]);
  });
  it('keeps a material that only sounds like time, and a time nobody works', () => {
    const d = right('Candle|makes 4|\nMaterial|Amount|Price per oz\nWax|8 oz|$0.50\nChristmas time|2 oz|$1.00\nCure time|2 weeks|', 'Candle', 4, 6);
    expect(d.recipes[0]!.minutes).toBeNull();
  });
  it.each(['Price|Shipping|Total paid|Size|Used', 'Price|Shipping|Total|Size|Used'])('adds delivery once: %s', (h) => { right(`Lemon bars|makes 10||||\nItem|${h}\nOil|$20.00|$4.00|$24.00|128 oz|32 oz\nLye|$8.00|$1.60|$9.60|32 oz|2 oz`, 'Lemon bars', 10, 6.6); });
  it('adds delivery to the price of the pack and says so', () => {
    const d = right('Lemon bars|makes 10|||\nItem|Price|Shipping|Size|Used\nOil|$20.00|$4.00|128 oz|32 oz\nLye|$8.00|$1.60|32 oz|2 oz', 'Lemon bars', 10, 6.6);
    expect(d.notices.join(' ')).toContain('"Shipping" was added to the price of each pack');
  });
  it('says when tax was left out', () => {
    expect(read('Lemon bars|makes 10|||\nItem|Price|Tax|Size|Used\nOil|$20.00|$4.00|128 oz|32 oz\nLye|$8.00|$1.60|32 oz|2 oz').notices.join(' ')).toContain('"Tax") was not used');
  });
  it.each([['Rose (10)', 'Mint (12)'], ['Rose (10 bars)', 'Mint (12 bars)'], ['Rose x10', 'Mint x12']])('asks about a number in a grid heading: %s', (a, b) => {
    const t = `Material|Price per oz|${a}|${b}\nOil|$0.20|20|24\nLye|$0.25|4|4.8`;
    const d = read(t); expect(kinds(d)).toEqual(['makes', 'makes']); expect(d.questions.map((q) => (q.kind === 'makes' ? q.suggest : 0))).toEqual([10, 12]);
    const done = read(t, { makes: Object.fromEntries(d.questions.flatMap((q) => (q.kind === 'makes' ? [[q.key, q.suggest!]] : []))) });
    expect(got(done)).toEqual([['Rose', 10, 5], ['Mint', 12, 6]]); expect(two(done.recipes[0]!.each)).toBe(0.5); expect(kinds(done)).toEqual([]);
  });
  it('says so when a grid has no batch size', () => {
    expect(read('Material|Price per oz|Rose|Mint\nOil|$0.20|20|24\nLye|$0.25|4|4.8').notices.join(' ')).toContain("doesn't say how many a batch makes");
  });
});

describe('found by our own checks', () => {
  it('takes "Units" over amounts as how much was bought', () => {
    right('Lavender Soap|makes 9|||\nItem|Total price|Units|Units used|Item cost\nOlive oil|$24.00|128 oz|16 oz|$3.00\nCoconut oil|$18.00|54 oz|12 oz|$4.00\nLye|$8.00|32 oz|4.2 oz|$1.05\nBoxes|$10.00|90|9|$1.00', 'Lavender Soap', 9, 9.05);
  });
  it('asks about money under a word it does not know, even at a flat rate', () => {
    const d = read('Bar|makes 4|||\nMaterial|Pack price|Zonk|Pack size|Used\nOil|$20.00|$5.00|40 oz|4 oz\nLye|$8.00|$2.00|16 oz|2 oz');
    expect(ask(d, 'unused').text).toContain('"Zonk"');
  });
  it('does not ask when that money and the delivery make up what was paid', () => {
    right('Bar|makes 4|||||\nMaterial|Zonk|Shipping|Total paid|Pack size|Used\nOil|$20.00|$5.00|$25.00|40 oz|4 oz\nLye|$8.00|$2.00|$10.00|16 oz|2 oz', 'Bar', 4, 3.75);
  });
  it('uses a list price only when no other price is there', () => {
    right('Bar|makes 4||\nMaterial|List price|Pack size|Used\nOil|$20.00|40 oz|4 oz\nLye|$8.00|16 oz|2 oz', 'Bar', 4, 3);
    right('Bar|makes 4|||\nMaterial|Retail price|Price paid|Pack size|Used\nOil|$30.00|$20.00|40 oz|4 oz\nLye|$9.00|$8.00|16 oz|2 oz', 'Bar', 4, 3);
  });
  it('never takes what a whole pack cost as what the batch used', () => {
    const d = read('Bar|makes 4||||\nMaterial|How much comes in it|Consumed|Costs|Cost for one unit\nOil|160 oz|20 oz|$40.00|$0.25\nLye|40 oz|5 oz|$10.00|$0.25');
    expect(d.questions.length > 0 || two(d.recipes[0]!.batch) === 6.25).toBe(true);
  });
});

describe('other sheets from the review', () => {
  it.each([
    'Ring|\nBand|$2.00\nStone|$1.25\nTotal|$3.25\n|\nPendant|\nChain|$2.60\nStone|$1.50\nTotal|$4.10',
    'Ring|\nMaterial|Cost\nBand|$2.00\nStone|$1.25\nTotal|$3.25\n|\nPendant|\nMaterial|Cost\nChain|$2.60\nStone|$1.50\nTotal|$4.10',
  ])('asks whether several names with costs are recipes, and reads them: %#', (t) => {
    const d = read(t); const q = ask(d, 'list');
    const done = read(t, { sections: d.sections.map((s, i) => (i === q.section ? resection(load(t), s, 'recipes', '.') : s)) });
    expect(got(done).map(([name, , batch]) => [name, batch])).toEqual([['Ring', 3.25], ['Pendant', 4.1]]);
  });
  it('does not ask that of a price list in groups', () => {
    expect(kinds(read('Waxes|\nSoy wax|$2.00\nBeeswax|$4.00\n|\nPackaging|\nTin|$0.50\nBox|$0.75'))).not.toContain('list');
  });
  it('takes a batch size from a column that says only Batch', () => {
    const d = read('Material|Qty|Unit|Unit cost|Product|Batch\nWax|3|lb|$2.00|Amber|6\nOil|1|oz|$1.20|Amber|6\nWax|3|lb|$2.00|Basil|6');
    expect(got(d)).toEqual([['Amber', 6, 7.2], ['Basil', 6, 6]]); expect(kinds(d)).toEqual([]);
  });
});
