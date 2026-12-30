import { describe, expect, it } from 'vitest';
import { fixed, M } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, resection, type Draft, type Fixes, type Question } from '../../shared/import/read.ts';
import { guessColumns, isPrivate, readSales } from '../../shared/import/sales.ts';
import { dice } from './sheet-maker.ts';

// The ninth independent review: costs of selling, a product a row, lines lost to another recipe's total, groups inside one recipe, and "# of bars".
// Costs are worked out by hand. "Quiet" means nothing was asked, so the sheet could be saved as it stands.

const read = (text: string, fixes: Partial<Fixes> = {}): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, { ...NO_FIXES, ...fixes }); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const got = (d: Draft) => d.recipes.map((r) => [r.name, r.makes, two(r.batch)]);
const costs = (d: Draft) => d.recipes.map((r) => [r.name, two(r.batch)]);
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const quiet = (text: string, ...want: [string, number, number][]) => { const d = read(text); expect(kinds(d), text).toEqual([]); expect(got(d), text).toEqual(want); return d; };
const ask = <K extends Question['kind']>(d: Draft, kind: K) => { const q = d.questions.find((x) => x.kind === kind); expect(q, `${kind} among ${kinds(d)}`).toBeDefined(); return q as Extract<Question, { kind: K }>; };
const H = 'Material|Qty|Each|Cost';
const STUDS = `Clay studs|makes 1||\n${H}\nClay|1|$1.00|$1.00\nPosts|2|$0.25|$0.50`;

