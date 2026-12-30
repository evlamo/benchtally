import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fixed, M, money, mulDiv, parseMoney, parseNumber, plain } from '../../shared/money.ts';
import { convertDim, findUnit, fromBase, toBase, UNITS } from '../../shared/units.ts';
import { replay, type Entry, type ItemInfo, type Settings } from '../../shared/engine.ts';
import { costRecipe, lineQty, orderDefaults, orderFees, payFor, priceFor, type MaterialLike } from '../../shared/recipe.ts';
import { checklist, yearStatus, yearSum, type CheckInput } from '../../shared/yearend.ts';

const expected = JSON.parse(readFileSync(new URL('../fixtures/expected.json', import.meta.url), 'utf8'));
const cents = (n: number) => Math.round(n * M);
const settings: Settings = { recordsStart: '2026-01-01', declaredYears: new Set() };
const four = (n: number) => fixed(n, 4).replace(/,/g, '');

describe('numbers', () => {
  it('multiplies before dividing and rounds half away from zero', () => {
    expect(mulDiv(5, 1, 2)).toBe(3);
    expect(mulDiv(-5, 1, 2)).toBe(-3);
    expect(mulDiv(9_000_000_000_000, 9_000_000_000, 9_000_000_000)).toBe(9_000_000_000_000);
  });
  it.each([
    ['1,234.50', 1234.5], ['.5', 0.5], ['1 1/2', 1.5], ['2 1/4', 2.25], ['1/2', 0.5], ['½', 0.5], ['1½', 1.5],
    ['18,90', 18.9], ['1.000,50', 1000.5], ['-3', -3], ['1,000', 1000],
  ])('reads %s', (text, value) => expect(parseNumber(text)).toBe(cents(value)));
  it.each(['', 'abc', '1/0', '=1+1', '1.2.3', '--4', '1,2,3', '1e9'])('refuses %s', (text) => expect(parseNumber(text)).toBeNull());
  it('uses the decimal mark it is given', () => {
    expect(parseNumber('1.000', ',')).toBe(1000 * M);
    expect(parseNumber('1.000', '.')).toBe(M);
  });
  it('shows money for people', () => {
    expect(money(23_620_000)).toBe('$23.62');
    expect(money(-1_200_000)).toBe('-$1.20');
    expect(money(1_240_000_000)).toBe('$1,240.00');
    expect(money(36_000, 'USD', { fine: true })).toBe('$0.0360');
    expect(money(-1000)).toBe('$0.00');
    expect(parseMoney('$1,240.10')).toBe(cents(1240.1));
    expect(plain(2_500_000)).toBe('2.5');
  });
});

describe('units', () => {
  it('converts every unit both ways', () => {
    for (const unit of UNITS) {
      for (const amount of [M, 2.5 * M, 100 * M]) expect(Math.abs(fromBase(toBase(amount, unit.id), unit.id) - amount), unit.id).toBeLessThanOrEqual(unit.id === 'mg' ? 1000 : 1);
      for (const word of unit.words) expect(findUnit(word)?.id, word).toBe(unit.id);
    }
  });
  it('knows real sizes', () => {
    expect(toBase(M, 'lb')).toBe(toBase(16 * M, 'oz'));
    expect(toBase(M, 'ft')).toBe(toBase(12 * M, 'in'));
    expect(toBase(16 * M, 'tbsp')).toBe(toBase(M, 'cup'));
    expect(toBase(1000 * M, 'g')).toBe(toBase(M, 'kg'));
  });
  it('never turns volume into weight without an answer', () => {
    expect(convertDim(toBase(M, 'tbsp'), 'volume', 'weight', null)).toBeNull();
    const density = { weight: toBase(9 * M, 'g'), volume: toBase(M, 'tbsp') };
    expect(Math.abs(convertDim(toBase(5 * M, 'tbsp'), 'volume', 'weight', density)! - 45 * M)).toBeLessThan(5);
    expect(convertDim(M, 'length', 'weight', density)).toBeNull();
  });
});

