import { expect, test } from 'vitest';
import { resolveColumns, readSales } from '../../shared/import/sales.ts';

test('a docket joins rows after confirmation, quantities and charges are counted once', () => {
  for (const q of ['Pcs','No. of items']) for (const p of ['Shipping & handling','Postage & packing']) {
    const grid = [['Date','Docket no','Item',q,'Price',p,'Discount given'],['2026-01-02','D1','Jar','2','8','5','1'],['2026-01-02','D1','Pot','1','10','5','1']];
    const r = resolveColumns(grid); expect(r.joins).toEqual([1]);
    expect(readSales(grid,{...r.cols,order:1},'mdy','.').orders).toMatchObject([{lines:[{qty:2},{qty:1}],postage:5e6,discount:1e6}]);
  }
});

const dates = ['Date of sale','Date of order','Date/Time','Date & time','Market date','Show date','Event date','Fair date','Date (DD/MM/YYYY)','Date (MM/DD/YYYY)','Date completed','Completed date'];
const fees = ['Card processing fee','Credit card fee','Debit card fee','CC fee','eBay fees','Booth fee','Amazon fee','Depop fee','Folksy fee','Faire fee','Consignment fee','Bank fee','Fees paid','SumUp fee','Zettle fee','Afterpay fee','Stall fee','Contactless fee','Fees charged','Offsite ads fee','Ad fee','Ads fee','Regulatory fee','Debit card processing fees','Credit card transaction fee'];
test('a voucher, promotion, return or combined tax amount needs confirmation', () => {
  for (const [heading,role] of [['Voucher','discount'],['Promo','discount'],['Returns','refund'],['Fees & taxes','fee']] as const) {
    const r = resolveColumns([[heading],['4.50']]);
    expect(r.cols).toEqual({}); expect(r.questions).toEqual([{role,columns:[0],row:1}]);
    expect(resolveColumns([[heading],['CODE']]).questions).toEqual([]);
  }
});
test('sale dates include markets, date formats and dates with a time', () => {
  for (const h of dates) expect(resolveColumns([[h],['2026-03-01']]).cols,h).toEqual({date:0});
});
test('card, market and platform costs are fees, not personal details', () => {
  for (const h of fees) {
    const grid = [['Date','Item','Price',h],['2026-01-02','Fig','100','3.20'],['2026-01-03','Pot','50','1.60']];
    const r = resolveColumns(grid); expect(r.allowed(3,'fee'),h).toBe(true);
    expect(readSales(grid,r.cols,'mdy','.').orders.map(x=>x.fee),h).toEqual([3200000,1600000]);
  }
});
