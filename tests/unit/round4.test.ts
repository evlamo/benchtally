import { describe, expect, it } from 'vitest';
import { mergeEdit } from '../../shared/edit.ts';
import { fixed, M } from '../../shared/money.ts';
import { wholePacks } from '../../shared/plan.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, resection, type Draft, type Fixes } from '../../shared/import/read.ts';
import { SHEETS } from './more-sheets-4.ts';

// The fourth independent review: the sheets it found misread, with the costs worked out by hand there.

const tabs = (text: string): string => text.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n');
const load = (text: string): Grid => { const s = splitText(tabs(text)); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch), two(r.each)]);
const kinds = (d: Draft) => d.questions.map((q) => q.kind);
const right = (text: string, want: unknown[]) => { const d = read(text); expect(got(d), text).toEqual(want); expect(kinds(d), text).toEqual([]); expect(d.recipes.every((r) => r.complete)).toBe(true); return d; };

describe('F1: a cost for one product is never divided by the batch size', () => {
  it('takes "Cost per bar" as a check when the batch cost is there too, in either order', () => {
    for (const t of ['Oat Bar|makes 10|\nMaterial|Cost per bar|Cost per batch\nOil|$0.40|$4.00\nLye|$0.35|$3.50\nWrap|$0.20|$2.00', 'Oat Bar|makes 10|\nMaterial|Batch cost|Cost per bar\nOil|$4.00|$0.40\nLye|$3.50|$0.35\nWrap|$2.00|$0.20\nTotal|$9.50|$0.95']) {
      expect(right(t, [['Oat Bar', 10, 9.5, 0.95]]).notices).toEqual([]);
    }
  });
  it('multiplies it by the batch when it is the only cost', () => {
    right('Soy Candle|makes 12\nMaterial|Cost per candle\nWax|$1.10\nWick|$0.15\nJar|$1.25', [['Soy Candle', 12, 30, 2.5]]);
    const d = right('Oat Bar||\nMakes|10|\nMaterial|Per bar\nOil|$0.40\nLye|$0.35\nWrap|$0.20\nTotal|$0.95', [['Oat Bar', 10, 9.5, 0.95]]);
    expect(d.notices).toEqual([]);
  });
  it('reads what one pack makes, whatever it is called', () => {
    const t = (makes: string, last = '|Cost per item') => `Product|Material|Pack cost|${makes}${last}\nBath bomb|Baking soda|$12.00|40${last && '|$0.30'}\nBath bomb|Citric acid|$18.00|60${last && '|$0.30'}\nBath bomb|Wrap|$5.00|100${last && '|$0.05'}`;
    for (const h of ['Yield per pack', 'Pack makes', 'Uses per pack', 'Makes per bag', 'Bombs per pack', 'How many it makes', 'Makes']) for (const last of ['|Cost per item', '|Cost per use', '']) right(t(h, last), [['Bath bomb', 1, 0.65, 0.65]]);
  });
  it('still reads a real batch size in a column', () => {
    right('Product|Makes|Material|Batch cost\nMug|4|Clay|$2.00\nMug|4|Glaze|$1.00\nBowl|2|Clay|$2.00\nBowl|2|Glaze|$1.00', [['Mug', 4, 3, 0.75], ['Bowl', 2, 3, 1.5]]);
  });
  it('will not call a recipe ready while the sheet\'s own costs say something else', () => {
    const t = 'Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00';
    const q = read(t).questions[0]!; if (q.kind !== 'differs') throw new Error('wrong question');
    expect(q.lines.map((l) => [l.name, two(l.says), two(l.ours)])).toEqual([['Oil', 4, 64]]);
    const kept = read(t, { agreed: [q.key] }); expect(kinds(kept)).toEqual([]); expect(got(kept)).toEqual([['Rose Bar', 4, 66, 16.5]]);
    const theirs = read(t, { price: Object.fromEntries(q.lines.map((l) => [l.material, l.price])) }); expect(kinds(theirs)).toEqual([]); expect(got(theirs)).toEqual([['Rose Bar', 4, 6, 1.5]]);
    expect(kinds(read(t, { skip: [q.key] }))).toEqual([]);
  });
  it('does not hold the old cost of a line against an amount the maker corrected', () => {
    const t = 'Rose Bar|makes 4||\nOil|16 oz|$0.25/oz|$4.00\nLye|3 oz|$0.40/oz|$1.20'; right(t, [['Rose Bar', 4, 5.2, 1.3]]);
    const d = read(t, { edits: { '1,1': '32 oz' } }); expect(got(d)).toEqual([['Rose Bar', 4, 9.2, 2.3]]); expect(kinds(d)).toEqual([]);
    // Changing what the sheet says it costs is still a claim to check.
    expect(kinds(read(t, { edits: { '1,3': '$9.00' } }))).toEqual(['differs']);
  });
  it('checks a cost for one against the amounts too, but not to a fraction of a cent', () => {
    const t = (wax: string) => `Fig Candle|makes 12|||\nMaterial|Amount|Pack size|Pack price|Cost per candle\nWax|6 lb|50 lb|$75.00|${wax}\nWick|12|100|$10.00|$0.10`;
    right(t('$0.75'), [['Fig Candle', 12, 10.2, 0.85]]);
    expect(kinds(read(t('$1.75')))).toEqual(['differs']);
    right('Pins|makes 100||\nMaterial|Amount|Price|Cost per card\nCard|100|$0.0249 each|$0.02', [['Pins', 100, 2.49, 0.02]]);
  });
});