// Wax 1, jars 2, wicks 3, fragrance 4, candle 9
const shop: ItemInfo[] = [1, 2, 3, 4].map((id) => ({ id, kind: 'material' as const })).concat({ id: 9, kind: 'product' as never });
const lb = (n: number) => toBase(n * M, 'lb');
const oz = (n: number) => toBase(n * M, 'oz');
const candle = { makes: 6 * M, uses: [{ item: 1, qty: lb(3) }, { item: 2, qty: 6 * M }, { item: 3, qty: 6 * M }, { item: 4, qty: oz(3) }] };
const story: Entry[] = [
  { key: 'o', date: '2026-01-01', seq: 1, type: 'opening', item: 1, qty: lb(5), value: cents(15) },
  { key: 'p1', date: '2026-02-01', seq: 2, type: 'purchase', item: 1, qty: lb(10), value: cents(32) },
  { key: 'p2', date: '2026-02-01', seq: 3, type: 'purchase', item: 2, qty: 24 * M, value: cents(36) },
  { key: 'p3', date: '2026-02-01', seq: 4, type: 'purchase', item: 3, qty: 100 * M, value: cents(12) },
  { key: 'p4', date: '2026-02-01', seq: 5, type: 'purchase', item: 4, qty: oz(16), value: cents(24) },
  { key: 'b', date: '2026-02-02', seq: 6, type: 'batch', item: 9, qty: 6 * M, uses: candle.uses },
  { key: 's4', date: '2026-02-03', seq: 7, type: 'sale', item: 9, qty: 4 * M, mode: 'auto', recipe: candle },
  { key: 's5', date: '2026-02-04', seq: 8, type: 'sale', item: 9, qty: 5 * M, mode: 'auto', recipe: candle },
  { key: 'c', date: '2026-02-05', seq: 9, type: 'count', item: 1, qty: lb(10) },
];

describe('worked example', () => {
  const r = replay(shop, story, settings);
  it('matches the known answers', () => {
    const x = expected.ledger;
    const before = replay(shop, story.slice(0, 5), settings).items.get(1)!;
    expect(four(mulDiv(before.v, lb(1), before.q))).toBe(x.wax_average_per_lb);
    expect(four(r.costs.get('b')!.cost)).toBe(x.batch_cost);
    expect(four(mulDiv(r.costs.get('b')!.cost, 1, 6))).toBe(x.unit_cost);
    expect(four(r.costs.get('s4')!.cost)).toBe(x.sale_of_4_cost);
    expect(four(r.costs.get('s5')!.cost)).toBe(x.sale_of_5_cost);
    expect(r.costs.get('s5')!.made).toBe(x.auto_made_units * M);
    expect(four(r.costs.get('c')!.cost)).toBe(x.count_difference);
    const y = yearSum(2026, r.years, []);
    expect(four(y.start)).toBe(x.opening);
    expect(four(y.purchases)).toBe(x.purchases);
    expect(money(y.end)).toBe(money(Math.round(Number(x.closing) * M)));
    expect(money(y.cost)).toBe(money(Math.round(Number(x.cost_of_goods) * M)));
    expect(money(y.cost)).toBe('$37.00');
    expect(y.matches).toBe(true);
  });
  it('works out fees and what is kept', () => {
    const etsyish = { pct: 95_000, perOrder: cents(0.25), perItem: cents(0.2) };
    const fees = orderFees(cents(72), 4, etsyish);
    expect(four(fees)).toBe(expected.ledger.sale_of_4_fees);
    expect(four(cents(72) - fees - r.costs.get('s4')!.cost)).toBe(expected.ledger.sale_of_4_kept_before_time);
    expect(four(orderFees(cents(90), 5, etsyish))).toBe(expected.ledger.sale_of_5_fees);
  });
  it('gives the same result when a purchase is typed in late', () => {
    const late = [...story.filter((e) => e.key !== 'p1'), { ...story[1]!, seq: 99 }];
    const again = replay(shop, late, settings);
    expect([...again.items]).toEqual([...r.items]);
    expect([...again.years]).toEqual([...r.years]);
  });
});

