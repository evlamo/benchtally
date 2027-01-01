import { expect, test } from 'vitest';
import * as sales from '../../shared/import/sales.ts';
import { c, maker } from './maker.ts';

const date = '2026-03-10';
const head = ['Date', 'Order ID', 'Item', 'Price'];
const row = [date, 'A1', 'Fig', '10'];
function read(extra: string[], values: string[]) {
  const grid = [[...head, ...extra], [...row, ...values]];
  return sales.readSales(grid, sales.guessColumns(grid[0]!), 'mdy', '.');
}

test('postage is not a selling fee, even when it says fee', () => {
  for (const h of ['Shipping Method Fee', 'Delivery fee', 'Postage_Fee', 'Ship.fee2']) {
    expect(read(['Shipping', h, 'Selling Fee'], ['5', '5', '1']).orders[0]).toMatchObject({ fee: c(1), postage: c(5) });
    expect(sales.guessColumns([h]).fee).toBeUndefined();
  }
});

test('money headings keep their meaning with units or an abbreviated amount', () => {
  const grid = [['Fee Amt', 'Discount_amt (USD)', 'Shipping Amt', 'Refunded Amt', 'Line Amt', 'Fee (USD)'], ['1','2','3','4','5','6']];
  const reading = sales.resolveColumns(grid);
  expect(reading.cols).toEqual({ discount: 1, postage: 2, refund: 3, total: 4 });
  expect(reading.questions).toEqual([{role: 'fee', columns: [0, 5], row: 1}]);
});

test('every status counts, including when another is selected', () => {
  for (const h of ['order_state', 'Order.Status2', 'Transaction status', 'Fulfillment Status']) {
    expect(read(['Payment Status', h], ['paid', 'canceled']).canceled).toEqual(['A1']);
    expect(read([h, 'Payment Status'], ['paid', 'voided']).orders).toEqual([]);
    expect(read([h, 'Payment Status'], ['paid', 'refunded']).problems[0]?.reason).toMatch(/refund/i);
    expect(read([h, 'Payment Status', 'Refund'], ['paid', 'refunded', '10']).orders[0]?.refund).toBe(c(10));
  }
});

test('a heading about a buyer always wins over the value or a remembered pick', () => {
  for (const h of ['Ship To1', 'Ship To2','Bill2_To', 'C.i.t.y9', 'ZIP-5', 'E_mail2', 'First1Name', 'Person ID', 'Phone Fee', 'Addr.1', 'Street No', 'Contact ID', 'Delivery Address Total']) {
    expect(sales.safeColumns([[h], ['123']], { order: 0 }), h).toEqual({});
  }
  expect(sales.safeColumns([['Other'], ['A1'], ['Private text']], { product: 0 })).toEqual({});
  expect(sales.safeColumns([['Other'], ['A1'], ['B2']], { order: 0 })).toEqual({ order: 0 });
});

test('a code cannot make a person column safe', () => {
  for (const h of ['Purchased_by', 'Ordered By2', 'Send to', 'Attention', 'Shopper ID', 'Addressee', 'Payer no', 'Account holder']) {
    expect(sales.safeColumns([[h], ['P12']], { order: 0 }), h).toEqual({});
  }
});

test('a shop prefix or a mark does not hide a status or a second reference', () => {
  expect(read(['Payment Status', 'Online Order Status'], ['paid', 'voided']).canceled).toEqual(['A1']);
  expect(read(['Void_ed at'], ['2026-02-04']).canceled).toEqual(['A1']);
  const grid = [['Till Ref', 'Portal Order Number'], ['M1', 'U1']];
  expect(sales.resolveColumns(grid).numbers).toEqual([0, 1]);
  expect(sales.resolveColumns(grid).questions).toHaveLength(1);
});