describe('F1: what it costs to sell is not what it costs to make', () => {
  const FEES = ['Etsy listing fee', 'Listing fee', 'Etsy fees', 'Transaction fee', 'Transaction fee 6.5%', 'Payment processing', 'Processing 3% + .25', 'PayPal', 'Shipping', 'Shipping label', 'Postage', 'USPS', 'Shipping cost', 'Etsy ads', 'Advertising', 'Commission', 'Credit card fee', 'Shopify fee', 'Booth fee', 'Sales tax', 'Offsite ads', 'Stripe fee', 'Royal Mail', 'Marketing'];
  it.each(FEES)('"%s" stays out of the cost, with or without a total under it', (name) => {
    for (const tail of ['', '\nTotal|||$2.35']) {
      const d = read(`${STUDS}\n${name}|||$0.85${tail}`);
      expect(got(d)).toEqual([['Clay studs', 1, 1.5]]); expect(d.recipes[0]!.lines).toHaveLength(2);
      // Left out with its reason, or asked about once with that as the guess.
      const q = d.questions[0]; if (q) { expect(kinds(d)).toEqual(['selling']); expect(ask(d, 'selling').lines).toMatchObject([{ name, sold: true, recipes: ['Clay studs'] }]); }
      expect(d.ignored.some((g) => g.text.startsWith(name))).toBe(true);
    }
  });
  it('asks about every such line in one list, and does as it is told', () => {
    const text = `${STUDS}\nGift wrap|||$0.40\nEtsy listing fee|||$0.20\nPayPal|||$0.85\nTotal|||$2.95`;
    const d = read(text); expect(kinds(d)).toEqual(['selling']); const { lines } = ask(d, 'selling');
    expect(lines.map((l) => [l.name, two(l.cost), l.sold])).toEqual([['Gift wrap', 0.4, false], ['Etsy listing fee', 0.2, true], ['PayPal', 0.85, true]]); expect(costs(d)).toEqual([['Clay studs', 1.9]]);
    const guessed = Object.fromEntries(lines.map((l) => [l.key, l.sold]));
    const done = read(text, { sold: guessed }); expect(kinds(done)).toEqual([]); expect(costs(done)).toEqual([['Clay studs', 1.9]]); expect(done.materials.map((m) => m.name)).toEqual(['Clay', 'Posts', 'Gift wrap']);
    expect(done.recipes[0]!.out.map((x) => x.name)).toEqual(['Etsy listing fee', 'PayPal']);
    const other = read(text, { sold: { ...guessed, [lines[1]!.key]: false } }); expect(kinds(other)).toEqual([]); expect(costs(other)).toEqual([['Clay studs', 2.1]]);
  });
  it('asks once about a fee that stands in every recipe', () => {
    const d = read('Product|Makes|Material|Qty|Line cost\nAsh|6|Wax|3 lb|$6.00\nAsh|6|Etsy listing fee||$0.20\nBay|6|Wax|3 lb|$6.00\nBay|6|Jar|6|$3.00\nBay|6|Etsy listing fee||$0.20');
    expect(kinds(d)).toEqual(['selling']); expect(ask(d, 'selling').lines).toMatchObject([{ name: 'Etsy listing fee', recipes: ['Ash', 'Bay'] }]); expect(costs(d)).toEqual([['Ash', 6], ['Bay', 9]]);
  });
  it('asks about a name nobody could know, and never drops a price tag', () => {
    for (const [name, sold] of [['Wixel charges', true], ['Etsy charges', true], ['Wixel thing', false]] as const) { const d = read(`${STUDS}\n${name}|||$0.85`); expect(kinds(d)).toEqual(['selling']); expect(ask(d, 'selling').lines).toMatchObject([{ name, sold }]); }
    for (const name of ['Price tags', 'Shipping box', 'Mailer', 'Labels']) expect(costs(read(`${STUDS}\n${name}|||$0.85`)), name).toEqual([['Clay studs', 2.35]]);
  });
  it('finds them in a plain list, with an amount beside them, in a grid and in numbered columns', () => {
    for (const [text, ...want] of [
      ['Clay studs|makes 2\nClay|$1.00\nPosts|$0.50\nEtsy listing fee|$0.20\nPayPal|$0.85\nTotal|$2.55', ['Clay studs', 1.5]],
      [`${STUDS}\nEtsy listing fee|1|$0.20|$0.20\nShipping label|1|$4.50|$4.50\nTotal|||$6.20`, ['Clay studs', 1.5]],
      ['Material|Small|Large\nFabric|$2.00|$3.50\nStrap|$1.00|$1.50\nEtsy listing fee|$0.20|$0.20\nTotal|$3.20|$5.20', ['Small', 3], ['Large', 5]],
      ['Product|Makes|Material 1|Cost 1|Material 2|Cost 2|Material 3|Cost 3\nAsh|6|Wax|$4.00|Jar|$2.00|Etsy listing fee|$0.20', ['Ash', 6]],
    ] as [string, ...[string, number][]][]) { const d = read(text); expect(costs(d), text).toEqual(want); expect(kinds(d), text).not.toContain('total'); if (/fee/.test(d.materials.map((m) => m.name).join())) throw new Error(`a fee became a material in ${text}`); }
  });
  it('a real box, mailer, tape or label with an amount stays a material', () => {
    const d = quiet(`${STUDS}\nShipping box|1|$0.50|$0.50\nMailer|1|$0.40|$0.40\nShipping tape|2|$0.05|$0.10\nLabels|10|$0.05|$0.50`, ['Clay studs', 1, 3]); expect(d.recipes[0]!.lines).toHaveLength(6);
  });
});