describe('F2: a name, a batch size and costs are a recipe', () => {
  it('reads it with and without headings, and says that overhead was left out', () => {
    right('Rose Soap|makes 10\nOlive oil|$4.00\nLye|$1.73', [['Rose Soap', 10, 5.73, 0.57]]);
    const d = right('Rose Soap|makes 10|\nMaterial|Cost\nOlive oil|$4.00\nLye|$1.73\nOverhead|$2.00', [['Rose Soap', 10, 5.73, 0.57]]);
    expect(d.notices).toEqual([expect.stringMatching(/Overhead of 2\.00 was left out/)]);
    expect(d.ignored.find((i) => i.text.startsWith('Overhead'))!.reason).toContain('not a material');
    right('Rose Soap|makes 10|\nMaterial|Cost\nOlive oil|$4.00\nLye|$2.00\nWaste 5%|$0.30', [['Rose Soap', 10, 6.3, 0.63]]);
  });
  it('asks one plain question when there is no batch size, and takes either answer', () => {
    const t = 'Rose Soap|\nMaterial|Cost\nOlive oil|$4.00\nLye|$1.73'; const d = read(t);
    expect(d.questions).toEqual([expect.objectContaining({ kind: 'list', text: 'Is this a recipe or a price list?' })]);
    const asRecipe = read(t, { sections: d.sections.map((s) => resection(load(t), s, 'recipes', '.')) });
    expect(kinds(asRecipe)).toEqual(['makes']); expect(got(asRecipe)[0]![2]).toBe(5.73);
    const asList = read(t, { sections: d.sections }); expect(kinds(asList)).toEqual([]); expect(asList.why).toContain('price list');
  });
  it('still reads a real price list as one, with or without a title', () => {
    for (const t of ['Supplies 2026|\nOlive oil|$14.00\nLye|$8.73', 'My price list|\nMaterial|Price\nOlive oil|$14.00\nLye|$8.73', 'What I pay for materials||\nMaterial|Size|Price\nOlive oil|8 lb|$32.00\nLye|2 lb|$12.80', 'Material|Price\nOlive oil|$14.00\nLye|$8.73', 'Oils|\nOlive oil|$14.00\nCastor oil|$8.73']) {
      const d = read(t); expect(d.sections.map((s) => s.kind), t).toEqual(['prices']); expect(kinds(d), t).toEqual([]); expect(d.recipes).toEqual([]);
    }
  });
});

