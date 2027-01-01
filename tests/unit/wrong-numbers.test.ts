import { afterAll, describe, expect, it, vi } from 'vitest';
import { parseMoney, parseNumber } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../../shared/import/read.ts';
import { guessColumns, isPrivate, nameAsOrder, readSales } from '../../shared/import/sales.ts';
import { readXlsx } from '../../shared/import/xlsx.ts';
import type { SaleOut } from '../../shared/types.ts';
import { workbook } from '../xlsx.ts';
import { c, maker } from './maker.ts';

// Files that used to be read as a wrong number, or lost a sale, without a word.

vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') });
afterAll(() => { vi.useRealTimers(); });

const load = (t: string) => { const s = splitText(t); if (!s.ok) throw new Error(s.reason); return s; };
const sales = (t: string) => { const s = load(t); return readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark); };
const paid = (r: ReturnType<typeof sales>) => r.orders.map((o) => o.lines.reduce((a, l) => a + l.qty * l.price, 0) / 1e6);

describe('a number that starts with "0,"', () => {
  it('is a decimal, however many digits follow and whatever the sheet uses', () => {
    for (const mark of [undefined, '.', ','] as const) {
      expect(['0,250', '0,25', '-0,125', '0,1255', '0,990'].map((t) => parseNumber(t, mark)), String(mark)).toEqual([c(0.25), c(0.25), c(-0.125), c(0.1255), c(0.99)]);
    }
    expect(parseMoney('€0,250')).toBe(c(0.25));
    // What means a thousand still does.
    expect(['1,250', '10,250', '1,250,000', '0.250'].map((t) => parseNumber(t))).toEqual([c(1250), c(10250), c(1_250_000), c(0.25)]);
  });
  it('is read that way in a recipe sheet and in a sales file', () => {
    const s = load('Fig candle\tmakes 10\nMaterial\tAmount\tPack size\tPack price\nWax\t0,250 kg\t1 kg\t12,50');
    const d = readSheet(s.grid, NO_FIXES);
    expect(d.recipes.map((r) => r.batch / 1e6)).toEqual([3.125]);
    expect(paid(sales('Date;Item;Qty;Price\n2026-03-04;Sticker;2;0,990'))).toEqual([1.98]);
  });
});

describe('a row with an amount below zero in a sales file', () => {
  it.each(['-18.00', '(18.00)', '-$18.00', '$-18.00', '($18.00)', '- 18.00'])('leaves "%s" out and says why', (amount) => {
    for (const column of ['Price', 'Total']) {
      const r = sales(`Date,Order,Item,Qty,${column}\n2026-03-04,1,Fig candle,1,18.00\n2026-03-09,2,Fig candle,1,${amount}`);
      expect(paid(r)).toEqual([18]);
      expect(r.problems).toEqual([{ row: 2, reason: `Order 2. Rows: 3. Row 3: price ${amount} is below zero` }]);
    }
  });
  it('leaves out the whole order for a negative refund row', () => {
    const r = sales('Date,Order,Item,Qty,Price,Shipping\n2026-03-09,1,Fig candle,1,-18.00,-5.00\n2026-03-04,1,Fig candle,1,18.00,5.00');
    expect(r.orders).toEqual([]); expect(r.problems[0]?.reason).toContain('postage charged -5.00 is below zero');
    expect(r.problems).toHaveLength(1);
  });
  it('rejects a discount below zero when the file also has one above it, and keeps a free item', () => {
    const r = sales('Date,Order,Item,Qty,Price,Discount\n2026-03-04,1,Fig candle,1,18.00,-2.00\n2026-03-05,2,Sample,1,0.00,0\n2026-03-06,3,Fig candle,1,18.00,3.00');
    expect(r.orders.map((o) => o.discount)).toEqual([0, c(3)]); expect(r.problems[0]?.reason).toContain('discount -2.00 is below zero'); expect(r.minus).toEqual({});
  });
});

