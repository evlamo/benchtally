import { expect, test } from 'vitest';
import { readSales, resolveColumns, safeColumns } from '../../shared/import/sales.ts';

const sample = (h: string, value: string) => [
  ['Date','Order ID','Product','Price',h],
  ['2026-02-01','A','Pot','10','No'],
  ['2026-02-02','B','Cup','12',''],
  ['2026-02-02','B','Lid','8',value],
];
test('a cancellation anywhere in the heading or order counts, including buyer flags', () => {
  for (const h of ['Cancelled Y/N','Cancelled order','Voided sale','Cancellation date','Cancelled by buyer','Customer cancelled','Void this invoice','Order cancellation (yes/no)','Cancel reason','Cancelled separately','Separately voided','Was a void recorded?']) {
    const grid = sample(h, h === 'Cancel reason' ? 'Changed mind' : 'Yes'); const r = resolveColumns(grid);
    expect(r.allowed(4,'canceled'), h).toBe(true); expect(r.statuses, h).toEqual([4]);
    expect(r.unused({})).not.toContain(4);
    const out = readSales(grid, { ...r.cols, canceled: undefined }, 'mdy', '.');
    expect(out.canceled).toEqual(['B']); expect(out.rows.get('c:B')).toEqual([2,3]); expect(out.orders.map(o => o.order)).toEqual(['A']);
  }
});
test('a manual flag accepts clear answers and dates without offering a name', () => {
  for (const value of ['Yes','Y','yes','True','2026-03-05','3/14/2026','2026-03-05 17:08:02 +0000']) {
    const grid = sample('Mark', value); const r = resolveColumns(grid);
    expect(r.allowed(4,'canceled')).toBe(true);
    expect(readSales(grid, {...r.cols, canceled:4}, 'mdy', '.').canceled).toEqual(['B']);
  }
  for (const h of ['Customer name','Canceled by name','Buyer name','Card number','Card holder','Card type','Credit card name','Canceled by']) {
    const grid = [[h],['Private Person']]; expect(safeColumns(grid,{canceled:0,fee:0,order:0}), h).toEqual({});
  }
  for (const h of ['Cancellation fee','Amount voided','Canceled amount','Cancellation policy','Cancellation rate','Canceled %']) expect(resolveColumns([[h],['1']]).statuses).toEqual([]);
});
test('unreadable codes wait for an answer per column and value, not per row', () => {
  for (const h of ['Status','Void','Cancelled Y/N','Mark']) for (const value of ['x','1','C','?']) {
    const grid = sample(h,value); grid[2]![4] = value;
    const cols = {...resolveColumns(grid).cols,canceled:4};
    const read = (answers?: Map<string, boolean>) => readSales(grid, cols, 'mdy', '.', [], false, answers);
    const out = read(); expect(out.orders.map(o => o.order), h).toEqual(['A']); expect(out.unknown).toHaveLength(1);
    const key = out.unknown[0]!.key;
    expect(read(new Map([[key,true]])).canceled).toEqual(['B']);
    expect(read(new Map([[key,false]])).orders).toHaveLength(2);
  }
});
test('a status on an undated continuation cannot leave the numbered sale behind', () => {
  for (const [heading, value] of [['Cancelled Y/N','Y'], ['Void on receipt','Yes'], ['Cancelled by','Private text']] as const) {
    const grid = sample(heading, value); grid[3] = ['', '', '', '', value];
    const r = resolveColumns(grid); const out = readSales(grid,r.cols,'mdy','.');
    expect(out.orders.map(o => o.order), heading).toEqual(['A']);
    expect(JSON.stringify(out)).not.toContain('Private text');
    if (heading === 'Cancelled by') {
      expect(r.hidden.has(4)).toBe(true); expect(out.unknown).toHaveLength(1);
    } else expect(out.canceled).toEqual(['B']);
  }
});

test('a repeated price chosen from an amount counts all units or one order', () => {
  for (const h of ['Amount paid','Total paid']) {
    const grid = [['Date','Order','Product','Qty',h],['2026-03-01','A','Pot','2','18'],['2026-03-01','A','Tin','1','18']];
    const cols = {...resolveColumns(grid).cols,price:4};
    expect(readSales(grid,cols,'mdy','.').scope.get('o:A')).toBe(36e6);
    expect(readSales(grid,cols,'mdy','.',[],true).orders[0]?.lines.reduce((a,l)=>a+l.qty*l.price,0)).toBe(18e6);
  }
});

test('yes or a date in a payment, shipping or order status is asked about, never read as canceled', () => {
  for (const h of ['Paid status','Payment status','Shipping status','Fulfillment status','Order status','Status','Sale state']) for (const value of ['Yes','Y','TRUE','2026-03-07','3/14/2026']) {
    const grid = sample(h, value); const cols = resolveColumns(grid).cols;
    const read = (answers?: Map<string, boolean>) => readSales(grid, cols, 'mdy', '.', [], false, answers);
    const out = read(); expect(out.canceled, `${h} ${value}`).toEqual([]); expect(out.orders.map(o => o.order)).toEqual(['A']); expect(out.unknown, `${h} ${value}`).toHaveLength(1);
    const key = out.unknown[0]!.key;
    expect(read(new Map([[key,false]])).orders).toHaveLength(2);
    expect(read(new Map([[key,true]])).canceled).toEqual(['B']);
  }
});
test('different dates in one status column are one question', () => {
  const grid = [['Date','Order ID','Product','Price','Shipping status'], ...[1,2,3].map(n => [`2026-02-0${n}`, `A${n}`, 'Pot', '10', `2026-03-0${n}`])];
  const cols = resolveColumns(grid).cols; const out = readSales(grid, cols, 'mdy', '.');
  expect(out.unknown).toHaveLength(1); expect(out.unknown[0]!.date).toBe(true);
  expect(readSales(grid, cols, 'mdy', '.', [], false, new Map([[out.unknown[0]!.key,false]])).orders).toHaveLength(3);
});
test('yes under a refund status is a refund without an amount, not a cancellation', () => {
  const grid = sample('Refund status','Yes'); const out = readSales(grid, resolveColumns(grid).cols, 'mdy', '.');
  expect(out.canceled).toEqual([]); expect(out.unknown).toEqual([]); expect(out.orders.map(o => o.order)).toEqual(['A']);
  expect(out.problems[0]?.reason).toMatch(/refund/i);
});
