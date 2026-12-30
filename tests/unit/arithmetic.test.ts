// Checks the arithmetic on thousands of made-up cases against sums worked out another way: exact fractions of
// whole numbers, and a plain shelf book kept in those fractions. Nothing here uses the app's own rounding.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { tab } from './tab.ts';
import { Db } from '../../backend/db.ts';
import { replay, type Entry, type ItemInfo } from '../../shared/engine.ts';
import { cents, fixed, M, money, mulDiv, parseMoney } from '../../shared/money.ts';
import { costRecipe, orderFees, payFor, priceFor, recipeUses, type FeeRule, type MaterialLike, type RecipeLike } from '../../shared/recipe.ts';
import { fromBase, toBase, UNITS } from '../../shared/units.ts';
import { yearSum } from '../../shared/yearend.ts';

/** An exact fraction. */
class Q {
  n: bigint; d: bigint;
  constructor(n: bigint, d = 1n) { this.n = d < 0n ? -n : n; this.d = d < 0n ? -d : d; }
  static of(x: number | string): Q {
    if (typeof x === 'number') return new Q(BigInt(x));
    const [whole = '0', part = ''] = x.split('.');
    return new Q(BigInt(whole + part), 10n ** BigInt(part.length));
  }
  add(o: Q) { return new Q(this.n * o.d + o.n * this.d, this.d * o.d).low(); }
  sub(o: Q) { return this.add(new Q(-o.n, o.d)); }
  mul(o: Q) { return new Q(this.n * o.n, this.d * o.d).low(); }
  div(o: Q) { return new Q(this.n * o.d, this.d * o.n).low(); }
  low(): Q { let a = this.n < 0n ? -this.n : this.n; let b = this.d; while (b) [a, b] = [b, a % b]; return a > 1n ? new Q(this.n / a, this.d / a) : this; }
  less(o: Q) { return this.n * o.d < o.n * this.d; }
  /** Nearest whole number, halves away from zero. */
  round(): number { const neg = this.n < 0n; const n = neg ? -this.n : this.n; const whole = n / this.d; const up = (n % this.d) * 2n >= this.d ? 1n : 0n; const r = Number(whole + up); return neg && r ? -r : r; }
  /** How far a whole number is from this, as an ordinary number. */
  off(x: number): number { const diff = this.sub(Q.of(x)); return Math.abs(Number(diff.n) / Number(diff.d)); }
}

/** Always the same "random" numbers, so a failure can be run again. */
function dice(seed: number) {
  let s = seed;
  const next = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (low: number, high: number) => low + Math.floor(next() * (high - low + 1));
  return { int, pick: <T>(list: readonly T[]): T => list[int(0, list.length - 1)]!, coin: (chance = 0.5) => next() < chance };
}
const CENT = 10_000;
const isCents = (n: number) => n % CENT === 0;

describe('rounding', () => {
  it('multiplies and divides exactly, small and very large', () => {
    const r = dice(1);
    for (let i = 0; i < 20_000; i++) {
      const top = 10 ** r.int(1, 14); const a = r.int(-top, top); const b = r.int(0, 10 ** r.int(1, 14)); const d = r.int(1, 10 ** r.int(1, 14));
      const want = new Q(BigInt(a) * BigInt(b), BigInt(d));
      if (Math.abs(Number(want.n) / Number(want.d)) > Number.MAX_SAFE_INTEGER) continue;
      expect(mulDiv(a, b, d)).toBe(want.round());
    }
  });
  it('rounds to the cent the way a person does', () => {
    expect([4_999, 5_000, 14_999, 15_000, -5_000, -4_999].map(cents)).toEqual([0, CENT, CENT, 2 * CENT, -CENT, 0]);
    const r = dice(2);
    for (let i = 0; i < 5_000; i++) { const x = r.int(-(10 ** 10), 10 ** 10); expect(cents(x)).toBe(new Q(BigInt(x), 10_000n).round() * CENT); }
  });
  it('reads back every amount of money it prints', () => {
    const r = dice(3);
    for (let i = 0; i < 5_000; i++) { const x = r.int(0, 10 ** r.int(2, 9)) * CENT; expect(parseMoney(money(x))).toBe(x); expect(fixed(x, 2).replace(/[,.]/g, '')).toBe(String(x / CENT).padStart(3, '0')); }
  });
});

