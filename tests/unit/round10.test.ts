import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { headingRole } from '../../shared/import/layout.ts';
import { splitText } from '../../shared/import/grid.ts';
import { answerUnused, NO_FIXES, readSheet, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { soundsBought, soundsSold } from '../../shared/import/sums.ts';

// The tenth independent review: dozens and pairs, costs of selling in plain lists, what was made this year, and a "Bars" column.
// Costs are worked out by hand. "Quiet" means nothing was asked, so the sheet could be saved as it stands.

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch), two(r.each)]);
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const quiet = (text: string, ...want: unknown[]) => { const d = read(text); expect(kinds(d), text).toEqual([]); expect(got(d), text).toEqual(want); return d; };
const all = <K extends Question['kind']>(d: Draft, kind: K) => d.questions.filter((q) => q.kind === kind) as Extract<Question, { kind: K }>[];
/** Names of what goes in, without the product each cost belongs to. */
const goods = (d: Draft) => [...new Set(d.materials.map((m) => m.name.replace(/ for .*/, '')))];
const BODY = 'Material|Qty|Each|Cost\nOats|3|$2.00|$6.00\nWrap|6|$0.50|$3.00\nTotal|||$9.00';
/** $9.00 of materials shared over the batch. */
const nine = (name: string, n: number) => [name, n, 9, two((9 / n) * 1e6)];

describe('F1: a dozen is twelve, however it is written', () => {
  it.each([['1 dozen', 12], ['2 dozen', 24], ['2 dz', 24], ['3 doz', 36], ['2 doz.', 24], ['a dozen', 12], ['one dozen', 12], ['half a dozen', 6], ['1.5 dozen', 18], ['1 1/2 dozen', 18], ['two dozen', 24], ['twelve', 12], ['twenty-four', 24]] as [string, number][])('"%s" is %i', (say, n) => {
    const right = nine('Oat bar', n);
    quiet(`Oat bar|makes ${say}||\n${BODY}`, right);
    quiet(`Oat bar, makes ${say}|||\n${BODY}`, right);
    quiet(`Oat bar (makes ${say})|||\n${BODY}`, right);
    quiet(`Oat bar|||\nBatch size|${say}||\n${BODY}`, right);
    quiet(`Oat bar|||\nMakes|${say}||\n${BODY}`, right);
    quiet(`Product|Makes|Material|Qty|Each|Cost\nOat bar|${say}|Oats|3|$2.00|$6.00\nOat bar|${say}|Wrap|6|$0.50|$3.00`, right);
  });
  it('and with "yield", "batch of" and the number and its word in two cells', () => {
    for (const row of ['Oat bar|Yield: 2 dozen||', 'Oat bar|batch of 2 dozen||', 'Oat bar|yields 2 dozen||', 'Oat bar|makes 2 dozen bars||', 'Oat bar|||\nMakes|2|dozen|']) quiet(`${row}\n${BODY}`, nine('Oat bar', 24));
  });
  it('in a name that does not say it is a batch, it is offered with the number filled in, and the name is kept', () => {
    for (const [name, n] of [['Oat bar - 1 dozen', 12], ['Oat bar (2 dz)', 24], ['Oat bar, 2 dozen', 24]] as const) {
      const text = `${name}|||\n${BODY}`; const d = read(text); expect(all(d, 'makes').map((q) => q.suggest), name).toEqual([n]); expect(d.recipes[0]!.name).toContain('Oat bar');
      expect(got(read(text, { makes: { [d.recipes[0]!.key]: n } }))).toEqual([nine('Oat bar', n)]);
    }
  });
  it.each([['1 gross', 144], ["a baker's dozen", 13], ['2 x 12', 24], ['3 batches of 12', 36], ['3 batches (36 bars)', 36], ['1 loaf (10 bars)', 10], ['3 doz + 2', 38], ['24ea', 24], ['2 dozen (24)', 24], ['12 bars (4 oz each)', 12], ['12 earrings (6 pairs)', 6], ['1 set of 3', 1]] as [string, number][])('other ways to say it: "%s" is %i', (say, n) => {
    quiet(`Oat bar|makes ${say}||\n${BODY}`, nine('Oat bar', n)); quiet(`Oat bar|||\nMakes|${say}||\n${BODY}`, nine('Oat bar', n));
  });
  it('"4x4 coasters" may be a size, so it is asked', () => {
    for (const rows of ['Oat bar|makes 4x4 coasters||', 'Oat bar|||\nMakes|4x4 coasters||']) expect(all(read(`${rows}\n${BODY}`), 'makes').map((q) => q.suggest), rows).toEqual([null]);
  });
  it('a weight is still no number of bars, and a range starts at its first number', () => {
    const weight = read(`Oat bar|||\nBatch size|500 g||\n${BODY}`); expect(all(weight, 'makes').map((q) => q.suggest)).toEqual([null]);
    expect(read(`Oat bar|||\nMakes|10-12||\n${BODY}`).recipes[0]!.makes).toBe(10);
  });
});