describe('stock rules', () => {
  const one: ItemInfo[] = [{ id: 1, kind: 'material' }];
  it('goes below zero at the last price and corrects on the next purchase', () => {
    const x = expected.shortfall;
    const all: Entry[] = [
      { key: 'a', date: '2026-01-02', seq: 1, type: 'purchase', item: 1, qty: 2 * M, value: cents(2) },
      { key: 'b', date: '2026-01-03', seq: 2, type: 'waste', item: 1, qty: 5 * M },
      { key: 'c', date: '2026-01-04', seq: 3, type: 'purchase', item: 1, qty: 10 * M, value: cents(20) },
    ];
    const mid = replay(one, all.slice(0, 2), settings);
    expect(four(mid.costs.get('b')!.cost)).toBe(x.use_cost);
    expect(mid.items.get(1)!.q).toBe(Number(x.on_hand_after_use) * M);
    expect(yearSum(2026, mid.years, []).matches).toBe(true);
    const end = replay(one, all, settings);
    expect(end.items.get(1)).toMatchObject({ q: Number(x.on_hand_after_buying) * M, v: cents(Number(x.value_after_buying)) });
    expect(four(end.costs.get('c')!.late!)).toBe(x.late_purchase_adjustment);
    expect(four(yearSum(2026, end.years, []).cost)).toBe(x.cost_of_goods);
  });
  it('uses the first count to work back to starting stock', () => {
    const all: Entry[] = [
      { key: 'pr', date: '2026-03-01', seq: 1, type: 'price', item: 1, rate: { cost: cents(2), qty: M } },
      { key: 'w', date: '2026-03-02', seq: 2, type: 'waste', item: 1, qty: 3 * M },
      { key: 'c', date: '2026-03-05', seq: 3, type: 'count', item: 1, qty: 7 * M },
      { key: 'c2', date: '2026-03-09', seq: 4, type: 'count', item: 1, qty: 6 * M },
    ];
    const r = replay(one, all, settings);
    expect(r.inferred.get(1)).toEqual({ date: '2026-01-01', qty: 10 * M, value: cents(20) });
    expect(r.costs.get('c')!.cost).toBe(0);
    expect(r.costs.get('c2')!.cost).toBe(cents(2));
    const y = yearSum(2026, r.years, []);
    expect(y).toMatchObject({ start: cents(20), end: cents(12), cost: cents(8), matches: true });
    const declared = replay(one, all, { ...settings, declaredYears: new Set([2026]) });
    expect(declared.inferred.size).toBe(0);
    expect(declared.costs.get('c')!.cost).toBe(cents(-20));
  });
  it('leaves an unmatched sale with a missing cost', () => {
    const r = replay(one, [{ key: 's', date: '2026-01-02', seq: 1, type: 'sale', item: null, qty: M, mode: 'none', recipe: null }], settings);
    expect(r.costs.get('s')).toEqual({ cost: 0, missing: true });
  });
  it('leaves exactly nothing when everything is used', () => {
    const r = replay(one, [
      { key: 'a', date: '2026-01-02', seq: 1, type: 'purchase', item: 1, qty: 3 * M, value: cents(10) },
      { key: 'b', date: '2026-01-03', seq: 2, type: 'waste', item: 1, qty: M },
      { key: 'c', date: '2026-01-04', seq: 3, type: 'waste', item: 1, qty: 2 * M },
    ], settings);
    expect(r.items.get(1)).toMatchObject({ q: 0, v: 0 });
  });
  it('carries stock across a year with no entries', () => {
    const r = replay(one, [
      { key: 'a', date: '2024-05-02', seq: 1, type: 'purchase', item: 1, qty: 3 * M, value: cents(9) },
      { key: 'b', date: '2026-01-03', seq: 2, type: 'waste', item: 1, qty: M },
    ], settings);
    expect(yearSum(2025, r.years, [])).toMatchObject({ start: cents(9), end: cents(9), cost: 0, matches: true });
    expect(yearSum(2026, r.years, [])).toMatchObject({ start: cents(9), end: cents(6), cost: cents(3) });
    expect(yearSum(2030, r.years, [])).toMatchObject({ start: cents(6), end: cents(6), cost: 0 });
  });
});