// The legal size of each unit, from the 1959 yard and pound agreement and the 231 cubic inch gallon. Grams, millilitres, metres, pieces.
const SIZE: Record<string, Q> = {
  lb: Q.of('453.59237'), oz: Q.of('453.59237').div(Q.of(16)), g: Q.of(1), kg: Q.of(1000), mg: Q.of('0.001'),
  gal: Q.of(231).mul(Q.of('2.54')).mul(Q.of('2.54')).mul(Q.of('2.54')), ml: Q.of(1), l: Q.of(1000), drop: Q.of('0.05'),
  in: Q.of('0.0254'), ft: Q.of('0.3048'), yd: Q.of('0.9144'), mm: Q.of('0.001'), cm: Q.of('0.01'), m: Q.of(1), each: Q.of(1), pair: Q.of(2), dozen: Q.of(12),
};
for (const [id, in1] of [['quart', 4], ['pint', 8], ['cup', 16], ['floz', 128], ['tbsp', 256], ['tsp', 768]] as const) SIZE[id] = SIZE.gal!.div(Q.of(in1));

describe('units', () => {
  it('has the legal size of every unit', () => { for (const u of UNITS) { const got = new Q(BigInt(u.num), BigInt(u.den) * 1_000_000n); expect(got.sub(SIZE[u.id]!).n, u.id).toBe(0n); } });
  it('converts to the nearest millionth of a gram, and back again', () => {
    const r = dice(4);
    for (let i = 0; i < 10_000; i++) {
      const u = r.pick(UNITS); const amount = r.int(1, 10 ** r.int(3, 9));
      const base = toBase(amount, u.id);
      expect(base, `${amount} ${u.id}`).toBe(Q.of(amount).mul(SIZE[u.id]!).round());
      // Going back is off by no more than the last digit kept, whichever unit is the coarser.
      const slack = 0.5 + 0.5 / (Number(SIZE[u.id]!.n) / Number(SIZE[u.id]!.d));
      expect(Math.abs(fromBase(base, u.id) - amount)).toBeLessThanOrEqual(Math.ceil(slack));
    }
  });
  it('adds up mixed units: 1 lb 4 oz is 20 oz, three teaspoons are a tablespoon', () => {
    expect(toBase(M, 'lb') + toBase(4 * M, 'oz')).toBe(toBase(20 * M, 'oz'));
    expect(toBase(3 * M, 'tsp')).toBe(toBase(M, 'tbsp')); expect(toBase(16 * M, 'cup')).toBe(toBase(M, 'gal')); expect(toBase(3 * M, 'ft')).toBe(toBase(M, 'yd'));
  });
});

/** A made-up recipe, and the same sum in exact fractions. */
function madeUp(r: ReturnType<typeof dice>) {
  const materials = new Map<number, MaterialLike>(); const lines: RecipeLike['lines'] = []; let batch = Q.of(0); let units = 0;
  const waste = r.int(0, 40) * 5_000; const makes = r.int(1, 60);
  for (let id = 1; id <= r.int(1, 9); id++) {
    const dim = r.pick(['weight', 'volume', 'length', 'count'] as const); const kinds = UNITS.filter((u) => u.dim === dim);
    const bought = r.pick(kinds).id; const used = r.pick(kinds).id;
    const packs = r.int(1, 5_000) * 10_000; const cost = r.int(1, 20_000) * CENT; const amount = r.int(1, 400_000) * 100;
    materials.set(id, { id, dim, density: null, name: `Material ${id}`, price: { cost, qty: toBase(packs, bought) } });
    lines.push({ itemId: id, amount, unit: used });
    const more = dim === 'count' ? Q.of(1) : Q.of(1).add(new Q(BigInt(waste), 1_000_000n));
    const line = Q.of(amount).mul(SIZE[used]!).mul(more).mul(Q.of(cost)).div(Q.of(packs).mul(SIZE[bought]!));
    batch = batch.add(line);
    // Amounts are kept to a millionth of a gram, so a dear pinch of something carries a little more doubt.
    units += 2 + (2 * cost) / toBase(packs, bought) + Number(line.n) / Number(line.d) / toBase(packs, bought);
  }
  const recipe: RecipeLike = { lines, makes, waste, minutes: r.int(1, 600) * M, price: r.int(100, 20_000) * CENT, postage: r.int(0, 900) * CENT };
  return { recipe, materials, batch, slack: units };
}

