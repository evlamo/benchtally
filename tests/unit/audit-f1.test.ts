import { describe, expect, it } from 'vitest';
import { c, maker, type Maker } from './maker.ts';

const lump = (x: Maker, year: number, kind: string, value: number) => x.post(`/records/${year}/lump`, { kind, value: c(value) });
const sum = async (x: Maker, year: number) => { const { start, end, cost } = (await x.get(`/records/${year}`)).sum; return { start, end, cost }; };

/** 2025 was done with typed totals and ended with $800 of stock. */
const carried = async (from = '2025-01-01') => {
  const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: from });
  await lump(x, 2025, 'opening', 0); await lump(x, 2025, 'purchases', 1000); await lump(x, 2025, 'closing', 800);
  const wax = await x.material('Wax', 'each', { cost: c(10), qty: c(1) }, from);
  return { x, wax };
};

describe('F1: stock carried over from a typed end value', () => {
  it('is not counted a second time by the first shelf count', async () => {
    const { x, wax } = await carried(); await lump(x, 2026, 'purchases', 1000);
    await x.post('/counts', { date: '2026-12-20', lines: [{ itemId: wax, qty: c(100) }] });
    expect(await sum(x, 2026)).toEqual({ start: 800_000_000, end: 1_000_000_000, cost: 800_000_000 });
  });

  it('is not counted a second time when the year is tracked from January 1', async () => {
    const { x, wax } = await carried(); const { product } = await x.recipe('Candle', 1, 30, [[wax, 1, 'each']]);
    await x.post('/counts', { date: '2026-01-01', lines: [{ itemId: wax, qty: c(80) }] });
    await x.sell('2026-03-01', product, 8, 30);
    expect(await sum(x, 2026)).toEqual({ start: 800_000_000, end: 720_000_000, cost: 80_000_000 });
  });

  it('holds when the records began before the typed year', async () => {
    const { x, wax } = await carried('2024-01-01'); await lump(x, 2026, 'purchases', 1000);
    await x.post('/counts', { date: '2026-12-20', lines: [{ itemId: wax, qty: c(100) }] });
    expect(await sum(x, 2026)).toEqual({ start: 800_000_000, end: 1_000_000_000, cost: 800_000_000 });
    expect((await sum(x, 2024)).start).toBe(0);
  });

  it('holds when the starting stock would land in a year with a typed start and the count comes later', async () => {
    const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2025-01-01' });
    await lump(x, 2025, 'opening', 500);
    const wax = await x.material('Wax', 'each', { cost: c(10), qty: c(1) }, '2025-01-01');
    await x.post('/counts', { date: '2026-02-01', lines: [{ itemId: wax, qty: c(50) }] });
    expect(await sum(x, 2025)).toEqual({ start: 500_000_000, end: 0, cost: 500_000_000 });
  });
});
