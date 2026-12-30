import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { toBase } from '../../shared/units.ts';
import { readCell, splitText, type Grid } from '../../shared/import/grid.ts';
import { headingRole } from '../../shared/import/layout.ts';
import { closeness, mentions } from '../../shared/import/names.ts';
import { NO_FIXES, readSheet, resection, type Draft, type Fixes } from '../../shared/import/read.ts';

const at = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8');
const expected = JSON.parse(at('expected.json')).sheets as Record<string, { name: string; makes: number; lines: Record<string, string>; batch_cost: string; unit_cost: string }[]>;
const load = (text: string): Grid => { const s = splitText(text); if (!s.ok) throw new Error(s.reason); return s.grid; };
const four = (n: number) => Number(fixed(n, 4).replace(/,/g, ''));

function compare(draft: Draft, want: (typeof expected)[string]) {
  expect(draft.questions).toEqual([]);
  expect(draft.recipes.map((r) => r.name)).toEqual(want.map((r) => r.name));
  want.forEach((w, i) => {
    const got = draft.recipes[i]!;
    expect(got.makes, w.name).toBe(w.makes);
    expect(got.complete, w.name).toBe(true);
    const names = got.lines.map((l) => draft.materials.find((m) => m.key === l.material)!.name);
    expect(names).toEqual(Object.keys(w.lines));
    got.lines.forEach((l, j) => expect(Math.abs(four(l.cost) - Number(Object.values(w.lines)[j])), `${w.name} ${names[j]}`).toBeLessThanOrEqual(0.000101));
    expect(Math.abs(four(got.batch) - Number(w.batch_cost))).toBeLessThanOrEqual(0.000101);
    expect(Math.abs(four(got.each) - Number(w.unit_cost))).toBeLessThanOrEqual(0.000101);
  });
}

describe('cells', () => {
  const m = (n: number) => Math.round(n * M);
  it.each([
    ['$0.28/oz', { kind: 'rate', n: m(0.28), per: M, unit: 'oz' }], ['$0.12 ea', { kind: 'rate', n: m(0.12), per: M, unit: 'each' }],
    ['12oz', { kind: 'amount', n: m(12), unit: 'oz', loose: false }], ['.5 oz', { kind: 'amount', n: m(0.5), unit: 'oz', loose: false }],
    ['1 1/2 lb', { kind: 'amount', n: m(1.5), unit: 'lb', loose: false }], ['2 1/4 oz', { kind: 'amount', n: m(2.25), unit: 'oz', loose: false }],
    ['1/2 oz', { kind: 'amount', n: m(0.5), unit: 'oz', loose: false }], ['5 tbsp', { kind: 'amount', n: m(5), unit: 'tbsp', loose: false }],
    ['200 g', { kind: 'amount', n: m(200), unit: 'g', loose: false }], ['18 in', { kind: 'amount', n: m(18), unit: 'in', loose: false }],
    ['$28.00', { kind: 'money', n: m(28) }], ['makes 10 bars', { kind: 'makes', n: 10 }], ['LB', { kind: 'unit', unit: 'lb' }],
    ['pcs', { kind: 'unit', unit: 'each' }], ['-', { kind: 'empty' }], ['', { kind: 'empty' }], ['ct', { kind: 'unit', unit: 'each' }],
    ['8oz amber jar', { kind: 'amount', n: m(8), unit: 'oz', loose: true }], ['careful!!', { kind: 'text' }], ['½ oz', { kind: 'amount', n: m(0.5), unit: 'oz', loose: false }],
    ['$28 for 10 lb', { kind: 'rate', n: m(28), per: m(10), unit: 'lb' }], ['8 fl oz', { kind: 'amount', n: m(8), unit: 'floz', loose: false }],
    ['=1+1', { kind: 'text' }], ['1/0 oz', { kind: 'text' }],
  ])('reads %s', (text, want) => expect(readCell(text, '.')).toEqual(want));
  it.each([
    ['18,90 €', { kind: 'money', n: m(18.9) }], ['1.000 ml', { kind: 'amount', n: m(1000), unit: 'ml', loose: false }],
    ['1 kg', { kind: 'amount', n: m(1), unit: 'kg', loose: false }], ['1 Stk', { kind: 'amount', n: m(1), unit: 'each', loose: false }], ['0,38 €', { kind: 'money', n: m(0.38) }],
  ])('reads %s with decimal commas', (text, want) => expect(readCell(text, ',')).toEqual(want));
  it('works out separators and decimal marks', () => {
    expect(splitText('a;b;c\n1,5;2,25;3')).toMatchObject({ ok: true, mark: ',', grid: [['a', 'b', 'c'], ['1,5', '2,25', '3']] });
    expect(splitText('a\tb\n"x\ny"\t2.5')).toMatchObject({ ok: true, mark: '.', grid: [['a', 'b'], ['x y', '2.5']] });
    expect(splitText('a,b\n"1,5","2.5"')).toMatchObject({ mixedMarks: true });
    expect(splitText('﻿a,b\r\n1,2\r\n')).toMatchObject({ grid: [['a', 'b'], ['1', '2']] });
  });
  it('explains files it cannot read', () => {
    expect(splitText('')).toMatchObject({ ok: false });
    expect(splitText('PK\u0003\u0004abc')).toMatchObject({ ok: false, reason: expect.stringContaining('Excel') });
    expect(splitText(Array(5002).fill('a,1').join('\n'))).toMatchObject({ ok: false, reason: expect.stringContaining('5,000') });
    expect(splitText('a\u0000b')).toMatchObject({ ok: false });
  });
  it('reads headings', () => {
    expect(headingRole('Amount (oz)')).toEqual({ role: 'amount', unit: 'oz' });
    expect(headingRole('Cost/lb')).toEqual({ role: 'unitPrice', unit: 'lb' });
    expect(headingRole('Grams')).toEqual({ role: 'amount', unit: 'g' });
    expect(headingRole('Blue')).toBeNull();
  });
  it('finds a product in a listing title by whole words only', () => {
    expect(mentions('Lavender Oat Bar, handmade soap gift', 'Lavender Oat Bar')).toBe(true);
    expect(mentions('Fig Candles (set of 2)', 'Fig candle')).toBe(true);
    expect(mentions('Mystery tin', 'E')).toBe(false);
    expect(mentions('Mini rose soap bar', 'Rose soap mini')).toBe(true);
    expect(mentions('Mini soap bar', 'Rose soap mini')).toBe(false);
    expect(mentions('Mystery tin', 'Myst')).toBe(false);
    expect(mentions('Barbell pin', 'Bar')).toBe(false);
  });
  it('suggests near spellings only', () => {
    expect(closeness('Jojoba  Oil', 'jojoba oil')).toBe(0);
    expect(closeness('Cocoa buter', 'Cocoa butter')).toBe(1);
    expect(closeness('Jar lids', 'Jar lid')).toBe(1);
    expect(closeness('4oz tin', '8oz tin')).toBeNull();
    expect(closeness('Rose oil', 'Lime oil')).toBeNull();
  });
});

