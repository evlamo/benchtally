import { mulDiv } from './money.ts';

/** What something costs: `cost` money for `qty` of it. */
export interface Rate { cost: number; qty: number }
export interface Use { item: number; qty: number }

export interface ItemInfo { id: number; kind: 'material' | 'product' }

/** `place` says where in its day an entry stands against that day's counts. A count without one comes last in its day. */
interface Base { key: string; date: string; seq: number; place?: number }
export type Entry = Base & (
  | { type: 'opening' | 'purchase'; item: number; qty: number; value: number }
  | { type: 'price'; item: number; rate: Rate }
  /**
   * incomplete: the recipe had a line that could not be worked out, so the cost is too low.
   * A qty of 0 is a batch that failed completely: its materials are gone and count as thrown away.
   */
  | { type: 'batch'; item: number; qty: number; uses: Use[]; incomplete?: boolean }
  /**
   * auto: a shortage is made from `recipe` first. stock: finished goods may go below zero.
   * none: nothing leaves the shelf and the cost is reported as missing.
   */
  | { type: 'sale'; item: number | null; qty: number; mode: 'auto' | 'stock' | 'none'; recipe: { makes: number; uses: Use[]; incomplete?: boolean } | null }
  | { type: 'waste' | 'gift' | 'personal'; item: number; qty: number }
  | { type: 'count'; item: number; qty: number }
);
export type EntryType = Entry['type'];

export interface Settings {
  /** First day of the shop's records. A starting stock worked out from a count is dated here. */
  recordsStart: string;
  /** Years that start with a typed total, their own or carried over, so counts there are differences, not starting stock. */
  declaredYears: ReadonlySet<number>;
  /** Starting stock found by a count on or after this day is never placed before it, so a locked year cannot move. */
  openingFloor?: string;
  /** Starting stock that was worked out before a year was locked, and stays as it was then. A null value had no price yet. */
  held?: readonly Held[];
}

export interface Held { item: number; date: string; qty: number; value: number | null }

export interface ItemState {
  q: number;
  v: number;
  last: Rate | null;
  /** The entry the last price came from. */
  from?: string;
  /** Bought, counted, made or given a starting amount at least once. */
  tracked: boolean;
  lastCount: string | null;
  /** Whether the maker ever said how much there is, by a count or as starting stock. A purchase alone does not say that. */
  known: boolean;
  /** What is on the shelf has no known value, or only part of it. */
  unpriced?: true;
}

/** More left the shelf than ever arrived. A product counts even if none was ever made. A material nobody has counted or bought is only "not counted yet". */
export const belowZero = (kind: ItemInfo['kind'], s: { q: number; tracked: boolean }): boolean => s.q < 0 && (s.tracked || kind === 'product');

export interface EntryCost {
  /** Cost that left the shelf. Negative for a count that found more than expected. */
  cost: number;
  missing: boolean;
  made?: number;
  /** Quantity expected just before a count, and the gap found. */
  expected?: number;
  gap?: number;
  late?: number;
  uses?: { item: number; qty: number; cost: number }[];
}

export interface YearFlow {
  year: number;
  startValue: number;
  startBelow: number;
  opening: number;
  purchases: number;
  personal: number;
  sold: number;
  waste: number;
  gift: number;
  countDiff: number;
  late: number;
  endValue: number;
  /** Stock used that was never bought or counted, held as a negative value. */
  endBelow: number;
}

export interface TraceRow {
  key: string; date: string; type: EntryType | 'made' | 'used' | 'start';
  qty: number; value: number; q: number; v: number; note?: string;
}

export interface Result {
  items: Map<number, ItemState>;
  costs: Map<string, EntryCost>;
  years: Map<number, YearFlow>;
  /** Starting stock worked out backward from first counts. */
  inferred: Map<number, { date: string; qty: number; value: number }>;
  /** Every item as it stood on the last day of each year in `years` that a later one follows. */
  ends: Map<number, Map<number, ItemState>>;
  trace: TraceRow[];
}

/** Every item as it stood on the last day of `year`. */
export function itemsAtEnd(result: Result, year: number): Map<number, ItemState> {
  let last: number | null = null;
  for (const y of result.years.keys()) { if (y > year) return last === null ? new Map() : result.ends.get(last)!; last = y; }
  return result.items;
}

