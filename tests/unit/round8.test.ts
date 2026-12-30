import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { judge, makeSheet, type Extras, type Words } from './sheet-maker.ts';

// The eighth independent review: totals under everyday names, money and steps taken for products, and one recipe written out for several batches.
// Costs are worked out by hand.

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const kinds = (d: Draft) => d.questions.map((q) => q.kind);
const right = (text: string, ...want: [string, number | null, number][]) => { const d = read(text); expect(kinds(d)).toEqual([]); expect(got(d)).toEqual(want); return d; };
const sum = (d: Draft) => { expect(kinds(d)).toEqual(['sum']); return d.questions[0] as Extract<Question, { kind: 'sum' }>; };
const names = (d: Draft) => d.recipes[0]!.lines.map((l) => l.material);

const CLIP = 'Pen clip|makes 1||\nPart|Qty|Each|Total\nClip|1|$2.00|$2.00\nBead|2|$0.50|$1.00';

describe('F1: a row that adds up the lines above it', () => {
  const WORDS = ['Total', 'COGS', 'COGs', 'Cost of goods', 'Cost to make', 'My cost', 'Product cost', 'Production cost', 'Material cost', 'Materials', 'Materials cost', 'Supplies', 'Supply cost', 'Batch cost', 'Cost', 'Cost per batch', 'Sum', 'All materials', 'Ingredients', 'Ingredient cost', 'Total cost', 'Grand total', 'Total COGS', 'Cost price', 'Base cost', 'Item cost', 'Raw cost', 'What it costs me', 'Costs', 'Overall', 'Batch', 'Per batch', 'Expenses', 'Bottom line'];
  const SHAPES = [
    ['a quantity, each and total', 1, 'Part|Qty|Each|Total\nClip|1|$2.00|$2.00\nBead|2|$0.50|$1.00', 3, '|||'],
    ['an amount, price and cost', 4, 'Material|Amount|Price|Cost\nWax|2 lb|$2.00/lb|$4.00\nOil|1 oz|$2.00/oz|$2.00', 6, '|||'],
    ['an amount and cost', 4, 'Material|Amount|Cost\nWax|2 lb|$4.00\nOil|1 oz|$2.00', 6, '||'],
  ] as const;
  it.each(WORDS)('"%s" is never one more material', (word) => {
    for (const [, makes, lines, cost, gap] of SHAPES) for (const tail of ['', `\nPrice${gap}$12.00\nProfit${gap}$${12 - cost}.00`]) {
      const d = read(`Pen clip|makes ${makes}||\n${lines}\n${word}${gap}$${cost}.00${tail}`);
      expect(got(d)).toEqual([['Pen clip', makes, cost]]); expect(d.recipes[0]!.lines).toHaveLength(2);
    }
  });
  it('asks once about a word that nobody could know, and does as it is told', () => {
    const text = `${CLIP}\nLanded|||$3.00`; const q = sum(read(text)); expect(q.same).toBe(true); expect(q.text).toContain('Landed');
    const total = read(text, { sums: { [q.cell]: true } }); expect(kinds(total)).toEqual([]); expect(got(total)).toEqual([['Pen clip', 1, 3]]);
    const line = read(text, { sums: { [q.cell]: false } }); expect(kinds(line)).toEqual([]); expect(got(line)).toEqual([['Pen clip', 1, 6]]);
  });
  it.each([['a jar that costs what the rest does', 'Jar|||$3.00', 6], ['a box with an amount', 'Gift box|1|$3.00|$3.00', 6], ['a few dollars of supplies, with a total under them', 'Supplies|||$0.75\nTotal|||$3.75', 3.75]])('keeps a real last material: %s', (_, last, cost) => { right(`${CLIP}\n${last}`, ['Pen clip', 1, cost]); });
  // Since the ninth review a cost with no amount under an unknown name is asked about once: a material, or a cost of selling.
  it('keeps an odd name the total counts in, and asks what it is', () => { const text = `${CLIP}\nGizmo|||$3.00\nTotal|||$6.00`; const d = read(text); expect(kinds(d)).toEqual(['selling']); expect(got(d)).toEqual([['Pen clip', 1, 6]]); const done = read(text, { sold: { gizmo: false } }); expect(kinds(done)).toEqual([]); expect(got(done)).toEqual([['Pen clip', 1, 6]]); });
  it('finds the total in a long list, beside another table and under a group', () => {
    right('Product|Makes|Material|Qty|Cost\nRose|10|Oil|1 lb|$2.00\nRose|10|Clay|4 oz|$1.00\nRose|10|COGS||$3.00\nMint|10|Oil|1 lb|$2.00\nMint|10|Mint|1 oz|$2.00\nMint|10|COGS||$4.00', ['Rose', 10, 3], ['Mint', 10, 4]);
    right('Rose|makes 10|||Mint|makes 10|\nMaterial|Amount|Total cost||Material|Amount|Total cost\nOil|1 lb|$4.00||Oil|0.5 lb|$2.00\nClay|4 oz|$1.00||Clay|8 oz|$2.00\nCOGS||$5.00||COGS||$4.00', ['Rose', 10, 5], ['Mint', 10, 4]);
    right('Pen clip|makes 1||\nPart|Qty|Each|Total\nMetal|||\nClip|1|$2.00|$2.00\nBead|2|$0.50|$1.00\nMetal cost|||$3.00\nPackaging|||\nBox|1|$1.00|$1.00\nPackaging cost|||$1.00\nCOGS|||$4.00', ['Pen clip', 1, 4]);
  });
  it('knows the cost of one under the cost of all, and what it sells for', () => { right('Pen clip|makes 6||\nPart|Qty|Each|Total\nClip|1|$2.00|$2.00\nBead|2|$0.50|$1.00\nCOGS|||$3.00\nPer clip|||$0.50\nEtsy price|||$5.00\nI keep|||$4.50', ['Pen clip', 6, 3]); });
  it('a total that says something else is still asked about', () => { const d = read(`${CLIP}\nCOGS|||$4.50`); expect(kinds(d)).toEqual(['total']); expect(two(d.recipes[0]!.batch)).toBe(3); });
  it('leaves any line out and brings it back, and never saves the price of what was left out', () => {
    const d = read(`${CLIP}\nJar|||$3.00`); const [, , jar] = d.recipes[0]!.lines; expect(names(d)).toEqual(['clip', 'bead', 'jar']);
    const less = read(`${CLIP}\nJar|||$3.00`, { out: [jar!.id] });
    expect(got(less)).toEqual([['Pen clip', 1, 3]]); expect(names(less)).toEqual(['clip', 'bead']); expect(less.recipes[0]!.out).toEqual([{ id: jar!.id, name: 'Jar' }]);
    expect(less.materials.filter((m) => m.used || m.price).map((m) => m.key)).not.toContain('jar');
    expect(got(read(`${CLIP}\nJar|||$3.00`, { out: [] }))).toEqual([['Pen clip', 1, 6]]);
  });
});

