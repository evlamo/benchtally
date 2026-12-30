import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { answerReading, NO_FIXES, readSheet, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';

// The eleventh independent review: a pack, its uses and the cost of one use, parts of a recipe under headings of their own,
// products with their totals beside their names, small labels around the title, and costs written without a money sign.
// Costs are worked out by hand. "Quiet" means nothing was asked, so the sheet could be saved as it stands.

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const quiet = (text: string, ...want: unknown[]) => { const d = read(text); expect(kinds(d), text).toEqual([]); expect(got(d), text).toEqual(want); return d; };
const all = <K extends Question['kind']>(d: Draft, kind: K) => d.questions.filter((q) => q.kind === kind) as Extract<Question, { kind: K }>[];
/** Only this was asked. */
const asked = <K extends Question['kind']>(d: Draft, kind: K, text: string) => { expect(kinds(d), text).toEqual([kind]); return all(d, kind); };

// A mug blank at $24.00 gives 6 mugs, ink at $50.00 gives 100 and paper at $10.00 gives 100: one mug takes $4.00 + $0.50 + $0.10.
const MUG = 'Mug blank|$24.00|6|$4.00\nInk set|$50.00|100|$0.50\nPaper|$10.00|100|$0.10';
const mug = (paid: string, count: string, one: string, makes = 1) => `Sublimation mug|makes ${makes}||\nSupply|${paid}|${count}|${one}\n${MUG}`;

describe('F1: what a pack costs, how many uses it gives, and what one use costs', () => {
  it('is one use in each product when the headings say so', () => {
    for (const paid of ['Cost', 'Price', 'Pack price', 'Paid']) for (const count of ['Uses', '# of uses', 'Uses per pack', 'Number of uses', 'Makes'])
      for (const one of ['Cost per use', 'Cost per mug', 'Per mug']) quiet(mug(paid, count, one), ['Sublimation mug', 1, 4.6]);
  });
  it('and six of them in a batch of six', () => { quiet(mug('Pack price', 'Uses', 'Cost per use', 6), ['Sublimation mug', 6, 27.6]); });
  it('the sheet\'s own total settles it too', () => {
    for (const total of ['Total', 'Cost per mug', 'Total cost']) quiet(`${mug('Cost', 'Uses', 'Cost per use')}\n${total}|||$4.60`, ['Sublimation mug', 1, 4.6]);
  });
  it('is asked about when the words could mean a pack or what was used, and never counted as $84.00 in silence', () => {
    for (const [paid, count, one] of [['Total cost', 'Qty', 'Cost each'], ['Cost', 'Qty', 'Unit cost'], ['Paid', 'Pieces', 'Cost per item'], ['Total cost', 'Pack size', 'Cost each'], ['Price', 'Qty', 'Cost each']] as const) {
      const text = mug(paid, count, one); const d = read(text); const [q] = asked(d, 'reading', text);
      // One mug blank from the pack, or all six of them.
      expect(q!.name).toBe('Mug blank'); expect(q!.options.map((o) => two(o.cost)).sort((a, b) => a - b), text).toEqual([4, 24]);
      const pick = (cost: number) => got(read(text, { sections: answerReading(d.sections, q!.section, q!.options.find((o) => two(o.cost) === cost)!.roles) }));
      expect(pick(4), text).toEqual([['Sublimation mug', 1, 4.6]]); expect(pick(24), text).toEqual([['Sublimation mug', 1, 84]]);
    }
  });
  it('a quantity, a price for one and the total after them is still what was used', () => {
    quiet('Sol candle|makes 6||\nItem|Qty|Each|Total\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00', ['Sol candle', 6, 9]);
    quiet('Sol candle|makes 6||\nMaterial|Qty used|Unit cost|Line total\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00', ['Sol candle', 6, 9]);
  });
  it('the total first and the price for one last is asked about, with both answers on offer', () => {
    const text = 'Sol candle|makes 6||\nItem|Total|Qty|Each\nWax|$6.00|3|$2.00\nJar|$3.00|6|$0.50'; const d = read(text); const [q] = asked(d, 'reading', text);
    expect(got(read(text, { sections: answerReading(d.sections, q!.section, q!.options.find((o) => two(o.cost) === 6)!.roles) }))).toEqual([['Sol candle', 6, 9]]);
  });
  it('a pack, what is in it, what one costs and how many are used is read as before', () => {
    quiet('Moon studs|makes 1|||\nPart|Pack price|Pack qty|Each|Used\nPosts|$9.00|100|$0.09|2\nMoons|$12.00|20|$0.60|1', ['Moon studs', 1, 0.78]);
  });
  it('batches from a pack give what one batch takes, however many products that makes', () => {
    quiet('Ash candle|makes 6||\nMaterial|Pack cost|Batches per pack|Cost per batch\nWax|$24.00|4|$6.00\nScent|$20.00|10|$2.00', ['Ash candle', 6, 8]);
  });
  it('one row proves nothing, so the headings decide', () => { quiet('Sublimation mug|makes 1||\nSupply|Pack price|Uses|Cost per use\nMug blank|$24.00|6|$4.00', ['Sublimation mug', 1, 4]); });
});

const OAT = 'Olive oil|16 oz|$0.25|$4.00\nLye|4 oz|$0.50|$2.00'; const PACK = 'Box|10|$0.15|$1.50\nLabel|10|$0.05|$0.50';
describe('F2: a part of the recipe under a heading row of its own', () => {
  it('goes on with the recipe above it, with or without a blank row', () => {
    for (const [a, b] of [['Ingredients', 'Packaging'], ['Materials', 'Packaging'], ['Material', 'Packaging'], ['Ingredient', 'Packaging'], ['Oils', 'Additives'], ['Materials', 'Findings'], ['Ingredients', 'Supplies']]) for (const gap of ['', '|||\n'])
      quiet(`Oat bar|makes 10||\n${a}|Amount|Unit cost|Cost\n${OAT}\n${gap}${b}|Amount|Unit cost|Cost\n${PACK}`, ['Oat bar', 10, 8]);
  });
  it('and its subtotals and the total for all of it are checked, not added', () => {
    const d = quiet(`Oat bar|makes 10||\nIngredients|Amount|Unit cost|Cost\n${OAT}\nSubtotal|||$6.00\nPackaging|Amount|Unit cost|Cost\n${PACK}\nSubtotal|||$2.00\nTotal|||$8.00\nCost per bar|||$0.80`, ['Oat bar', 10, 8]);
    expect(two(d.recipes[0]!.each)).toBe(0.8);
  });
  it('a total that does not agree is asked about', () => {
    const text = `Oat bar|makes 10||\nIngredients|Amount|Unit cost|Cost\n${OAT}\nPackaging|Amount|Unit cost|Cost\n${PACK}\nTotal|||$9.00`; const [q] = asked(read(text), 'total', text);
    expect([two(q!.says), two(q!.ours)]).toEqual([9, 8]);
  });
  it('one answer makes it a product of its own again', () => {
    const text = `Oat bar|makes 10||\nIngredients|Amount|Unit cost|Cost\n${OAT}\nPackaging|Amount|Unit cost|Cost\n${PACK}`;
    expect(got(read(text, { groups: { 4: false } }))).toEqual([['Oat bar', 10, 6], ['My product', 1, 2]]);
  });
  it('a heading with a product\'s name in it starts that product', () => {
    const d = read(`Oat bar|makes 10||\nIngredient|Amount|Unit cost|Cost\n${OAT}\nFig bar|Amount|Unit cost|Cost\n${PACK}`);
    expect(got(d)).toEqual([['Oat bar', 10, 6], ['Fig bar', 1, 2]]); expect(kinds(d)).toEqual(['makes']);
  });
  it('after a gap, under two recipes, nothing says whose it is: it stands alone until one tap joins it', () => {
    const text = `Oat bar|makes 10||\nIngredient|Amount|Unit cost|Cost\n${OAT}\n\nFig bar|makes 8||\nThing|Amount|Each|Cost\nFigs|6|$0.50|$3.00\n\nPackaging|Amount|Unit cost|Cost\n${PACK}`;
    const d = read(text); expect(got(d)).toEqual([['Oat bar', 10, 6], ['Fig bar', 8, 3], ['My product', 1, 2]]); expect(kinds(d)).toEqual(['makes']); expect(d.recipes[2]!.nameRows).toEqual([9]);
    expect(got(read(text, { groups: { 9: true } }))).toEqual([['Oat bar', 10, 6], ['Fig bar', 8, 5]]);
  });
  it('a second table with a title of its own is a second product', () => {
    quiet(`Oat bar|makes 10||\nIngredient|Amount|Unit cost|Cost\n${OAT}\n\nFig bar|makes 8||\nIngredient|Amount|Unit cost|Cost\n${PACK}`, ['Oat bar', 10, 6], ['Fig bar', 8, 2]);
  });
});

const SOL = 'Wax|3|$2.00|$6.00\nJar|6|$0.50|$3.00'; const FERN = 'Wax|2|$2.00|$4.00\nJar|2|$0.50|$1.00';
describe('F3: products with their totals on the row of their name', () => {
  it('are products, each with its own lines, and their totals are checked', () => {
    for (const [a, b] of [['Sol candle|6||$9.00', 'Fern candle|4||$5.00'], ['Sol candle|||$9.00', 'Fern candle|||$5.00'], ['Sol candle (6)|||$9.00', 'Fern candle (4)|||$5.00'], ['SOL CANDLE|||$9.00', 'FERN CANDLE|||$5.00'], ['Sol candle|6||', 'Fern candle|4||']]) for (const gap of ['', '|||\n']) {
      const text = `Item|Qty|Each|Cost\n${a}\n${SOL}\n${gap}${b}\n${FERN}`; const d = read(text);
      expect(d.recipes.map((r) => [r.name.toLowerCase().replace(/ \(\d\)/, ''), two(r.batch)]), text).toEqual([['sol candle', 9], ['fern candle', 5]]);
      expect(kinds(d).filter((k) => k !== 'makes'), text).toEqual([]);
    }
  });
  it('the number beside the name is offered as the batch size, filled in, and never taken unasked', () => {
    const text = `Item|Qty|Each|Cost\nSol candle|6||$9.00\n${SOL}\nFern candle|4||$5.00\n${FERN}`; const d = read(text);
    expect(all(d, 'makes').map((q) => q.suggest)).toEqual([6, 4]); expect(d.recipes.map((r) => r.makes)).toEqual([1, 1]);
    const yes = read(text, { makes: Object.fromEntries(d.recipes.map((r, i) => [r.key, [6, 4][i]!])) });
    expect(kinds(yes)).toEqual([]); expect(yes.recipes.map((r) => [r.name, r.makes, two(r.each)])).toEqual([['Sol candle', 6, 1.5], ['Fern candle', 4, 1.25]]);
  });
  it('three of them, the last with one line', () => {
    const d = read(`Item|Qty|Each|Cost\nSol candle|6||$9.00\n${SOL}\nFern candle|4||$5.00\n${FERN}\nOak candle|1||$2.00\nWax|1|$2.00|$2.00`);
    expect(got(d)).toEqual([['Sol candle', 1, 9], ['Fern candle', 1, 5], ['Oak candle', 1, 2]]);
  });
  it('a total that is off is asked about, and the products stay apart', () => {
    const d = read(`Item|Qty|Each|Cost\nSol candle|6||$9.50\n${SOL}\nFern candle|4||$5.00\n${FERN}`);
    expect(got(d)).toEqual([['Sol candle', 1, 9], ['Fern candle', 1, 5]]); expect(all(d, 'total').map((q) => [two(q.says), two(q.ours)])).toEqual([[9.5, 9]]);
  });
  it('materials with no price yet are not products', () => {
    for (const title of ['Lavender soap|makes 10|\n', '']) {
      const d = read(`${title}Ingredient|Amount|Cost\nLye|4|\nOil|16 oz|$4.00\nGlycerin|2|\nScent|1 oz|$2.00`);
      expect(d.recipes.length).toBe(1); expect(two(d.recipes[0]!.batch)).toBe(6); expect(all(d, 'price').length).toBe(2);
    }
  });
  it('groups with their subtotals inside a recipe stay groups, whatever they are called', () => {
    for (const [a, b] of [['Oils', 'Packaging'], ['Wet side', 'Wrapping']]) for (const total of ['', '\nTotal||$8.00']) {
      const d = read(`Rose soap|makes 10||\nItem|Qty|Cost\n${a}||$6.00\nOlive|16 oz|$4.00\nCoconut|8 oz|$2.00\n${b}||$2.00\nBox|10|$1.50\nLabel|10|$0.50${total}`);
      expect(got(d), a + total).toEqual([['Rose soap', 10, 8]]); expect(kinds(d).filter((k) => k !== 'costMeaning'), a + total).toEqual([]);
    }
  });
  it('layers with a count each, under a recipe that says how many it makes, are no products', () => {
    const d = read('Rose soap|makes 10|\nItem|Qty|Cost\nLayer 1|2|\nOil|8 oz|$2.00\nLye|2 oz|$1.00\nLayer 2|2|\nOil|8 oz|$2.00\nLye|2 oz|$1.00');
    expect(got(d)).toEqual([['Rose soap', 10, 6]]); expect(all(d, 'makes')).toEqual([]);
  });
  it('a material that costs what the others come to is still a material', () => {
    const d = read('Gift kit|makes 1||\nItem|Qty|Each|Cost\nBasket|1|$6.00|$6.00\nSoap|2|$2.00|$4.00\nRibbon|1|$2.00|$2.00'); expect(got(d)).toEqual([['Gift kit', 1, 12]]);
  });
});

const COASTER = 'Material|Qty|Each|Cost\nResin|12 oz|$0.40|$4.80\nFelt|4|$0.30|$1.20'; const CANDLE = `Material|Qty|Each|Cost\n${SOL}`;
describe('F4: small labels around the title', () => {
  it('words that say how many a batch makes are taken', () => {
    for (const say of ['4 coasters', 'yield 4', 'Batch: 4', '4 per batch', '4 pack']) quiet(`Resin coasters|${say}||\n${COASTER}`, ['Resin coasters', 4, 6]);
  });
  it('a number that may be a batch size or a set keeps the name, and is offered filled in', () => {
    for (const say of ['set of 4', 'Set of 4', 'pack of 4', 'box of 4', '4 per set', 'qty 4', 'Qty: 4', 'x4', '4', '(4)']) {
      const text = `Resin coasters|${say}||\n${COASTER}`; const d = read(text); const [q] = asked(d, 'makes', text);
      expect(got(d), say).toEqual([['Resin coasters', 1, 6]]); expect(q!.suggest, say).toBe(4);
      expect(read(text, { makes: { [d.recipes[0]!.key]: 4 } }).recipes.map((r) => [r.makes, two(r.each)]), say).toEqual([[4, 1.5]]);
    }
  });
  it('a year beside a title is no batch size', () => { const d = read(`Soap costs|2026||\nMaterial|Qty|Each|Cost\n${OAT}`); expect(got(d)).toEqual([['Soap costs', 1, 6]]); expect(all(d, 'makes')[0]!.suggest).toBeNull(); });
  it('a row between the title and the headings says something about the product, and is listed as left out', () => {
    for (const row of ['Prep time|45 min', 'Cure time|4 weeks', 'Date|3/1/2026', 'Category|Candles', 'SKU|SOL-1', 'Price|$18.00', 'Retail|$18.00', 'Weight|8 oz', 'Notes|pour at 135', 'Labor|45 min', 'Colour|Blue', 'Size|8 oz', 'Version|2', 'Season|Fall 2026', 'Wholesale|$9.00', 'Scent|Fig']) {
      const d = quiet(`Sol candle|makes 6||\n${row}||\n${CANDLE}`, ['Sol candle', 6, 9]);
      expect(d.materials.map((m) => m.name), row).toEqual(['Wax', 'Jar']);
    }
  });
  it('several of them at once', () => {
    const d = quiet(`Sol candle|makes 6||\nSKU|SOL-1||\nSize|8 oz||\nRetail|$18.00||\nWholesale|$9.00||\nNotes|pour at 135||\n${CANDLE}`, ['Sol candle', 6, 9]);
    expect(two(d.recipes[0]!.price!)).toBe(18); expect(d.ignored.map((x) => x.reason)).toContain('A detail about the product, not a material');
  });
  it('lines above the headings of a price list are still the recipe', () => {
    quiet('Fig candle|makes 6|\nWax|3 lb|\nScent|3 oz|\nJar|6|\nSupplies|Paid|Got\nWax|$32.00|10 lb\nScent|$24.00|16 oz\nJar|$36.00|24', ['Fig candle', 6, 23.1]);
    quiet('Fig candle|makes 6|\nWax|3 lb|\nScent|3 oz|\nJar|6|\n\nSupplies|Paid|Got\nWax|$32.00|10 lb\nScent|$24.00|16 oz\nJar|$36.00|24', ['Fig candle', 6, 23.1]);
  });
  it('a batch size in other words is never the name', () => {
    for (const [a, b] of [['Product 1: Ash candle', 'Quantity produced: 6'], ['Product: Ash candle', 'Quantity produced: 6'], ['Ash candle', 'Quantity produced: 6'], ['Ash candle', 'Units produced|6'], ['Ash candle', 'Yield: 6 candles'], ['Ash candle', 'Batch yield|6'], ['Ash candle', 'Qty per batch|6'], ['Ash candle', 'Candles per batch|6'], ['Ash candle', 'Servings|6'], ['Ash candle', 'Number made|6'], ['Ash candle', 'Pieces produced: 6']])
      quiet(`${a}|||\n${b}||\n${CANDLE}`, ['Ash candle', 6, 9]);
  });
  it('"Output, 6" may be one, so it is offered', () => {
    const text = `Ash candle|||\nOutput|6||\n${CANDLE}`; const d = read(text); expect(got(d)).toEqual([['Ash candle', 1, 9]]); expect(asked(d, 'makes', text)[0]!.suggest).toBe(6);
  });
});

describe('F5: a grid of costs written without a money sign', () => {
  it('is read as costs when the sheet\'s own total adds them up, or when every figure is written in cents', () => {
    for (const total of ['Total cost', 'Total', 'Cost', 'Total materials', '']) for (const makes of ['Makes|6|4', '']) {
      const text = ['Item|Ash candle|Elm candle', 'Wax|6.00|4.00', 'Jar|3.00|1.00', total && `${total}|9.00|5.00`, makes].filter(Boolean).join('\n'); const d = read(text);
      expect(d.recipes.map((r) => [r.name, two(r.batch)]), text).toEqual([['Ash candle', 9], ['Elm candle', 5]]);
      expect(kinds(d).filter((k) => k !== 'makes'), text).toEqual([]);
    }
  });
  it('whole numbers a "Total cost" row adds up are costs too', () => {
    const d = read('Item|Ash candle|Elm candle\nWax|6|4\nJar|3|1\nTotal cost|9|5'); expect(d.recipes.map((r) => two(r.batch))).toEqual([9, 5]); expect(all(d, 'price')).toEqual([]);
  });
  it('amounts are still amounts: with a price list, or with a total that is no cost', () => {
    const PRICES = '\n\nMaterial|Price|Size\nOil|$32.00|160 oz\nLye|$8.00|80 oz';
    for (const grid of ['Item|Rose|Mint\nOil|24.00|20.00\nLye|4.00|0.00', 'Item|Rose|Mint\nOil|24|20\nLye|4|0\nTotal|28|20', 'Item|Rose|Mint\nOil|24|20\nLye|4|0\nTotal oz|28|20']) {
      const d = read(grid + PRICES); expect(kinds(d), grid).toContain('unit'); expect(d.recipes.every((r) => r.batch === 0), grid).toBe(true);
    }
  });
});
