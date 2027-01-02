import { describe, expect, it } from 'vitest';
import { c, maker } from './maker.ts';

const none = { opening: null, purchases: null, personal: null, closing: null, extraOk: false };
const shop = () => maker('2027-01-02');

describe('F6: saving the totals of a year together', () => {
  it('keeps totals saved elsewhere that this edit left alone', async () => {
    const x = await shop();
    await x.post('/records/2026/lumps', { opening: c(500), purchases: c(2000), was: none });
    const out = await x.post('/records/2026/lumps', { ...none, closing: c(300), was: none });
    expect(out.kept.sort()).toEqual(['opening', 'purchases']);
    expect((await x.get('/records/2026')).sum).toMatchObject({ start: 500_000_000, purchases: 2_000_000_000, end: 300_000_000, cost: 2_200_000_000 });
  });

  it('refuses the whole edit when the same total was changed elsewhere', async () => {
    const x = await shop();
    await x.post('/records/2026/lumps', { opening: c(500), was: none });
    const { error } = await x.post('/records/2026/lumps', { opening: c(600), closing: c(300), was: none }, 409);
    expect(error).toMatchObject({ code: 'changed', field: 'opening' });
    expect((await x.get('/records/2026')).sum.lumps).toEqual({ opening: 500_000_000 });
  });

  it('clears a total on purpose and keeps the confirmation with its purchase total', async () => {
    const x = await shop();
    await x.post('/records/2026/lumps', { opening: c(100), purchases: c(50), extraOk: true, was: none });
    const was = { ...none, opening: c(100), purchases: c(50), extraOk: true };
    await x.post('/records/2026/lumps', { opening: null, purchases: c(70), was });
    const r = await x.get('/records/2026');
    expect(r.sum.lumps).toEqual({ purchases: 70_000_000 }); expect(r.extraOk).toBe(true);
  });
});