describe('F2: money, steps and stores are not products', () => {
  const swap = (rows: string[][], on: boolean) => rows.map((r) => (on ? [...r.slice(0, 3), r[4]!, r[3]!, ...r.slice(5)] : r).join('|')).join('\n');
  it.each([['Batch $', 'Bar $'], ['Batch cost', 'Bar cost'], ['Cost', 'Per bar'], ['Cost', 'Per piece'], ['Total cost', 'Cost per bar'], ['Cost', 'Each'], ['Batch total', 'Unit total'], ['Cost/batch', 'Cost/bar'], ['Batch', 'Bar']])('%s beside %s', (a, b) => {
    for (const first of [false, true]) for (const more of [false, true]) {
      const rows = [['Ingredient', 'Oz in batch', 'Cost/oz', a, b, '% of cost'], ['Oil', '20', '$0.20', '$4.00', '$0.33', '67%'], ['Clay', '4', '$0.50', '$2.00', '$0.17', '33%']].map((r) => (more ? r : r.slice(0, 5)));
      right(`Heart soap|makes 12\n${swap(rows, first)}`, ['Heart soap', 12, 6]);
    }
  });
  it.each(['Min order|Order cost|Per piece|Need|Cost', 'Pack of|Pack cost|Per piece|Need|Cost', 'Bought|Paid|Per piece|Used|Cost', 'Qty bought|Total paid|Cost each|Qty used|Cost', 'Pcs in bag|Bag price|Each|Used|Total', 'Pack qty|Pack price|Price per piece|Need|Cost', 'Pack qty|Pack price|Per bead|Need|Cost', 'Pack qty|Pack price|Per unit|Used|Line cost'])('a pack and one piece of it: %s', (h) => {
    for (const makes of [1, 5]) right(`Charm|makes ${makes}\nPart|${h}\nClasp|50|$100.00|$2.00|1|$2.00\nRing|200|$50.00|$0.25|2|$0.50`, ['Charm', makes, 2.5]);
  });
  it.each([['Step', 'Cut', 'Press'], ['Phase', 'A', 'B'], ['Store', 'Joann', 'Michaels'], ['Category', 'Paper', 'Goods'], ['Type', 'Main', 'Extra'], ['Bin', 'B4', 'C1'], ['No.', '1', '2']])('%s left of the materials', (h, a, b) => {
    // The second heading for the material is one the reader does not know.
    for (const material of ['Material', 'Bits and bobs']) { const d = right(`Mug wrap|makes 1\n${h}|${material}|Qty|Unit cost\n${a}|Vinyl|1|$2.00\n${b}|Mug|1|$4.00`, ['Mug wrap', 1, 6]); expect(names(d)).toEqual(['vinyl', 'mug']); }
  });
  it('still reads a real product column', () => {
    right('My 2026 costs\nProduct|Makes|Material|Qty|Unit cost\nFig|6|Wax|1|$2.00\nOat|8|Jar|1|$4.00', ['Fig', 6, 2], ['Oat', 8, 4]);
    expect(got(read('Design|Material|Qty|Unit cost\nFig|Wax|1|$2.00\nOat|Jar|1|$4.00')).map(([n]) => n)).toEqual(['Fig', 'Oat']);
    expect(got(read('SKU|Material|Qty|Unit cost\n1001|Wax|1|$2.00\n1001|Lid|1|$1.00\n1002|Jar|1|$4.00')).map(([n]) => n)).toEqual(['1001', '1002']);
  });
});