describe('500 made-up shops', () => {
  const rng = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const make = (seed: number, uniqueDates: boolean) => {
    const r = rng(seed);
    const int = (n: number) => 1 + Math.floor(r() * n);
    const items: ItemInfo[] = [1, 2, 3, 4, 5].map((id) => ({ id, kind: id < 4 ? 'material' : 'product' }));
    const uses = () => [1, 2, 3].filter(() => r() < 0.7).map((item) => ({ item, qty: int(5_000_000) }));
    const recipes = new Map([4, 5].map((id) => [id, { makes: int(12) * M, uses: uses() }]));
    const entries: Entry[] = [];
    for (let n = 1; n <= 40; n++) {
      const day = new Date(Date.UTC(2025, 6, 1) + (uniqueDates ? n * 9 : int(400)) * 86400000).toISOString().slice(0, 10);
      const base = { key: `e${n}`, date: day, seq: n };
      const mat = int(3); const prod = 3 + int(2); const p = r();
      if (p < 0.05) entries.push({ ...base, type: 'opening', item: mat, qty: int(9_000_000), value: int(40_000_000) });
      else if (p < 0.3) entries.push({ ...base, type: 'purchase', item: mat, qty: int(20_000_000), value: int(60_000_000) });
      else if (p < 0.35) entries.push({ ...base, type: 'price', item: mat, rate: { cost: int(9_000_000), qty: int(9_000_000) } });
      // One seed in four has batches where nothing came out.
      else if (p < 0.5) entries.push({ ...base, type: 'batch', item: prod, qty: seed % 4 === 0 && n % 2 ? 0 : int(12) * M, uses: recipes.get(prod)!.uses });
      else if (p < 0.8) entries.push({ ...base, type: 'sale', item: prod, qty: int(6) * M, mode: r() < 0.8 ? 'auto' : 'stock', recipe: recipes.get(prod)! });
      else if (p < 0.9) entries.push({ ...base, type: (['waste', 'gift', 'personal'] as const)[int(3) - 1]!, item: r() < 0.5 ? mat : prod, qty: int(3_000_000) });
      else entries.push({ ...base, type: 'count', item: r() < 0.7 ? mat : prod, qty: int(9_000_000) });
    }
    return { items, entries, r };
  };
  it('balances both year-end sums exactly, every time', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const { items, entries } = make(seed, false);
      const lumps = seed % 3 === 0 ? [{ year: 2025, kind: 'closing' as const, value: seed * 977 }, { year: 2026, kind: 'purchases' as const, value: seed * 1313 }] : [];
      const out = replay(items, entries, { recordsStart: '2025-01-01', declaredYears: new Set(seed % 5 === 0 ? [2026] : []) });
      const sums = [2024, 2025, 2026, 2027].map((y) => yearSum(y, out.years, lumps));
      for (const y of sums) expect(y.other.cost, `seed ${seed} year ${y.year}`).toBe(y.cost);
      const total = [...out.items.values()].reduce((a, s) => a + s.v, 0);
      const last = out.years.get(Math.max(...out.years.keys()))!;
      expect(last.endValue + last.endBelow).toBe(total);
    }
  });
  it('does not care what order entries were typed in when dates differ', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const { items, entries, r } = make(seed, true);
      const start = { recordsStart: '2025-01-01', declaredYears: new Set<number>() };
      const a = replay(items, entries, start);
      const mixed = entries.map((e) => ({ e, k: r() })).sort((x, y) => x.k - y.k).map(({ e }, i) => ({ ...e, seq: i }));
      const b = replay(items, mixed, start);
      expect([...b.items]).toEqual([...a.items]);
      expect([...b.years]).toEqual([...a.years]);
    }
  });
});