describe('F3: a pair is one thing to sell', () => {
  it.each([['1 pair', 1], ['5 pairs', 5], ['10 pair', 10]] as [string, number][])('"%s" makes %i, wherever it stands', (say, n) => {
    for (const row of [`Moon earrings|makes ${say}||`, `Moon earrings|${say}||`, `Moon earrings, makes ${say}|||`, `Moon earrings|||\nBatch size|${say}||`, `Moon earrings|||\nMakes|${say}||`]) quiet(`${row}\n${BODY}`, nine('Moon earrings', n));
    quiet(`Product|Makes|Material|Qty|Each|Cost\nMoon earrings|${say}|Oats|3|$2.00|$6.00\nMoon earrings|${say}|Wrap|6|$0.50|$3.00`, nine('Moon earrings', n));
  });
  it('hooks bought and used in pairs are still two pieces', () => {
    quiet('Moon earrings|makes 1||||\nMaterial|Used|Unit|Pack price|Pack size|Pack unit\nHooks|1|pair|$10.00|100|each\nMoons|2|each|$5.00|10|each', ['Moon earrings', 1, 1.2, 1.2]);
  });
});

describe('F2: lists where every line has only a cost', () => {
  const LAYOUTS: [string, (name: string) => string][] = [
    ['two columns with a total', (n) => `Spring wreath|makes 4\nFrame|$4.00\nFlowers|$12.00\n${n}|$1.30\nTotal|$17.30`],
    ['two columns', (n) => `Spring wreath|makes 4\nFrame|$4.00\nFlowers|$12.00\n${n}|$1.30`],
    ['a table', (n) => `Spring wreath|makes 4||\nMaterial|Qty|Each|Cost\nFrame|1|$4.00|$4.00\nFlowers|6|$2.00|$12.00\n${n}|||$1.30\nTotal|||$17.30`],
    ['a table with one of each', (n) => `Spring wreath|makes 4||\nMaterial|Qty|Each|Cost\nFrame|1|$4.00|$4.00\nFlowers|6|$2.00|$12.00\n${n}|1|$1.30|$1.30\nTotal|||$17.30`],
    ['one product a row', (n) => `Product|Frame|Flowers|${n}|Total\nSpring wreath|$4.00|$12.00|$1.30|$17.30\nFall wreath|$5.00|$10.00|$1.30|$16.30`],
  ];
  // The first are words we know. From "Canva" on nobody could list them, so they are asked about because they are unknown.
  const SELL = ['Priority mail', 'First class', 'Listing', 'Stamps', 'Mailing', 'Pirate Ship', 'Label (shipping)', 'Credit card', 'Craft fair', 'Gallery cut', 'Discount', 'Etsy', 'Booth', 'Canva', 'Linktree', 'Poshmark', 'Helper', 'Zelle', 'Photos'];
  it.each(LAYOUTS)('in %s every other word is asked about once', (_, of) => {
    for (const name of SELL) {
      const q = all(read(of(name)), 'selling'); expect(q, name).toHaveLength(1); const mine = q[0]!.lines.filter((l) => l.name === name); expect(mine, name).toHaveLength(1);
      const [kept, out] = [false, true].map((sold) => read(of(name), { sold: { [mine[0]!.key]: sold } }));
      expect([kept, out].map((d) => two(d!.recipes[0]!.batch)), name).toEqual([17.3, 16]); expect([kept, out].flatMap((d) => all(d!, 'selling')), name).toEqual([]);
    }
  });
  it.each(LAYOUTS)('%s of known materials asks nothing about them', (_, of) => {
    for (const name of ['Bow', 'Mailer', 'Shipping box', 'Tape', 'Thank you card', 'Tissue', 'Labels', 'Charm', 'Thread', 'Handles']) { const d = read(of(name)); expect(all(d, 'selling'), name).toEqual([]); expect(two(d.recipes[0]!.batch), name).toBe(17.3); }
  });
  it('an amount of electricity at a price is a cost of making, and electricity alone is asked about', () => {
    LAYOUTS.forEach(([layout, of]) => { const q = all(read(of('Electricity')), 'selling'); if (layout === 'a table with one of each') expect(q).toEqual([]); else expect(q[0]!.lines.find((l) => l.name === 'Electricity'), layout).toMatchObject({ sold: false }); });
  });
  it('knows goods from costs of selling when a name has a word of each', () => {
    for (const n of ['Shipping box', 'Kraft mailer', 'Tape', 'Return label stock']) expect([soundsBought(n), soundsSold(n)], n).toEqual([true, false]);
    for (const n of ['Credit card', 'Card fee', 'Label (shipping)', 'Priority mail']) expect(soundsSold(n), n).toBe(true);
  });
  // The reader may not know the sample sheets. Its word list holds two everyday words that are also names there.
  it('of the sample sheets\' own names only "label" and "lye" are among the words for goods', () => {
    const sheets = JSON.parse(readFileSync(new URL('../fixtures/expected.json', import.meta.url), 'utf8')).sheets as Record<string, { name: string; lines: Record<string, string> }[]>;
    const code = readFileSync(new URL('../../shared/goods.ts', import.meta.url), 'utf8').toLowerCase();
    const names = [...new Set(Object.values(sheets).flat().flatMap((r) => [r.name, ...Object.keys(r.lines)]).map((n) => n.toLowerCase()))];
    expect(names.filter((n) => new RegExp(`\\b${n}\\b`).test(code) && n !== 'label' && n !== 'lye')).toEqual([]);
  });
});

