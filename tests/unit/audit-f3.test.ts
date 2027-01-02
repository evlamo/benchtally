import { describe, expect, it } from 'vitest';
import type { RecordsOut } from '../../shared/types.ts';
import { c, maker } from './maker.ts';

const shop = async () => { const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2025-01-01' }); return x; };
const blocking = (r: RecordsOut) => r.checks.filter((k) => k.blocking).map((k) => k.id);

describe('F3: typed starting stock without an end value', () => {
  it('asks what was left when the stock was carried over from last year', async () => {
    const x = await shop(); await x.post('/records/2025/lump', { kind: 'closing', value: c(800) });
    const r = await x.get('/records/2026') as RecordsOut;
    expect(r.sum).toMatchObject({ start: 800_000_000, end: 0, cost: 800_000_000 });
    expect(blocking(r)).toEqual(['end']); expect(r.status).toBe('missing');
  });

  it('asks what was left when only a start value was typed', async () => {
    const x = await shop(); await x.post('/records/2026/lump', { kind: 'opening', value: c(1000) });
    const r = await x.get('/records/2026') as RecordsOut;
    expect(r.sum.cost).toBe(1_000_000_000);
    expect(blocking(r)).toEqual(['end']); expect(r.status).toBe('missing');
    await x.post('/records/2026/lump', { kind: 'closing', value: c(600) });
    const done = await x.get('/records/2026') as RecordsOut;
    expect(done.sum.cost).toBe(400_000_000); expect(done.status).toBe('ready');
  });

  it('asks nothing more of a year that started with nothing', async () => {
    const x = await shop(); await x.post('/records/2025/lump', { kind: 'closing', value: 0 }); await x.post('/records/2026/lump', { kind: 'opening', value: 0 });
    expect((await x.get('/records/2026')).status).toBe('ready');
  });
});
