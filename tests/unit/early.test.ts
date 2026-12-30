import { describe, expect, it } from 'vitest';
import { toBase } from '../../shared/units.ts';
import { c, maker, type Maker } from './maker.ts';

// A starting stock is dated on the first day of records. An entry from before that day would be costed as if that stock
// did not exist, so the maker is asked first. Each shop here is made by the app itself, with the first day it picks.

const lb = (n: number) => toBase(c(n), 'lb');
const ORDER = { postage: 0, discount: 0, refund: 0, fee: 0 };

/** 5 lb of wax on the shelf at the start for $15.00, and a candle that takes half a pound. */
async function shop(today: string) {
  const x = await maker(today);
  const wax = await x.material('Wax', 'lb');
  await x.post('/openings', { itemId: wax, qty: lb(5), value: c(15) });
  const candle = await x.recipe('Fig candle', 6, 18, [[wax, 3, 'lb']]);
  const buy = { date: '2026-12-25', supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: c(1), size: c(10), unit: 'lb', cost: c(32) }] };
  const batch = { date: '2026-12-26', recipeId: candle.id, planned: 6, made: 6, note: '' };
  const sale = { date: '2026-12-27', orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: candle.product, label: '', qty: 4, price: c(18) }] };
  return { x, wax, candle, buy, batch, sale };
}
const start = async (x: Maker) => (await x.state()).shop.recordsStart;

describe('an entry from before the first day of records', () => {
  it('uses the starting stock once that day has moved, whatever day the shop was made', async () => {
    for (const today of ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-05', '2027-01-12', '2027-06-15']) {
      const { x, buy, batch, sale } = await shop(today);
      await x.post('/purchases?early=1', buy); await x.post('/batches?early=1', batch);
      const { id } = await x.post('/sales?early=1', sale);
      // By hand: 5 lb for $15.00 and 10 lb for $32.00 are 15 lb for $47.00. A candle takes half a pound, so four take 2 lb: 2 x 47 / 15 = $6.27.
      const { cost, missing } = await x.sale(id);
      expect({ today, cost: Math.round(cost / 10_000), missing }).toEqual({ today, cost: 627, missing: false });
      expect((await x.state()).early, today).toBeNull();
    }
  });

  it('is not saved without a word: it asks, and says which day', async () => {
    const { x, wax, buy, batch, sale } = await shop('2027-01-02');
    const count = { date: '2026-12-28', lines: [{ itemId: wax, qty: lb(4) }] };
    const move = { date: '2026-12-28', type: 'waste', itemId: wax, qty: lb(1), note: '' };
    for (const [path, body] of [['/purchases', buy], ['/batches', batch], ['/sales', sale], ['/counts', count], ['/moves', move]] as const) {
      for (const how of ['', '?preview=1']) {
        const { error } = await x.post(path + how, body, 409);
        expect(error, path + how).toEqual({ code: 'early', message: 'Your records start on Jan 1, 2027. Start them earlier?', field: body.date });
      }
    }
    expect((await x.post('/counts/check', count, 409)).error.code).toBe('early');
    expect((await x.state()).counts).toMatchObject({ sales: 0 }); expect(await start(x)).toBe('2027-01-01');
  });

  it('shows what a yes does before it is saved, and a look changes nothing', async () => {
    const { x, sale } = await shop('2027-01-02');
    expect((await x.post('/sales?early=1&preview=1', sale)).sale.cost).toBe(c(6));
    expect(await start(x)).toBe('2027-01-01');
  });

  it('moves the starting stock with the day, and only as far as the entry', async () => {
    const { x, wax, sale } = await shop('2027-01-02');
    await x.post('/sales?early=1', sale);
    expect(await start(x)).toBe('2026-12-27');
    expect((await x.get(`/items/${wax}/trace`)).rows.find((r: { type: string }) => r.type === 'opening')).toMatchObject({ date: '2026-12-27', value: c(15) });
    // An entry after that day is not asked about, with or without the yes.
    await x.post('/sales', { ...sale, date: '2026-12-28' }); await x.post('/sales?early=1', { ...sale, date: '2026-12-29' });
    expect(await start(x)).toBe('2026-12-27');
  });

  it('is asked about when an edit moves it there, and not for a note on one that was there already', async () => {
    const { x, batch } = await shop('2027-01-02');
    const { id } = await x.post('/batches', { ...batch, date: '2027-01-02' });
    expect((await x.patch(`/batches/${id}`, { ...batch, date: '2026-12-26' }, 409)).error.code).toBe('early');
    await x.patch(`/batches/${id}?early=1`, { ...batch, date: '2026-12-26' });
    expect(await start(x)).toBe('2026-12-26');
    // What an earlier version saved: an entry before the first day, with no question.
    x.db.run("UPDATE shops SET records_start = '2027-01-01', version = version + 1"); x.db.run("UPDATE moves SET date = '2027-01-01' WHERE type = 'opening'");
    await x.patch(`/batches/${id}`, { ...batch, note: 'Second pour' });
    expect(await start(x)).toBe('2027-01-01');
  });

  it('never moves the first day into a locked year', async () => {
    const { x, sale } = await shop('2027-03-01');
    await x.patch('/shop', { recordsStart: '2027-02-01' });
    await x.post('/records/2026/lump', { kind: 'closing', value: c(40), extraOk: false }); await x.post('/records/2026/lock');
    const { error } = await x.post('/sales?early=1', sale, 409);
    expect(error.code).toBe('locked'); expect(await start(x)).toBe('2027-02-01');
    await x.post('/sales?early=1', { ...sale, date: '2027-01-20' });
    expect(await start(x)).toBe('2027-01-20');
  });

  it('that an earlier version saved is named for its year and on Bench until the day is moved', async () => {
    const { x, sale } = await shop('2027-01-02');
    await x.post('/sales?early=1', sale);
    x.db.run("UPDATE shops SET records_start = '2027-01-01', version = version + 1"); x.db.run("UPDATE moves SET date = '2027-01-01' WHERE type = 'opening'");
    expect((await x.state()).early).toEqual({ entries: 1, first: '2026-12-27' });
    const said = (await x.get('/records/2026')).checks.find((k: { id: string }) => k.id === 'early');
    expect(said).toMatchObject({ blocking: true, text: 'One entry is from before Jan 1, 2027, the first day of your records.' });
    expect((await x.get('/records/2027')).checks.some((k: { id: string }) => k.id === 'early')).toBe(false);
    await x.patch('/shop', { recordsStart: '2026-12-27' });
    expect((await x.state()).early).toBeNull();
    expect((await x.get('/records/2026')).checks.some((k: { id: string }) => k.id === 'early')).toBe(false);
  });
});