describe('F3: one recipe written out for several batches', () => {
  const HEADS = ['1 batch|2 batches|3 batches', 'Single|Double|Triple', 'x1|x2|x3', '1x|2x|3x', 'Batch x1|Batch x2|Batch x3', 'Single batch|Double batch|Triple batch', 'Half batch|Full batch|Double batch', '6 candles|12 candles|18 candles', '6|12|18', 'Makes 6|Makes 12|Makes 18', 'Qty|x2|x3'];
  it.each(HEADS)('%s', (h) => {
    const m = h.startsWith('Half') ? 0.5 : 1;
    for (const u of ['', ' lb']) for (const cost of [false, true]) {
      const row = (name: string, price: number, says: string) => `${name}|${[2, 4, 6].map((n) => `${n * m}${u}`).join('|')}|$${price}.00${u && '/lb'}${cost ? `|${says}` : ''}`;
      const d = right(`Tonka candle|makes 6\nMaterial|${h}|Unit cost${cost ? '|Cost' : ''}\n${row('Wax', 2, '$4.00')}\n${row('Oil', 1, '$2.00')}`, ['Tonka candle', 6, 6]);
      expect(names(d)).toEqual(['wax', 'oil']);
    }
  });
  const table = (title: string, h: string) => `${title}\nMaterial|${h}|Unit cost\nWax|2|4|6|$2.00\nOil|2|4|6|$1.00`;
  it('takes the column that fits the batch size above, and asks once when none does', () => {
    right(table('Tonka candle|makes 12', '6 candles|12 candles|18 candles'), ['Tonka candle', 12, 12]);
    for (const [title, h] of [['Tonka candle|makes 10', '6 candles|12 candles|18 candles'], ['Tonka candle|makes 6', 'Double|Triple|Quadruple'], ['Tonka candle|makes 6', 'Small batch|Medium batch|Large batch']] as const) expect(kinds(read(table(title, h)))).toEqual(['reading']);
  });
  it('sizes with no batch size above them are still products', () => { expect(got(right('Material|Unit cost|4 oz|8 oz\nWax (lb)|$2.00|2|4\nOil (oz)|$2.00|1|2', ['4 oz', 1, 6], ['8 oz', 1, 12]))).toHaveLength(2); });
});

describe('sheets drawn at random, with what people add around the lines', () => {
  const FOOT = ['COGS', 'Cost to make', 'Materials', 'Landed', 'Sum total', 'What I spent', 'Per batch', 'Batch', 'All', 'Comes out at', 'Production', 'Tally', 'Full amount', 'Total (materials)', 'Expenses'];
  const PIECE = ['Bar $', 'Per bar', 'Per piece', 'Bar', 'Cost per bar', 'Each bar', 'Unit $', 'One bar', 'Piece', '$ each', 'Per soap', 'Cost ea'];
  const BEFORE: Extras['before'] = [['Step', ['1', '2', '3']], ['Phase', ['A', 'A', 'B']], ['Type', ['Oil', 'Oil', 'Dry']], ['Where', ['Shop', 'Web', 'Web']], ['Group', ['Base', 'Base', 'Extra']], ['Order added', ['1st', '2nd', '3rd']], ['Bin', ['B4', 'C1', 'B2']]];
  it.each<[string, Extras, number]>([['a sum row', { foot: FOOT }, 0.35], ['the cost of one', { piece: PIECE }, 0.03], ['a column before the material', { before: BEFORE }, 0.03]])('%s: never wrong in silence, and seldom a question', (_, extras, most) => {
    const all = (['first', 'fresh', 'later', 'last', 'fifth', 'sixth'] as Words[]).flatMap((w) => Array.from({ length: 150 }, (__, i) => ({ w, seed: i + 1, ...judge(makeSheet(i + 1, w, extras)) })));
    expect(all.filter((x) => x.verdict === 'wrong').map((x) => [x.w, x.seed])).toEqual([]);
    expect(all.filter((x) => x.verdict === 'asks').length / all.length).toBeLessThan(most);
  });
});
