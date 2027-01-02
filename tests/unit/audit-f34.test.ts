import { describe, expect, it, vi } from 'vitest';
import { c, maker, type Maker } from './maker.ts';

const sale = (itemId: number | null, date: string, qty = 1, more = {}) => ({ date, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId, label: itemId ? '' : 'Odd one', qty, price: c(18) }], ...more });

/** 60 sales of one candle each. Jars cost $2, and $4 from March. */
const shop = async () => {
  const x = await maker('2026-06-15');
  const jar = await x.material('Jar', 'each'); const { id, product } = await x.recipe('Candle', 1, 18, [[jar, 1, 'each']]);
  await x.post('/purchases', { date: '2026-01-02', supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(24), unit: 'each', cost: c(48) }] });
  await x.post('/purchases', { date: '2026-03-01', supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(100), unit: 'each', cost: c(400) }] });
  for (let i = 0; i < 60; i++) await x.post('/sales', sale(product, `2026-0${1 + (i % 5)}-10`, 1, { orderNo: `N${i}` }));
  return { x, jar, id, product };
};

/** The most rows any single read brought back while `run` ran. */
const widest = async (x: Maker, run: () => Promise<unknown>) => {
  let most = 0; const all = x.db.all.bind(x.db);
  const spy = vi.spyOn(x.db, 'all').mockImplementation((sql, ...args) => { const rows = all(sql, ...args); most = Math.max(most, rows.length); return rows; });
  try { await run(); } finally { spy.mockRestore(); }
  return most;
};

describe('F34: everyday reads do not go through every sale one by one', () => {
  it('the live preview of a sale or a batch reads only that entry and agrees with what is saved', async () => {
    const { x, jar, id, product } = await shop(); await x.state();
    let shown: any;
    expect(await widest(x, async () => { shown = await x.post('/sales?early=1&preview=1&only=1', sale(product, '2026-06-01', 2)); })).toBeLessThan(20);
    expect(shown.sale.cost).toBe(8_000_000); expect(shown.sale.kept).toBe(28_000_000); expect(shown.effect).toBeUndefined();
    expect((await x.post('/sales?early=1&preview=1', sale(product, '2026-06-01', 2))).sale).toEqual(shown.sale);
    // From before the records start, the starting day moves for the preview.
    const early = sale(product, '2025-12-01');
    expect((await x.post('/sales?early=1&preview=1&only=1', early)).sale).toEqual((await x.post('/sales?early=1&preview=1', early)).sale);
    const b = { date: '2026-06-01', recipeId: id, planned: 5, made: 5, note: '' };
    expect((await x.post('/batches?early=1&preview=1&only=1', b)).left).toEqual({ [jar]: 59_000_000 });
    const saved = await x.post('/sales', sale(product, '2026-06-01', 2));
    expect((await x.sale(saved.id)).cost).toBe(8_000_000);
  });

  it('a full preview still names each past sale whose cost changes', async () => {
    const { x, jar } = await shop(); await x.state();
    const buy = { date: '2026-05-01', supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(76), unit: 'each', cost: c(912) }] };
    let out: any;
    expect(await widest(x, async () => { out = await x.post('/purchases?preview=1', buy); })).toBeLessThan(20);
    // 76 jars at $4 and 76 at $12 make $8 each, for the 12 sales in May.
    expect(out.effect.salesChanged).toBe(12); expect(out.effect.costBefore).toBe(48_000_000); expect(out.effect.costAfter).toBe(96_000_000);
    expect(out.effect.changes[0]).toMatchObject({ date: '2026-05-10', order: 'N4', before: 4_000_000, after: 8_000_000, keptBefore: 14_000_000, keptAfter: 10_000_000, missing: false });
  });

  it('a preview of an edit compares the edited sale with its new lines', async () => {
    const { x, product } = await shop();
    const { id } = await x.post('/sales', sale(product, '2026-06-01'));
    const { effect } = await x.patch(`/sales/${id}?preview=1`, sale(product, '2026-06-01', 3));
    expect(effect.changes).toEqual([{ id, date: '2026-06-01', order: '', before: 4_000_000, after: 12_000_000, keptBefore: 14_000_000, keptAfter: 42_000_000, missing: false }]);
  });

  it('month totals, a page of sales and a page of history stay small reads', async () => {
    const { x, product } = await shop();
    await x.post('/sales', sale(null, '2026-06-02', 2, { refund: c(6) })); await x.post('/sales', sale(product, '2026-06-03'));
    let s: any;
    expect(await widest(x, async () => { s = await x.state(); })).toBeLessThan(20);
    expect(s.months[0]).toEqual({ month: '2026-06', orders: 2, items: 3, sales: 48_000_000, kept: 44_000_000, missing: 2 });
    expect(s).toMatchObject({ unmatched: 1, missingCost: 1, sold: { [product]: 61 } });
    expect((await x.state()).months).toEqual(s.months);

    let page: any;
    expect(await widest(x, async () => { page = await x.get('/sales?limit=10&offset=5'); })).toBeLessThanOrEqual(11);
    expect(page).toMatchObject({ total: 62, more: true }); expect(page.sales).toHaveLength(10); expect(page.sales[0].orderNo).toBe('N44');
    expect(await x.get('/sales?limit=10&offset=60')).toMatchObject({ total: 62, more: false });
    expect((await x.get('/sales?show=unmatched')).total).toBe(1); expect((await x.get('/sales?show=missing')).total).toBe(1);
    expect((await x.get('/sales?q=n44')).sales.map((o: any) => o.orderNo)).toEqual(['N44']);
    expect((await x.get('/sales?q=CANDLE&limit=5')).total).toBe(61);

    let h: any;
    expect(await widest(x, async () => { h = await x.get('/history?limit=10'); })).toBeLessThanOrEqual(11);
    expect(h.more).toBe(true); expect(h.rows[0]).toMatchObject({ kind: 'sale', date: '2026-06-03', title: 'Candle', detail: '1 sold', amount: 18_000_000 });
    const rest = await x.get('/history?limit=10&offset=60');
    expect(rest.more).toBe(false); expect(rest.rows.at(-1)).toMatchObject({ kind: 'purchase', date: '2026-01-02', title: 'Jar', amount: 48_000_000 });
    expect((await x.get('/history?type=purchase')).rows).toHaveLength(2); expect((await x.get('/history?type=nothing')).rows).toEqual([]);
  });
});