const RANK: Record<EntryType, number> = {
  opening: 0, purchase: 1, price: 1, batch: 2, sale: 3, waste: 4, gift: 4, personal: 4, count: 5,
};

export function sortEntries(entries: Entry[]): Entry[] {
  // Each count with a place cuts its day in two. On either side the usual order holds.
  const cuts = new Map<string, number[]>();
  for (const e of entries) {
    if (e.type !== 'count' || e.place === undefined) continue;
    const list = cuts.get(e.date); if (list) list.push(e.place); else cuts.set(e.date, [e.place]);
  }
  for (const [date, list] of cuts) cuts.set(date, [...new Set(list)].sort((a, b) => a - b));
  const part = new Map<Entry, number>();
  if (cuts.size) for (const e of entries) {
    const list = cuts.get(e.date);
    // A price holds for its whole day, so a count taken early in the day knows it too.
    if (!list || e.type === 'opening' || e.type === 'price') continue;
    if (e.type === 'count') { part.set(e, e.place === undefined ? list.length * 2 + 1 : list.indexOf(e.place) * 2 + 1); continue; }
    const at = e.place ?? e.seq; let n = 0;
    while (n < list.length && list[n]! < at) n++;
    part.set(e, n * 2);
  }
  return [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (part.size ? (part.get(a) ?? 0) - (part.get(b) ?? 0) : 0) || RANK[a.type] - RANK[b.type] || a.seq - b.seq));
}

/** The items an entry can move on the shelf. */
export function touches(e: Entry): number[] {
  if (e.type === 'price' || e.type === 'opening' || e.item === null) return [];
  if (e.type === 'batch') return [e.item, ...e.uses.map((u) => u.item)];
  if (e.type === 'sale') return e.mode === 'none' ? [] : [e.item, ...(e.mode === 'auto' ? e.recipe?.uses.map((u) => u.item) ?? [] : [])];
  return [e.item];
}

export const yearOf = (date: string): number => Number(date.slice(0, 4));

export function atRate(qty: number, rate: Rate | null): number {
  return rate && rate.qty > 0 ? mulDiv(qty, rate.cost, rate.qty) : 0;
}

/** The same price, give or take what rounding does to it. */
export const sameRate = (a: Rate, b: Rate): boolean => Math.abs(a.cost / a.qty - b.cost / b.qty) <= (b.cost / b.qty) * 0.001;

interface Opening { item: number; date: string; qty: number; value: number }

/** Works out every balance and cost from the entries alone. Same entries in, same answer out. */
export function replay(items: ItemInfo[], entries: Entry[], settings: Settings, traceItem?: number): Result {
  const sorted = sortEntries(entries);
  const kinds = new Map(items.map((i) => [i.id, i.kind]));
  const earliest = earliestRates(sorted);
  const wanted = firstCounts(sorted, kinds, settings);
  const held = (settings.held ?? []).filter((h) => kinds.has(h.item));
  let openings: Opening[] = held.map((h) => ({ item: h.item, date: h.date, qty: h.qty, value: h.value ?? atRate(h.qty, earliest.get(h.item) ?? null) }));
  if (wanted.size > 0) {
    // Without any starting stock, as before the lock, so that holding some of it moves nothing else.
    const first = run(items, sorted, earliest, [], wanted);
    openings = [...openings, ...[...wanted.entries()].flatMap(([item, w]) => {
      const before = first.before.get(w.key);
      if (before === undefined) return [];
      const qty = Math.max(0, w.counted - before);
      return qty === 0 ? [] : [{ item, date: w.date, qty, value: atRate(qty, earliest.get(item) ?? null) }];
    })];
  }
  const out = run(items, sorted, earliest, openings, new Map(), traceItem, true);
  return {
    items: out.items, costs: out.costs, years: out.years, ends: out.ends, trace: out.trace,
    inferred: new Map(openings.map((o) => [o.item, { date: o.date, qty: o.qty, value: o.value }])),
  };
}