describe('five messy sheets', () => {
  it.each(Object.keys(expected).slice(0, 4))('%s needs no questions', (file) => compare(readSheet(load(at(file)), NO_FIXES), expected[file]!));

  it('sheet 5 asks for a weight and offers two likely matches', () => {
    const file = Object.keys(expected)[4]!;
    const grid = load(at(file));
    const first = readSheet(grid, NO_FIXES);
    expect(first.questions.map((q) => q.text).sort()).toEqual([
      'How much does 1 tbsp of Beeswax pellets weigh?', 'Is "Shea buter" the same as "Shea butter"?', 'Is "Vanilla fragrence" the same as "Vanilla fragrance"?',
    ]);
    const same: Fixes['same'] = {}; const weigh: Fixes['weigh'] = {};
    for (const q of first.questions) {
      if (q.kind === 'same') same[q.key] = q.other;
      if (q.kind === 'weigh') weigh[q.key] = { weight: toBase(9 * M, 'g'), volume: toBase(M, q.unit) };
    }
    compare(readSheet(grid, { ...NO_FIXES, same, weigh }), expected[file]!);
  });

  it('works the same when pasted as tabs', () => {
    for (const file of Object.keys(expected).slice(0, 4)) {
      const tabs = load(at(file)).map((r) => r.join('\t')).join('\n');
      compare(readSheet(load(tabs), NO_FIXES), expected[file]!);
    }
  });

  it('explains every row it leaves out and marks the rest', () => {
    const grid = load(at(Object.keys(expected)[0]!));
    const d = readSheet(grid, NO_FIXES);
    expect(d.ignored.map((i) => i.row)).toEqual([0, 1, 10, 18]);
    grid.forEach((row, r) => row.forEach((t, c) => { if (t) expect(d.marks[`${r},${c}`], `${r},${c} ${t}`).toBeDefined(); }));
    expect(d.recipes[0]!.lines[0]!.cells).toContain('4,0');
  });

  it('has no fixture names in the reader', () => {
    const dir = new URL('../../shared/import/', import.meta.url);
    const code = readdirSync(dir).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n').toLowerCase();
    const names = Object.values(expected).flat().flatMap((r) => [r.name, ...Object.keys(r.lines)]).filter((n) => n !== 'Label');
    for (const n of names) expect(new RegExp(`\\b${n.toLowerCase()}\\b`).test(code), n).toBe(false);
    for (const f of Object.keys(expected)) expect(code.includes(f)).toBe(false);
  });
});