describe('F2: one product a row', () => {
  const TAILS: [string, (tot: number, p: number) => string][] = [['', () => ''], ['|Total cost', (t) => `|$${t}.00`], ['|Total cost|Price', (t, p) => `|$${t}.00|$${p}.00`], ['|Total|Sell price|Profit', (t, p) => `|$${t}.00|$${p}.00|$${p - t}.00`], ['|Cost|Markup|Price|Margin', (t, p) => `|$${t}.00|$${p - t}.00|$${p}.00|80%`], ['|Price', (_, p) => `|$${p}.00`]];
  it.each(['Product', 'Tote size', 'Size', 'Item', 'Design', 'Style', 'Name', 'Scent', ''])('"%s" in the corner: the rows are the products', (corner) => {
    for (const [tail, of] of TAILS) {
      const d = read(`${corner}|Fabric|Strap|Label${tail}\nSmall|$2.00|$0.75|$0.25${of(3, 24)}\nLarge|$3.50|$1.25|$0.25${of(5, 34)}`);
      expect(costs(d), tail).toEqual([['Small', 3], ['Large', 5]]);
      // With a total in the sheet, how many a batch makes is all that is left to ask.
      if (tail && tail !== '|Price') expect(kinds(d), tail).toEqual(['makes']); else expect(d.questions.length).toBeGreaterThan(0);
      expect(d.materials.map((m) => m.name).join()).not.toMatch(/profit|markup|margin|price|total|cost/i);
      if (/rice/.test(tail)) expect(d.recipes.map((r) => two(r.price!))).toEqual([24, 34]);
    }
  });
  it('things people buy down the side stay materials when the last column adds up the products', () => {
    for (const corner of ['Material', 'Item', '']) for (const last of ['Total', 'Both']) { const d = read(`${corner}|Rose|Mint|${last}\nWax|$2.00|$3.00|$5.00\nJar|$1.00|$1.00|$2.00`); expect(costs(d), `${corner} ${last}`).toEqual([['Rose', 3], ['Mint', 4]]); }
  });
  it('asks which way round it is when nothing says so, and either answer counts', () => {
    const text = '|Clutch|Satchel\nZorb|$2.00|$1.00\nPlim|$1.00|$1.00'; const d = read(text); const q = ask(d, 'either'); expect(kinds(d)).toEqual(['either']);
    expect([q.across, q.down]).toEqual([['Clutch', 'Satchel'], ['Zorb', 'Plim']]);
    const turn = (kind: 'grid' | 'gridRows') => read(text, { sections: d.sections.map((s) => resection(d.grid, s, kind, d.mark)) });
    expect(costs(turn('grid'))).toEqual([['Clutch', 3], ['Satchel', 2]]); expect(kinds(turn('grid'))).toEqual([]);
    expect(costs(turn('gridRows'))).toEqual([['Zorb', 3], ['Plim', 2]]); expect(kinds(turn('gridRows'))).toEqual(['makes']);
  });
  it('asks when things people buy stand both ways, whatever the corner says', () => {
    for (const text of ['Item|Tissue|Label\nGift box|$2.00|$1.00\nClay studs|$1.00|$1.00', 'Item|Scent|Shipping box|Label|Wick|Listing fee\nGift box|$0.50|$3.40|$0.50|$2.00|$0.20\nClay studs|$0.25|$3.40|$0.50|$0.50|$0.20']) expect(kinds(read(text)), text).toContain('either');
  });
  it('a "Makes" column says the rows are products, with no total and with one size twice', () => {
    quiet('Item|Makes|Tissue|Label\nGift box|4|$2.00|$1.00\nClay studs|4|$1.00|$1.00', ['Gift box', 4, 3], ['Clay studs', 4, 2]);
  });
  it('money under "Labor" is money, and minutes are minutes', () => {
    for (const [head, a] of [['Labor', '$10.00'], ['Minutes', '40']]) { const d = read(`Product|Fabric|Strap|${head}|Total cost\nTote|$5.00|$1.00|${a}|$${head === 'Labor' ? 16 : 6}.00\nClutch|$4.00|$1.00|${a}|$${head === 'Labor' ? 15 : 5}.00`); expect(costs(d)).toEqual([['Tote', 6], ['Clutch', 5]]); expect(d.recipes[0]!.minutes).toBe(head === 'Labor' ? null : 40 * M); expect(kinds(d)).toEqual(['makes']); }
  });
  it('keeps two colors of one product apart', () => { expect(costs(read('Style|Color|Fabric|Strap|Total\nTote|Red|$5.00|$1.00|$6.00\nTote|Blue|$4.00|$1.00|$5.00'))).toEqual([['Tote Red', 6], ['Tote Blue', 5]]); });
});

