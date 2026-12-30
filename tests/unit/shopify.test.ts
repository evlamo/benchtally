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
  it('never takes a charge the buyer paid at checkout for a selling fee', () => {
    expect(head).toContain('Checkout fees'); expect(guessColumns(head).fee).toBeUndefined(); expect(guessColumns(['Date', 'Item', 'Price', 'Selling fee']).fee).toBe(3);
  });
});