describe('sheets in shapes the reader was not tuned on', () => {
  it('repeats a heading for each product, with only a cost column', () => {
    const grid = load([
      'Rose Soap\t\t', 'Ingredient\tAmount\tCost', 'Shea\t10 oz\t$5.00', 'Rose oil\t1 oz\t$6.00', 'Makes\t8\t', '\t\t',
      'Mint Soap\t\t', 'Ingredient\tAmount\tCost', 'Shea\t5 oz\t$2.50', 'Mint oil\t2 oz\t$3.00', 'Makes\t6\t',
    ].join('\n'));
    const first = readSheet(grid, NO_FIXES);
    expect(first.questions.map((q) => q.kind)).toEqual(['costMeaning']);
    const q = first.questions[0]!;
    if (q.kind !== 'costMeaning') throw new Error('wrong question');
    const sections = first.sections.map((s, i) => (i === q.section ? { ...s, roles: s.roles.map((r, c) => (c === q.col ? 'lineCost' as const : r)) } : s));
    const d = readSheet(grid, { ...NO_FIXES, sections });
    expect(d.questions).toEqual([]);
    expect(d.recipes.map((r) => [r.name, r.makes, four(r.batch)])).toEqual([['Rose Soap', 8, 11], ['Mint Soap', 6, 5.5]]);
  });

  it('lists products down the side and materials across the top', () => {
    const grid = load([
      'Product,Makes,Wax (oz),Wick,Tin', 'Price each,,0.20,0.10,0.75', 'Amber,4,16,4,4', 'Pine,6,24,6,6',
    ].join('\n'));
    const d = readSheet(grid, NO_FIXES);
    expect(d.questions).toEqual([]);
    expect(d.recipes.map((r) => [r.name, r.makes, four(r.batch)])).toEqual([['Amber', 4, 6.6], ['Pine', 6, 9.9]]);
  });

  it('joins a stock list to recipes that use other units', () => {
    const grid = load(['MATERIALS,,,,', 'Material,Qty Purchased,Unit,Total Paid,Supplier', 'Clay,5,lb,45.00,A', 'Tag,24,ea,21.60,C', ',,,,', 'PRODUCTS,,,,',
      'Product,Material,Qty Used,Unit,Yield', 'Bowl,Clay,8,oz,12', ',Tag,12,ea,', 'Dish,Clay,1,lb,6'].join('\n'));
    const d = readSheet(grid, NO_FIXES);
    expect(d.questions).toEqual([]);
    expect(d.recipes.map((r) => [r.name, r.makes, four(r.batch)])).toEqual([['Bowl', 12, 15.3], ['Dish', 6, 9]]);
  });

  it('reads pack prices written as words', () => {
    const d = readSheet(load('Item\tUse\tFrom\tHow it is sold\nBath Fizz\t\t\t\nSoda\t2 lb\tx\t$9.00 for 12 lb\nMica\t10 g\tx\t$6.00 / 50 g'), { ...NO_FIXES, makes: { 'bath fizz': 4 } });
    expect(d.questions).toEqual([]);
    expect(four(d.recipes[0]!.batch)).toBe(2.7);
  });

  it('can be finished by hand when the headings mean nothing', () => {
    const grid = load(['Zed,Qua,Bix,Tor,Vim', 'Sunset bowl,3,Clay,2 lb,1.10', ',,Glaze,4 oz,6.40', 'Moon cup,5,Clay,3 lb,1.10', ',,Glaze,3 oz,6.40'].join('\n'));
    const first = readSheet(grid, NO_FIXES);
    const base = first.sections[0]!;
    const manual = resection(grid, { ...base, start: 0, end: grid.length }, 'recipes', '.', 0);
    const sections = [{ ...manual, roles: ['product' as const, 'makes' as const, 'material' as const, 'amount' as const, 'unitPrice' as const], units: [null, null, null, null, 'lb'] }];
    const d = readSheet(grid, { ...NO_FIXES, sections });
    expect(d.questions).toEqual([]);
    expect(d.recipes.map((r) => [r.name, r.makes, four(r.batch)])).toEqual([['Sunset bowl', 3, 3.8], ['Moon cup', 5, 4.5]]);
  });

  it('lets a wrong cell be edited, a recipe be skipped and spellings be joined', () => {
    const grid = load('Product,Makes,Material,Qty,Unit,Pack size,Price\nTray,2,Resin,a splash,oz,32 oz,$40\nTray,2,Ink,3,g,30 g,$9\nCoaster,4,Resine,6,oz,32 oz,$40\nCoaster,4,Ink,1,g,30 g,$9');
    const first = readSheet(grid, NO_FIXES);
    expect(first.notices[0]).toContain('a splash');
    const d = readSheet(grid, { ...NO_FIXES, edits: { '1,3': '8' }, same: { resine: 'resin' } });
    expect(d.recipes.map((r) => four(r.batch))).toEqual([10.9, 7.8]);
    expect(d.materials.find((m) => m.key === 'resin')!.joined).toEqual([{ key: 'resine', name: 'Resine' }]);
    expect(readSheet(grid, { ...NO_FIXES, skip: ['coaster'] }).recipes.find((r) => r.key === 'coaster')!.skipped).toBe(true);
  });
});

