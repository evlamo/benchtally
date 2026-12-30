import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import type { Item } from '../../shared/types.ts';
import { toBase } from '../../shared/units.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { answerCost, answerUnused, NO_FIXES, readSheet, resection, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { readForShop } from '../../shared/import/shop.ts';
import { BALM, BALM_HEADINGS, SHEETS, SOAP, SOAP_HEADINGS } from './more-sheets-5.ts';

// The fifth independent review: the sheets it found misread, with the costs worked out by hand there.

const tabs = (text: string): string => text.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n');
const load = (text: string): Grid => { const s = splitText(tabs(text)); if (!s.ok) throw new Error(s.reason); return s.grid; };
const read = (text: string, fixes: Partial<Fixes> = {}): Draft => readSheet(load(text), { ...NO_FIXES, ...fixes });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const kinds = (d: Draft) => d.questions.map((q) => q.kind);
const ask = <K extends Question['kind']>(d: Draft, kind: K) => { const q = d.questions.find((x) => x.kind === kind); if (!q) throw new Error(`no ${kind} question`); return q as Extract<Question, { kind: K }>; };
const uses = (d: Draft) => d.recipes[0]!.lines.map((l) => [l.amount / M, l.unit]);
const sheet = (name: string, headings: string, rows: string[][], columns: number) => [name, headings.split('|').slice(0, columns).join('|'), ...rows.map((r) => r.slice(0, columns).join('|'))].join('\n');

describe('F1: what was paid, what that bought and what was used', () => {
  it.each(SOAP_HEADINGS)('%s', (h) => {
    for (const columns of [5, 4]) {
      const d = read(sheet('Lavender Soap|makes 9', h, SOAP, columns));
      expect(got(d)).toEqual([['Lavender Soap', 9, 9.05]]); expect(kinds(d)).toEqual([]);
      expect(uses(d)).toEqual([[16, 'oz'], [12, 'oz'], [4.2, 'oz'], [9, 'each']]);
    }
  });
  it.each(BALM_HEADINGS)('in other words: %s', (h) => {
    const d = read(sheet('Lip Balm|makes 12', h, BALM, 5));
    expect(got(d)).toEqual([['Lip Balm', 12, two(13_125_000)]]); expect(kinds(d)).toEqual([]);
    expect(uses(d)).toEqual([[8, 'oz'], [6, 'oz'], [0.5, 'oz'], [12, 'each']]);
    // Without the last column there is less to go by. A question is fine, a wrong cost with none is not.
    const less = read(sheet('Lip Balm|makes 12', h, BALM, 4));
    if (!less.questions.length) expect(got(less)).toEqual(got(d));
  });
  it('asks about an amount beside a price that no cost was worked out from', () => {
    const t = 'Bar|makes 4|||\nMaterial|Amount|Qty|Price per oz\nOil|16 oz|21|$0.20\nLye|4 oz|7|$0.50';
    const d = read(t); const q = ask(d, 'unused'); expect(q.example).toBe('Oil, 21');
    expect(kinds(read(t, { agreed: [q.id] }))).toEqual([]);
    const other = read(t, { sections: answerUnused(load(t), d.sections, q.section, q.col, 'amount') });
    expect(uses(other).map(([n]) => n)).toEqual([21, 7]);
  });
  it('takes a leftover amount as what the price buys', () => {
    const t = 'Bar|makes 4|||\nMaterial|Price|Amount|Weight oz\nOil|$24.00|16 oz|128\nLye|$8.00|4 oz|33';
    const d = read(t); const q = ask(d, 'unused');
    expect(got(read(t, { sections: answerUnused(load(t), d.sections, q.section, q.col, 'packSize') }))).toEqual([['Bar', 4, 3.97]]);
  });
});

describe('F2: a sheet that disagrees', () => {
  it('shows how much each line uses, so a wrong amount can be seen', () => {
    const q = ask(read('Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00'), 'differs');
    expect(q.lines).toEqual([expect.objectContaining({ name: 'Oil', amount: 16 * M, unit: 'lb', says: 4 * M, ours: 64 * M })]);
  });
});