describe('F3: headings are not products', () => {
  const S1 = 'Soap|Oil oz|Oil $|Lye oz|Lye $|Scent oz|Scent $|Bars\nOat|16|$3.50|3|$1.20|1|$1.30|10\nMint|14|$3.00|2.5|$1.00|1|$1.00|8';
  it('reads an amount and a cost for each material across, one product to a row', () => {
    const d = right(S1, [['Oat', 10, 6, 0.6], ['Mint', 8, 5, 0.63]]);
    expect(d.recipes[0]!.lines.map((l) => l.unit)).toEqual(['oz', 'oz', 'oz']);
    expect(d.notices).toEqual([expect.stringContaining('"Oil for Oat"')]); // lye costs the same in both
  });
  it('gives the same when the maker picks that layout by hand', () => {
    const grid = load(S1); const wrong = resection(grid, read(S1).sections[0]!, 'grid', '.');
    expect(got(read(S1, { sections: [resection(grid, wrong, 'gridRows', '.')] }))).toEqual([['Oat', 10, 6, 0.6], ['Mint', 8, 5, 0.63]]);
  });
  it('reads "Need", "Recipe calls for" and "Measurement" as amounts', () => {
    for (const h of ['Need', 'Needs', 'Recipe calls for', 'Calls for', 'Measurement', 'Measurements', 'Required', 'Dose', 'Portion', 'Zorp']) {
      right(`Sugar scrub|makes 6||\nIngredient|${h}|Bag size|Bag price\nSugar|3 lb|10 lb|$8.00\nCoconut oil|12 oz|54 oz|$18.00\nJars|6|12|$3.00`, [['Sugar scrub', 6, 7.9, 1.32]]);
    }
  });
  it('keeps the name when details stand between it and the table', () => {
    for (const rows of ['Fragrance load|10%||', 'Pour temp|135 F||\nCure time|14 days||', 'Batch no.|7||\nMold|Silicone, round||\nBurn time|40 hours||']) {
      const d = right(`Amber Candle|||\n${rows}\nMakes|12||\nMaterial|Price per lb|Used (oz)|Cost\nWax|$2.40|80|$12.00\nScent|$24.00|8|$12.00`, [['Amber Candle', 12, 24, 2]]);
      expect(d.ignored.filter((i) => i.reason.includes('detail about the product'))).toHaveLength(rows.split('\n').length);
    }
  });
  it('splits a whole line in one cell however its parts are set apart', () => {
    for (const [a, b] of [[' - ', ' - '], [': ', ' = '], [' ', ' '], [' – ', ' – '], [' (', ') ']]) {
      const d = read(`Lip Balm (makes 24)\nBeeswax${a}4 oz${b}$4.00\nCoconut oil${a}6 oz${b}$2.10\nTubes${a}24${b}$6.00`);
      expect(got(d), a).toEqual([['Lip Balm', 24, 12.1, 0.5]]); expect(kinds(d)).toEqual(['costMeaning']);
    }
  });
  it('makes no products up from a sheet it cannot read, and says so once', () => {
    const d = read('Soap|Oil oz|Lye $|Oats lb|Scent $\nOat|16|$3.50|3|$1.20\nMint|14|$3.00|2|$1.00');
    expect(d.recipes).toEqual([]); expect(kinds(d)).toEqual([]); expect(d.unread).toEqual([expect.objectContaining({ text: expect.stringContaining('were not read') })]);
  });
});

describe('F8: the cost of a line beside its pack', () => {
  const t = (cost: string) => `Fig Candle|makes 6|||\nMaterial|Amount|Pack size|Pack price|Cost\nWax|3 lb|10 lb|$32.00|${cost}\nScent|3 oz|16 oz|$24.00|$4.50`;
  it('checks the reading, with no notice when it agrees', () => {
    expect(right(t('$9.60'), [['Fig Candle', 6, 14.1, 2.35]]).notices).toEqual([]);
    expect(kinds(read(t('$19.60')))).toEqual(['differs']);
  });
  it('still leaves a price without tax out', () => {
    right('Fig Candle|makes 6|||\nMaterial|Amount|Pack size|Price ex VAT|Price inc VAT\nWax|3 lb|10 lb|$32.00|$38.40\nScent|3 oz|16 oz|$24.00|$28.80', [['Fig Candle', 6, 14.1, 2.35]]);
  });
});

