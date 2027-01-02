import { expect, test } from 'vitest';
import { readSales, resolveColumns } from '../../shared/import/sales.ts';

const paid = (grid: string[][]) => {
  const reading = resolveColumns(grid);
  const out = readSales(grid, { ...reading.cols }, 'mdy', '.');
  const total = out.orders.reduce((sum, order) => sum + order.lines.reduce((n, line) => n + line.qty * line.price, 0) + order.postage - order.discount - order.refund, 0);
  return { reading, out, total };
};

const fifty = (heading: string, kept: string, canceled: string) => [
  ['Date', 'Order ID', 'Product', 'Price', heading],
  ['2026-03-01', 'A', 'Pot', '30', kept],
  ['2026-03-02', 'B', 'Cup', '20', kept],
  ['2026-03-03', 'C', 'Lid', '20', canceled],
];

test('a dated canceled status leaves a $50 file totaling $50', () => {
  for (const heading of ['Status', 'Order Status', 'Fulfillment Status']) {
    for (const value of ['Canceled Mar 7, 2026', 'Cancelled March 7, 2026', 'Canceled 3/7/2026', 'Cancelled on 2026-03-07', 'Voided Mar 7, 2026']) {
      const { out, total } = paid(fifty(heading, heading === 'Fulfillment Status' ? 'Fulfilled' : 'Paid', value));
      expect(out.canceled, `${heading} = ${value}`).toEqual(['C']);
      expect(out.orders.map(o => o.order), `${heading} = ${value}`).toEqual(['A', 'B']);
      expect(out.unknown, `${heading} = ${value}`).toEqual([]);
      expect(total, `${heading} = ${value}`).toBe(50e6);
    }
  }
});

test('a cancel heading that mentions charge, cost or price still leaves a $50 file totaling $50', () => {
  for (const heading of ['Cancelled (no charge)', 'Cancelled (no cost)', 'Void (no price)', 'Charge cancelled']) {
    const { reading, out, total } = paid(fifty(heading, 'No', 'Yes'));
    expect(reading.statuses, heading).toEqual([4]);
    expect(out.canceled, heading).toEqual(['C']);
    expect(out.orders.map(o => o.order), heading).toEqual(['A', 'B']);
    expect(total, heading).toBe(50e6);
  }
});

test('a cancel amount heading is still not a cancellation flag', () => {
  for (const heading of ['Cancellation fee', 'Canceled amount', 'Cancel cost', 'Cancel price', 'Cancellation charge']) {
    expect(resolveColumns([['Date', 'Order ID', 'Product', 'Price', heading], ['2026-03-01', 'A', 'Pot', '30', '5']]).statuses, heading).toEqual([]);
  }
});