describe('questions', () => {
  const ask = (text: string, fixes: Partial<Fixes> = {}) => readSheet(load(text), { ...NO_FIXES, ...fixes });
  const head = 'Product,Makes,Material,Qty,Unit,Pack size,Price\n';
  it('asks what oz means when something is bought by volume', () => {
    const t = `${head}Mist,4,Witch hazel,8,oz,1 gal,$20\nMist,4,Bottle,4,ea,1 ea,$1`;
    expect(ask(t).questions.map((q) => q.kind)).toEqual(['oz']);
    const d = ask(t, { oz: { 'witch hazel': 'fluid' } });
    expect(four(d.recipes[0]!.batch)).toBe(5.25);
    expect(ask(t, { oz: { 'witch hazel': 'weight' } }).questions.map((q) => q.kind)).toEqual(['weigh']);
  });
  it('asks when the same material has two prices', () => {
    const t = `${head}A,1,Wool,1,oz,4 oz,$8\nB,1,Wool,1,oz,4 oz,$12`;
    expect(ask(t).questions.map((q) => q.kind)).toEqual(['conflict']);
    expect(ask(t, { conflict: { wool: 1 } }).recipes.map((r) => four(r.batch))).toEqual([3, 3]);
  });
  it('asks for a missing price and batch size, and lets the price wait', () => {
    const t = `${head}A,,Wool,1,oz,4 oz,$8\nA,,Felt,2,ea,,`;
    expect(ask(t).questions.map((q) => q.kind).sort()).toEqual(['makes', 'price']);
    const d = ask(t, { makes: { a: 2 }, price: { felt: 'skip' } });
    expect(d.questions).toEqual([]);
    expect(d.recipes[0]).toMatchObject({ complete: false, makes: 2 });
  });
  it('reads prices with no sign when every one ends in cents, and asks once what they mean', () => {
    const d = ask('Peach Candle\nWax;2 lb;4,50\nPeach oil;3 oz;1,80\nJar;4;1,20');
    expect(d.questions.map((q) => q.kind).sort()).toEqual(['costMeaning', 'makes']);
    expect(d.materials.map((m) => m.price !== null)).toEqual([true, true, true]);
  });
  it('never asks two things about one missing price', () => {
    const d = ask('Peach Candle, makes 4\nWax,2 lb\nJar,4');
    expect(d.questions.filter((q) => 'key' in q && q.key === 'jar').map((q) => q.kind)).toEqual(['price']);
  });
  it('reports a total that does not agree', () => {
    const d = ask('Soap,makes 4,,\nOil,2 oz,$1.00/oz,$2.00\nTotal,,,$9.00');
    // More than 5% apart, so it has to be answered before saving. A smaller gap is only mentioned.
    expect(d.questions).toEqual([expect.objectContaining({ kind: 'total', text: expect.stringContaining('9.00'), says: 9 * M, ours: 2 * M })]);
    const near = ask('Soap,makes 4,,\nOil,2 oz,$1.00/oz,$2.00\nTotal,,,$2.06');
    expect(near.questions).toEqual([]); expect(near.notices[0]).toContain('2.06');
  });
  it('survives rubbish', () => {
    for (const t of ['hello', 'a,b,c', ',,,\n,,,', '<b>x</b>,=cmd()\n1,2', '1,2,3\n4,5,6', 'Total,5', 'x'.repeat(5000), Array(4000).fill('Wax,1 oz,$2/oz').join('\n')]) {
      expect(() => readSheet(load(t), NO_FIXES), t.slice(0, 20)).not.toThrow();
    }
  });
});