describe('more layouts nobody had tried', () => {
  it.each(Object.entries(SHEETS))('%s', (_, { want, asks, text }) => {
    const d = read(text);
    expect(d.recipes.map((r) => [r.name, r.makes, two(r.batch)])).toEqual(want); expect(kinds(d)).toEqual(asks); expect(d.unread).toEqual([]);
    if (!asks.length) expect(d.recipes.every((r) => r.complete)).toBe(true);
  });
  it('never shows an amount in millionths', () => { for (const { text } of Object.values(SHEETS)) for (const q of read(text).questions) expect(q.text).not.toMatch(new RegExp(String(M))); });
});

describe('F4: two edits of one entry', () => {
  const was = { note: '', refund: 0, feeId: 3 as number | null, fee: null as number | null };
  it('takes each change from whoever made it', () => {
    expect(mergeEdit(was, { ...was, note: 'Market' }, { ...was, refund: 18 })).toEqual({ entry: { ...was, note: 'Market', refund: 18 }, kept: ['refund'], clash: [] });
  });
  it('settles a clash the way it was asked to, and leaves everything else alone', () => {
    const mine = { ...was, refund: 5, feeId: null, fee: 2 }; const now = { ...was, refund: 18, note: 'Broken' };
    expect(mergeEdit(was, mine, now)).toEqual({ entry: { refund: 18, note: 'Broken', feeId: null, fee: 2 }, kept: ['note'], clash: ['refund'] });
    expect(mergeEdit(was, mine, now, 'mine').entry).toEqual({ refund: 5, note: 'Broken', feeId: null, fee: 2 });
  });
  it('puts a price changed here and a quantity changed there together, and asks when both changed the same one', () => {
    const line = { itemId: 1, qty: 2, price: 18 }; const two = { itemId: 2, qty: 1, price: 5 }; const of = (...lines: object[]) => ({ lines });
    expect(mergeEdit(of(line, two), of({ ...line, price: 20 }, two), of({ ...line, qty: 3 }, two))).toEqual({ entry: of({ ...line, qty: 3, price: 20 }, two), kept: ['lines'], clash: [] });
    expect(mergeEdit(of(line, two), of({ ...line, price: 20 }, two), of(line, { ...two, qty: 4 }))).toEqual({ entry: of({ ...line, price: 20 }, { ...two, qty: 4 }), kept: ['lines'], clash: [] });
    expect(mergeEdit(of(line), of({ ...line, price: 20 }), of({ ...line, price: 21 })).clash).toEqual(['lines']);
    expect(mergeEdit(of(line), of({ ...line, itemId: 2 }), of({ ...line, qty: 3 })).clash).toEqual(['lines']);
    expect(mergeEdit(of(line, two), of(line), of({ ...line, qty: 3 }, two)).clash).toEqual(['lines']);
  });
  it('does not mind the order of keys, and ignores what an edit leaves out', () => {
    expect(mergeEdit<{ lines: object[]; value?: number }>({ lines: [{ a: 1, b: 2 }] }, { lines: [{ b: 2, a: 1 }] }, { lines: [{ a: 1, b: 2 }], value: 9 })).toEqual({ entry: { lines: [{ a: 1, b: 2 }], value: 9 }, kept: [], clash: [] });
  });
});

describe('whole packs', () => {
  it('rounds up, but never for a rounding error, and has no cost without a price', () => {
    const price = { cost: 30 * M, qty: 10 * M };
    expect(wholePacks(12 * M, 5 * M, price)).toEqual({ n: 3, cost: 45 * M }); expect(wholePacks(10 * M + 1, 5 * M, price).n).toBe(2); expect(wholePacks(1, 5 * M, null)).toEqual({ n: 1, cost: null });
  });
});