describe('F3: a line is never lost to the total of another recipe', () => {
  const line = (n: string, q: number, each: number) => `${n}|${q}|$${each.toFixed(2)}|$${(q * each).toFixed(2)}`;
  it('reads random recipes under one heading row to the cent', () => {
    const SHELF: [string, number, number[]][] = [['Wax', 2, [1, 2, 3]], ['Jar', 0.5, [6, 12]], ['Wick', 0.1, [6, 12]], ['Scent', 1.5, [1, 2]], ['Label', 0.05, [6, 12]], ['Tin', 1, [6]]];
    for (let seed = 1; seed <= 3000; seed++) {
      const d = dice(seed); const word = d.pick(['Total', 'COGS', 'Cost to make', 'Subtotal', 'Cost', '']); const again = d.chance(0.3); const gap = d.chance(0.5); const rows: string[] = []; const want: [string, number, number][] = [];
      for (const name of ['Ash', 'Bay', 'Elm', 'Fir'].slice(0, d.pick([2, 3, 4]))) {
        const lines = d.mix(SHELF).slice(0, d.pick([1, 2, 3, 4])).map(([n, each, of]) => ({ n, each, q: d.pick(of) })); const sum = Number(lines.reduce((a, l) => a + l.q * l.each, 0).toFixed(2)); want.push([`${name} candle`, 6, sum]);
        rows.push(`${name} candle|makes 6||`, ...(!rows.length || again ? [H] : []), ...lines.map((l) => line(l.n, l.q, l.each)), `${word}|||$${sum.toFixed(2)}`, ...(gap ? ['|||'] : []));
      }
      quiet(rows.join('\n'), ...want);
    }
  });
  it('and with no price for one, in a plain list and in a long one', () => {
    quiet('Ash candle|makes 6|\nMaterial|Qty|Cost\nWax|3 lb|$6.00\nTotal||$6.00\nBay candle|makes 6|\nWax|3 lb|$6.00\nJar|6|$3.00\nTotal||$9.00', ['Ash candle', 6, 6], ['Bay candle', 6, 9]);
    quiet('Ash candle|makes 6\nMaterial|Cost\nWax|$6.00\nTotal|$6.00\nBay candle|makes 6\nWax|$6.00\nJar|$3.00\nTotal|$9.00', ['Ash candle', 6, 6], ['Bay candle', 6, 9]);
    quiet('Product|Makes|Material|Qty|Line cost\nAsh|6|Wax|3 lb|$6.00\nBay|6|Wax|3 lb|$6.00\nBay|6|Jar|6|$3.00', ['Ash', 6, 6], ['Bay', 6, 9]);
  });
  it('always asks when a total is more than 5% from ours, also beside another total that agrees', () => {
    for (const tail of ['Total|||$9.00', 'Subtotal|||$4.00\nTotal|||$9.00', 'COGS|||$9.00']) { const d = read(`Ash candle|makes 6||\n${H}\nWax|2|$2.00|$4.00\n${tail}`); expect(kinds(d), tail).toEqual(['total']); expect(two(ask(d, 'total').says)).toBe(9); }
  });
  it('a grand total for the whole sheet is nobody\'s own', () => { quiet(`Ash candle|makes 6||\n${H}\nWax|3|$2.00|$6.00\nTotal|||$6.00\nBay candle|makes 6||\nJar|6|$0.50|$3.00\nTotal|||$3.00\n|||\nGrand total|||$9.00`, ['Ash candle', 6, 6], ['Bay candle', 6, 3]); });
});

