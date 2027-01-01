import { expect, test } from 'vitest';
import { c, maker } from './maker.ts';

const date = '2026-03-01';
const setup = async () => {
  const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2025-01-01' });
  const jar = await x.material('Jar', 'each'); const { id, product } = await x.recipe('Candle', 1, 18, [[jar, 1, 'each']]);
  await x.sell('2025-05-01', product, 1, 18); await x.post('/records/2025/lock');
  await x.sell('2026-02-01', product, 2, 18);
  const purchase = (cost: number) => ({ date, supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(10), unit: 'each', cost: c(cost) }] });
  const cost = async (year: number) => (await x.get(`/records/${year}`)).sum.cost;
  const check = async (method: string, path: string, body?: unknown) => {
    const before = await cost(2026);
    if (path === '/imports/sales') {
      const { possible, version } = await x.post(path + '/check', body);
      expect(possible).toHaveLength(1);
      body = { ...body as object, version, different: true };
    }
    const { effect } = await x.do(method, `${path}?preview=1`, body);
    const result = await x.do(method, path, body);
    const after = await cost(2026);
    expect(await cost(2025)).toBe(0);
    expect.soft(effect.years, path).toEqual(before === after ? [] : [{ year: 2026, before, after }]);
    return result;
  };
  return { x, jar, id, product, purchase, cost, check };
};

test('adding, editing and deleting a purchase shows only the open year beside a locked one', async () => {
  const { check, purchase, cost } = await setup();
  const { id } = await check('POST', '/purchases', purchase(25)); expect(await cost(2026)).toBe(c(5));
  await check('PATCH', `/purchases/${id}`, { ...purchase(40), was: purchase(25) }); expect(await cost(2026)).toBe(c(8));
  await check('DELETE', `/entries/purchase/${id}`); expect(await cost(2026)).toBe(0);
});

test('a first price on a count changes only open costs, including in the count total', async () => {
  const { x, jar, cost, check } = await setup();
  const count = { date, lines: [{ itemId: jar, qty: c(7), rate: { cost: c(25), qty: c(10) } }] };
  const { total } = await x.post('/counts/check', count);
  const before = await cost(2026); await check('POST', '/counts', count);
  expect(total).toBe(await cost(2026) - before);
});

test('shelf price, batch, sale and sales import previews agree with Year end', async () => {
  const { check, jar, id, product } = await setup();
  await check('PATCH', `/materials/${jar}`, { date, price: { cost: c(25), qty: c(10), fix: false } });
  await check('POST', '/batches', { date, recipeId: id, planned: 3, made: 3, note: '' });
  const line = { label: 'Candle', qty: 1, price: c(18) };
  await check('POST', '/sales', { date, channel: '', orderNo: '', note: '', discount: 0, feeId: null, fee: null, postageCharged: 0, postagePaid: 0, refund: 0, lines: [{ ...line, itemId: product }] });
  await check('POST', '/imports/sales', { fingerprint: 'file', columns: {}, channel: '', match: [{ label: line.label, itemId: product }], feeId: null, orders: [{ key: 'o:X1', order: 'X1', date, lines: [line], discount: 0, postage: 0, fee: null, refund: 0 }] });
});
