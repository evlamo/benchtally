import { expect, test } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { guessColumns, readSales } from '../../shared/import/sales.ts';
import { amountText } from '../../shared/units.ts';
import { payFor } from '../../shared/recipe.ts';
import { money } from '../../shared/money.ts';
import { c, maker } from './maker.ts';

const header = 'Date,Order,Item,Qty,Price,Shipping,Discount,Fees,Refund,Status';
const first = '2026-05-01,91,Jar,1,18';
function read(...rows: string[]) {
  const s = splitText(rows.join('\n')); if (!s.ok) throw Error(s.reason);
  return readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark);
}

test.each(['1,-18,,,,,Canceled', '-1,18,,,,,Canceled', '1,18,-6', '1,18,,,($2)', '1,18,,bad', '1,18,,,,25', '1,18,,23', '2,??', '0,18', '-1,18,-6,-3,-2,-4'])('no part of the order is saved: %s', (bad) => {
  const r = read(header, first, `2026-05-01,91,Jar,${bad}`, first.replace('91', '92'));
  if (bad.endsWith('25') || bad.endsWith('23')) {
    const single = read(header, `2026-05-01,91,Jar,${bad}`);
    expect(single.orders).toEqual([]); expect(single.problems[0]?.reason).toMatch(/more than/);
  } else {
    expect(r.orders.map(o => o.order)).toEqual(['92']); expect(r.problems[0]?.reason).toContain('91');
    if (bad.includes('Canceled')) expect(r.problems[0]?.reason).toMatch(/cancel.*back/i);
  }
});

test('a summary supplies missing amounts, confirms others and cannot contradict them', () => {
  const row = first + ',6,3,2,4';
  const summary = '2026-05-01,91,,0,,6,3,2,4';
  for (const rows of [[row, summary], [summary, first], [summary, summary, row]]) {
    expect(read(header, ...rows).orders).toMatchObject([{ postage: c(6), discount: c(3), fee: c(2), refund: c(4) }]);
  }
  expect(read(header, row, summary.replace(',,6,', ',,7,')).orders).toEqual([]);
});

test('a line item heading alone never turns a buyer into an order', () => {
  const r = read('Date,Name,Lineitem name,Price', '2026-05-01,Buyer Label,Jar,18', '2026-05-02,Buyer Label,Jar,12');
  expect(r.orders.map(x => x.order)).toEqual(['', '']); expect(JSON.stringify(r)).not.toContain('Buyer Label');
});

test('a canceled credit is not proof that the rest was canceled', () => {
  const r = read(header, first, '2026-05-01,91,,,,,,,4,Canceled');
  expect(r.problems[0]?.reason).toMatch(/cancel.*back/i); expect(r.canceled).toEqual([]); expect(r.orders).toEqual([]);
});

test('bulk prices survive import and appear unchanged in sales and year figures', async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2026-01-01' });
  const { orders } = read(header, '2026-05-01,41,Jar,100,0.1250', '2026-05-03,42,Jar,500,0.0045');
  const body = { fingerprint: 'f', columns: {}, channel: '', match: [], feeId: null, orders };
  await x.post('/imports/sales', body);
  expect((await x.get('/sales')).sales.map((o: { total: number }) => o.total)).toEqual([c(2.25), c(12.5)]);
  expect((await x.get('/records/2026')).salesTotal).toBe(c(14.75));
  expect((await x.post('/imports/sales', body)).repeats).toBe(2);
});

test('saving never cuts a discount or refund to fit', async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2026-01-01' });
  for (const k of ['discount', 'refund']) await x.post('/imports/sales', { fingerprint: 'f', columns: {}, channel: '', match: [], feeId: null, orders: [{ ...read(header, first).orders[0], [k]: c(25) }] }, 400);
  expect((await x.get('/sales')).sales).toEqual([]);
});

test('use whole batch minutes, including quick batches', () => {
  const rate = payFor(c(1), c(5), { pct: 0, perOrder: 0, perItem: 0 }, 0, c(7), 120, 0);
  expect(money(rate.perHour!)).toBe('$4,114.29');
});
test('a small weight does not vanish', () => { expect(amountText(c(0.01), 'kg', 4)).toBe('10 mg'); });