describe('F4: groups inside one recipe', () => {
  it.each([['CONTENTS', 'PACKAGING'], ['Materials', 'Packaging'], ['Oils', 'Additives'], ['Phase A', 'Phase B'], ['Candle', 'Packaging'], ['Beads:', 'Findings:'], ['Fabric', 'Notions'], ['Inside', 'Finishing touches'], ['Layer one', 'Layer two']])('"%s" and "%s" are parts of the gift box', (a, b) => {
    for (const sub of [true, false]) for (const makes of [1, 6]) for (const gap of ['', '|||\n'])
      quiet(`Gift box|makes ${makes}||\nItem|Qty|Price|Total\n${a}|||\nTin|2|$2.00|$4.00\nSoap|1|$3.00|$3.00\n${sub ? 'Subtotal|||$7.00\n' : ''}${gap}${b}|||\nBox|1|$2.50|$2.50\nRibbon|3|$0.50|$1.50\n${sub ? 'Subtotal|||$4.00\n' : ''}TOTAL|||$11.00`, ['Gift box', makes, 11]);
  });
  it('in two recipes on one sheet', () => { quiet(`Gift box|makes 6||\n${H}\nInside|||\nTin|2|$2.00|$4.00\nOutside|||\nSoap|1|$3.00|$3.00\nTOTAL|||$7.00\nTote bag|makes 2||\nInside|||\nBox|1|$2.50|$2.50\nOutside|||\nRibbon|3|$0.50|$1.50\nTOTAL|||$4.00`, ['Gift box', 6, 7], ['Tote bag', 2, 4]); });
  it('with the batch size under the lines', () => { quiet(`Gift box|||\n${H}\nContents|||\nTin|2|$2.00|$4.00\nPackaging|||\nBox|1|$2.50|$2.50\nMakes|6||`, ['Gift box', 6, 6.5]); });
  it('a next product with no batch size is still a product', () => {
    for (const between of ['Total|||$6.00\n', '|||\n', '']) { const d = read(`Ash candle|makes 6||\n${H}\nWax|3|$2.00|$6.00\n${between}Bay candle|||\nJar|6|$0.50|$3.00`); expect(costs(d), between).toEqual([['Ash candle', 6], ['Bay candle', 3]]); expect(kinds(d)).toEqual(['makes']); }
  });
});

describe('F5: how many it makes, in more words', () => {
  it.each(['# of bars', 'Total bars', 'Number of bars', 'No. of bars', 'Total # of bars', 'Bars', 'Bars per batch', 'Units made'])('"%s, 9" is the batch size, over or under the lines', (name) => {
    const body = 'Ingredient|Amount|Cost per unit|Cost\nOils|2 lb|$2.00|$4.00\nLye|5 oz|$0.40|$2.00\nTotal|||$6.00';
    quiet(`Lime bar\n${body}\n${name}|9||`, ['Lime bar', 9, 6]); quiet(`Lime bar\n${name}|9||\n${body}`, ['Lime bar', 9, 6]);
  });
  it('but jars with a price are a material', () => { quiet(`Pine candle|makes 6||\n${H}\nWax|3|$2.00|$6.00\nNumber of jars|6|$0.50|$3.00`, ['Pine candle', 6, 9]); });
  it.each(['(set of 6)', '- set of 6', '(6 pack)', 'x6', '- 6 ct', '/ 6 units'])('"%s" in the title is filled in, and still asked about', (tail) => {
    const text = `Key fob ${tail}|||\nMaterial|Needed|Each|Cost\nWebbing|6|$1.00|$6.00\nHardware|6|$0.50|$3.00`;
    const d = read(text); expect(kinds(d)).toEqual(['makes']); const q = ask(d, 'makes'); expect(q.suggest).toBe(6); expect(got(read(text, { makes: { [q.key]: 6 } })).map((r) => r.slice(1))).toEqual([[6, 9]]);
  });
});

