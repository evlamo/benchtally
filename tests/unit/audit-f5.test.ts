import { describe, expect, it } from 'vitest';
import { c, maker } from './maker.ts';

const DAY = '2026-06-15';
const file = (label: string, { order = '', date = DAY, qty = 1, price = 18 } = {}) => ({
  fingerprint: 'f', columns: {}, channel: '', feeId: null, match: [],
  orders: [{ key: order ? `o:${order}` : `r:${label}${date}`, order, date, lines: [{ label, qty, price: c(price) }], postage: 0, discount: 0, refund: 0, fee: null }],
});
const shop = async () => {
  const x = await maker(DAY); const jar = await x.material('Jar', 'each', { cost: c(2), qty: c(1) }, '2026-01-01');
  const { product } = await x.recipe('Fig candle', 1, 18, [[jar, 1, 'each']]);
  return { x, product };
};

describe('F5: a sale typed by hand', () => {
  it('is offered as a repeat of the same sale in a file', async () => {
    const { x, product } = await shop(); await x.sell(DAY, product, 1, 18);
    const r = await x.post('/imports/sales/check', file('Fig candle'));
    expect(r.known).toEqual([]);
    expect(r.possible).toMatchObject([{ date: DAY, paid: 18_000_000, items: [{ label: 'Fig candle', qty: 1, price: 18_000_000 }], sameNumber: false }]);
    expect((await x.post('/imports/sales', file('Fig candle'), 409)).error.code).toBe('recheck');
    expect((await x.get('/sales')).total).toBe(1);
  });

  it('is offered when the order number agrees and the date is a day off', async () => {
    const { x, product } = await shop(); await x.sell('2026-06-14', product, 1, 18, { orderNo: '1001' });
    expect((await x.post('/imports/sales/check', file('Fig candle', { order: '1001' }))).possible).toMatchObject([{ sameNumber: true, paid: 18_000_000 }]);
  });

  it('is offered when the file uses a listing name matched to the same product before', async () => {
    const { x, product } = await shop();
    await x.post('/listings', { label: 'Black fig soy 8oz', itemId: product }); await x.sell(DAY, product, 2, 18);
    expect((await x.post('/imports/sales/check', file('Black fig soy 8oz', { qty: 2 }))).possible).toMatchObject([{ paid: 36_000_000 }]);
    expect((await x.post('/imports/sales/check', file('Black fig soy 8oz', { qty: 2, price: 19 }))).possible).toEqual([]);
  });

  it('is offered when the page would match a new listing name to that product', async () => {
    const { x, product } = await shop(); await x.sell(DAY, product, 1, 18);
    expect((await x.post('/imports/sales/check', file('Fig candle 8oz gift'))).possible).toMatchObject([{ paid: 18_000_000 }]);
    expect((await x.post('/imports/sales/check', file('Oak soap'))).possible).toEqual([]);
  });

  it('is found by product when the saved sale carries another listing name', async () => {
    const { x, product } = await shop();
    await x.post('/imports/sales', { ...file('Black fig soy 8oz', { order: 'A1' }), match: [{ label: 'Black fig soy 8oz', itemId: product }] });
    expect((await x.post('/imports/sales/check', file('Fig candle', { order: 'B7' }))).possible).toMatchObject([{ order: 'A1', paid: 18_000_000 }]);
  });
});