/** The starting stock worked out up to the end of `year`, to hold from the moment that year is locked. */
export function heldThrough(year: number, entries: Entry[], result: Result): Held[] {
  const priced = earliestRates(sortEntries(entries));
  return [...result.inferred].filter(([, o]) => yearOf(o.date) <= year)
    .map(([item, o]) => ({ item, date: o.date, qty: o.qty, value: priced.has(item) ? o.value : null })).sort((a, b) => a.item - b.item);
}

function earliestRates(sorted: Entry[]): Map<number, Rate> {
  const found = new Map<number, Rate>();
  for (const e of sorted) {
    if ((e.type === 'purchase' || e.type === 'opening') && e.qty > 0 && !found.has(e.item)) found.set(e.item, { cost: e.value, qty: e.qty });
    if (e.type === 'price' && !found.has(e.item)) found.set(e.item, e.rate);
  }
  return found;
}

function firstCounts(sorted: Entry[], kinds: Map<number, string>, settings: Settings) {
  const opened = new Set<number>();
  const touched = new Map<number, string>();
  const wanted = new Map<number, { key: string; date: string; counted: number }>();
  for (const e of sorted) if (e.type === 'opening') opened.add(e.item);
  for (const h of settings.held ?? []) opened.add(h.item);
  const touch = (item: number, date: string) => { if (!touched.has(item)) touched.set(item, date); };
  for (const e of sorted) {
    if (e.type === 'count') {
      const isFirst = !wanted.has(e.item) && !opened.has(e.item);
      // Finished goods the app has already been tracking are a difference, not starting stock.
      const eligible = kinds.get(e.item) === 'material' || !touched.has(e.item);
      if (isFirst && eligible) {
        let date = touched.get(e.item) ?? e.date;
        if (settings.recordsStart < date) date = settings.recordsStart;
        // A count inside the locked years was there when they were locked, so its stock stays where it was.
        if (settings.openingFloor && date < settings.openingFloor && e.date >= settings.openingFloor) date = settings.openingFloor;
        if (date > e.date) date = e.date;
        // Stock worked out here would sit in every year from where it lands to the count. A total declared for any of them already holds it.
        if (!declaredBetween(settings.declaredYears, yearOf(date), yearOf(e.date))) wanted.set(e.item, { key: e.key, date, counted: e.qty });
      }
      opened.add(e.item);
      touch(e.item, e.date);
    } else if (e.type !== 'price' && e.item !== null) {
      if (e.type !== 'batch' || e.qty > 0) touch(e.item, e.date);
      const uses = e.type === 'batch' ? e.uses : e.type === 'sale' && e.mode === 'auto' ? e.recipe?.uses : undefined;
      for (const use of uses ?? []) touch(use.item, e.date);
    }
  }
  return wanted;
}

const declaredBetween = (years: ReadonlySet<number>, from: number, to: number): boolean => {
  for (const y of years) if (y >= from && y <= to) return true;
  return false;
};