describe('a file that writes every discount or fee with a minus, as Square does', () => {
  const HEAD = 'Date,Transaction ID,Item,Qty,Gross Sales,Discounts,Net Sales,Event Type';
  it.each(['-10.00', '-$10.00', '$-10.00', '($10.00)', '(10.00)', '- 10.00'])('reads %s as 10.00 off', (off) => {
    const r = sales(`${HEAD}\n10/02/2026,A1,Fig candle,1,100.00,${off},90.00,Payment\n10/13/2026,A2,Fig candle,1,80.00,0.00,80.00,Payment`);
    expect(r.orders.map((o) => o.discount)).toEqual([c(10), 0]); expect(r.problems).toEqual([]);
    expect(r.minus).toEqual({ discount: { orders: 1, example: { order: 'A1', amounts: [c(10)] } } });
  });
  it('still leaves out a return, whatever the sign of its discount', () => {
    for (const back of ['10.00', '-10.00', '0.00']) for (const [n, gross] of [['1', '-100.00'], ['-1', '-100.00'], ['-1', '100.00']]) {
      const r = sales(`${HEAD}\n10/02/2026,A1,Fig candle,1,100.00,-10.00,90.00,Payment\n10/13/2026,A2,Fig candle,${n},${gross},${back},-90.00,Refund`);
      expect(r.orders.map((o) => [o.order, o.discount])).toEqual([['A1', c(10)]]); expect(r.problems).toHaveLength(1);
    }
  });
  it('adds the discounts of one order up, and refuses one larger than the sale', () => {
    const r = sales(`${HEAD}\n10/02/2026,A1,Fig candle,1,18.00,-2.00,,\n10/02/2026,A1,Tin,1,10.00,-1.00,,\n10/13/2026,A2,Tin,1,10.00,-11.00,,`);
    expect(r.orders.map((o) => o.discount)).toEqual([c(3)]); expect(r.problems[0]!.reason).toContain('Discount is more than the sale');
  });
  it('reads fees the same way, apart from discounts', () => {
    const r = sales('Date,Order,Item,Qty,Price,Discount,Fee\n2026-03-14,1,Tin,1,18.00,2.00,-0.82\n2026-03-15,2,Tin,1,18.00,0,-0.80');
    expect(r.orders.map((o) => [o.discount, o.fee])).toEqual([[c(2), c(0.82)], [0, c(0.8)]]); expect(Object.keys(r.minus)).toEqual(['fee']);
    const mixed = sales('Date,Order,Item,Qty,Price,Fee\n2026-03-14,1,Tin,1,18.00,0.82\n2026-03-15,2,Tin,1,18.00,-0.80');
    const lone = sales('Date,Order,Item,Qty,Price,Fee\n2026-03-14,1,Tin,1,18.00,\n2026-03-15,2,Tin,1,18.00,-0.80');
    expect(lone.orders.map((o) => o.order)).toEqual(['1']); expect(lone.problems[0]!.reason).toContain('selling fee -0.80 is below zero');
    expect(mixed.orders.map((o) => o.order)).toEqual(['1']); expect(mixed.problems[0]!.reason).toContain('selling fee -0.80 is below zero');
  });
  it('takes -0.00 as nothing, and never turns postage or a refund around', () => {
    expect(sales('Date,Order,Item,Qty,Price,Discount\n2026-03-14,1,Tin,1,18.00,-0.00\n2026-03-15,2,Tin,1,18.00,1.00').orders.map((o) => o.discount)).toEqual([0, c(1)]);
    for (const k of ['Shipping', 'Refund']) expect(sales(`Date,Order,Item,Qty,Price,${k}\n2026-03-14,1,Tin,1,18.00,-2.00`).orders).toEqual([]);
    expect(sales('Date,Order,Item,Qty,Price,Discount\n2026-03-14,1,Tin,1,18.00,--2.00').orders).toEqual([]);
  });
  it('a cancellation still cancels an order with such a discount', () => {
    const r = sales('Date,Order,Item,Qty,Price,Discount,Status\n2026-03-14,1,Tin,1,18.00,-2.00,Canceled');
    expect(r.canceled).toEqual(['1']); expect(r.problems).toEqual([]);
  });
});

describe('a column headed "Name"', () => {
  it('is the order number only in a Shopify file', () => {
    const plain = ['Date', 'Name', 'Item', 'Price'];
    expect(guessColumns(plain).order).toBeUndefined();
    expect(nameAsOrder(plain, guessColumns(plain))).toBe(1);
    const shopify = ['Name', 'Email', 'Financial Status', 'Created at', 'Lineitem quantity', 'Lineitem name', 'Lineitem price'];
    expect(guessColumns(shopify).order).toBe(0);
    expect(nameAsOrder(shopify, guessColumns(shopify))).toBeNull();
    // An order column of its own settles it.
    const both = ['Date', 'Order', 'Name', 'Item', 'Price']; expect(nameAsOrder(both, guessColumns(both))).toBeNull();
  });
  it('never joins two sales to one buyer, or saves the buyer as an order number', () => {
    const r = sales('Date,Name,Item,Price\n2026-03-04,Jane Doe,Fig candle,18.00\n2026-03-09,Jane Doe,Pine candle,17.00');
    expect(r.orders.map((o) => [o.date, o.order])).toEqual([['2026-03-04', ''], ['2026-03-09', '']]);
    expect(JSON.stringify(r)).not.toContain('Jane');
  });
  it('knows more headings that are about the buyer', () => {
    for (const h of ['Client', 'Client name', 'Purchaser', 'Sold to', 'Contact', 'Town', 'County', 'Tel', 'Tel.', 'Mobile']) expect(isPrivate(h), h).toBe(true);
    for (const h of ['Name', 'Hotel', 'Item', 'Sold on', 'Total', 'Titel', 'Country candle']) if (h !== 'Country candle') expect(isPrivate(h), h).toBe(false);
  });
});

