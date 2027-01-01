// A file laid out with every heading in Shopify's own list, "Order export CSV structure":
// https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders (read December 29, 2026).
// The orders in it are made up. The list says what each column means, not how each cell is written, so this is no proof that a real export works.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guessColumns, isPrivate, readSales } from '../../shared/import/sales.ts';
import { splitText } from '../../shared/import/grid.ts';
import { M } from '../../shared/money.ts';

const sheet = splitText(readFileSync(new URL('../fixtures/shopify-published-columns.csv', import.meta.url), 'utf8'));
if (!sheet.ok) throw new Error(sheet.reason);
const head = sheet.grid[0]!;

describe("Shopify's published order columns", () => {
  it('finds each column it needs, and none about the buyer', () => {
    const cols = guessColumns(head);
    expect(Object.fromEntries(Object.entries(cols).map(([k, i]) => [k, head[i]]))).toEqual({
      order: 'Name', date: 'Created at', product: 'Lineitem name', qty: 'Lineitem quantity', price: 'Lineitem price', postage: 'Shipping', discount: 'Discount Amount', refund: 'Refunded Amount', canceled: 'Cancelled at',
    });
    for (const h of head) if (/^(Phone|Email|Billing|Shipping .)/.test(h)) expect(isPrivate(h), h).toBe(true);
  });
  it('reads orders with several items, a refund, a discount and a canceled one', () => {
    const r = readSales(sheet.grid, guessColumns(head), 'mdy', sheet.mark);
    expect(r.problems).toEqual([]); expect(r.canceled).toEqual(['#1003']); expect(r.repeated).toEqual({}); expect(r.added).toEqual({});
    expect(r.orders.map(({ key: _key, ...o }) => o)).toEqual([
      { order: '#1001', date: '2026-10-03', postage: 5 * M, discount: 1 * M, refund: 0, fee: null, lines: [{ label: 'Fig candle, 8 oz', qty: 2, price: 18 * M }, { label: 'Pine candle', qty: 1, price: 17 * M }] },
      { order: '#1002', date: '2026-10-05', postage: 0, discount: 0, refund: 17 * M, fee: null, lines: [{ label: 'Pine candle', qty: 1, price: 17 * M }] },
    ]);
    expect(JSON.stringify(r)).not.toMatch(/Example|example\.com|Road/);
  });
  it('keeps custom numbers and leaves out only the rows without a digit', () => {
    const numbers = ['SOAP1001', '#1001-CA', '#D12', 'EN 1001', '1001/A'];
    const rows = ['Private text', ...numbers, ''].flatMap(n => sheet.grid.slice(1, 3).map(row => [n, ...row.slice(1)]));
    const r = readSales([head, ...rows, ['VOID9', ...sheet.grid[4]!.slice(1)], ['VOID9', ...sheet.grid[2]!.slice(1)]], guessColumns(head), 'mdy', sheet.mark);
    expect(r.orders.map(o => [o.key, o.lines.length])).toEqual(numbers.map(n => [`o:${n}`, 2]));
    expect(r.canceled).toEqual(['VOID9']); expect(r.problems.map(p => p.row)).toEqual([1, 13, 14]);
    expect(r.problems[0]?.reason).toContain('2, 3'); expect(JSON.stringify(r)).not.toContain('Private text');
  });
  it('takes tax out of a full refund only when both order amounts agree', () => {
    const row = [...sheet.grid[3]!]; row[head.indexOf('Total')] = '18.25'; row[head.indexOf('Refunded Amount')] = '18.25';
    const read = (tax: string) => { row[head.indexOf('Taxes')] = tax; return readSales([head, row], guessColumns(head), 'mdy', sheet.mark); };
    expect(read('1.25').orders).toMatchObject([{ refund: 17 * M }]);
    for (const tax of ['', '1', 'bad']) expect(read(tax).problems[0]?.reason).toContain('before tax');
    row[head.indexOf('Refunded Amount')] = '18'; expect(read('1.25').orders).toEqual([]);
  });
  it('never takes a charge the buyer paid at checkout for a selling fee', () => {
    expect(head).toContain('Checkout fees'); expect(guessColumns(head).fee).toBeUndefined(); expect(guessColumns(['Date', 'Item', 'Price', 'Selling fee']).fee).toBe(3);
  });
});
