import { expect, test } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { guessColumns, isPrivate, withNumbers, readSales, splitRisk } from '../../shared/import/sales.ts';
import { c, maker } from './maker.ts';

function file(heading: string, ...ids: string[]) {
  const s = splitText([`Date,${heading},Item,Qty,Price,Shipping`, `2026-10-01,${ids[0]},Fig,1,10,5`, `2026-10-01,${ids[1]},Pot,2,10,5`, `2026-10-03,${ids[2]},Fig,1,10,5`].join('\n'));
  if (!s.ok) throw Error(s.reason);
  return { ...s, cols: guessColumns(s.grid[0]!) };
}

test.each(['order_number', 'Order_ID', 'Order-ID', 'orderNumber', 'Order Nr.', 'Order No', 'Order reference', 'Order code', 'Order ref #', 'Etsy order number', 'Invoice', 'Invoice number', 'invoice_no', 'Receipt', 'Receipt code', 'Ticket', 'PO number', 'Sale reference', 'transaction_id', 'Ref', 'Ref no.', 'No.', '#', 'Number'])('asks about %s, and picking it joins the order', (heading) => {
  const { grid, cols, mark } = file(heading, 'A1', 'A1', 'B2');
  if (cols.order === undefined) expect(splitRisk(grid, cols)).toBe(heading);
  const r = readSales(grid, { ...cols, order: 1 }, 'mdy', mark);
  expect(r.orders.map((o) => [o.order, o.lines.length, o.postage])).toEqual([['A1', 2, c(5)], ['B2', 1, c(5)]]);
  expect(splitRisk(grid, { ...cols, order: 1 })).toBeUndefined();
});

test.each([['order_number', 'A1', 'A2', 'A3'], ['Invoice', 'paid', 'paid', 'paid'], ['Order status', '1', '1', '1'], ['Order type', 'web 1', 'web 1', 'web 1'], ['Order currency', 'USD', 'USD', 'USD'], ['Sales channel', 'Shop 1', 'Shop 1', 'Shop 1'],
  ['Sales', '10', '10', '10'], ['SKU', 'F1', 'F1', 'F1'], ['Item ID', '7', '7', '7'], ['Listing ID', '7', '7', '7'], ['Code', 'F1', 'F1', 'F1'], ['Color', 'Red 1', 'Red 1', 'Red 1'], ['Order total', '35', '35', '15'], ['Payout ID', '9', '9', '9']])('no question about %s with %s, %s, %s', (heading, ...ids) => {
  const { grid, cols } = file(heading, ...ids); expect(splitRisk(grid, cols)).toBeUndefined();
});

test.each(['order_number', 'Order_ID', 'Invoice', 'Receipt'])('asks about %s with codes that have no digit', (heading) => {
  const { grid, cols } = file(heading, 'FOX', 'FOX', 'BEE'); expect(splitRisk(grid, cols)).toBe(heading);
});

test('shipping amounts and a status stay on offer, whatever marks are between the words', () => {
  for (const h of ['Ship_Total', 'Ship Total', 'shipTotal', 'Shipping-Method-Cost', 'Shipping method cost', 'shipping_total', 'order_state', 'Order State', 'payment_state']) expect(isPrivate(h), h).toBe(false);
  for (const h of ['State', 'ship_state', 'Shipping State', 'billing_state', 'ship_to', 'Ship To', 'shipToName', 'Shipping Method', 'shipping_address', 'customer_id', 'client_id']) expect(isPrivate(h), h).toBe(true);
});

test('a canceled order under order_state is left out', () => {
  const s = splitText('Date,Order ID,Item,Price,order_state\n2026-03-20,A1,Fig,10,paid\n2026-03-20,A2,Fig,15,canceled'); if (!s.ok) throw Error(s.reason);
  const r = readSales(s.grid, guessColumns(s.grid[0]!), 'mdy', s.mark); expect(r.orders.map((o) => o.order)).toEqual(['A1']); expect(r.canceled).toEqual(['A2']);
});

test('the same file read with another order column gives the keys of the earlier import', async () => {
  const { grid, cols, mark } = file('order_number', 'A1', 'A1', 'B2');
  const split = readSales(grid, cols, 'mdy', mark); const joined = readSales(grid, { ...cols, order: 1 }, 'mdy', mark);
  const body = (r: typeof joined) => ({ fingerprint: 'f', channel: '', columns: {}, feeId: null, match: [], orders: withNumbers(grid, r) });
  for (const [a, b] of [[split, joined], [joined, split]] as const) {
    const x = await maker('2026-12-01'); await x.patch('/shop', { recordsStart: '2026-01-01' });
    await x.post('/imports/sales', body(a));
    const { possible } = await x.post('/imports/sales/check', body(b));
    expect(possible.map((w: { key: string }) => w.key)).toEqual(b.orders.map(o => o.key));
    if (a === joined) expect(possible.map((w: { paid: number }) => w.paid)).toEqual([c(35), c(35), c(15)]);
  }
  expect(joined.rows.get('o:A1')).toEqual([1, 2]);
});

test('a column used for how many is not a forgotten order number', () => {
  const s = splitText('Date,Number,Item,Price\n2026-10-01,2,Fig,10\n2026-10-02,2,Pot,10'); if (!s.ok) throw Error(s.reason);
  expect(splitRisk(s.grid, { date: 0, qty: 1, product: 2, price: 3 })).toBeUndefined();
});

test('buyer columns are skipped with any mark between the words', () => {
  for (const h of ['client_name', 'first_name', 'Last-Name', 'ship_to', 'billing_zip', 'userName', 'gift_message', 'card_number']) expect(isPrivate(h), h).toBe(true);
  for (const h of ['order_number', 'item_name', 'unit_price', 'Shipping', 'shipping_price', 'lineitem_name']) expect(isPrivate(h), h).toBe(false);
});

test('a first entry after typed year totals names only a cost that really changes', async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2025-01-01' });
  const jar = await x.material('Jar', 'each');
  await x.post('/records/2025/lump', { kind: 'purchases', value: c(100) }); await x.post('/records/2025/lump', { kind: 'closing', value: c(40) });
  const cost = async () => (await x.get('/records/2026')).sum.cost; expect(await cost()).toBe(c(40));
  const buy = { date: '2026-02-01', supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(10), unit: 'each', cost: c(25) }] };
  expect((await x.post('/purchases?preview=1', buy)).effect.years).toEqual([]);
  const count = { date: '2026-03-01', lines: [{ itemId: jar, qty: c(7), rate: { cost: c(25), qty: c(10) } }] };
  const { total } = await x.post('/counts/check', count); const { effect } = await x.post('/counts?preview=1', count);
  await x.post('/counts', count); const after = await cost();
  expect(effect.years).toEqual(after === c(40) ? [] : [{ year: 2026, before: c(40), after }]); expect(total).toBe(after - c(40));
  // Delete the only entry again: the typed stock is still used up that year.
  const sale = { date: '2026-04-01', channel: '', orderNo: '', note: '', discount: 0, feeId: null, fee: null, postageCharged: 0, postagePaid: 0, refund: 0, lines: [{ label: 'Jar', itemId: null, qty: 1, price: c(18) }] };
  expect((await x.post('/sales?preview=1', sale)).effect.years).toEqual([]);
});
