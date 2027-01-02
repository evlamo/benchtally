import { describe, expect, it } from 'vitest';
import type { RecordsOut } from '../../shared/types.ts';
import { c, maker } from './maker.ts';

describe('F15: counted stock without a price', () => {
  it('keeps the year from being ready until the price is given', async () => {
    const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2026-01-01' });
    const jar = await x.material('Jar', 'each'); const wax = await x.material('Wax', 'each');
    await x.post('/openings', { itemId: jar, qty: c(10), value: c(20) });
    await x.post('/records/2026/lump', { kind: 'purchases', value: c(1000) });
    await x.post('/counts', { date: '2026-12-20', lines: [{ itemId: wax, qty: c(80) }, { itemId: jar, qty: c(10) }] });
    const r = await x.get('/records/2026') as RecordsOut;
    expect(r.sum).toMatchObject({ end: 20_000_000, cost: 1_000_000_000 });
    expect(r.checks.filter((k) => k.blocking)).toMatchObject([{ id: 'price', detail: 'Wax' }]);
    expect(r.status).toBe('missing');
    await x.patch(`/materials/${wax}`, { date: '2026-12-21', price: { cost: c(5), qty: c(1), fix: false } });
    const done = await x.get('/records/2026') as RecordsOut;
    expect(done.sum).toMatchObject({ end: 420_000_000, cost: 1_000_000_000 }); expect(done.status).toBe('ready');
  });

  it('is still named in a later year while that stock is on the shelf', async () => {
    const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2025-01-01' });
    const jar = await x.material('Jar', 'each'); const wax = await x.material('Wax', 'each');
    await x.post('/openings', { itemId: jar, qty: c(10), value: c(20) });
    await x.post('/counts', { date: '2025-12-20', lines: [{ itemId: wax, qty: c(8) }] });
    await x.post('/counts', { date: '2026-12-20', lines: [{ itemId: wax, qty: c(8) }, { itemId: jar, qty: c(10) }] });
    for (const y of [2025, 2026]) expect((await x.get(`/records/${y}`)).checks.find((k: { id: string }) => k.id === 'price')?.detail).toBe('Wax');
  });
});
