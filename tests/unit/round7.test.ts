import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { examplesOf, layoutsOf, setColumn, TEMPLATE } from '../../shared/import/confirm.ts';
import { answerUnused, layoutKey, NO_FIXES, readSheet, remember, resection, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { importIn } from '../../shared/schema.ts';

// The seventh independent review: its sheets with the costs it worked out by hand, and the screen where the maker confirms every column.

const tabs = (text: string): string => text.split('|').join('\t');
const load = (text: string): Grid => { const s = splitText(tabs(text)); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const kinds = (d: Draft) => d.questions.map((q) => q.kind);
const right = (text: string, ...want: [string, number, number][]) => { const d = read(text); expect(got(d)).toEqual(want); expect(kinds(d)).toEqual([]); return d; };
const at = (d: Draft, c: number) => d.sections.map((s) => s.roles[c]);

describe('F1: an amount for the batch beside an amount for one', () => {
  const HEADS = ['Ingredient|Total|Each|Unit price|Cost', 'Ingredient|Total oz|Oz each|Price per oz|Cost', 'Material|Batch|Each|Price|Cost', 'Material|Qty|Qty each|Unit cost|Total', 'Material|Total needed|Per piece|Unit cost|Line cost', 'Ingredient|Full batch|Single|Cost per oz|Total cost', 'Ingredient|For 10|For 1|Price per oz|Cost', 'Ingredient|10 bars|1 bar|Price per oz|Cost', 'Item|Total qty|Qty per unit|Unit price|Extended'];
  const ROWS = [['Salt', '20', '2', '$0.10', '$2.00'], ['Oil', '30', '3', '$0.20', '$6.00']];
  const cases = HEADS.flatMap((h) => ['', ' oz'].flatMap((u) => [[0, 1, 2, 3, 4], [0, 1, 2, 3], [0, 2, 1, 3, 4]].map((order) => [`${order.map((c) => h.split('|')[c]).join(', ')}${u}`, h, u, order] as const)));
  it.each(cases)('%s', (_, h, u, order) => {
    const d = read(['Salt bar|makes 10', order.map((c) => h.split('|')[c]).join('|'), ...ROWS.map((r) => order.map((c) => (c === 1 || c === 2 ? r[c]! + u : r[c])).join('|'))].join('\n'));
    // With no costs to check against, "Price" beside plain amounts can be the price of one or the price of the line.
    if (h.startsWith('Material|Batch') && order.length === 4) { expect(d.questions).toHaveLength(1); expect(kinds(d)).toEqual(['costMeaning']); return; }
    expect(kinds(d)).toEqual([]); expect(got(d)).toEqual([['Salt bar', 10, 8]]);
  });
  it('never reads plain numbers beside dollar amounts as money', () => {
    const d = read('Salt bar|makes 10\nIngredient|Total|Each|Unit price|Cost\nSalt|20|2|$0.10|$2.00\nOil|30|3|$0.20|$6.00');
    for (const role of ['packPrice', 'unitPrice', 'lineCost', 'oneCost'] as const) for (const c of [1, 2]) expect(at(d, c)).not.toContain(role);
  });
  it('asks about a Cost column that was not used and says something else', () => {
    const text = 'Salt bar|makes 10\nItem|Qty|Price each|Cost\nSalt|20|$0.10|$9.00\nOil|30|$0.20|$17.00'; const first = read(text);
    // Leaving the column out by hand is an answer. Leaving it out without one is not.
    expect(kinds(first).length).toBeGreaterThan(0);
    const layout = layoutsOf(first)[0]!; const own = read(text, { sections: setColumn(first.sections, layout, 3, { role: 'ignore' }) });
    expect(kinds(own)).toEqual([]); expect(got(own)).toEqual([['Salt bar', 10, 8]]);
  });
});

describe('F2: two heading rows', () => {
  const ROWS = ['Olive oil|7|lb|$28.00|1|lb|$4.00', 'Oats|32|oz|$8.00|4|oz|$1.00'];
  const BANDS = [['Purchased', 'Used in recipe'], ['Bulk', 'Per batch'], ['What I buy', 'What I use'], ['Supplier pack', 'This recipe'], ['PURCHASE', 'BATCH']];
  const TITLES = ['Pine soap|makes 10', 'Pine soap - makes 10', 'Product:|Pine soap\nMakes:|10'];
  it.each(BANDS.flatMap((b) => TITLES.flatMap((t) => [true, false].map((cost) => [`${b.join(' / ')}, ${t.replace('\n', ', ')}, ${cost ? 'with' : 'without'} costs`, b, t, cost] as const))))('%s', (_, [a, b], title, cost) => {
    const cut = (l: string) => (cost ? l : l.split('|').slice(0, 6).join('|'));
    right([title, `|${a}|||${b}|`, cut('Ingredient|Qty|Unit|Price|Qty|Unit|Cost'), ...ROWS.map(cut)].join('\n'), ['Pine soap', 10, 5]);
  });
  it('keeps the names of recipes under each other', () => {
    const block = (n: string, m: number) => [`${n}|makes ${m}`, '|Purchased|||Used', 'Ingredient|Qty|Unit|Price|Qty|Unit|Cost', ...ROWS];
    const d = right([...block('Pine soap', 10), '', ...block('Oat soap', 8)].join('\n'), ['Pine soap', 10, 5], ['Oat soap', 8, 5]);
    expect(layoutsOf(d)).toHaveLength(1);
  });
  it('takes a name typed for any recipe', () => {
    const text = 'Material|Amount|Price\nWax|2 lb|$5.00/lb\nWick|4|$0.25 each'; const d = read(text); const r = d.recipes[0]!; expect(r.unnamed).toBe(true);
    const named = read(text, { names: { [r.key]: 'Fig candle' } }).recipes[0]!; expect(named).toMatchObject({ name: 'Fig candle', key: r.key }); expect(named.unnamed).toBeFalsy();
  });
});

describe('F3: a waste column', () => {
  it.each(['Waste %', 'Waste', 'Loss %', 'Scrap', 'Wastage', 'Extra %'])('%s is added to the amount', (w) => {
    const d = right(`Tote|makes 1\nMaterial|Price per yd|Yards|${w}\nCanvas|$8.00|1|25%\nWebbing|$1.00|1|0%`, ['Tote', 1, 11]);
    expect(d.notices.join(' ')).toMatch(/waste/i); expect(at(d, 3)).toEqual(['waste']);
  });
  it.each(['Material|Pack price|Pack size|Used|Waste %\nCanvas|$40.00|5 yd|1 yd|25%\nWebbing|$10.00|10 yd|1 yd|0%', 'Material|Used|Unit cost|Waste %|Cost\nCanvas|1 yd|$8.00|25%|$10.00\nWebbing|1 yd|$1.00|0%|$1.00'])('beside packs and costs: %#', (rows) => { right(`Tote|makes 1\n${rows}`, ['Tote', 1, 11]); });
  it('0.25 is 25%, and what is not a percent is never dropped without a word', () => {
    const cloth = (w: string, a: string, b: string) => `Tote|makes 1\nMaterial|Price per yd|Yards|${w}\nCanvas|$8.00|1|${a}\nWebbing|$1.00|1|${b}`;
    right(cloth('Waste %', '0.25', '0'), ['Tote', 1, 11]); right(cloth('Waste %', '25', '0'), ['Tote', 1, 11]);
    for (const t of [cloth('Waste', '0.25 yd', '0 yd'), cloth('Waste (yd)', '0.25', '0'), cloth('Waste factor', '1.25', '1')]) expect(kinds(read(t))).toEqual(['unused']);
    expect(kinds(read(cloth('Waste cost', '$2.00', '$0.00')))).toEqual(['differs']);
    const row = read('Tote|makes 1\nMaterial|Price per yd|Yards\nCanvas|$8.00|1\nWebbing|$1.00|1\nWaste|10%'); expect(got(row)).toEqual([['Tote', 1, 9]]); expect(row.notices.join()).toContain('waste of 10% is not in the cost yet');
  });
  it('can be picked for a column with any heading', () => {
    const text = 'Tote|makes 1\nMaterial|Price per yd|Yards|Allowance\nCanvas|$8.00|1|25%\nWebbing|$1.00|1|0%'; const d = read(text);
    const next = read(text, { sections: setColumn(d.sections, layoutsOf(d)[0]!, 3, { role: 'waste' }) });
    expect(got(next)).toEqual([['Tote', 1, 11]]); expect(kinds(next)).toEqual([]);
  });
});

describe('F4: everyday grids', () => {
  it.each(['Candle', 'Candles', 'Soap', 'Product', 'Size', 'Cost breakdown', 'Costs', 'Material', 'Expense', 'Per unit', ''])('products across the top under "%s"', (corner) => {
    const d = read(`${corner}|Rose|Mint\nWax|$0.50|$1.00\nJar|$0.60|$0.90\nWick|$0.10|$0.10\nTotal|$1.20|$2.00`);
    expect(d.recipes.map((r) => [r.name, two(r.batch)])).toEqual([['Rose', 1.2], ['Mint', 2]]);
  });
  it('sizes across the top', () => {
    const d = read('Candle|4 oz jar|8 oz jar\nWax|$0.50|$1.00\nJar|$0.60|$0.90\nFragrance|$0.40|$0.70\nWick|$0.10|$0.10\nTotal|$1.60|$2.70');
    expect(d.recipes.map((r) => two(r.batch))).toEqual([1.6, 2.7]); expect(d.recipes[0]!.name).toContain('4 oz');
  });
  it('"Cost of" columns are materials', () => { right('Product|Yields|Cost of oils|Cost of clay|Cost of scent|Total\nOat bar|10|$4.00|$1.00|$1.00|$6.00\nFig bar|12|$5.00|$1.00|$3.00|$9.00', ['Oat bar', 10, 6], ['Fig bar', 12, 9]); });
  it('turns round with one answer, and the total of each product has to agree', () => {
    const text = 'Item|Wax g|Oil ml|Wick|Jar|Total cost\nSmall candle|200|10|1|1|$3.10\nLarge candle|400|20|1|1|$9.50\nPrice per unit|0.008|0.12|0.10|0.20|'; const d = read(text);
    const sections = d.sections.map((s) => resection(d.grid, s, 'gridRows', '.')); const makes = Object.fromEntries(read(text, { sections }).recipes.map((r) => [r.key, 1])); const next = read(text, { sections, makes });
    expect(got(next)).toEqual([['Small candle', 1, 3.1], ['Large candle', 1, 5.9]]); expect(next.questions.flatMap((q) => (q.kind === 'total' ? [[q.says, q.ours]] : []))).toEqual([[9_500_000, 5_900_000]]);
  });
  it('how many a pack makes', () => {
    right('Gift tags|makes 50\nMaterial|Price|Makes how many|Need\nCard stock sheet|$0.50|10|50\nString|$6.50|50|50', ['Gift tags', 50, 9]);
    right('Beach ring|makes 1\nMaterial|Pack price|Pieces per pack|Cost per piece\nResin|$24.00|20|$1.20\nGlitter|$5.00|50|$0.10', ['Beach ring', 1, 1.3]);
  });
});

describe('the columns are confirmed, not guessed', () => {
  const SOAP = 'Pine soap|makes 10\nMaterial|Pack price|Pack size|Used|Cost\nOlive oil|$12.00|16 oz|4 oz|$3.00\nLabel|$10.00|100|10|$1.00';
  it('works one line of the sheet out', () => {
    const d = right(SOAP, ['Pine soap', 10, 4]); const [x] = examplesOf(d, layoutsOf(d)[0]!, new Map());
    expect(x).toMatchObject({ flat: false, recipe: { name: 'Pine soap', each: 400_000 }, material: { name: 'Olive oil', unit: 'oz' }, line: { row: 2, amount: 4_000_000, unit: 'oz', cost: 3_000_000, says: 3_000_000 } });
  });
  it('uses the price the shop keeps in the example', () => {
    const d = read(SOAP); const oil = d.materials.find((m) => m.name === 'Olive oil')!; const rate = { cost: 20_000_000, qty: oil.price!.qty };
    expect(examplesOf(d, layoutsOf(d)[0]!, new Map([[oil.key, rate]]))[0]!.rate).toEqual(rate);
  });
  it('swaps two columns that were mixed up, and changes what follows', () => {
    const d = read(SOAP); const sections = setColumn(d.sections, layoutsOf(d)[0]!, 2, { role: 'amount' });
    expect(sections.at(-1)!.roles.slice(2, 4)).toEqual(['amount', 'packSize']); expect(read(SOAP, { sections }).recipes[0]!.batch).not.toBe(d.recipes[0]!.batch);
    expect(d.sections.at(-1)!.roles.slice(2, 4)).toEqual(['packSize', 'amount']);
  });
  it('asks once for parts laid out alike, answers for all of them, and can take them one by one', () => {
    const side = 'Mint bomb (makes 12)||||Rose bomb (makes 12)||\nSoda|2 lb|$1.20/lb||Soda|2 lb|$1.20/lb\nAcid|1 lb|$2.80/lb||Acid|1 lb|$2.80/lb'; const d = read(side);
    expect(layoutsOf(d).map((l) => l.parts)).toEqual([[0, 1]]); expect(layoutsOf(d, true).map((l) => l.parts)).toEqual([[0], [1]]);
    const both = setColumn(d.sections, layoutsOf(d)[0]!, 2, { role: 'ignore' }); expect(both.map((s) => s.roles[(s.cols?.[0] ?? 0) + 2])).toEqual(['ignore', 'ignore']);
    const last = setColumn(d.sections, layoutsOf(d, true)[1]!, 6, { role: 'ignore' }); expect(last[0]).toBe(d.sections[0]); expect(last[1]!.roles[6]).toBe('ignore');
  });
  it('remembers what the columns meant for the next sheet with the same headings', () => {
    const head = 'Stuff|Thing|Bits|Money'; const one = `${head}\nHoney soap|Olive oil|10 oz|$0.30\n|Honey|1 oz|$0.90`; const d = read(one);
    let sections = d.sections.map((s) => resection(d.grid, s, 'recipes', '.')); for (const [c, role] of [[0, 'product'], [1, 'material'], [2, 'amount'], [3, 'unitPrice']] as const) sections = setColumn(sections, layoutsOf({ ...d, sections })[0]!, c, { role });
    const known = remember(read(one, { sections })); expect(Object.keys(known)).toEqual([layoutKey(d.grid, d.sections[0]!)]);
    const next = read(`${head}\nMint soap|Olive oil|20 oz|$0.30\n|Mint oil|1 oz|$2.00`, { known }); expect(next.recipes.map((r) => [r.name, two(r.batch)])).toEqual([['Mint soap', 8]]); expect(kinds(next)).toEqual(['makes']);
    // Other headings are read afresh, and the server takes exactly what is kept.
    expect(read(`${head} 2\nMint soap|Olive oil|20 oz|$0.30`, { known }).sections).toEqual(read(`${head} 2\nMint soap|Olive oil|20 oz|$0.30`).sections);
    expect(importIn.shape.columns.safeParse(known).success).toBe(true); expect(JSON.stringify(known)).not.toMatch(/stuff|honey/i);
  });
  it('remembers nothing for a sheet without headings', () => { expect(remember(read('Mint balm|makes 6\nWax|2 oz|$0.50/oz\nMint oil|1 oz|$2.00/oz'))).toEqual({}); });
  it('settles a column nobody could place in every part at once', () => {
    const row = (r: string) => `${r}|||${r}`; const text = ['Bar|makes 4||', 'Material|Amount|Qty|Price per oz', 'Oil|16 oz|21|$0.20', 'Clay|4 oz|7|$0.50'].map(row).join('\n').replace('|||Bar', '|||Block'); const d = read(text);
    expect(kinds(d)).toEqual(['unused']); const q = d.questions[0] as Extract<Question, { kind: 'unused' }>; expect(q.also).toHaveLength(1);
    const out = [q, ...q.also].map((x) => `unused:${x.section}:${x.col}`); expect(kinds(read(text, { agreed: out }))).toEqual([]);
    const sections = [q, ...q.also].reduce((all, x) => answerUnused(d.grid, all, x.section, x.col, 'packSize'), d.sections); expect(kinds(read(text, { sections }))).not.toContain('unused');
  });
  it('reads its own template with nothing to ask', () => {
    const d = right(TEMPLATE.map((r) => r.join('|')).join('\n'), ['Example candle', 6, 23.1]); expect(d.recipes[0]!.complete).toBe(true);
  });
});
