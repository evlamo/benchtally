import { describe, expect, it } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { guessColumns, readSales, type OrderAmount } from '../../shared/import/sales.ts';
import { c } from './maker.ts';

// A row that is left out adds nothing to its order. What only that row says is shown, never dropped without a word.

const HEAD = 'Order Date,Order Number,Item,Quantity,Price,Shipping,Discount,Transaction Fee,Refund';
const read = (rows: string[], addUp: OrderAmount[] = []) => {
  const s = splitText([HEAD, ...rows].join('\n')); if (!s.ok) throw new Error(s.reason);
  return readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark, addUp);
};
const SALE = '2026-06-01,7001,Fig candle,2,18.00,6.50,3.00,2.75,';
const BACK = '2026-06-09,7001,Fig candle,-1,18.00,6.50,3.00,2.75,';
const order = { order: '7001', date: '2026-06-01', postage: c(6.5), discount: c(3), fee: c(2.75), refund: 0, lines: [{ label: 'Fig candle', qty: 2, price: c(18) }] };
const why = '"-1" is not a whole number of items';

describe('a sales row that is left out', () => {
  it('adds no postage, discount or fee: the file from the check gives $64.00 and $4.35', () => {
    const r = read([SALE, BACK, '2026-06-02,7002,Fig candle,1,18.00,6.50,0.00,1.60,']);
    expect(r.orders[0]).toMatchObject(order);
    const paid = r.orders.map((o) => o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.postage - o.discount - o.refund);
    expect(paid).toEqual([c(39.5), c(24.5)]); expect(r.orders.reduce((a, o) => a + o.fee!, 0)).toBe(c(4.35));
    expect(r.problems).toEqual([{ row: 2, reason: why }]);
    expect(r.repeated).toEqual({}); expect(r.added).toEqual({});
  });
  it('changes nothing with a quantity of 0, no price or no product name either', () => {
    for (const bad of [BACK.replace('-1', '0'), BACK.replace('-1,18.00', '1,'), BACK.replace('Fig candle', '').replace('-1', '1')]) {
      const r = read([SALE, bad]); expect(r.orders, bad).toMatchObject([order]); expect(r.problems, bad).toHaveLength(1); expect([r.repeated, r.added], bad).toEqual([{}, {}]);
    }
  });
  it('changes nothing when it stands before the sale, not even the date', () => {
    const r = read([BACK, SALE]); expect(r.orders).toMatchObject([order]); expect(r.problems).toEqual([{ row: 1, reason: why }]);
  });
  it('changes nothing when there are two of them', () => {
    const r = read([SALE, BACK, BACK]); expect(r.orders).toMatchObject([order]); expect(r.problems).toHaveLength(2); expect([r.repeated, r.added]).toEqual([{}, {}]);
  });
  it('is not counted in the choice for amounts repeated on several lines', () => {
    const rows = [SALE, '2026-06-01,7001,Balm,1,8.00,6.50,3.00,2.75,', BACK];
    const once = read(rows); expect(once.orders).toMatchObject([{ postage: c(6.5), discount: c(3), fee: c(2.75), lines: [{ qty: 2 }, { qty: 1 }] }]);
    expect(once.added).toEqual({}); expect(once.repeated.postage).toEqual({ orders: 1, example: { order: '7001', amounts: [c(6.5), c(6.5)] } });
    expect(read(rows, ['postage', 'discount', 'fee']).orders).toMatchObject([{ postage: c(13), discount: c(6), fee: c(5.5) }]);
  });
  it('shows an amount that no good row of its order has', () => {
    const r = read([SALE, '2026-06-09,7001,Fig candle,-1,18.00,0,3.00,0.30,18.00']);
    expect(r.orders).toMatchObject([order]);
    expect(r.problems).toEqual([{ row: 2, reason: `${why}. Not counted: selling fee 0.30, refund 18.00. If this belongs to the order, type it on the sale`, amounts: true }]);
    // Postage given back is not the postage the buyer paid.
    expect(read([SALE, '2026-06-09,7001,Fig candle,-1,18.00,-6.50,3.00,2.75,']).problems[0]!.reason).toContain('Not counted: postage charged -6.50.');
    // The same on a row whose price is below zero.
    expect(read([SALE, '2026-06-09,7001,Fig candle,1,-18.00,6.50,3.00,0.30,']).problems[0]!.reason).toMatch(/below zero.*Not counted: selling fee 0\.30\./);
  });
  it('shows what it carries when its order has no good row, and adds no order', () => {
    const r = read([BACK]); expect(r.orders).toEqual([]);
    expect(r.problems).toEqual([{ row: 1, reason: `${why}. Not counted: postage charged 6.50, discount 3.00, selling fee 2.75. If this belongs to the order, type it on the sale`, amounts: true }]);
  });
  it('still gives the order its date when no good row has one', () => {
    const r = read(['2026-06-01,7001,Sample,0,0.00,6.50,0,2.75,', ',7001,Fig candle,2,18.00,,,,']);
    expect(r.orders).toMatchObject([{ date: '2026-06-01', postage: 0, fee: null, lines: [{ qty: 2 }] }]);
    expect(r.problems[0]!.reason).toContain('Not counted: postage charged 6.50, selling fee 2.75.');
  });
  it('leaves a canceled order canceled', () => {
    const s = splitText('Date,Order,Item,Qty,Price,Shipping,Status\n2026-06-01,1,Fig candle,0,18.00,6.50,Canceled'); if (!s.ok) throw new Error(s.reason);
    const r = readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark); expect(r.canceled).toEqual(['1']); expect(r.problems.map((p) => p.reason)).toEqual(['"0" is not a whole number of items']);
  });
});