describe('F4: how many were made is no cost, and maybe no batch size', () => {
  const sheets = (heads: string[]) => heads.flatMap((h) => ['', '|Price', '|Total cost|Price'].flatMap((tail) => [true, false].map((last): [string, string] => {
    const more = (total: string, price: string) => (tail === '' ? '' : tail === '|Price' ? `|${price}` : `|${total}|${price}`); const a = `|$7.00|$2.00${more('$9.00', '$38.00')}`; const b = `|$3.00|$1.00${more('$4.00', '$18.00')}`;
    return [h, last ? `Product|Fabric|Zipper${tail}|${h}\nTote${a}|4\nPouch${b}|10` : `Product|${h}|Fabric|Zipper${tail}\nTote|4${a}\nPouch|10${b}`];
  })));
  it.each(sheets(['Qty made', 'Units made', 'Quantity made', 'Made', '# made', 'Made this year', 'Pieces made', 'Total produced']))('"%s" is offered as the batch size, never taken', (head, text) => {
    const d = read(text); const asked = all(d, 'makes'); expect(kinds(d), text).toEqual(['makes']); expect(d.recipes.map((r) => two(r.batch)), text).toEqual([9, 4]);
    expect(asked.map((q) => [q.suggest, typeof q.at === 'object' && q.at.heading]), text).toEqual([[4, head], [10, head]]); expect(goods(d)).toEqual(['Fabric', 'Zipper']);
    // One tap for the whole column, as on the page.
    const { col, section } = asked[0]!.at as { col: number; section: number };
    const done = read(text, { sections: d.sections.map((s, i) => (i === section ? { ...s, roles: s.roles.map((r, c) => (c === col ? 'makes' : r)) } : s)) }); expect(kinds(done)).toEqual([]); expect(got(done)).toEqual([['Tote', 4, 9, 2.25], ['Pouch', 10, 4, 0.4]]);
  });
  it.each(sheets(['Sold', 'In stock', 'On hand', 'Inventory', 'Qty sold', 'Orders', 'Hearts', 'Wishlisted', 'Shelf no']))('"%s" never costs anything', (_, text) => {
    const d = read(text); expect(d.recipes.map((r) => two(r.batch)), text).toEqual([9, 4]); expect(goods(d), text).toEqual(['Fabric', 'Zipper']); expect(all(d, 'makes'), text).toHaveLength(2);
  });
  it('a cost typed without its sign is asked about, and counts once the maker says so', () => {
    const text = 'Product|Fabric|Zipper|Patch\nTote|$7.00|$2.00|3\nPouch|$3.00|$1.00|1'; const d = read(text); const q = all(d, 'unused')[0]!; expect(q.text).toContain('"Patch"'); expect(q.example).toBe('Tote, 3');
    const done = read(text, { sections: answerUnused(d.grid, d.sections, q.section, q.col, 'grid') }); expect(done.recipes.map((r) => two(r.batch))).toEqual([12, 5]); expect(all(done, 'unused')).toEqual([]);
    // Written with cents it is money, sign or not.
    expect(read('Product|Fabric|Zipper|Patch\nTote|$7.00|$2.00|3.00\nPouch|$3.00|$1.00|1.50').recipes.map((r) => two(r.batch))).toEqual([12, 5.5]);
  });
  it('the same in a row, where the products stand across the top', () => {
    const sheet = (row: string, a = 40, b = 60) => `Material|Rose|Mint\nOil|$4.00|$3.00\nLye|$1.00|$1.00\n${row}|${a}|${b}`; const batches = (d: Draft) => d.recipes.map((r) => two(r.batch));
    for (const row of ['Made this year', 'Qty made', 'Made', 'Units made', 'Total produced', '# made']) { const d = read(sheet(row)); expect(kinds(d), row).toEqual(['makes']); expect(batches(d), row).toEqual([5, 4]); expect(all(d, 'makes').map((q) => [q.suggest, typeof q.at === 'object' && [q.at.heading, q.at.col]]), row).toEqual([[40, [row, -1]], [60, [row, -1]]]); expect(goods(d)).toEqual(['Oil', 'Lye']); }
    expect(all(read('Material|Unit|Rose|Mint|Price per oz\nOil|oz|4|3|$1.00\nLye|oz|1|1|$1.00\nMade this year||40|60|'), 'makes').map((q) => q.suggest)).toEqual([40, 60]);
    // How many batches were made is no batch size, in a row or under one recipe.
    expect(read(sheet('Batches made')).recipes.map((r) => r.makes)).toEqual([1, 1]); expect(kinds(read(sheet('Batches made')))).toEqual(['selling']); expect(all(read(`Oat bar|||\nBatches made|3||\n${BODY}`), 'makes').map((q) => q.suggest)).toEqual([null]);
    for (const row of ['Made this year', 'Made last month', 'Batches made', 'Sold', 'In stock']) { const d = read(`Oat bar|||\n${row}|40||\n${BODY}`); expect([d.recipes[0]!.name, two(d.recipes[0]!.batch), kinds(d)], row).toEqual(['Oat bar', 9, ['makes']]); expect(goods(d), row).toEqual(['Oats', 'Wrap']); }
    // Any other row of plain numbers is asked about, with "leave out" filled in.
    for (const row of ['In stock', 'Sold', 'Hearts']) { const d = read(sheet(row)); expect(batches(d), row).toEqual([5, 4]); expect(all(d, 'selling').flatMap((q) => q.lines.map((l) => [l.name, l.sold])), row).toEqual([[row, true]]); }
    // A known material without its sign may be ounces, so it is asked about as well. A price written in full is not.
    const oil = read(sheet('Fragrance oil', 2, 3)); expect(all(oil, 'selling').flatMap((q) => q.lines.map((l) => [l.name, l.sold]))).toEqual([['Fragrance oil', false]]); expect(batches(oil)).toEqual([7, 7]); expect(all(read(sheet('Fragrance oil', 2, 3), { sold: { 'fragrance oil': false } }), 'selling')).toEqual([]);
    expect(kinds(read('Material|Rose|Mint\nOil|$4.00|$3.00\nLye|$1.00|$1.00\nFragrance oil|2.00|3.00'))).toEqual([]);
    expect(batches(read('Material|Rose|Mint\nOil|$4.00|$3.00\nLye|$1.00|$1.00\nGlimmer|2.00|3.00'))).toEqual([7, 7]);
  });
  it('still knows a batch size, and what is no count of products', () => {
    for (const h of ['Makes', 'Batch size', 'Yield', 'Batch makes']) expect(headingRole(h)?.role, h).toBe('makes');
    for (const h of ['Made from', 'Made by', 'Batches made']) expect(headingRole(h)?.role, h).not.toBe('makes');
  });
});