describe('what a batch costs', () => {
  it('agrees with exact fractions for any mix of units, packs and waste', () => {
    const r = dice(5);
    for (let i = 0; i < 3_000; i++) {
      const { recipe, materials, batch, slack } = madeUp(r); const got = costRecipe(recipe, materials);
      expect(got.complete).toBe(true);
      expect(batch.off(got.batch), JSON.stringify(recipe)).toBeLessThanOrEqual(slack);
      expect(batch.div(Q.of(recipe.makes)).off(got.each)).toBeLessThanOrEqual(slack / recipe.makes + 1);
      expect(got.lines.reduce((a, l) => a + l.cost, 0)).toBe(got.batch);
    }
  });
  it('adds waste to what is weighed or cut, never to whole pieces', () => {
    const materials = new Map<number, MaterialLike>([[1, { id: 1, dim: 'weight', density: null, name: 'Wax', price: { cost: 10 * M, qty: 1000 * M } }], [2, { id: 2, dim: 'count', density: null, name: 'Jar', price: { cost: M, qty: M } }]]);
    const uses = recipeUses({ lines: [{ itemId: 1, amount: 200 * M, unit: 'g' }, { itemId: 2, amount: 4 * M, unit: 'each' }], makes: 4, waste: 50_000, minutes: null, price: null, postage: 0 }, materials);
    expect(uses).toEqual([{ item: 1, qty: 210 * M }, { item: 2, qty: 4 * M }]);
  });
});

const someFee = (r: ReturnType<typeof dice>): FeeRule => ({ pct: r.int(0, 1_500) * 100, perOrder: r.int(0, 60) * CENT, perItem: r.int(0, 40) * CENT });

describe('selling', () => {
  it('charges fees in whole cents, on what the buyer paid', () => {
    const r = dice(6);
    for (let i = 0; i < 5_000; i++) {
      const fee = someFee(r); const total = r.int(0, 100_000) * CENT; const items = r.int(1, 30);
      const want = new Q(BigInt(total) * BigInt(fee.pct), 1_000_000n * 10_000n).add(new Q(BigInt(fee.perOrder + fee.perItem * items), 10_000n)).round() * CENT;
      expect(orderFees(total, items, fee)).toBe(want);
    }
    expect(orderFees(18 * M, 1, { pct: 95_000, perOrder: 250_000, perItem: 200_000 })).toBe(2_160_000);
    expect(orderFees(-5 * M, 1, { pct: 95_000, perOrder: 0, perItem: 0 })).toBe(0);
  });
  it('splits a price into whole cents that add back up to it', () => {
    const r = dice(7);
    for (let i = 0; i < 3_000; i++) {
      const { recipe, materials } = madeUp(r); const { each } = costRecipe(recipe, materials);
      const p = payFor(each, recipe.price!, someFee(r), recipe.postage, recipe.minutes, recipe.makes, r.int(0, 60) * M);
      for (const part of [p.fees, p.postage, p.kept, p.time!, p.keptAfterTime]) expect(isCents(part)).toBe(true);
      expect(cents(p.materials) + p.fees + p.postage + p.time! + p.keptAfterTime).toBe(recipe.price);
    }
  });
  it('suggests the lowest whole-cent price that still pays the target after rounding the fee', () => {
    const r = dice(8);
    for (let i = 0; i < 2_000; i++) {
      const { recipe, materials } = madeUp(r); const { each } = costRecipe(recipe, materials); const fee = someFee(r); const target = r.int(0, 60) * M; const minutes = r.int(1, 90) * M;
      const { price } = priceFor(each, fee, recipe.postage, minutes, target)!;
      const time = new Q(BigInt(minutes) * BigInt(target), 60_000_000n).round();
      const left = (at: number) => at - (new Q(BigInt(at) * BigInt(fee.pct), 10_000_000_000n).add(new Q(BigInt(fee.perOrder + fee.perItem), 10_000n)).round() * CENT) - recipe.postage - each;
      expect(isCents(price)).toBe(true); expect(left(price)).toBeGreaterThanOrEqual(time);
      if (price > 0) expect(left(price - CENT)).toBeLessThan(time);
    }
    expect(priceFor(M, { pct: M, perOrder: 0, perItem: 0 }, 0, M, M)).toBeNull();
  });
});