// A wide layout with many columns about the buyer. The headings come from a third party's list for one marketplace and the rows are made up, so this is no proof that any real export works.
describe('sales under a wide heading row with buyer columns', () => {
  const HEAD = ['Sale Date', 'Item Name', 'Buyer', 'Quantity', 'Price', 'Coupon Code', 'Coupon Details', 'Discount Amount', 'Shipping Discount', 'Order Shipping', 'Order Sales Tax', 'Item Total', 'Currency', 'Transaction ID', 'Listing ID', 'Date Paid', 'Date Shipped', 'Ship Name', 'Ship Address1', 'Ship Address2', 'Ship City', 'Ship State', 'Ship Zipcode', 'Ship Country', 'Order ID', 'Variations', 'Order Type', 'Listings Type', 'Payment Type', 'InPerson Discount', 'InPerson Location', 'VAT Paid by Buyer', 'SKU'];
  const row = (cells: Record<string, string>) => HEAD.map((h) => cells[h] ?? '').join('\t');
  const who = { Buyer: 'Pat Buyer (pat)', 'Ship Name': 'Pat Buyer', 'Ship Address1': '1 Road', 'Ship City': 'Troy', 'Ship State': 'NY', 'Ship Zipcode': '12180', 'Ship Country': 'United States' };
  it('picks the right columns, never one about the buyer, and joins the items of an order', () => {
    const cols = guessColumns(HEAD); expect(Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, HEAD[i]]))).toEqual({ product: 'Item Name', date: 'Sale Date', qty: 'Quantity', price: 'Price', order: 'Order ID', postage: 'Order Shipping', discount: 'Discount Amount' });
    expect(HEAD.filter(isPrivate)).toEqual(['Buyer', 'Ship Name', 'Ship Address1', 'Ship Address2', 'Ship City', 'Ship State', 'Ship Zipcode', 'Ship Country', 'VAT Paid by Buyer']);
    const s = splitText([HEAD.join('\t'), row({ ...who, 'Sale Date': '03/14/26', 'Item Name': 'Oat bar', Quantity: '2', Price: '6.50', 'Order Shipping': '4.25', 'Item Total': '13.00', Currency: 'USD', 'Transaction ID': '901', 'Order ID': '77' }), row({ ...who, 'Sale Date': '03/14/26', 'Item Name': 'Mint balm', Quantity: '1', Price: '5.00', 'Order Shipping': '4.25', 'Item Total': '5.00', Currency: 'USD', 'Transaction ID': '902', 'Order ID': '77' })].join('\n')); if (!s.ok) throw new Error();
    const r = readSales(s.grid, cols, 'mdy', s.mark); expect(r.problems).toEqual([]); expect(JSON.stringify(r)).not.toMatch(/Pat|Road|Troy|12180/);
    expect(r.orders).toMatchObject([{ order: '77', date: '2026-03-14', postage: 4.25 * M, discount: 0, lines: [{ label: 'Oat bar', qty: 2, price: 6.5 * M }, { label: 'Mint balm', qty: 1, price: 5 * M }] }]);
  });
});