describe('F3 to F6: shapes', () => {
  it.each(Object.entries(SHEETS))('%s', (_, { want, asks, text }) => {
    const d = read(text);
    expect(got(d)).toEqual(want); expect(kinds(d).sort()).toEqual([...asks].sort());
    if (!asks.length) expect(d.recipes.every((r) => r.complete)).toBe(true);
  });
});

describe('F4: a total that is far from ours', () => {
  const t = (total: string) => `Rose soap|makes 10||\nMaterial|Amount|Price\nOil|16 oz|$0.20/oz\nLye|4 oz|$0.50/oz\nTotal||${total}`;
  it('has to be answered from 5% on, and is mentioned below that', () => {
    const q = ask(read(t('$9.00')), 'total'); expect([two(q.says), two(q.ours)]).toEqual([9, 5.2]);
    expect(q.lines.map((l) => [l.name, l.amount / M, two(l.cost)])).toEqual([['Oil', 16, 3.2], ['Lye', 4, 2]]);
    expect(kinds(read(t('$9.00'), { agreed: [q.key] }))).toEqual([]); expect(kinds(read(t('$9.00'), { skip: [q.key] }))).toEqual([]);
    expect(kinds(read(t('$5.30')))).toEqual([]); expect(read(t('$5.30')).notices).toEqual([expect.stringContaining('5.30')]);
    expect(read(t('$5.20')).notices).toEqual([]);
  });
  it('does not hold the old total against a corrected amount', () => {
    expect(kinds(read(t('$5.20'), { edits: { '2,1': '32 oz' } }))).toEqual([]);
  });
  it('still asks when the price that was missing is typed in and the total does not fit', () => {
    const missing = 'Rose soap|makes 10||\nMaterial|Amount|Price\nOil|16 oz|$0.20/oz\nLye|4 oz|\nTotal||$5.20';
    const at = (cost: number) => read(missing, { price: { lye: { rate: { cost, qty: toBase(M, 'oz') }, dim: 'weight', unit: 'oz' } } });
    expect(kinds(at(500_000))).toEqual([]); expect(kinds(at(5 * M))).toEqual(['total']);
  });
  it('gives $2.60 for the retail formula sheet once it is called a recipe', () => {
    const text = 'Mug Rug|\nFabric|$1.25\nBatting|$0.60\nThread|$0.25\nLabel|$0.50\nMaterials total|$2.60\nHours|0.5\nHourly rate|$18.00\nLabor|$9.00\nWholesale|$23.20\nRetail|$46.40';
    const first = read(text); expect(kinds(first)).toEqual(['list']);
    const d = read(text, { sections: first.sections.map((s) => resection(load(text), s, 'recipes', first.mark)), makes: { 'mug rug': 1 } });
    expect(got(d)).toEqual([['Mug Rug', 1, 2.6]]); expect(kinds(d)).toEqual([]); expect(d.recipes[0]!.minutes).toBe(30 * M);
  });
});

describe('F6: a log of batches', () => {
  const log = 'Date|Product|Batch size|Material|Used|Cost\n1/3/2026|Cedar|10|Wax|3 lb|$6.00\n1/3/2026|Cedar|10|Wick|10|$1.00\n2/9/2026|Cedar|10|Wax|3 lb|$6.00\n2/9/2026|Cedar|10|Wick|10|$1.00';
  it('is one recipe, from the latest batch', () => {
    const d = read(log); const q = ask(d, 'costMeaning');
    const done = read(log, { sections: answerCost(load(log), d.sections, q.section, q.col, 'lineCost', d.mark) });
    expect(got(done)).toEqual([['Cedar', 10, 7]]); expect(kinds(done)).toEqual([]);
    expect(done.notices).toEqual([expect.stringContaining('2 times, as a log of batches')]); expect(done.notices[0]).toContain('2/9/2026');
    expect(done.ignored.filter((x) => x.reason === 'An earlier batch of Cedar').map((x) => x.row)).toEqual([1, 2]);
  });
  it('knows the latest one by its date, not by where it stands, and with the date written once', () => {
    const d = read('Date|Product|Makes|Material|Used|Price per lb\n2/9/2026|Cedar|10|Wax|4 lb|$2.00\n|Cedar|10|Scent|1 lb|$3.00\n1/3/2026|Cedar|10|Wax|3 lb|$2.00\n|Cedar|10|Scent|1 lb|$3.00');
    expect(got(d)).toEqual([['Cedar', 10, 11]]);
  });
});