describe('a batch where nothing came out', () => {
  const run = (made: number) => replay(shop, [
    { key: 'p', type: 'purchase', date: '2026-02-01', seq: 1, item: 1, qty: lb(10), value: cents(30) },
    { key: 'b', type: 'batch', date: '2026-03-01', seq: 2, item: 9, qty: made * M, uses: [{ item: 1, qty: lb(4) }] },
  ], settings);
  it('takes the materials, counts their cost as thrown away, and leaves no product behind', () => {
    const out = run(0);
    expect(out.items.get(1)).toMatchObject({ q: lb(6), v: cents(18) });
    expect(out.items.get(9)).toMatchObject({ q: 0, v: 0 });
    const y = yearSum(2026, out.years, []);
    expect(y.other).toMatchObject({ waste: cents(12), sold: 0, cost: cents(12) });
    expect(y).toMatchObject({ cost: cents(12), matches: true });
  });
  it('carries the whole cost on the good ones when only some came out', () => {
    const out = run(1);
    expect(out.items.get(9)).toMatchObject({ q: M, v: cents(12) });
    expect(yearSum(2026, out.years, []).other.waste).toBe(0);
  });
});

describe('fees and postage an order starts with', () => {
  const a = { feeId: 1, postage: cents(4) }; const b = { feeId: 2, postage: cents(6.5) };
  it('follows one product, and says when a mixed order needed the rule', () => {
    expect(orderDefaults([b], 1)).toEqual({ feeId: 2, postage: cents(6.5), mixed: false });
    expect(orderDefaults([a, b], null)).toEqual({ feeId: 1, postage: cents(6.5), mixed: true });
    expect(orderDefaults([b, a], null)).toEqual({ feeId: 2, postage: cents(6.5), mixed: true });
    expect(orderDefaults([a, a], null).mixed).toBe(false);
  });
  it('keeps a recipe with no fees at no fees, and uses the shop default only for things without a recipe', () => {
    expect(orderDefaults([{ feeId: null, postage: 0 }], 7)).toEqual({ feeId: null, postage: 0, mixed: false });
    expect(orderDefaults([], 7)).toEqual({ feeId: 7, postage: 0, mixed: false });
  });
});

describe('recipe math', () => {
  const mat = (id: number, dim: MaterialLike['dim'], cost: number, qty: number): MaterialLike => ({ id, dim, density: null, price: { cost: cents(cost), qty }, name: `m${id}` });
  const materials = new Map([mat(1, 'weight', 47, lb(15)), mat(2, 'count', 36, 24 * M), mat(3, 'count', 12, 100 * M), mat(4, 'weight', 24, oz(16))].map((m) => [m.id, m]));
  const recipe = {
    lines: [{ itemId: 1, amount: 3 * M, unit: 'lb' }, { itemId: 2, amount: 6 * M, unit: 'each' }, { itemId: 3, amount: 6 * M, unit: 'each' }, { itemId: 4, amount: 3 * M, unit: 'oz' }],
    makes: 6, waste: 0, minutes: 45 * M, price: cents(18), postage: 0,
  };
  const fee = { pct: 95_000, perOrder: cents(0.25), perItem: cents(0.2) };
  it('fills the tape with the known answers', () => {
    const x = expected.tape;
    const c = costRecipe(recipe, materials);
    expect(c.complete).toBe(true);
    expect(four(c.batch)).toBe(expected.ledger.batch_cost);
    expect(four(c.each)).toBe(x.materials);
    const pay = payFor(c.each, recipe.price, fee, 0, recipe.minutes, 6, cents(20));
    expect(four(pay.fees)).toBe(x.fees);
    expect(money(pay.kept)).toBe(money(Math.round(Number(x.kept_before_time) * M)));
    expect(four(pay.minutesEach!)).toBe(x.minutes_each);
    expect(four(pay.perHour!)).toBe(x.pay_per_hour);
    expect(four(pay.time!)).toBe(x.own_time_at_20_per_hour);
    expect(money(pay.keptAfterTime)).toBe(money(Math.round(Number(x.left_after_time) * M)));
    expect(cents(Number(fixed(pay.materials, 2))) + pay.fees + pay.postage + pay.time! + pay.keptAfterTime).toBe(recipe.price);
    const found = priceFor(c.each, fee, 0, pay.minutesEach!, cents(60))!;
    expect(four(found.exact)).toBe(x.price_needed_for_60_per_hour);
    expect(money(found.price)).toBe('$13.14');
  });
  it('says add your time instead of zero or infinity', () => {
    expect(payFor(M, cents(5), fee, 0, null, 1, cents(20)).perHour).toBeNull();
    expect(payFor(M, cents(5), fee, 0, 0, 1, cents(20)).perHour).toBeNull();
    expect(priceFor(M, { ...fee, pct: M }, 0, M, M)).toBeNull();
  });
  it('explains lines that cannot convert', () => {
    const wax = materials.get(1)!;
    expect(lineQty({ itemId: 1, amount: M, unit: 'tbsp' }, wax)).toEqual({ problem: 'weigh' });
    expect(lineQty({ itemId: 1, amount: M, unit: 'in' }, wax)).toEqual({ problem: 'units' });
    expect(costRecipe({ ...recipe, lines: [{ itemId: 1, amount: M, unit: 'cup' }] }, materials).complete).toBe(false);
    expect(costRecipe({ ...recipe, waste: 50_000 }, materials).batch).toBeCloseTo(cents(23.62 + (9.4 + 4.5) * 0.05), -1);
  });
});

