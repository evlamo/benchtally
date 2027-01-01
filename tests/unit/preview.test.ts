import { expect, test } from 'vitest';
import { resolveColumns, guessColumns, safeColumns, readSales, type SaleRole } from '../../shared/import/sales.ts';

// 1.0's finite spellings, plus representatives for its open date, description, fee and cancel patterns.
const pairs = (a: string[], b: string[]) => a.flatMap(x => b.map(y => x + y));
const live: Record<SaleRole, string[]> = {
  date: ['Sale date', 'Order date', 'Date', 'Created at', 'Date sold', 'Date paid', 'Date ordered', 'Sold on', 'Paid at', 'Day', 'Datum', 'Purchase date', 'Invoice date'],
  order: ['Order', 'Order name', 'Ordername', ...pairs(['Order','Receipt','Sale','Transaction'], pairs(['',' '], ['ID','No','No.','Number','#']))],
  product: ['Line item name','Lineitem name', ...pairs(['Item','Product','Listing'],['',' name','name',' title','title']), 'Title','Description','Item Description','What sold'],
  qty: ['Line item quantity','Lineitem quantity','Qty','Quantity','Qty sold','Quantity sold','Units','Number sold','Items','Count','How many','Pieces'],
  price: ['Line item price','Lineitem price','Item price','Unit price','Sale price','Price','Price each','Price per item','Each'],
  total: [...pairs(['Line','Line ','Item ','Lineitem ','Line item ','Item item '], ['total','subtotal','amount']), 'Amount','Sale amount','Sales amount','Total','Subtotal','Sub-total','Gross','Gross sale','Gross sales','Net','Net sale','Net sales','Revenue','Sale','Sales'],
  postage: pairs(pairs(['','Order '],['Shipping','Postage','Delivery']), ['', ...pairs(['',' '], ['charged','paid','price','amount','total'])]),
  discount: ['Discount amount','Discount','Discounts','Order discount','Order discounts'],
  fee: ['Fee','Fees','Selling fee','Transaction fees','Card fee','Processing fee','Marketplace fee','Seller fees'],
  refund: pairs(['Refund','Refunds','Refunded'],['',' amount']),
  canceled: ['Cancel','Canceled','Cancelled','Cancellation','Cancelled at','Status','Order status','Financial status'],
};
test('all sales roles keep their 1.0 headings, including number marks', () => {
  for (const [role, list] of Object.entries(live)) for (const h of list) expect(guessColumns([h]), h).toEqual({[role]:0});
  // Bare Name is safe only in the published layout. Shipping fees are not selling fees.
  expect(guessColumns(['Name'])).toEqual({});
  expect(guessColumns(['Name','Created at','Financial Status','Lineitem name','Lineitem quantity','Lineitem price']).order).toBe(0);
  expect(guessColumns(['Shipping fee']).fee).toBeUndefined();
  // Live also matched arbitrary longer strings. These can describe another event,
  // an address, a charge to the buyer, or a policy, rather than a sale or its status.
  const vague = ['Dispatch date','Date shipped','Package description','Rush fee','Cancellation policy'];
  const review = resolveColumns([vague, ['2026-03-04','2026-03-05','A1','5','no']]);
  expect(review.cols).toEqual({});
  expect(review.unused(review.cols).map(i => vague[i])).toEqual(['Rush fee','Dispatch date','Date shipped','Package description','Cancellation policy']);
});

test('short forms join sales, not money, and never compete with line totals', () => {
  for (const h of pairs(['Sale','Transaction','Txn','Trans','Receipt','Order'],[' #',' №',' No.',' ＃',' ID'])) {
    const r = resolveColumns([[h,'Line total'],['1','10'],['1','15']]);
    expect(r.cols,h).toEqual({order:0,total:1}); expect(r.questions).toEqual([]);
  }
});
test('charges have one meaning and buyer details remain hidden', () => {
  for (const h of ['P&P','P & P','Shipping paid by buyer']) for (const d of ['Coupon','Money off']) {
    const r = resolveColumns([[h,d,'Amount refunded','Shipping paid by buyer name'],['2','1','3','123']]);
    expect(r.cols).toEqual({postage:0,discount:1,refund:2}); expect([...r.hidden]).toEqual([3]);
  }
});
test('percentages cannot get into money fields, even by a remembered pick', () => {
  for (const [h, value] of [['Discount %','10'],['Discount','2%'],['Fee％','1'],['Amount','7%'],['Discount percent','10']]) {
    const grid = [[h!],['10'],[value!]]; const r = resolveColumns(grid);
    expect(r.cols,h).toEqual({}); expect(safeColumns(grid,{discount:0,fee:0,price:0,total:0,refund:0,postage:0})).toEqual({});
  }
});
test('a purchase reference is not a purchaser, and a guest code stays hidden', () => {
  const r = resolveColumns([['Purchase reference','Purchaser ID','Guest','Gift for','Collected by','Instagram','Shipping label'], Array(7).fill('123')]);
  expect(r.numbers).toEqual([0]); expect([...r.hidden]).toEqual([1,2,3,4,5,6]);
});
test('an order total never fills the line or price picker', () => {
  for (const h of ['Order total','Order amount','Order subtotal','Order total (USD)']) expect(guessColumns([h])).toEqual({});
});
test('repeated totals keep every item and every cent, not canceled or unequal orders', () => {
  for (const h of ['Total','Amount','Gross sales','Subtotal','Sale amount']) {
    const grid = [['Date','Order ID','Item','Qty',h,'Status'], ...[['A','Fig','3','10.01'],['A','Pot','1','10.01'],['B','Tin','1','1'],['B','Jar','1','2'],['C','Pot','1','10','Canceled'],['C','Tin','1','10']].map(r=>['2026-01-02',...r])];
    const read = readSales(grid,guessColumns(grid[0]!),'mdy','.',[],true);
    expect(read.orders).toHaveLength(2); expect(read.orders[0]!.lines.map(l=>l.label)).toContain('Pot');
    expect(read.orders.flatMap(o=>o.lines).reduce((s,l)=>s+l.qty*l.price,0)).toBe(13010000);
    expect(read.orders[0]!.lines.reduce((s,l)=>s+l.qty,0)).toBe(4);
  }
});
