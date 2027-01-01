import type { Effect } from './types.ts';

/** Whether an entry changes numbers from before by enough to be shown before it is saved: past sales, stock below zero, or the cost of goods of another year. */
export const needsLook = (e: Effect, today: string): boolean => e.salesChanged > 0 || e.below.length > 0 || e.years.some((y) => y.year !== Number(today.slice(0, 4)));

/** The same question for a file of sales. New sales always add to a year, so only a past sale that changes, or an earlier year that had a cost, counts. */
export const movesPast = (e: Effect, today: string): boolean => e.salesChanged > 0 || e.years.some((y) => y.before !== 0 && y.year !== Number(today.slice(0, 4)));

/** Spells a value out the same way whatever order its keys are in, so two entries can be compared. */
const spell = (v: unknown): string => JSON.stringify(v ?? null, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export interface Merged<T> {
  /** The entry to save. Where both changed the same thing, it holds the one asked for. */
  entry: T;
  /** Fields somebody else changed that this edit left alone. */
  kept: string[];
  /** Fields both changed, to different things. */
  clash: string[];
}

type Row = Record<string, unknown>;
const rowsOf = (v: unknown): Row[] | null => (Array.isArray(v) && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? v as Row[] : null);
/** What a line is about and what its numbers count in. If either edit touched these, the two can't be mixed. */
const ABOUT = ['itemId', 'recipeId', 'label', 'unit', 'size'];

/** Lines changed in different places, such as a price here and a quantity there. Null when they can't be put together safely. */
function mergeLines(was: unknown, mine: unknown, now: unknown): Row[] | null {
  const [a, b, c] = [rowsOf(was), rowsOf(mine), rowsOf(now)];
  if (!a || !b || !c || a.length !== b.length || a.length !== c.length) return null;
  const out: Row[] = [];
  for (const [i, line] of a.entries()) {
    if (ABOUT.some((k) => spell(line[k]) !== spell(b[i]![k]) || spell(line[k]) !== spell(c[i]![k]))) return null;
    const both = mergeEdit<Row>(line, b[i]!, c[i]!);
    if (both.clash.length) return null;
    out.push(both.entry);
  }
  return out;
}

/**
 * Puts one person's edit on top of what has been saved since they opened it.
 * `was` is the entry as they saw it, `mine` is what they send, and `now` is what is saved.
 * Only what they changed is written, so a form left open in another tab never undoes a later change.
 */
export function mergeEdit<T extends object>(was: Partial<T>, mine: Partial<T>, now: T, settle: 'mine' | 'saved' = 'saved'): Merged<T> {
  const out: Merged<T> = { entry: { ...now }, kept: [], clash: [] };
  for (const key of Object.keys(mine) as (keyof T & string)[]) {
    // A fee is either a set or a typed amount. The two are one choice.
    if (key === 'feeId') continue;
    const keys = (key === 'fee' ? ['feeId', 'fee'] : [key]) as (keyof T)[];
    const of = (e: Partial<T>) => spell(keys.map((k) => e[k]));
    const [then, sent, saved] = [of(was), of(mine), of(now)];
    if (sent === saved) continue;
    if (sent === then) { out.kept.push(key); continue; }
    if (saved !== then && keys.length === 1) {
      const lines = mergeLines(was[key], mine[key], now[key]);
      if (lines) { out.entry[key] = lines as T[typeof key]; out.kept.push(key); continue; }
    }
    if (saved !== then) out.clash.push(key);
    if (saved === then || settle === 'mine') for (const k of keys) out.entry[k] = mine[k]!;
  }
  return out;
}

const LONG = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
/** Jan 1, 2027. The day only, whatever the clock of the device. */
export const longDay = (d: string): string => LONG.format(new Date(`${d}T00:00:00Z`));