describe('the shelf', () => {
  it('uses part of a batch at its share of the cost, and the last piece leaves nothing behind', () => {
    const r = dice(9);
    for (let i = 0; i < 500; i++) {
      const cost = r.int(1, 50_000) * CENT; const made = r.int(2, 60); const entries: Entry[] = [
        { key: 'p', date: '2026-01-01', seq: 1, type: 'purchase', item: 1, qty: 1000 * M, value: cost }, { key: 'b', date: '2026-01-02', seq: 2, type: 'batch', item: 2, qty: made * M, uses: [{ item: 1, qty: 1000 * M }] }];
      let left = made; let n = 0; let sold = 0;
      while (left > 0) { const qty = r.int(1, left); left -= qty; entries.push({ key: `s${n}`, date: '2026-01-03', seq: 3 + n++, type: 'sale', item: 2, qty: qty * M, mode: 'stock', recipe: null }); }
      const out = replay([{ id: 1, kind: 'material' }, { id: 2, kind: 'product' }], entries, { recordsStart: '2026-01-01', declaredYears: new Set() });
      for (const e of entries) if (e.type === 'sale') { const c = out.costs.get(e.key)!; sold += c.cost; expect(new Q(BigInt(cost) * BigInt(e.qty), BigInt(made * M)).off(c.cost)).toBeLessThanOrEqual(n + 1); }
      expect(sold).toBe(cost); expect(out.items.get(2)).toMatchObject({ q: 0, v: 0 }); expect(out.items.get(1)).toMatchObject({ q: 0, v: 0 });
    }
  });

  it('agrees with a plain book kept in exact fractions through buying, making, selling, losing and counting', () => {
    const r = dice(10);
    for (let run = 0; run < 150; run++) {
      const infos: ItemInfo[] = [1, 2, 3].map((id) => ({ id, kind: 'material' })); infos.push({ id: 9, kind: 'product' });
      const book = new Map(infos.map((i) => [i.id, { q: 0n, v: Q.of(0) }]));
      const entries: Entry[] = []; const spent = new Map<number, number>(); const gone = new Map<number, Q>(); let seq = 0;
      const leave = (id: number, qty: number): Q => { const b = book.get(id)!; const cost = b.v.mul(new Q(BigInt(qty), b.q)); b.q -= BigInt(qty); b.v = b.v.sub(cost); return cost; };
      for (const year of [2025, 2026]) {
        const lose = (q: Q) => gone.set(year, (gone.get(year) ?? Q.of(0)).add(q));
        for (let n = 0; n < 30; n++) {
          const date = `${year}-${String(1 + Math.floor(n / 3)).padStart(2, '0')}-${String(1 + (n % 3) * 9).padStart(2, '0')}`; const at = { key: `e${++seq}`, date, seq };
          const what = r.int(0, 5); const id = r.int(1, 3); const have = Number(book.get(id)!.q); const stock = Number(book.get(9)!.q) / M;
          if (what <= 1 || [1, 2, 3].some((x) => book.get(x)!.q === 0n)) {
            const buy = [1, 2, 3].find((x) => book.get(x)!.q === 0n) ?? id; const qty = r.int(1, 900_000) * 1_000; const value = r.int(1, 9_000) * CENT;
            entries.push({ ...at, type: 'purchase', item: buy, qty, value }); const b = book.get(buy)!; b.q += BigInt(qty); b.v = b.v.add(Q.of(value)); spent.set(year, (spent.get(year) ?? 0) + value);
          } else if (what === 2) {
            const uses = [1, 2, 3].map((x) => ({ item: x, qty: r.int(1, Math.max(1, Math.floor(Number(book.get(x)!.q) / 2))) })); const made = r.int(1, 24); let cost = Q.of(0);
            for (const u of uses) cost = cost.add(leave(u.item, u.qty));
            entries.push({ ...at, type: 'batch', item: 9, qty: made * M, uses }); const b = book.get(9)!; b.q += BigInt(made * M); b.v = b.v.add(cost);
          } else if (what === 3 && stock >= 1) { const qty = r.int(1, stock) * M; entries.push({ ...at, type: 'sale', item: 9, qty, mode: 'stock', recipe: null }); lose(leave(9, qty)); }
          else if (what === 4) { const qty = r.int(1, have); entries.push({ ...at, type: r.pick(['waste', 'gift'] as const), item: id, qty }); lose(leave(id, qty)); }
          else if (what === 5) { const qty = r.int(Math.ceil(have / 2), have); entries.push({ ...at, type: 'count', item: id, qty }); if (qty < have) lose(leave(id, have - qty)); }
        }
      }
      const out = replay(infos, entries, { recordsStart: '2025-01-01', declaredYears: new Set([2025, 2026]) });
      for (const [id, b] of book) { const s = out.items.get(id)!; expect(BigInt(s.q)).toBe(b.q); expect(b.v.off(s.v), `run ${run} item ${id}`).toBeLessThanOrEqual(400); }
      let start = 0;
      for (const year of [2025, 2026]) {
        const y = yearSum(year, out.years, []);
        expect(y.matches).toBe(true); expect(y.start).toBe(start); expect(y.purchases).toBe(spent.get(year) ?? 0);
        // The exact cost of everything that left, to the cent or the two that whole-cent lines can move it.
        expect((gone.get(year) ?? Q.of(0)).off(y.cost)).toBeLessThanOrEqual(1.1 * CENT);
        for (const line of [y.start, y.purchases, y.end, y.cost, ...Object.values(y.other)]) expect(isCents(line!)).toBe(true);
        expect(y.start + y.purchases + y.unrecorded - y.personal - y.end).toBe(y.cost);
        const o = y.other; expect(o.sold + o.waste + o.gift + o.countDiff + o.late + o.lumps + o.rounding!).toBe(y.cost); expect(Math.abs(o.rounding!)).toBeLessThanOrEqual(4 * CENT);
        start = y.end;
      }
    }
  }, 60_000);
});

