import { describe, expect, it } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { guessColumns, readSales, type OrderAmount } from '../../shared/import/sales.ts';
import { c } from './maker.ts';

const HEAD = 'Order Date,Order Number,Item,Quantity,Price,Shipping,Discount,Transaction Fee,Refund';
const read = (rows: string[], addUp: OrderAmount[] = []) => {
  const s = splitText([HEAD, ...rows].join('\n')); if (!s.ok) throw new Error(s.reason);
  return readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark, addUp);
};
const SALE = '2026-06-01,7001,Fig candle,2,18.00,6.50,3.00,2.75,';
const BACK = '2026-06-09,7001,Fig candle,-1,18.00,6.50,3.00,2.75,';
const why = 'quantity -1 must be a whole number, 1 or more';

describe('a sales row that leaves its whole order out', () => {
  it('leaves an unrelated order and all its amounts intact', () => {
    const r = read([SALE, BACK, '2026-06-02,7002,Fig candle,1,18.00,6.50,0.00,1.60,']);
    expect(r.orders).toMatchObject([{ order: '7002', date: '2026-06-02', postage: c(6.5), discount: 0, fee: c(1.6), refund: 0, lines: [{ label: 'Fig candle', qty: 1, price: c(18) }] }]);
    expect(r.problems[0]!.reason).toContain('Order 7001. Rows: 2, 3'); expect(r.problems[0]!.reason).toContain(why);
    expect(r.repeated).toEqual({}); expect(r.added).toEqual({});
  });
  it('also rejects a quantity of 0, no price or no product name', () => {
    for (const bad of [BACK.replace('-1', '0'), BACK.replace('-1,18.00', '1,'), BACK.replace('Fig candle', '').replace('-1', '1')]) {
      const r = read([SALE, bad]); expect(r.orders, bad).toEqual([]); expect(r.problems, bad).toHaveLength(1); expect([r.repeated, r.added], bad).toEqual([{}, {}]);
    }
  });
  it('works before the sale too', () => {
    const r = read([BACK, SALE]); expect(r.orders).toEqual([]); expect(r.problems[0]?.reason).toContain(`Row 2: ${why}`);
  });
  it('names both rows when there are two of them', () => {
    const r = read([SALE, BACK, BACK]); expect(r.orders).toEqual([]); expect(r.problems).toHaveLength(1); expect([r.repeated, r.added]).toEqual([{}, {}]);
    for (const row of [3, 4]) expect(r.problems[0]?.reason).toContain(`Row ${row}: ${why}`);
  });
  it('is not counted in the choice for amounts repeated on several lines', () => {
    const rows = [SALE, '2026-06-01,7001,Balm,1,8.00,6.50,3.00,2.75,'];
    expect(read([...rows, BACK])).toMatchObject({ orders: [], repeated: {}, added: {} });
    const once = read(rows); expect(once.orders).toMatchObject([{ postage: c(6.5), discount: c(3), fee: c(2.75), lines: [{ qty: 2 }, { qty: 1 }] }]);
    expect(once.added).toEqual({}); expect(once.repeated.postage).toEqual({ orders: 1, example: { order: '7001', amounts: [c(6.5), c(6.5)] } });
    expect(read(rows, ['postage', 'discount', 'fee']).orders).toMatchObject([{ postage: c(13), discount: c(6), fee: c(5.5) }]);
  });
  it('names the order instead of attaching a fee or refund to a partial sale', () => {
    const r = read([SALE, '2026-06-09,7001,Fig candle,-1,18.00,0,3.00,0.30,18.00']);
    expect(r.orders).toEqual([]); expect(r.problems[0]?.reason).toContain('Order 7001. Rows: 2, 3');
    expect(read([SALE, '2026-06-09,7001,Fig candle,-1,18.00,-6.50,3.00,2.75,']).problems[0]!.reason).toContain('postage charged -6.50 is below zero');
    expect(read([SALE, '2026-06-09,7001,Fig candle,1,-18.00,6.50,3.00,0.30,']).problems[0]!.reason).toContain('price -18.00 is below zero');
  });
  it('names an order with no good row', () => {
    const r = read([BACK]); expect(r.orders).toEqual([]);
    expect(r.problems).toEqual([{ row: 1, reason: `Order 7001. Rows: 2. Row 2: ${why}, up to 100,000` }]);
  });
  it('does not take a date from a zero quantity item', () => {
    const r = read(['2026-06-01,7001,Sample,0,0.00,6.50,0,2.75,', ',7001,Fig candle,2,18.00,,,,']);
    expect(r.orders).toEqual([]); expect(r.problems[0]?.reason).toContain('quantity 0');
  });
  it('leaves a canceled order canceled', () => {
    const s = splitText('Date,Order,Item,Qty,Price,Shipping,Status\n2026-06-01,1,Fig candle,0,18.00,6.50,Canceled'); if (!s.ok) throw new Error(s.reason);
    const r = readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark); expect(r.canceled).toEqual(['1']); expect(r.rows.get('c:1')).toEqual([1]); expect(r.orders).toEqual([]);
  });
});