describe('a sales file with rows from before the first day of records', () => {
  const file = (candle: number, dates: string[]) => ({
    fingerprint: 'f', columns: { date: 0, product: 1, price: 2 }, channel: '', feeId: null, match: [{ label: 'Fig candle', itemId: candle }],
    orders: dates.map((date, i) => ({ key: `k${i}`, order: String(1001 + i), date, ...ORDER, lines: [{ label: 'Fig candle', qty: 2, price: c(18) }] })),
  });
  it('asks once, for the earliest of them, and saves nothing until it is answered', async () => {
    const { x, candle } = await shop('2027-01-02');
    const body = file(candle.product, ['2026-12-20', '2026-11-30', '2027-01-01']);
    expect((await x.post('/imports/sales', body, 409)).error).toEqual({ code: 'early', message: 'Your records start on Jan 1, 2027. Start them earlier?', field: '2026-11-30' });
    expect((await x.state()).counts).toMatchObject({ sales: 0 });
    expect(await x.post('/imports/sales?early=1', body)).toMatchObject({ added: 3 });
    expect(await start(x)).toBe('2026-11-30');
  });
  it('does not ask about an order that is here already', async () => {
    const { x, candle } = await shop('2027-01-02');
    await x.post('/imports/sales?early=1', file(candle.product, ['2026-12-20']));
    x.db.run("UPDATE shops SET records_start = '2027-01-01', version = version + 1");
    expect(await x.post('/imports/sales', file(candle.product, ['2026-12-20']))).toMatchObject({ added: 0, repeats: 1 });
  });
});