function run(
  items: ItemInfo[], sorted: Entry[], earliest: Map<number, Rate>, openings: Opening[],
  watch: Map<number, { key: string }>, traceItem?: number, keepEnds = false,
) {
  const ends = new Map<number, Map<number, ItemState>>();
  const states = new Map<number, ItemState>();
  // What on the shelf, and which latest price, holds only part of its cost. It stays that way until the stock is used up.
  const partStock = new Set<number>(); const partRate = new Set<number>();
  for (const i of items) states.set(i.id, { q: 0, v: 0, last: null, tracked: false, lastCount: null, known: false });
  const costs = new Map<string, EntryCost>();
  const years = new Map<number, YearFlow>();
  const before = new Map<string, number>();
  const trace: TraceRow[] = [];
  const watched = new Set([...watch.values()].map((w) => w.key));
  const starts = [...openings].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.item - b.item));
  let nextStart = 0;
  let flow: YearFlow | null = null;

  const state = (id: number): ItemState => {
    let s = states.get(id);
    if (!s) { s = { q: 0, v: 0, last: null, tracked: false, lastCount: null, known: false }; states.set(id, s); }
    return s;
  };
  const totals = (): [number, number] => {
    let above = 0; let below = 0;
    for (const s of states.values()) if (s.v >= 0) above += s.v; else below += s.v;
    return [above, below];
  };
  const mark = () => { if (keepEnds) for (const [id, s] of states) { if (s.q > 0 && partStock.has(id)) s.unpriced = true; else delete s.unpriced; } };
  const close = () => { if (flow) [flow.endValue, flow.endBelow] = totals(); };
  const open = (year: number): YearFlow => {
    if (flow && flow.year === year) return flow;
    if (flow) {
      close(); mark();
      const shelf = keepEnds ? new Map([...states].map(([id, s]) => [id, { ...s }])) : null;
      if (shelf) ends.set(flow.year, shelf);
      for (let y = flow.year + 1; y < year; y++) { years.set(y, blank(y, flow.endValue, flow.endBelow)); if (shelf) ends.set(y, shelf); }
    }
    const [above, below] = totals();
    flow = blank(year, above, below);
    years.set(year, flow);
    return flow;
  };
  const note = (e: { key: string; date: string }, type: TraceRow['type'], item: number, qty: number, value: number) => {
    if (item !== traceItem) return;
    const s = state(item);
    trace.push({ key: e.key, date: e.date, type, qty, value, q: s.q, v: s.v });
  };
  const rateFor = (id: number, s: ItemState): Rate | null => s.last ?? earliest.get(id) ?? null;
  /** Whether the price for what is not on the shelf is unknown, or known to be too low. */
  const unsure = (id: number, s: ItemState): boolean => rateFor(id, s) === null || (s.last !== null && partRate.has(id));

  /** Takes stock at average cost. Anything beyond what is on hand is costed at the last known price. */
  const take = (id: number, qty: number): { cost: number; missing: boolean } => {
    const s = state(id);
    if (qty <= 0) return { cost: 0, missing: false };
    let cost: number;
    let missing = s.q > 0 && partStock.has(id);
    if (qty <= s.q) {
      cost = qty === s.q ? s.v : mulDiv(s.v, qty, s.q);
    } else {
      const have = Math.max(0, s.q);
      missing ||= unsure(id, s);
      cost = (s.q > 0 ? s.v : 0) + atRate(qty - have, rateFor(id, s));
    }
    s.q -= qty;
    s.v -= cost;
    if (s.q <= 0) partStock.delete(id);
    return { cost, missing };
  };
  /** Adds stock. Returns the correction needed when it arrives after the shelf went below zero. `part`: its value is only some of what it cost. */
  const receive = (id: number, qty: number, value: number, part = false, from?: string): number => {
    const s = state(id);
    s.tracked = true;
    // Stock with no price at all says nothing about what the next one costs.
    if (qty > 0 && !(part && value === 0)) { s.last = { cost: value, qty }; if (from) s.from = from; if (part) partRate.add(id); else partRate.delete(id); }
    if (part && s.q + qty > 0) partStock.add(id);
    if (s.q < 0) {
      const q = s.q + qty;
      const v = qty > 0 ? mulDiv(q, value, qty) : s.v + value;
      const late = s.v + value - v;
      s.q = q; s.v = v;
      return late;
    }
    s.q += qty; s.v += value;
    return 0;
  };
  const make = (e: { key: string; date: string }, item: number, qty: number, uses: Use[], part = false) => {
    const used: { item: number; qty: number; cost: number }[] = [];
    let total = 0; let missing = part;
    for (const use of uses) {
      const t = take(use.item, use.qty);
      total += t.cost;
      missing ||= t.missing;
      used.push({ item: use.item, qty: use.qty, cost: t.cost });
      note(e, 'used', use.item, -use.qty, -t.cost);
    }
    const late = qty > 0 ? receive(item, qty, total, missing) : 0;
    if (qty > 0) note(e, 'made', item, qty, total - late);
    return { used, total, missing, late };
  };
  const placeStarts = (through: string) => {
    while (nextStart < starts.length && starts[nextStart]!.date <= through) {
      const o = starts[nextStart++]!;
      const f = open(yearOf(o.date));
      f.late += receive(o.item, o.qty, o.value, !earliest.has(o.item));
      f.opening += o.value;
      note({ key: `start-${o.item}`, date: o.date }, 'start', o.item, o.qty, o.value);
    }
  };

  for (const e of sorted) {
    placeStarts(e.date);
    if (e.type === 'price') {
      if (e.rate.qty > 0) { const s = state(e.item); s.last = e.rate; s.from = e.key; partRate.delete(e.item); }
      note(e, 'price', e.item, 0, 0);
      continue;
    }
    const f = open(yearOf(e.date));
    switch (e.type) {
      case 'opening':
      case 'purchase': {
        const late = receive(e.item, e.qty, e.value, false, e.key);
        f.late += late;
        if (e.type === 'opening') states.get(e.item)!.known = true;
        if (e.type === 'opening') f.opening += e.value; else f.purchases += e.value;
        costs.set(e.key, { cost: e.value, missing: false, late });
        note(e, e.type, e.item, e.qty, e.value - late);
        break;
      }
      case 'batch': {
        const m = make(e, e.item, e.qty, e.uses, e.incomplete);
        f.late += m.late;
        if (e.qty === 0) f.waste += m.total;
        costs.set(e.key, { cost: m.total, missing: m.missing, uses: m.used, late: m.late });
        break;
      }
      case 'sale': {
        if (e.mode === 'none' || e.item === null) {
          costs.set(e.key, { cost: 0, missing: true });
          break;
        }
        const s = state(e.item);
        const short = e.qty - Math.max(0, s.q);
        let made = 0; let missing = false;
        let used: EntryCost['uses'];
        let late = 0;
        if (short > 0 && e.mode === 'auto' && e.recipe && e.recipe.makes > 0) {
          const makes = e.recipe.makes;
          const m = make(e, e.item, short, e.recipe.uses.map((use) => ({ item: use.item, qty: mulDiv(use.qty, short, makes) })), e.recipe.incomplete);
          made = short; missing = m.missing; used = m.used; late = m.late;
          f.late += late;
        }
        if (e.qty > s.q && !rateFor(e.item, s) && e.recipe && e.recipe.makes > 0) {
          // Never made and never priced: the recipe is the best known cost.
          s.last = { cost: e.recipe.uses.reduce((a, use) => a + atRate(use.qty, rateFor(use.item, state(use.item))), 0), qty: e.recipe.makes };
          if (e.recipe.incomplete || e.recipe.uses.some((use) => unsure(use.item, state(use.item)))) partRate.add(e.item);
        }
        const t = take(e.item, e.qty);
        f.sold += t.cost;
        costs.set(e.key, { cost: t.cost, missing: missing || t.missing, made, uses: used, late });
        note(e, 'sale', e.item, -e.qty, -t.cost);
        break;
      }
      case 'waste':
      case 'gift':
      case 'personal': {
        const t = take(e.item, e.qty);
        f[e.type] += t.cost;
        costs.set(e.key, { cost: t.cost, missing: t.missing });
        note(e, e.type, e.item, -e.qty, -t.cost);
        break;
      }
      case 'count': {
        const s = state(e.item);
        if (watched.has(e.key)) before.set(e.key, s.q);
        const expected = s.q;
        const gap = e.qty - s.q;
        const was = s.v;
        let missing = false;
        if (gap < 0 && s.q > 0) {
          missing = take(e.item, -gap).missing;
        } else if (gap !== 0 || s.q < 0) {
          const rate = rateFor(e.item, s);
          missing = e.qty > 0 && (s.q > 0 ? partStock.has(e.item) : unsure(e.item, s));
          if (missing) partStock.add(e.item);
          s.v = s.q > 0 ? s.v + mulDiv(s.v, gap, s.q) : atRate(e.qty, rate);
          s.q = e.qty;
        }
        const cost = was - s.v;
        s.tracked = true;
        s.lastCount = e.date; s.known = true;
        f.countDiff += cost;
        costs.set(e.key, { cost, missing, expected, gap });
        note(e, 'count', e.item, gap, -cost);
        break;
      }
    }
  }
  placeStarts('9999');
  close(); mark();
  return { items: states, costs, years, ends, before, trace };
}

const blank = (year: number, startValue: number, startBelow: number): YearFlow => ({
  year, startValue, startBelow, opening: 0, purchases: 0, personal: 0, sold: 0, waste: 0, gift: 0,
  countDiff: 0, late: 0, endValue: startValue, endBelow: startBelow,
});
