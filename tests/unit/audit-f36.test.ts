import { describe, expect, it } from 'vitest';
import { recordsOut } from '../../backend/ledger.ts';
import { replay, type Entry, type ItemInfo } from '../../shared/engine.ts';
import { M } from '../../shared/money.ts';
import { NO_FEES, payFor } from '../../shared/recipe.ts';
import { yearSum } from '../../shared/yearend.ts';
import { c, maker, type Maker } from './maker.ts';

const buy = (x: Maker, itemId: number, date: string, qty: number, cost: number, q = '') =>
  x.post(`/purchases${q}`, { date, supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: c(1), size: c(qty), unit: 'each', cost: c(cost) }] });

describe('F36: money figures pinned one by one', () => {
  it('a refund comes off the sales and the earnings of its month', async () => {
    const x = await maker('2026-06-15'); const jar = await x.material('Jar', 'each', { cost: c(2), qty: c(1) }, '2026-01-01');
    const { product } = await x.recipe('Candle', 1, 50, [[jar, 1, 'each']]);
    await x.sell('2026-03-01', product, 1, 50, { refund: c(50) });
    expect((await x.state()).months[0]).toMatchObject({ sales: 0, kept: -2_000_000 });
  });

  it('a count that finds more adds value at the average', () => {
    const out = replay([{ id: 1, kind: 'material' }], [
      { key: 'o', date: '2026-01-01', seq: 1, type: 'opening', item: 1, qty: 10 * M, value: 100 * M },
      { key: 'c', date: '2026-02-01', seq: 2, type: 'count', item: 1, qty: 15 * M },
    ], { recordsStart: '2026-01-01', declaredYears: new Set() });
    expect(yearSum(2026, out.years, [])).toMatchObject({ start: 100_000_000, end: 150_000_000, cost: -50_000_000 });
  });

  it('with making off, products never made cost what their recipe costs', async () => {
    const x = await maker('2026-06-15'); await x.patch('/shop', { autoMake: false });
    const jar = await x.material('Jar', 'each', { cost: c(8), qty: c(1) }, '2026-01-01');
    const { product } = await x.recipe('Candle', 1, 20, [[jar, 1, 'each']]);
    expect(await x.sale(await x.sell('2026-03-01', product, 2, 20))).toMatchObject({ cost: 16_000_000, missing: false });
  });

  it('the stock file of a year leaves out what was bought the year after', async () => {
    const x = await maker('2026-06-15'); await x.patch('/shop', { recordsStart: '2025-01-01' });
    const jar = await x.material('Jar', 'each');
    await buy(x, jar, '2025-05-01', 10, 100); await buy(x, jar, '2026-05-01', 50, 500);
    const csv = await (await x.raw('GET', '/export/year/2025/stock.csv')).text();
    expect(csv).toContain('Jar,material,10 pieces,100'); expect(csv).toContain('Total,,,100');
  });

  it('postage comes off the pay per hour', () => {
    expect(payFor(c(5), c(25), NO_FEES, c(10), c(60), 1, c(20)).perHour).toBe(10_000_000);
  });
});

const dice = (seed: number) => (lo: number, hi: number) => { seed = (seed * 48271) % 2147483647; return lo + (seed % (hi - lo + 1)); };

// A second, plainer shelf book. Prices are whole cents for one piece, so every figure is exact in floating point cents.
interface Shelf { q: number; v: number; last: number }

