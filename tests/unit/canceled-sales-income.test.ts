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

test('a status that only starts with a cancel word stays unknown and is not dropped as canceled', () => {
  for (const value of ['Cancel request denied', 'Canceled - no', 'Cancelled - reinstated']) {
    const { out, total } = paid(fifty('Status', 'Paid', value));
    expect(out.canceled, value).toEqual([]);
    expect(out.unknown.length, value).toBeGreaterThan(0);
    expect(out.orders.map(o => o.order), value).toEqual(['A', 'B']);
    expect(total, value).toBe(50e6);
  }
});

test('a cancel word followed by a date still leaves a $50 file totaling $50', () => {
  for (const value of ['Canceled Mar 7, 2026', 'Cancelled on 2026-03-07']) {
    const { out, total } = paid(fifty('Status', 'Paid', value));
    expect(out.canceled, value).toEqual(['C']);
    expect(out.unknown, value).toEqual([]);
    expect(total, value).toBe(50e6);
  }
});

test.each([
  ['Cancel denied Mar 7, 2026', 'unknown'],
  ['Cancellation reversed 2026-03-07', 'unknown'],
  ['Cancel request pending on Mar 7, 2026', 'unknown'],
  ['Canceled', 'canceled'],
  ['Cancelled on 2026-03-07', 'canceled'],
  ['Canceled: Mar 7, 2026', 'canceled'],
  ['CANCELED Mar 7 2026', 'canceled'],
] as const)('status %s is %s and the kept sales still total 50 dollars', (value, want) => {
  const { out, total } = paid(fifty('Status', 'Paid', value));
  if (want === 'canceled') {
    expect(out.canceled, value).toEqual(['C']);
    expect(out.unknown, value).toEqual([]);
  } else {
    expect(out.canceled, value).toEqual([]);
    expect(out.unknown.length, value).toBeGreaterThan(0);
  }
  expect(out.orders.map(o => o.order), value).toEqual(['A', 'B']);
  expect(total, value).toBe(50e6);
});

test('a charge, cost, price or fee heading is a cancel flag only for yes or no values', () => {
  const { reading, out, total } = paid(fifty('Cancelled (no charge)', 'No', 'Yes'));
  expect(reading.statuses).toEqual([4]);
  expect(out.canceled).toEqual(['C']);
  expect(total).toBe(50e6);
  for (const heading of ['Cancellation charge', 'Cancel cost', 'Cancel price', 'Cancellation fee']) {
    for (const cell of ['-', 'N/A', '5 USD', 'CHF 5', '¥500']) {
      const grid = [
        ['Date', 'Order ID', 'Product', 'Price', heading],
        ['2026-03-01', 'A', 'Pot', '30', cell],
        ['2026-03-02', 'B', 'Cup', '20', cell],
      ];
      const read = paid(grid);
      expect(read.reading.statuses, `${heading} ${cell}`).toEqual([]);
      expect(read.out.unknown, `${heading} ${cell}`).toEqual([]);
      expect(read.out.orders.map(o => o.order), `${heading} ${cell}`).toEqual(['A', 'B']);
      expect(read.total, `${heading} ${cell}`).toBe(50e6);
    }
  }
});