test('the column, not an isolated Y, decides whether these are answers', () => {
  const ids = [['Order_ID'], ['Y'], ['Y'], ['BEE']];
  expect(sales.splitRisk(ids, {})).toBe('Order_ID');
  for (const h of ['Order ID', 'Invoice', 'Receipt']) for (const a of ['requested', 'E-mailed', 'sent', 'Yes']) {
    expect(sales.splitRisk([[h], [a], [a], ['paid']], {})).toBeUndefined();
  }
});

test.each([['date','Date','Sale Date'],['order','Web Ref','Order ID'],['product','Listing','Item Name'],['qty','Units','Q.ty2'],['price','Unit Price','Price'],['total','Line_total','Amount'],['postage','Delivery','Ship.Total'],['discount','Discount','Discount'],['fee','Service Fee','Fee'],['refund','Refunded Amount','Refund']])('asks for %s only when some row differs', (role,a,b) => {
  const resolve = (last: string) => sales.resolveColumns([[a!,b!],['1','1'],['2',last]]);
  expect(resolve('3').questions).toEqual([{role, columns:[0,1], row:2}]);
  expect(resolve('2').questions).toEqual([]);
});

const file = (number: string, channel = 'Shop', price = 10, day = date, label = 'Fig') => ({
  fingerprint: 'sample', columns: { order: 1 }, match: [], channel, feeId: null,
  orders: [{ key: `o:${number}`, order: number, date: day, lines: [{ label, qty: 1, price: c(price) }], postage: 0, discount: 0, refund: 0, fee: null, numbers: [number, 'I1'] }],
});
const path = '/imports/sales';
test('a new number or shop spelling, changed amount and old data without alternate numbers', async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2026-01-01' });
  await x.post(path, file('A1'));
  const check = (body: ReturnType<typeof file>) => x.post(path + '/check', body);
  expect((await check(file('I1', 'Shop!', 8))).possible).toMatchObject([{ key: 'o:I1', paid: c(10) }]);
  expect((await check(file('C3','Shop',10,'2026-05-10','Pot'))).possible).toEqual([]);
  x.db.run("UPDATE imports SET detail = '{}'");
  expect((await check(file('Z9','Market'))).possible).toMatchObject([{ key: 'o:Z9' }]);
  expect((await check(file('A1','Market',8))).possible).toHaveLength(1);
});

test('a stale answer cannot admit a second copy inside the write', async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2026-01-01' });
  const second = file('I1','Market');
  const { version } = await x.post(path + '/check', second);
  await x.post(path, file('A1'));
  expect((await x.post(path, { ...second, version, different: true }, 409)).error.code).toBe('recheck');
  expect((await x.get('/sales')).total).toBe(1);
  expect(x.db.all('SELECT id FROM imports')).toHaveLength(1);
});

test('one cost per old sale, adding the cents shown on its lines', async () => {
  const x = await maker('2027-01-01'); await x.patch('/shop', { recordsStart: '2026-01-01' });
  const jar = await x.material('Jar', 'each'); const { product } = await x.recipe('Fig', 1, 10, [[jar, 1, 'each']]);
  for (const [day,size,cost] of [['2026-01-01',1,2],['2026-10-01',2,12]] as const) await x.post('/purchases',{date:day,supplier:'',delivery:0,note:'',lines:[{itemId:jar,packs:c(1),size:c(size),cost:c(cost),unit:'each'}]});
  const sale = (no: string, day: string) => {
    const body = file(no, '', 10, day); body.orders[0]!.numbers = [no];
    return { ...body, match: [{ label: 'Fig', itemId: product }] };
  };
  const d = sale('D1','2026-12-01'); const lines = d.orders[0]!.lines; lines.push({...lines[0]!}); await x.post(path,d);
  const { effect } = await x.post(path + '?preview=1',sale('F1','2026-02-01'));
  expect(effect).toMatchObject({ salesChanged: 1, costBefore: c(9.34), costAfter: c(12), changes: [{ order: 'D1', before: c(9.34), after: c(12), keptBefore: c(10.66), keptAfter: c(8) }], years: [{year:2026,before:c(9.33),after:c(14)}] });
  expect((await x.get('/sales')).total).toBe(1);
});