describe('year-end', () => {
  const check = (over: Partial<CheckInput> = {}): CheckInput => ({
    year: 2026, today: '2027-01-10', sum: yearSum(2026, new Map(), []), empty: false, hasStart: true, uncounted: [], neverRecorded: [], belowZero: [],
    noPrice: [], unfinished: [], early: 0, start: 'Jan 1, 2026', missingCostSales: 0, unmatchedSales: 0, detailedPurchases: 0, extraOk: false, itemsEndValue: 0, ...over,
  });
  const four_ = [
    { year: 2026, kind: 'opening' as const, value: cents(210) }, { year: 2026, kind: 'purchases' as const, value: cents(1846.3) },
    { year: 2026, kind: 'personal' as const, value: cents(35) },
  ];
  it('catches up from four typed numbers', () => {
    const y = yearSum(2026, new Map(), [...four_, { year: 2026, kind: 'closing', value: cents(388.75) }]);
    expect(four(y.cost)).toBe(expected.catch_up.cost_of_goods);
    expect(y.matches).toBe(true);
  });
  it('catches up from three numbers and a shelf count', () => {
    const r = replay([{ id: 1, kind: 'material' }], [
      { key: 'p', date: '2026-12-20', seq: 1, type: 'price', item: 1, rate: { cost: cents(388.75), qty: 10 * M } },
      { key: 'c', date: '2026-12-21', seq: 2, type: 'count', item: 1, qty: 10 * M },
    ], { recordsStart: '2026-01-01', declaredYears: new Set([2026]) });
    const y = yearSum(2026, r.years, four_);
    expect(four(y.cost)).toBe(expected.catch_up.cost_of_goods);
    expect(y.matches).toBe(true);
  });
  it('uses a typed end value as the next start value', () => {
    expect(yearSum(2027, new Map(), [{ year: 2026, kind: 'closing', value: cents(5) }]).start).toBe(cents(5));
    expect(yearSum(2027, new Map(), [{ year: 2026, kind: 'closing', value: cents(5) }, { year: 2027, kind: 'opening', value: cents(3) }]).start).toBe(cents(3));
  });
  it('never says ready while something is missing', () => {
    const cases: Partial<CheckInput>[] = [
      { hasStart: false }, { uncounted: ['Wax'] }, { neverRecorded: ['Wax'] }, { belowZero: ['Wax'] }, { noPrice: ['Wax'] }, { unfinished: ['Balm'] },
      { missingCostSales: 1 }, { missingCostSales: 1, unmatchedSales: 1 },
      { sum: yearSum(2026, new Map(), four_), detailedPurchases: 2 },
      { sum: yearSum(2026, new Map(), [{ year: 2026, kind: 'closing', value: 1 }]), itemsEndValue: 5 },
    ];
    for (const over of cases) {
      const c = check(over);
      expect(yearStatus(c, checklist(c)), JSON.stringify(over).slice(0, 80)).toBe('missing');
    }
    const ok = check();
    expect(yearStatus(ok, checklist(ok))).toBe('ready');
    const now = check({ today: '2026-12-21' });
    expect(yearStatus(now, checklist(now))).toBe('sofar');
  });
});