describe('F36: a plain book for the harder paths', () => {
  it('agrees through shortfalls, late purchases, making on sale and counts both ways', () => {
    const r = dice(36);
    for (let run = 0; run < 200; run++) {
      const infos: ItemInfo[] = [{ id: 1, kind: 'material' }, { id: 9, kind: 'product' }];
      const book = new Map<number, Shelf>([[1, { q: 0, v: 0, last: 0 }], [9, { q: 0, v: 0, last: 0 }]]);
      const per = r(1, 3); const first = r(100, 900);
      const entries: Entry[] = [{ key: 'n', date: '2025-01-01', seq: 0, type: 'price', item: 1, rate: { cost: first * 10_000, qty: M } }];
      book.get(1)!.last = first;
      const take = (id: number, n: number) => { const s = book.get(id)!; const have = Math.max(0, Math.min(n, s.q)); const cost = (have ? (s.v * have) / s.q : 0) + (n - have) * s.last; s.q -= n; s.v -= cost; return cost; };
      const put = (id: number, n: number, v: number) => {
        const s = book.get(id)!; s.last = v / n; let late = 0;
        if (s.q < 0) { const now = ((s.q + n) * v) / n; late = s.v + v - now; s.v = now; } else s.v += v;
        s.q += n; return late;
      };
      const make = (n: number) => put(9, n, take(1, n * per));
      const want: Record<number, { start: number; end: number; cost: number }> = {};
      let seq = 0;
      for (const year of [2025, 2026]) {
        const above = () => [...book.values()].reduce((a, s) => a + Math.max(0, s.v), 0);
        const start = above(); let cost = 0;
        for (let i = 0; i < 24; i++) {
          const at = { key: `e${++seq}`, date: `${year}-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-${String(5 + (i % 2) * 10).padStart(2, '0')}`, seq };
          const k = r(0, 5); const n = r(1, 12);
          if (k === 0) { const each = r(100, 900); entries.push({ ...at, type: 'purchase', item: 1, qty: n * M, value: n * each * 10_000 }); cost += put(1, n, n * each); }
          else if (k === 1) { entries.push({ ...at, type: 'batch', item: 9, qty: n * M, uses: [{ item: 1, qty: n * per * M }] }); cost += make(n); }
          else if (k === 2 || k === 3) {
            entries.push({ ...at, type: 'sale', item: 9, qty: n * M, mode: 'auto', recipe: { makes: M, uses: [{ item: 1, qty: per * M }] } });
            const short = n - Math.max(0, book.get(9)!.q); if (short > 0) cost += make(short);
            cost += take(9, n);
          } else if (k === 4) { entries.push({ ...at, type: 'waste', item: 1, qty: n * M }); cost += take(1, n); }
          else {
            const id = r(0, 1) ? 1 : 9; const s = book.get(id)!;
            if (id === 9 && s.last === 0) continue;
            entries.push({ ...at, type: 'count', item: id, qty: n * M });
            const was = s.v; s.v = s.q > 0 ? (s.v * n) / s.q : n * s.last; s.q = n; cost += was - s.v;
          }
        }
        want[year] = { start, end: above(), cost };
      }
      const out = replay(infos, entries, { recordsStart: '2025-01-01', declaredYears: new Set([2025, 2026]) });
      for (const [id, s] of book) { expect(out.items.get(id)!.q).toBe(s.q * M); expect(Math.abs(out.items.get(id)!.v / 10_000 - s.v)).toBeLessThan(0.05); }
      for (const year of [2025, 2026]) {
        const y = yearSum(year, out.years, []);
        for (const f of ['start', 'end', 'cost'] as const) expect(Math.abs(y[f] / 10_000 - want[year]![f]), `run ${run} ${year} ${f}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it('agrees on starting stock from a first count, typed totals, same-day counts and locks', async () => {
    const r = dice(360);
    for (let run = 0; run < 10; run++) {
      const x = await maker('2027-01-02'); await x.patch('/shop', { recordsStart: '2024-01-01' });
      const each = r(1, 9); const jar = await x.material('Jar', 'each', { cost: c(each), qty: c(1) }, '2024-01-01');
      const { product } = await x.recipe('Candle', 1, 30, [[jar, 1, 'each']]);
      const typed = run % 2 === 1; const lump = r(50, 400);
      if (typed) await x.post('/records/2023/lump', { kind: 'closing', value: c(lump) });
      // 2024: some used, some bought, then a first count.
      const used = r(1, 20); const bought = r(0, 15); const found = r(bought, bought + 30);
      await x.sell('2024-03-01', product, used, 30);
      if (bought) await buy(x, jar, '2024-05-01', bought, bought * each);
      await x.post('/counts', { date: '2024-12-20', lines: [{ itemId: jar, qty: c(found) }] });
      const opened = found + used - bought;
      const y24 = typed ? { start: lump, end: found * each, cost: lump + (bought - found) * each } : { start: opened * each, end: found * each, cost: used * each };
      // 2025: on one day, a count with entries on both sides of it.
      let q = found; let cost = 0; const day = '2025-06-01';
      const a = r(1, 10); await x.sell(day, product, a, 30); q -= a; cost += a;
      const mid = r(1, 30); await x.post('/counts', { date: day, lines: [{ itemId: jar, qty: c(mid) }] }); cost += q - mid; q = mid;
      const b = r(1, 10); await x.sell(day, product, b, 30); q -= b; cost += b;
      const d = r(1, 10); // Bought before that count, so the count already holds it.
      await buy(x, jar, day, d, d * each, '?side=before'); cost += d;
      await x.post('/counts', { date: '2025-12-30', lines: [{ itemId: jar, qty: c(Math.max(0, q)) }] }); if (q < 0) { cost += q; q = 0; }
      const y25 = { start: found * each, end: q * each, cost: cost * each };
      const check = (year: number, w: typeof y24) => {
        const { sum } = recordsOut(x.db, 1, year, '2027-01-02', true);
        expect({ start: sum.start / M, end: sum.end / M, cost: sum.cost / M }, `run ${run} ${year}`).toEqual(w);
      };
      check(2024, y24); check(2025, y25);
      await x.post('/records/2024/lock'); check(2024, y24); check(2025, y25);
      await x.post('/records/2025/lock'); check(2025, y25); check(2026, { start: q * each, end: q * each, cost: 0 });
    }
  });
});