describe('the same order number from two places', () => {
  const order = (n: string, price: number, more: object = {}) => ({ key: `o:${n}`, order: n, date: '2026-05-04', lines: [{ label: 'Fig candle', qty: 1, price: c(price) }], postage: 0, discount: 0, refund: 0, fee: null, ...more });
  const body = (channel: string, ...orders: unknown[]) => ({ fingerprint: 'f', columns: {}, channel, feeId: null, match: [], orders });
  const list = async (x: Awaited<ReturnType<typeof maker>>) => ((await x.get('/sales')).sales as SaleOut[]).map((s) => [s.channel, s.orderNo, s.lines[0]!.price / 1e6]).sort();

  it('is two orders when both places are named', async () => {
    const x = await maker('2026-06-15');
    await x.post('/imports/sales', body('Shop A', order('1001', 18)));
    expect(await x.post('/imports/sales/check', { keys: ['o:1001'], channel: 'Shop B', paid: [c(25)] })).toEqual({ known: [], differ: [], twins: 0 });
    const other = body('Shop B', order('1001', 25));
    const { version, possible } = await x.post('/imports/sales/check', other);
    expect(possible).toHaveLength(1);
    expect(await x.post('/imports/sales', { ...other, version, different: true })).toMatchObject({ added: 1, repeats: 0 });
    expect(await list(x)).toEqual([['Shop A', '1001', 18], ['Shop B', '1001', 25]]);
    // Either file again adds nothing, however the place is typed.
    expect(await x.post('/imports/sales', body('shop a ', order('1001', 18)))).toMatchObject({ added: 0, repeats: 1 });
    expect(await x.post('/imports/sales', body('Shop B', order('1001', 25)))).toMatchObject({ added: 0, repeats: 1 });
  });
  it('stays one order when a place is not named, and says when the amount differs', async () => {
    const x = await maker('2026-06-15');
    await x.post('/imports/sales', body('', order('1001', 18), order('1002', 10)));
    for (const channel of ['', 'Shop B']) {
      expect(await x.post('/imports/sales/check', { keys: ['o:1001', 'o:1002'], channel, paid: [c(25), c(10)] })).toEqual({ known: ['o:1001', 'o:1002'], differ: [{ key: 'o:1001', paid: c(18) }], twins: 0 });
      expect((await x.post('/imports/sales', body(channel, order('1001', 25)), 409)).error.code).toBe('recheck');
      expect(await list(x)).toEqual([['', '1001', 18], ['', '1002', 10]]);
    }
  });
  it('shows a refund that came after the first import as a difference', async () => {
    const x = await maker('2026-06-15');
    await x.post('/imports/sales', body('Shop A', order('1001', 18)));
    expect((await x.post('/imports/sales/check', { keys: ['o:1001'], channel: 'Shop A', paid: [0] })).differ).toEqual([{ key: 'o:1001', paid: c(18) }]);
  });
  it('knows an order an earlier version imported, by the place on that sale', async () => {
    const x = await maker('2026-06-15');
    // Version 1.0.1 kept the number alone as the key and the place only on the sale.
    await x.post('/imports/sales', body('', order('1001', 18)));
    x.db.run("UPDATE sales SET channel = 'Shop A', ext_key = 'o:1001'");
    expect((await x.post('/imports/sales/check', { keys: ['o:1001'], channel: 'Shop A', paid: [c(18)] })).known).toEqual(['o:1001']);
    expect((await x.post('/imports/sales/check', { keys: ['o:1001'], channel: 'Shop B', paid: [c(25)] })).known).toEqual([]);
    const other = body('Shop B', order('1001', 25));
    const { version, possible } = await x.post('/imports/sales/check', other);
    expect(possible).toHaveLength(1);
    expect(await x.post('/imports/sales', { ...other, version, different: true })).toMatchObject({ added: 1 });
  });
  it('counts orders that look the same under another place, since the place may only be spelled differently', async () => {
    const x = await maker('2026-06-15');
    await x.post('/imports/sales', body('Etsy', order('1001', 18)));
    expect(await x.post('/imports/sales/check', { keys: ['o:1001'], channel: 'My Etsy', paid: [c(18)], dates: ['2026-05-04'] })).toEqual({ known: [], differ: [], twins: 1 });
  });
  it('does not bring a deleted order back beside its new import', async () => {
    const x = await maker('2026-06-15');
    await x.post('/imports/sales', body('', order('1001', 18)));
    const id = ((await x.get('/sales')).sales as SaleOut[])[0]!.id;
    await x.del(`/entries/sale/${id}`);
    await x.post('/imports/sales', body('Shop A', order('1001', 18)));
    await x.post(`/entries/sale/${id}/restore`, {}, 409);
  });
});

describe('a workbook with more sheets than are opened', () => {
  it('names those that were left closed', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Candle ${i + 1}`, rows: [['Makes', 6], ['Material', 'Amount'], ['Wax', '1 lb']] }));
    const hidden = { name: 'Old', hidden: true, rows: [['x', 1]] };
    const open = async (sheets: Parameters<typeof workbook>[0]) => { const b = await readXlsx(new Uint8Array(workbook(sheets))); return [b.tabs.length, b.closed]; };
    expect(await open(many(65))).toEqual([60, ['Candle 61', 'Candle 62', 'Candle 63', 'Candle 64', 'Candle 65']]);
    // A hidden sheet does not take the place of one that shows.
    expect(await open([hidden, ...many(60)])).toEqual([60, []]);
    expect(await open(many(3))).toEqual([3, []]);
  });
});
