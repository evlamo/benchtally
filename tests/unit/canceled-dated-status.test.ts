import { expect, test } from 'vitest';
import { readSales, resolveColumns } from '../../shared/import/sales.ts';

// A status such as "Canceled Mar 7, 2026" must never be counted as a sale.
// It is either read as canceled, or held back as an unknown status until the person answers.
const dated = ['Canceled Mar 7, 2026', 'Cancelled March 7, 2026', 'Canceled 3/7/2026', 'Cancelled on 2026-03-07', 'canceled mar 7, 2026', 'Voided Mar 7, 2026'];

for (const heading of ['Status', 'Fulfillment Status', 'Order Status']) {
  for (const value of dated) {
    test(`a dated canceled status is never counted as a sale: ${heading} = ${value}`, () => {
      const grid = [
        ['Date', 'Order ID', 'Product', 'Price', heading],
        ['2026-02-01', 'A', 'Pot', '10', 'No'],
        ['2026-02-02', 'B', 'Cup', '12', ''],
        ['2026-02-02', 'B', 'Lid', '8', value],
      ];
      const r = resolveColumns(grid);
      const out = readSales(grid, { ...r.cols }, 'mdy', '.');
      expect(out.orders.map(o => o.order), 'order B must not be counted').toEqual(['A']);
      expect(out.canceled.includes('B') || out.unknown.length > 0, 'order B is canceled or held for an answer').toBe(true);
    });
  }
}
