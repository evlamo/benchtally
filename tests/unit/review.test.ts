import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { tab } from './tab.ts';
import { Db } from '../../backend/db.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../../shared/import/read.ts';
import { M } from '../../shared/money.ts';
import { toBase } from '../../shared/units.ts';
import type { SaleOut, State } from '../../shared/types.ts';

// Faults found by the last review of the app.

const c = (n: number) => Math.round(n * M);
// A fixed clock: the examples reach some weeks back, and in January that is before the first day of a new shop.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') });
afterAll(() => { vi.useRealTimers(); });
const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const TODAY = ago(0);

function maker() {
  const app = tab(createApp(new Db()));
  const call = async (method: string, path: string, body?: unknown, status = 200) => {
    const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': TODAY }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    expect(res.status, `${method} ${path} ${text.slice(0, 200)}`).toBe(status);
    return JSON.parse(text);
  };
  return { call, state: () => call('GET', '/state') as Promise<State> };
}

describe('the sale form', () => {
  it('shows the cost and what is kept that the saved sale then has, to the cent', async () => {
    const { call, state } = maker();
    await call('POST', '/shop');
    const wax = (await call('POST', '/materials', { name: 'Wax', unit: 'lb', price: { cost: c(3), qty: toBase(c(1), 'lb') }, date: ago(20) })).id;
    // Two prices, so what is on the shelf costs something else than the newest pound.
    for (const [day, cost] of [[19, 31], [15, 47.77]] as const) await call('POST', '/purchases', { date: ago(day), supplier: '', delivery: c(3.33), note: '', lines: [{ itemId: wax, packs: c(1), size: c(7), unit: 'lb', cost: c(cost) }] });
    const recipe = (await call('POST', '/recipes', { name: 'Candle', makes: 6, waste: 20_000, minutes: null, price: c(18), postage: 0, feeId: null, note: '', lines: [{ itemId: wax, amount: c(3), unit: 'lb' }] })).id;
    await call('POST', '/batches', { date: ago(10), recipeId: recipe, planned: 6, made: 5, note: '' });
    const product = (await state()).recipes[0]!.productId;
    for (let qty = 1; qty <= 25; qty += 3) {
      const sale = { date: TODAY, orderNo: '', channel: '', note: '', postageCharged: c(5), postagePaid: c(4.85), discount: 0, refund: 0, feeId: null, fee: c(1.71), lines: [{ itemId: product, label: '', qty, price: c(18) }] };
      const before = await call('GET', '/sales') as { total: number };
      const { sale: shown } = await call('POST', '/sales?preview=1', sale) as { sale: SaleOut };
      expect((await call('GET', '/sales') as { total: number }).total).toBe(before.total);
      const { id } = await call('POST', '/sales', sale);
      const saved = await call('GET', `/sales/${id}`) as SaleOut;
      expect([shown.cost, shown.kept, shown.missing, shown.lines[0]!.made]).toEqual([saved.cost, saved.kept, saved.missing, saved.lines[0]!.made]);
      expect(saved.cost % 10_000).toBe(0);
    }
  });
});

describe('the unit of a material', () => {
  const start = async () => {
    const x = maker();
    await x.call('POST', '/shop');
    const oil = (await x.call('POST', '/materials', { name: 'Fragrance oil', unit: 'each', price: { cost: c(24), qty: c(16) }, date: ago(5) })).id;
    const recipe = (await x.call('POST', '/recipes', { name: 'Candle', makes: 6, waste: 0, minutes: null, price: c(18), postage: 0, feeId: null, note: '', lines: [{ itemId: oil, amount: c(3), unit: 'oz' }] })).id;
    return { ...x, oil, recipe };
  };
  it('can change its kind while nothing was bought, counted or used', async () => {
    const { call, state, oil } = await start();
    await call('PATCH', `/materials/${oil}`, { unit: 'oz' });
    // The old price was for pieces, so it is not carried over as if it were for ounces.
    expect((await state()).items.find((i) => i.id === oil)).toMatchObject({ unit: 'oz', dim: 'weight', price: null });
    await call('PATCH', `/materials/${oil}`, { price: { cost: c(24), qty: toBase(c(16), 'oz'), fix: false } });
    expect((await state()).items.find((i) => i.id === oil)!.price).toMatchObject({ cost: c(24) });
  });
  it('keeps its kind once it is on record', async () => {
    const { call, oil, recipe } = await start();
    await call('POST', '/batches', { date: ago(2), recipeId: recipe, planned: 6, made: 6, note: '' });
    await call('POST', '/purchases', { date: ago(1), supplier: '', delivery: 0, note: '', lines: [{ itemId: oil, packs: c(1), size: c(16), unit: 'each', cost: c(24) }] });
    const { error } = await call('PATCH', `/materials/${oil}`, { unit: 'oz' }, 409);
    expect(error.code).toBe('unit_in_use');
  });
});

describe('one product to a row, with a cost beside each amount', () => {
  const read = (heads: string) => {
    const s = splitText(`${heads}\nHoops,2,$1.10,14,$2.25,1,$1.50,$4.85,$24\nStuds,4,$0.80,6,$0.60,1,$0.50,$1.90,$18`);
    if (!s.ok) throw new Error(s.reason);
    return readSheet(s.grid, NO_FIXES);
  };
  it.each([
    'Product,Beads,Bead cost,Wire (in),Wire cost,Clasp,Clasp cost,Total,Price',
    'Product,Bead qty,Bead cost,Wire qty,Wire cost,Clasp qty,Clasp cost,Total,Price',
  ])('takes every cost from the sheet: %s', (heads) => {
    const d = read(heads);
    expect(d.recipes.map((r) => [r.name, r.batch, r.price])).toEqual([['Hoops', c(4.85), c(24)], ['Studs', c(1.9), c(18)]]);
    expect(d.questions.map((q) => q.kind)).toEqual(['makes', 'makes']);
  });
});