describe('one answer for parts laid out alike', () => {
  it('asks once what the prices mean, and keeps apart what costs something else in each recipe', () => {
    const t = 'Vanilla Tin||||Cedar Tin|||\nMakes 4||||Makes 4|||\nWax|16 oz|$2.00||Wax|16 oz|$2.00|\nOil|1 oz|$1.50||Oil|1 oz|$2.50|\nWick|4|$1.00||Wick|4|$1.00|';
    const d = read(t); expect(kinds(d).sort()).toEqual(['conflict', 'costMeaning']); expect(ask(d, 'conflict').apart).toBe(true);
    const q = ask(d, 'costMeaning'); expect(q.also).toHaveLength(1);
    const sections = [q, ...q.also].reduce((all, x) => answerCost(load(t), all, x.section, x.col, 'lineCost', d.mark), d.sections);
    const done = read(t, { sections, apart: ['oil'] }); expect(kinds(done)).toEqual([]);
    expect(got(done)).toEqual([['Vanilla Tin', 4, 4.5], ['Cedar Tin', 4, 5.5]]);
  });
});

describe('F5: a sheet read for a shop that already has materials', () => {
  const lb = toBase(M, 'lb');
  const wax: Item = { id: 1, kind: 'material', name: 'Soy wax', dim: 'weight', unit: 'lb', lowAt: null, density: null, price: { cost: 30 * M, qty: 10 * lb }, priceDate: '2026-03-01', priceFrom: null, pack: 10 * lb, onHand: 0, value: 0, tracked: true, lastCount: null, known: true, archived: false };
  const t = 'Pine candle|makes 4|\nMaterial|Amount|Price\nSoy Wax|2 lb|$5.00/lb\nJar|4|$1.00 each';
  it('keeps the shop\'s price and shows the cost with it, until the sheet\'s is picked', () => {
    const kept = readForShop(load(t), NO_FIXES, [wax]);
    expect(kept.clashes).toEqual([expect.objectContaining({ key: 'soy wax', item: wax, useSheet: false })]); expect(got(kept.draft)).toEqual([['Pine candle', 4, 10]]);
    const theirs = readForShop(load(t), NO_FIXES, [wax], { 'soy wax': true });
    expect(theirs.clashes[0]!.useSheet).toBe(true); expect(got(theirs.draft)).toEqual([['Pine candle', 4, 14]]);
  });
  it('says nothing when the prices agree, or the shop has none, or its material is archived', () => {
    for (const item of [{ ...wax, price: { cost: 80 * M, qty: 16 * lb } }, { ...wax, price: null }, { ...wax, archived: true }]) {
      const r = readForShop(load(t), NO_FIXES, [item]); expect(r.clashes).toEqual([]); expect(got(r.draft)).toEqual([['Pine candle', 4, 14]]);
    }
  });
  it('uses the shop\'s price where the sheet has none, instead of asking for it again', () => {
    const bare = t.replace('$5.00/lb', ''); expect(kinds(read(bare))).toEqual(['price']);
    const r = readForShop(load(bare), NO_FIXES, [wax]); expect(r.filled).toEqual(['Soy wax']); expect(kinds(r.draft)).toEqual([]); expect(got(r.draft)).toEqual([['Pine candle', 4, 10]]); expect(r.clashes).toEqual([]);
  });
  it('still checks the sheet\'s own sums at the sheet\'s own prices', () => {
    const r = readForShop(load(`${t}\nTotal||$14.00`), NO_FIXES, [wax]); expect(kinds(r.draft)).toEqual([]); expect(r.draft.notices).toEqual([]);
  });
});