describe('saved entries', () => {
  // A fixed clock: these entries are dated in March 2026, which must not be before the first day of a shop made today.
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T12:00:00Z') }); });
  afterAll(() => { vi.useRealTimers(); });
  const open = async () => {
    const app = tab(createApp(new Db())); let n = 0;
    const ask = async (method: string, path: string, body?: unknown) => {
      const res = await app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': new Date().toISOString().slice(0, 10), 'idempotency-key': `a${++n}` }, ...(body ? { body: JSON.stringify(body) } : {}) });
      expect(res.status, `${method} ${path}`).toBe(200); return res.json();
    };
    await ask('POST', '/shop'); return ask;
  };
  it('shares delivery over the lines without losing or adding a cent', async () => {
    const ask = await open(); const r = dice(11); const ids: number[] = [];
    for (let i = 0; i < 6; i++) ids.push((await ask('POST', '/materials', { name: `Made-up ${i}`, unit: 'g' })).id);
    for (let i = 0; i < 40; i++) {
      const lines = ids.slice(0, r.int(1, 6)).map((itemId) => ({ itemId, packs: M, size: r.int(1, 900) * M, unit: 'g', cost: r.int(0, 5_000) * CENT })); const delivery = r.int(0, 2_000) * CENT;
      const { id } = await ask('POST', '/purchases', { date: '2026-03-01', supplier: '', note: '', delivery, lines }); const saved = await ask('GET', `/purchases/${id}`);
      const paid = lines.reduce((a, l) => a + l.cost, 0) + delivery; const spread = saved.lines.map((l: { delivered: number }) => l.delivered);
      expect(spread.reduce((a: number, d: number) => a + d, 0)).toBe(paid);
      if (paid > delivery) lines.forEach((l, k) => expect(new Q(BigInt(l.cost) * BigInt(paid), BigInt(paid - delivery)).off(spread[k])).toBeLessThanOrEqual(lines.length));
    }
  });
  it('keeps every order in whole cents, and the month is the sum of its orders', async () => {
    const ask = await open(); const r = dice(12); const wax = (await ask('POST', '/materials', { name: 'Made-up wax', unit: 'g' })).id;
    await ask('POST', '/purchases', { date: '2026-03-01', supplier: '', note: '', delivery: 0, lines: [{ itemId: wax, packs: M, size: 9_001 * M, unit: 'g', cost: 97_130_000 }] });
    const fee = (await ask('POST', '/fees', { name: 'Stall', pct: 65_000, perOrder: 250_000, perItem: 0 })).id;
    await ask('POST', '/recipes', { name: 'Candle', makes: 7, waste: 35_000, minutes: null, price: 18 * M, postage: 0, feeId: fee, note: '', lines: [{ itemId: wax, amount: 333 * M, unit: 'g' }] });
    const product = (await ask('GET', '/state')).recipes[0].productId;
    for (let i = 0; i < 60; i++) await ask('POST', '/sales', { date: '2026-03-02', orderNo: '', channel: '', note: '', postageCharged: r.int(0, 700) * CENT, postagePaid: r.int(0, 700) * CENT, discount: r.int(0, 99) * CENT, refund: 0, feeId: fee, fee: null, lines: [{ itemId: product, label: '', qty: r.int(1, 3), price: r.int(900, 2_400) * CENT }] });
    const { sales } = await ask('GET', '/sales?limit=100'); const [month] = (await ask('GET', '/state')).months;
    expect(sales).toHaveLength(60);
    for (const s of sales) { for (const x of [s.fee, s.cost, s.kept, s.total]) expect(isCents(x)).toBe(true); expect(s.fee + s.cost + s.postagePaid + s.kept).toBe(s.total); }
    expect(sales.reduce((a: number, s: { kept: number }) => a + s.kept, 0)).toBe(month.kept); expect(sales.reduce((a: number, s: { total: number }) => a + s.total, 0)).toBe(month.sales);
  });
});