describe('F6: a column that must be the batch size', () => {
  const sheet = (head: string, rose = 24, mint = 12, price = '$7.00') => `Soap|Oils|Lye|Scent|Batch cost|${head}|Cost per bar|Retail\nRose|$12.00|$4.00|$8.00|$24.00|${rose}|$1.00|${price}\nMint|$5.00|$2.00|$2.00|$9.00|${mint}|$0.75|$6.00`;
  const makes = { rose: 24, mint: 12 };
  it.each(['Bars', 'Bars per batch', '# of bars', 'Units', 'Qty', 'Slices'])('"%s" is filled in for each product, with no warning about the price before that', (head) => {
    const d = read(sheet(head)); expect(kinds(d)).toEqual(['makes']); expect(all(d, 'makes').map((q) => q.suggest)).toEqual([24, 12]); expect(d.notices.join()).not.toMatch(/sells for/);
    expect(d.sections[0]!.roles[5]).not.toBe('product'); // the sheet view calls it no product
    const done = read(sheet(head), { makes }); expect(kinds(done)).toEqual([]); expect(got(done)).toEqual([['Rose', 24, 24, 1], ['Mint', 12, 9, 0.75]]); expect(done.notices.join()).not.toMatch(/sells for/);
  });
  it('a number that does not fit is not offered', () => { expect(all(read(sheet('Slices', 30, 15)), 'makes').map((q) => q.suggest)).toEqual([null, null]); });
  it('the warning comes once the batch size is known', () => { expect(read(sheet('Bars', 24, 12, '$0.50'), { makes }).notices.join()).toMatch(/Rose costs 1.00 each in materials and sells for 0.50/); });
});