// Every fault of this round at once: recipes under each other with groups, fees, bare lines, totals and sizes in any place, and one product a row.
describe('sheets that mix all of it', () => {
  const SHELF: [string, number, number[]][] = [['Wax', 2, [1, 2, 3]], ['Jar', 0.5, [6, 12]], ['Wick', 0.1, [6, 12]], ['Scent', 1.5, [1, 2]], ['Label', 0.05, [6, 12]], ['Canvas', 4, [1, 2]], ['Zipper', 0.75, [1, 2]], ['Shipping box', 0.6, [1, 6]], ['Tissue', 0.02, [10]]];
  const NAMES = ['Ash candle', 'Market tote', 'Gift box', 'Bay bar', 'Clay studs', 'Elm spoon', 'Key fob']; const FEES = ['Etsy fees', 'Listing fee', 'USPS', 'Shipping label', 'PayPal', 'Payment processing', 'Shipping', 'Ads', 'Booth fee'];
  const GROUPS: [string, string][] = [['Contents', 'Packaging'], ['Fabric', 'Notions'], ['Inside', 'Outside'], ['Phase A', 'Phase B']]; const usd = (n: number) => `$${n.toFixed(2)}`;
  type Made = { rows: string[]; want: [string, number | null, number][] };
  function stacked(d: ReturnType<typeof dice>): Made {
    const rows: string[] = []; const want: Made['want'] = []; const head = d.pick([H, 'Item|Qty|Price|Total', 'Supply|Amount used|Unit cost|Line cost']);
    const again = d.chance(0.3); const grouped = d.chance(0.35); const fee = d.chance(0.4); const above = d.chance(0.5); const total = d.pick(['', 'Total', 'COGS', 'Total cost', 'Cost to make']); const gap = d.chance(0.6); const size = d.pick(['title', 'under', 'over']);
    for (const name of d.mix(NAMES).slice(0, d.pick([1, 2, 3]))) {
      const makes = d.pick([1, 2, 6, 12]); const lines = d.mix(SHELF).slice(0, d.pick([1, 2, 3, 4])).map(([n, each, of]) => { const q = d.pick(of); return { row: `${n}|${q}|${usd(each)}|${usd(each * q)}`, cost: each * q }; }); const cost = lines.reduce((a, l) => a + l.cost, 0);
      rows.push(size === 'title' ? `${name}|makes ${makes}||` : `${name}|||`); if (size === 'over') rows.push(`Makes|${makes}||`); if (!want.length || again) rows.push(head);
      const half = Math.ceil(lines.length / 2); const [a, b] = d.pick(GROUPS);
      lines.forEach((l, i) => { if (grouped && lines.length > 1 && (i === 0 || i === half)) rows.push(`${i ? b : a}|||`); rows.push(l.row); });
      const fees = (fee ? d.mix(FEES).slice(0, d.pick([1, 2])) : []).map((n) => ({ n, cost: d.pick([0.2, 0.85, 4.5]) })); const said = fees.map((x) => `${x.n}|||${usd(x.cost)}`);
      if (above) rows.push(...said); if (total) rows.push(`${total}|||${usd(cost + (above ? fees.reduce((x, y) => x + y.cost, 0) : 0))}`); if (!above) rows.push(...said);
      if (size === 'under') rows.push(`${d.pick(['Makes', 'Yield', '# of pieces'])}|${makes}||`); if (gap) rows.push('|||'); want.push([name, makes, cost]);
    }
    return { rows, want };
  }
  function across(d: ReturnType<typeof dice>): Made {
    const parts = d.mix(SHELF).slice(0, d.pick([2, 3, 4])).map((x) => x[0]); const total = d.chance(0.8); const price = d.chance(0.5); const fee = d.chance(0.25); const sized = d.chance(0.4); const want: Made['want'] = [];
    const rows = [[d.pick(['Product', 'Size', 'Item', 'Style', 'Name', '']), ...(sized ? ['Makes'] : []), ...parts, ...(fee ? ['Listing fee'] : []), ...(total ? [d.pick(['Total', 'Total cost', 'COGS'])] : []), ...(price ? ['Price', 'Profit'] : [])].join('|')];
    for (const name of d.mix(NAMES).slice(0, d.pick([2, 3, 4]))) { const each = parts.map(() => d.pick([0.25, 0.5, 0.75, 1.1, 2, 3.4])); const sum = each.reduce((a, b) => a + b, 0); const all = sum + (fee ? 0.2 : 0); const n = d.pick([1, 4, 10]); want.push([name, sized ? n : null, sum]); rows.push([name, ...(sized ? [n] : []), ...each.map(usd), ...(fee ? ['$0.20'] : []), ...(total ? [usd(all)] : []), ...(price ? ['$20.00', usd(20 - all)] : [])].join('|')); }
    return { rows, want };
  }
  it('4,000 of them: never a wrong cost, name or batch size without a question', () => {
    let plain = 0;
    for (let seed = 1; seed <= 4000; seed++) {
      const { rows, want } = (seed % 4 ? stacked : across)(dice(seed)); const d = read(rows.join('\n')); if (d.questions.length) continue; plain++;
      expect(got(d).map(([n, m, c], i) => [n, want[i]?.[1] === null ? null : m, c]), rows.join('\n')).toEqual(want.map(([n, m, c]) => [n, m, Number(c.toFixed(2))]));
    }
    // Asking about everything would pass too, and help nobody.
    expect(plain).toBeGreaterThan(1500);
  });
});

describe('what earlier rounds promised and no test held', () => {
  it('"Batch size, 500 g" is what the batch weighs', () => { const d = read('Balm|\nBatch size|500 g\nMaterial|Percent|Price\nTallow|80%|$10.00/kg\nWax|20%|$20.00/kg\nMakes|10|'); expect(kinds(d)).toEqual([]); expect(got(d)).toEqual([['Balm', 10, 6]]); });
  it('two recipes side by side, under one of the usual kind', () => {
    quiet(`Ash candle|makes 6|||\nMaterial|Qty|Each|Cost|\nWax|3|$2.00|$6.00|\n||||\nBay candle, makes 6|||Elm candle, makes 6|\nTallow|$4.00||Palm|$2.00\nTin|$3.00||Jar|$3.00`, ['Ash candle', 6, 6], ['Bay candle', 6, 7], ['Elm candle', 6, 5]);
  });
});
