import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, splitSection, type Draft, type Fixes } from '../../shared/import/read.ts';

// Sheets in shapes people really use. The first group comes from an independent review, with costs worked out by hand there.

const tabs = (rows: string[]): string => rows.map((r) => r.split('|').map((c) => c.trim()).join('\t')).join('\n');
const load = (text: string): Grid => { const s = splitText(text); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (rows: string[] | string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(typeof rows === 'string' ? rows : tabs(rows)), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const clean = (d: Draft) => { expect(d.questions.map((q) => q.text)).toEqual([]); expect(d.unread).toEqual([]); };

const SUPPLIES = [
  'MY SUPPLIES|||', 'Item|Bought|Paid|From', 'Olive Oil|8 lb|$32.00|Costco', 'Coconut Oil|5 lb|$16.00|Amazon', 'Lye|2 lb|$12.80|', 'Rose clay|4 oz|$2.60|Brambleberry', 'Box|50|$5.00|', '|||',
  'Rose Clay Soap|||', 'Yield: 8 bars|||', 'Olive Oil|20 oz||', 'Coconut Oil|10 oz||', 'Lye|4 oz||', 'Rose clay|1 oz||', 'Box|8||', '|||',
  'Plain Soap|||', 'Yield: 10 bars|||', 'Olive Oil|24 oz||', 'Coconut Oil|12 oz||', 'Lye|4.5 oz||', 'Box|10||',
];
const BOMBS = ['Lavender Bomb (makes 12)||||Citrus Bomb (makes 12)||', 'Baking soda|2 lb|$1.20/lb||Baking soda|2 lb|$1.20/lb', 'Citric acid|1 lb|$2.80/lb||Citric acid|1 lb|$2.80/lb', 'Lavender EO|1 oz|$1.50/oz||Orange EO|1 oz|$1.20/oz'];

describe('a supply list with recipes under it', () => {
  it('reads recipes whose yield sits between the name and the materials', () => {
    const d = read(SUPPLIES); clean(d);
    expect(got(d)).toEqual([['Rose Clay Soap', 8, 10.05], ['Plain Soap', 10, 11.2]]);
  });
  it('reads the same sheet with every blank row taken out', () => {
    const d = read(SUPPLIES.filter((r) => /[^|]/.test(r))); clean(d);
    expect(got(d)).toEqual([['Rose Clay Soap', 8, 10.05], ['Plain Soap', 10, 11.2]]);
  });
  it('reads the batch size beside the name', () => {
    const d = read(SUPPLIES.filter((r) => !r.startsWith('Yield')).map((r) => r.replace('Rose Clay Soap|||', 'Rose Clay Soap|||makes 8').replace('Plain Soap|||', 'Plain Soap|||makes 10'))); clean(d);
    expect(got(d)).toEqual([['Rose Clay Soap', 8, 10.05], ['Plain Soap', 10, 11.2]]);
  });
  it('reads one recipe straight under the list, with no yield and no gap', () => {
    const rows = ['Item|Bought|Paid', 'Olive Oil|8 lb|$32.00', 'Lye|2 lb|$12.80', 'Rose Soap||', 'Olive Oil|20 oz|', 'Lye|4 oz|'];
    const first = read(rows);
    expect(first.questions.map((q) => q.kind)).toEqual(['makes']);
    expect(got(read(rows, { makes: { 'rose soap': 8 } }))).toEqual([['Rose Soap', 8, 6.6]]);
  });
  it('keeps group titles inside a price list as titles', () => {
    const d = read(['Material|Size|Price', 'OILS||', 'Olive|8 lb|$32.00', 'Castor|2 lb|$10.00', 'COLORS||', 'Rose clay|4 oz|$2.60', '||', 'Rose Bar||', 'makes 4||', 'Olive|1 lb|', 'Rose clay|1 oz|']);
    clean(d);
    expect(got(d)).toEqual([['Rose Bar', 4, 4.65]]);
    expect(d.materials.filter((m) => m.price).map((m) => m.name).sort()).toEqual(['Castor', 'Olive', 'Rose clay']);
  });
  it('lets the user say where a new part starts', () => {
    // Priced lines under a name could be a group of supplies or a recipe. Only the maker knows.
    const rows = ['Item|Bought|Paid', 'Olive|8 lb|$32.00', 'Castle Bar||', 'Rose petals|2 oz|$3.00', 'Tin|4|$2.00'];
    const grid = load(tabs(rows));
    const first = readSheet(grid, NO_FIXES);
    expect(first.recipes).toEqual([]);
    expect(first.why).toContain('list of what you buy');
    const sections = splitSection(grid, first.sections, 0, { row: 2 }, first.mark);
    expect(sections.map((s) => [s.start, s.end, s.kind])).toEqual([[0, 2, 'prices'], [2, 5, 'recipes']]);
    const d = readSheet(grid, { ...NO_FIXES, sections, makes: { 'castle bar': 4 } });
    expect(d.recipes.map((r) => [r.name, r.lines.length])).toEqual([['Castle Bar', 2]]);
  });
});

describe('recipes side by side', () => {
  const want = [['Lavender Bomb', 12, 6.7], ['Citrus Bomb', 12, 6.4]];
  it('reads both, with names and batch sizes', () => { const d = read(BOMBS); clean(d); expect(got(d)).toEqual(want); });
  it('reads both with no empty column between them', () => {
    const d = read(BOMBS.map((r) => { const c = r.split('|'); c.splice(3, 1); return c.join('|'); })); clean(d);
    expect(got(d)).toEqual(want);
  });
  it('reads both under a sheet title, and a second pair further down', () => {
    const more = BOMBS.map((r) => r.replace('Lavender Bomb', 'Rose Bomb').replace('Citrus Bomb', 'Mint Bomb'));
    const d = read(['MY BATH BOMBS 2026||||||', '||||||', ...BOMBS, '||||||', ...more]); clean(d);
    expect(got(d).map((r) => r[0]).sort()).toEqual(['Citrus Bomb', 'Lavender Bomb', 'Mint Bomb', 'Rose Bomb']);
    expect(got(d).map((r) => r[2]).sort()).toEqual([6.4, 6.4, 6.7, 6.7]);
  });
  it('reads both when each has its own headings', () => {
    const d = read(['Mint Balm|||Rose Balm||', 'Ingredient|Amount|Price|Ingredient|Amount|Price', 'Wax|2 oz|$0.50/oz|Wax|3 oz|$0.50/oz', 'Mint oil|1 oz|$2.00/oz|Rose oil|1 oz|$4.00/oz', 'Makes|6||Makes|8|']); clean(d);
    expect(got(d)).toEqual([['Mint Balm', 6, 3], ['Rose Balm', 8, 5.5]]);
  });
  it('reads a price list that sits to the right of a recipe', () => {
    const d = read(['Mint Balm||||Supplies||', 'Ingredient|Amount|||Item|Size|Paid', 'Wax|2 oz|||Wax|1 lb|$8.00', 'Mint oil|1 oz|||Mint oil|4 oz|$8.00', 'Makes|6|||Tin|24|$12.00']); clean(d);
    expect(got(d)).toEqual([['Mint Balm', 6, 3]]);
  });
  it('keeps one table with a gap in it as one table', () => {
    const d = read(['Product|Makes||Material|Amount|Price', 'Mug|4||Clay|2 lb|$1.00/lb', 'Mug|4||Glaze|4 oz|$0.50/oz', 'Bowl|2||Clay|3 lb|$1.00/lb', 'Bowl|2||Glaze|2 oz|$0.50/oz']); clean(d);
    expect(got(d)).toEqual([['Mug', 4, 4], ['Bowl', 2, 4]]);
  });
  it('says so when names and amounts to the right were not read, and can start a part there', () => {
    const rows = ['Mint Balm||', 'Wax|2 oz|$0.50/oz||Clay|3 oz', 'Mint oil|1 oz|$2.00/oz||Dye|1 oz', 'Makes|6||||'];
    const grid = load(tabs(rows));
    const first = readSheet(grid, NO_FIXES);
    expect(first.unread).toEqual([expect.objectContaining({ section: 0, col: 4, text: expect.stringContaining('Clay, 3 oz') })]);
    const d = readSheet(grid, { ...NO_FIXES, sections: splitSection(grid, first.sections, 0, { col: 4 }, first.mark) });
    expect(d.unread).toEqual([]);
    expect(d.recipes.map((r) => [r.name, r.lines.length])).toEqual([['Mint Balm', 2], ['My product', 2]]);
  });
});

describe('details above and below a table', () => {
  const LOTION = ['Item:|Lavender Lotion Bar|||', 'Batch size:|15|||', '||||', 'Ingredient|Amount (g)|Cost per kg|Cost|', 'Beeswax|200|$22.00|$4.40|', 'Shea|200|$14.00|$2.80|', 'Tin|15||$9.75|', 'Labour|||$15.00|1 hr', 'Total|||$31.95|', 'Per bar|||$2.13|'];
  it('keeps the name, the batch size and the cost column, and leaves labor out with a reason', () => {
    const d = read(LOTION); clean(d);
    expect(got(d)).toEqual([['Lavender Lotion Bar', 15, 16.95]]);
    expect(d.recipes[0]!.minutes).toBe(60 * M);
    expect(d.notices).toEqual([expect.stringContaining('counts 15.00 for your time')]);
    expect(d.ignored.find((i) => i.text.startsWith('Labour'))!.reason).toContain('60 minutes');
  });
  it('reads several such tables one under another', () => {
    const d = read([...LOTION, '||||', ...LOTION.map((r) => r.replace('Lavender Lotion Bar', 'Oat Lotion Bar').replace('|15|||', '|10|||'))]); clean(d);
    expect(got(d)).toEqual([['Lavender Lotion Bar', 15, 16.95], ['Oat Lotion Bar', 10, 16.95]]);
  });
  it('takes a batch size written before the name, and leaves fees and profit out', () => {
    const d = read(['Batch size|6||', 'Product name|Fern Mug||', 'Material|Amount|Price|', 'Clay|3 lb|$1.00/lb|', 'Shipping box|6|$0.50 ea|', 'Shipping|||$4.00', 'Etsy fees|||$2.00', 'Profit|||$9.00']); clean(d);
    expect(got(d)).toEqual([['Fern Mug', 6, 6]]);
  });
  it('does not hand the end of one table to the next', () => {
    const d = read(['Rose Tea||', 'Ingredient|Amount|Price', 'Petals|2 oz|$1.00/oz', 'Makes|8|', '||', 'Mint Tea||', 'Ingredient|Quantity|Price', 'Leaves|3 oz|$1.00/oz', 'Makes|6|']); clean(d);
    expect(got(d)).toEqual([['Rose Tea', 8, 2], ['Mint Tea', 6, 3]]);
  });
  it('reads a time column in hours as hours', () => {
    const d = read(['Product|Makes|Labor (hrs)|Material|Amount|Price', 'Mug|4|1.5|Clay|2 lb|$1.00/lb', '|||Glaze|4 oz|$0.50/oz']); clean(d);
    expect(d.recipes[0]!.minutes).toBe(90 * M);
  });
});

describe('codes beside names', () => {
  const row = (sku: string, name: string, item: string, qty: string, u: string, cost: string, ext: string) => `${sku}|${name}|Candles|12|${item}|${qty}|${u}|${cost}|${u}|${ext}|$24.00`;
  const FLAT = ['SKU|Product Name|Category|Batch Qty|Ingredient|Qty Used|UOM|Unit Cost|Cost UOM|Ext. Cost|Retail',
    row('CN-01', 'Tobacco & Vanilla 9oz', 'Coco soy wax', '6', 'lb', '3.25', '19.50'), row('CN-01', 'Tobacco & Vanilla 9oz', 'FO Tobacco', '9.6', 'oz', '1.75', '16.80'), row('CN-01', 'Tobacco & Vanilla 9oz', 'Amber jar 9oz', '12', 'ea', '1.42', '17.04'), row('CN-01', 'Tobacco & Vanilla 9oz', 'CD-18 wick', '12', 'ea', '0.11', '1.32'),
    row('CN-02', 'Linen 9oz', 'Coco soy wax', '6', 'lb', '3.25', '19.50'), row('CN-02', 'Linen 9oz', 'FO Linen', '9.6', 'oz', '1.40', '13.44'), row('CN-02', 'Linen 9oz', 'Amber jar 9oz', '12', 'ea', '1.42', '17.04'), row('CN-02', 'Linen 9oz', 'CD-18 wick', '12', 'ea', '0.11', '1.32')];
  const want = [['Tobacco & Vanilla 9oz', 12, 54.66], ['Linen 9oz', 12, 51.3]];
  it('names recipes by their name, not their SKU', () => { const d = read(FLAT); clean(d); expect(got(d)).toEqual(want); });
  it('does so for other words for a code and a name', () => {
    for (const [code, name] of [['Product Code', 'Item'], ['Item #', 'Product'], ['Product ID', 'Description']]) {
      const d = read([FLAT[0]!.replace('SKU', code!).replace('Product Name', name!), ...FLAT.slice(1)]);
      expect(got(d), code).toEqual(want);
    }
  });
  it('uses the code when there is no name at all', () => {
    const d = read(['SKU|Makes|Ingredient|Amount|Price', 'A1|2|Clay|2 lb|$1.00/lb', 'A1|2|Glaze|1 oz|$1.00/oz', 'A2|2|Clay|1 lb|$1.00/lb', 'A2|2|Glaze|1 oz|$1.00/oz']); clean(d);
    expect(got(d)).toEqual([['A1', 2, 3], ['A2', 2, 2]]);
  });
});

describe('answers the sheet already gives', () => {
  it('offers a number in the title as the batch size, and tidies the name once it is taken', () => {
    const rows = ['Whipped Tallow Balm - 6 jars|||', 'ingredient|%|grams|price per kg', 'Tallow|70%|420|$18.00', 'Jojoba oil|25%|150|$32.00', 'Vitamin E|5%|30|$60.00', 'Jar 100ml||6 pcs|$0.90 each', 'Total|100%|600|'];
    const first = read(rows);
    expect(first.questions).toEqual([expect.objectContaining({ kind: 'makes', suggest: 6 })]);
    const d = read(rows, { makes: { [first.recipes[0]!.key]: 6 } }); clean(d);
    expect(got(d)).toEqual([['Whipped Tallow Balm', 6, 19.56]]);
    expect(d.notices).toEqual([]); // 600 is the grams, not a cost to compare with
  });
  it('never takes a size for a count', () => {
    for (const name of ['Rose Soap - 8 oz', 'Rose Soap (100 ml)', 'Rose Soap - 2 version', 'Rose Soap']) {
      const q = read([`${name}||`, 'Oil|4 oz|$1.00/oz', 'Lye|1 oz|$1.00/oz']).questions[0]!;
      expect(q, name).toMatchObject({ kind: 'makes', suggest: null });
    }
  });
  it('uses a weight given beside a volume', () => {
    const d = read('Recipe,Batch makes,Ingredient,Quantity,Package,Package cost,Minutes\n"Cedar, Sage & Clove Soap",10,"Olive oil, pomace","1 1/2 lb","1 gal (7.6 lb)","$27.00",60\n,,"Palm oil",12 oz,"7 lb pail",$14.00,\n,,Sodium hydroxide,4.2 oz,2 lbs,$11.00,\n'); clean(d);
    expect(got(d)).toEqual([['Cedar, Sage & Clove Soap', 10, 8.27]]);
    expect(d.recipes[0]!.minutes).toBe(60 * M);
  });
  it('explains a list of finished products instead of calling them materials', () => {
    const d = read(['Item|Materials cost|Labor (hrs)|Price', 'Moonstone studs|$4.20|0.5|$28', 'Twist ring|$6.10|1|$45']);
    expect(d.recipes).toEqual([]); expect(d.materials).toEqual([]);
    expect(d.why).toMatch(/finished products.*needs what goes into each product: the materials, and how much/);
  });
  it('reads recipes with no prices anywhere, and asks for each price once', () => {
    const d = read('Peppermint Foot Scrub\t\nSugar\t4 cups\nCoconut oil\t2 cups\nPeppermint EO\t40 drops\n4oz jar\t8\nMakes\t8\n\t\nBrown Sugar Lip Scrub\t\nBrown sugar\t1 cup\nHoney\t2 tbsp\nTin\t10\nMakes\t10');
    expect(d.recipes.map((r) => [r.name, r.makes, r.lines.length])).toEqual([['Peppermint Foot Scrub', 8, 4], ['Brown Sugar Lip Scrub', 10, 3]]);
    expect(d.questions).toHaveLength(7);
    expect(d.unread).toEqual([]);
  });
  it('reads drops', () => {
    const d = read(['Foot Scrub, makes 8||', 'Sugar|4 cups|$1.00/cup', 'Mint oil|40 drops|$0.50/ml']); clean(d);
    expect(got(d)).toEqual([['Foot Scrub', 8, 5]]);
  });
  it('asks one simple question about pack details written in a name', () => {
    const d = read(['Beaded Bracelet||', 'Material|Used|Cost', '8mm lava beads (100 pack $6.50)|20|$1.30', 'Stretch cord (25 yd roll $4.99)|10 in|$0.06', 'Charm|1|$0.45', '|Total|$1.81']);
    expect(d.questions.map((q) => q.kind)).toEqual(['makes']);
    expect(two(d.recipes[0]!.batch)).toBe(1.81);
  });
});

describe('more shapes, made up after the reader was written', () => {
  const cases: [string, string[], (string | number)[][], string[]][] = [
    ['a product name as the heading, and "Cost/unit"', ['Beeswax Pillar|Qty|Unit|Cost/unit|Total', 'Beeswax|2|lb|$5.00|$10.00', 'Wick|4|each|$0.50|$2.00', 'Total||||$12.00', 'Yield|4|||', 'Cost per candle||||$3.00'], [['Beeswax Pillar', 4, 12]], []],
    ['products down the side under a blank corner', ['|Clay (lb)|Glaze (oz)|Makes|Sells for', 'Price|$1.00|$0.50||', 'Mug|3|1|2|$30', 'Bowl|5|2|2|$40'], [['Mug', 2, 3.5], ['Bowl', 2, 6]], []],
    ['a cost summary beside the recipe', ['Rose Bar||||Summary|', 'Oil|2 lb|$2.00/lb||Batch cost|$5.00', 'Lye|4 oz|$0.25/oz||Bars per batch|10', '||||Cost per bar|$0.50', '||||Retail|$8.00'], [['Rose Bar', 1, 5]], ['makes']],
    ['bullets, and no units anywhere', ['Product|Component|Used|Pack qty|Pack cost', 'Hoop Earrings|- Ear wires|2|100|$20.00', '|- Beads|10|200|$10.00', '|- Card|1|50|$10.00'], [['Hoop Earrings', 1, 1.1]], ['makes']],
    ['prices under the recipe', ['Lip Balm|makes 20|', 'Beeswax|2 oz|', 'Coconut oil|4 oz|', 'Tube|20|', '||', 'Supply|Size|Price', 'Beeswax|1 lb|$16.00', 'Coconut oil|1 lb|$8.00', 'Tube|100|$25.00'], [['Lip Balm', 20, 9]], []],
    ['the amount before the name, and "3 per batch"', ['Winter Candle, 3 per batch||', 'Qty|Item|Cost', '2 lb|Soy wax|$6.00', '3|Jar|$3.00', '|Total|$9.00'], [['Winter Candle', 3, 9]], []],
    ['a blank row after every line', ['Fig Soap|makes 8|', '||', 'Oil|1 lb|$4.00/lb', '||', 'Lye|2 oz|$0.50/oz', '||', 'Mint Soap|makes 8|', '||', 'Oil|2 lb|$4.00/lb', '||', 'Lye|3 oz|$0.50/oz'], [['Fig Soap', 8, 5], ['Mint Soap', 8, 9.5]], []],
    ['three side by side with totals', ['A Balm|||B Balm|||C Balm||', 'Wax|2 oz|$1.00|Wax|3 oz|$1.50|Wax|4 oz|$2.00', 'Tin|4|$2.00|Tin|4|$2.00|Tin|4|$2.00', 'Total||$3.00|Total||$3.50|Total||$4.00', 'Makes|4||Makes|4||Makes|4|'], [['A Balm', 4, 3], ['B Balm', 4, 3.5], ['C Balm', 4, 4]], []],
  ];
  for (const [name, rows, want, asks] of cases) {
    it(`reads ${name}`, () => { const d = read(rows); expect(got(d)).toEqual(want); expect(d.questions.map((q) => q.kind)).toEqual(asks); expect(d.unread).toEqual([]); });
  }
  it('says when a sheet without units was counted in pieces, and does not when units are there', () => {
    expect(read(cases[3]![1]).notices).toEqual([expect.stringContaining('counted in pieces')]);
    expect(read(cases[4]![1]).notices).toEqual([]);
  });
  it('never takes minutes per batch for a batch size', () => {
    expect(read(['Rose Bar||', 'Oil|2 lb|$2.00/lb', 'Lye|4 oz|$0.25/oz', 'Minutes per batch|45|', 'Makes|10|']).recipes[0]).toMatchObject({ makes: 10, minutes: 45 * M });
  });
});

describe('nothing is dropped without a word', () => {
  it('accounts for every filled cell in every sheet above', () => {
    for (const rows of [SUPPLIES, BOMBS]) {
      const grid = load(tabs(rows)); const d = readSheet(grid, NO_FIXES);
      grid.forEach((row, r) => row.forEach((t, c) => { if (t) expect(d.marks[`${r},${c}`], `${r},${c} ${t}`).toBeDefined(); }));
    }
  });
});
