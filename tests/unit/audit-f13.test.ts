import { describe, expect, it } from 'vitest';
import type { RecordsOut } from '../../shared/types.ts';
import { c, maker } from './maker.ts';

const shop = async () => {
  const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2024-01-01' });
  const jar = await x.material('Jar', 'each'); const { id, product } = await x.recipe('Candle', 10, 20, [[jar, 10, 'each']]);
  return { x, jar, id, product };
};
const buy = (itemId: number, date: string, qty: number, cost: number) => ({ date, supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: c(1), size: c(qty), unit: 'each', cost: c(cost) }] });

describe('F13: the stock list at the end of a year', () => {
  it('values stock the same way as the total when the price came the year after', async () => {
    const { x, jar, id } = await shop();
    await x.post('/batches', { date: '2025-06-01', recipeId: id, planned: 10, made: 10, note: '' });
    await x.post('/purchases', buy(jar, '2026-02-01', 20, 80));
    const r = await x.get('/records/2025') as RecordsOut;
    expect(r.sum.end).toBe(40_000_000);
    expect(r.stock).toEqual([{ name: 'Candle', kind: 'product', amount: '10 pieces', value: 40_000_000 }]);
    const csv = await (await x.raw('GET', '/export/year/2025/stock.csv')).text();
    expect(csv).toContain('Candle,product,10 pieces,40'); expect(csv).toContain('Total,,,40');
  });

  it('shows the same stock across a year without entries, and nothing before the first entry', async () => {
    const { x, jar } = await shop();
    await x.post('/purchases', buy(jar, '2024-05-01', 10, 30)); await x.post('/purchases', buy(jar, '2026-05-01', 10, 50));
    expect((await x.get('/records/2023')).stock).toEqual([]);
    expect((await x.get('/records/2025')).stock).toEqual([{ name: 'Jar', kind: 'material', amount: '10 pieces', value: 30_000_000 }]);
    expect((await x.get('/records/2026')).stock).toEqual([{ name: 'Jar', kind: 'material', amount: '20 pieces', value: 80_000_000 }]);
  });
});
