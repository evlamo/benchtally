import type { YearFlow } from './engine.ts';
import { cents } from './money.ts';

export type LumpKind = 'opening' | 'purchases' | 'personal' | 'closing';
export const LUMP_KINDS: LumpKind[] = ['opening', 'purchases', 'personal', 'closing'];
export type Lumps = Record<LumpKind, number | null> & { extraOk: boolean };
export interface Lump { year: number; kind: LumpKind; value: number; extraOk?: boolean }

export interface YearSum {
  year: number;
  start: number;
  purchases: number;
  personal: number;
  end: number;
  /** Stock used that was never bought or counted. Zero once everything has been counted. */
  unrecorded: number;
  cost: number;
  other: {
    sold: number; waste: number; gift: number; countDiff: number; late: number; lumps: number; cost: number;
    /** What rounding each line to the cent leaves over. Missing from years locked by early versions. */
    rounding?: number;
  };
  lumps: Partial<Record<LumpKind, number>>;
  /** True when the first and second sums agree exactly, before any rounding. */
  matches: boolean;
}

/** The stock a year starts with as one typed total: its own start value, or else the end value typed for the year before. */
export interface Declared { value: number; carried: boolean }

/** Every year that starts with such a total. The sums, the first counts and the checklist all read this one answer. */
export function declaredStarts(lumps: Lump[]): Map<number, Declared> {
  const out = new Map<number, Declared>();
  for (const l of lumps) if (l.kind === 'closing') out.set(l.year + 1, { value: l.value, carried: true });
  for (const l of lumps) if (l.kind === 'opening') out.set(l.year, { value: l.value, carried: false });
  return out;
}

/**
 * A typed end value becomes the next year's start value unless that year has its own.
 * Both sums come from separate parts of the replay, which is why showing both means something.
 * Every line is a whole cent and the total is the sum of the lines, so the page adds up by hand.
 */
export function yearSum(year: number, flows: Map<number, YearFlow>, lumps: Lump[], declared: ReadonlyMap<number, Declared> = declaredStarts(lumps)): YearSum {
  const flow = flows.get(year) ?? carried(year, flows);
  const typed: Partial<Record<LumpKind, number>> = {};
  for (const l of lumps) if (l.year === year) typed[l.kind] = l.value;
  const lumpStart = declared.get(year)?.value ?? 0;
  const lumpBuys = typed.purchases ?? 0;
  const lumpOwn = typed.personal ?? 0;
  const lumpEnd = typed.closing ?? 0;

  const exact = {
    start: flow.startValue + flow.opening + lumpStart, purchases: flow.purchases + lumpBuys, personal: flow.personal + lumpOwn,
    end: flow.endValue + lumpEnd, unrecorded: flow.startBelow - flow.endBelow,
  };
  const lumpNet = lumpStart + lumpBuys - lumpOwn - lumpEnd;
  const matches = exact.start + exact.purchases + exact.unrecorded - exact.personal - exact.end === flow.sold + flow.waste + flow.gift + flow.countDiff + flow.late + lumpNet;

  const start = cents(exact.start); const purchases = cents(exact.purchases); const personal = cents(exact.personal);
  const end = cents(exact.end); const unrecorded = cents(exact.unrecorded);
  const cost = start + purchases + unrecorded - personal - end;
  const lines = { sold: cents(flow.sold), waste: cents(flow.waste), gift: cents(flow.gift), countDiff: cents(flow.countDiff), late: cents(flow.late), lumps: cents(lumpNet) };
  const added = lines.sold + lines.waste + lines.gift + lines.countDiff + lines.late + lines.lumps;
  // A real mismatch is never hidden as rounding.
  const rounding = matches ? cost - added : 0;
  const other = { ...lines, rounding, cost: added + rounding };
  return { year, start, purchases, personal, end, unrecorded, cost, other, lumps: typed, matches };
}

function carried(year: number, flows: Map<number, YearFlow>): YearFlow {
  const earlier = [...flows.values()].filter((f) => f.year < year).sort((a, b) => b.year - a.year)[0];
  const v = earlier?.endValue ?? 0;
  const b = earlier?.endBelow ?? 0;
  return {
    year, startValue: v, startBelow: b, opening: 0, purchases: 0, personal: 0, sold: 0, waste: 0, gift: 0,
    countDiff: 0, late: 0, endValue: v, endBelow: b,
  };
}

export interface CheckItem { id: string; blocking: boolean; text: string; detail?: string; to: string; action: string }

export interface CheckInput {
  year: number;
  today: string;
  sum: YearSum;
  empty: boolean;
  hasStart: boolean;
  /** The totals typed for this year, with the starting stock it carried over. */
  declared?: { start: number; purchases: number | undefined; end: number | undefined };
  uncounted: string[];
  neverRecorded: string[];
  belowZero: string[];
  noPrice: string[];
  /** Some of `noPrice` is stock on the shelf at the end of the year. */
  unpricedStock?: boolean;
  /** Products with a batch whose recipe had a line that could not be worked out. */
  unfinished: string[];
  /** Entries from before the first day of records, which is `start`. Starting stock does not count for them. */
  early: number;
  start: string;
  missingCostSales: number;
  unmatchedSales: number;
  detailedPurchases: number;
  extraOk: boolean;
  itemsEndValue: number;
}

const list = (names: string[]): string => (names.length <= 3 ? names.join(', ') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`);
const s = (n: number): string => (n === 1 ? '' : 's');

export function checklist(c: CheckInput): CheckItem[] {
  const out: CheckItem[] = [];
  const add = (id: string, text: string, to: string, action: string, detail?: string, blocking = true) => out.push({ id, blocking, text, detail, to, action });
  if (c.empty) return out;
  if (!c.hasStart) add('start', `Say what you had on the shelf at the start of ${c.year}.`, '#catch-up', 'Add starting value', 'If you started with nothing, enter 0.');
  const typed = c.declared ?? { start: c.sum.lumps.opening ?? 0, purchases: c.sum.lumps.purchases, end: c.sum.lumps.closing };
  if (typed.end === undefined) {
    if (c.neverRecorded.length) add('never', `${c.neverRecorded.length} material${s(c.neverRecorded.length)} used but never bought or counted.`, '/count', 'Count the shelf', list(c.neverRecorded));
    if (c.uncounted.length) add('uncounted', `${c.uncounted.length} item${s(c.uncounted.length)} not counted in December ${c.year}.`, '/count', 'Count the shelf', list(c.uncounted));
    // Without an end value, all of a typed total counts as used up.
    if ((typed.purchases !== undefined || typed.start > 0) && c.itemsEndValue === 0 && !c.uncounted.length) add('end', `Say what was left at the end of ${c.year}.`, '#catch-up', 'Add end value', 'Type one total, or count the shelf.');
  } else if (c.itemsEndValue > 0) {
    add('endtwice', 'You typed an end value and the shelf also has counted stock. The two are being added together.', '#catch-up', 'Keep only one', 'Remove the typed end value if the shelf count covers everything.');
  }
  if (c.belowZero.length) add('below', `${c.belowZero.length} item${s(c.belowZero.length)} below zero, so a purchase or batch is missing.`, '/shelf?show=below', 'See them', list(c.belowZero));
  if (c.noPrice.length) add('price', c.unpricedStock ? `${c.noPrice.length} item${s(c.noPrice.length)} with no price, so stock counts for too little.` : `${c.noPrice.length} material${s(c.noPrice.length)} used with no price.`, '/shelf?show=noprice', 'Add prices', list(c.noPrice));
  if (c.unfinished.length) add('unfinished', `${c.unfinished.length} product${s(c.unfinished.length)} with a batch recorded before its recipe was finished.`, '/recipes', 'Finish the recipe', list(c.unfinished));
  if (c.early) add('early', `${c.early === 1 ? 'One entry is' : `${c.early} entries are`} from before ${c.start}, the first day of your records.`, '/settings', 'Start your records earlier', 'Your starting stock is left out of what they cost.');
  if (c.unmatchedSales) add('unmatched', `${c.unmatchedSales} sold item${s(c.unmatchedSales)} not matched to a recipe.`, '/sales?show=unmatched', 'Match them');
  if (c.missingCostSales > c.unmatchedSales) add('nocost', `${c.missingCostSales - c.unmatchedSales} sold item${s(c.missingCostSales - c.unmatchedSales)} with no cost worked out.`, '/sales?show=missing', 'See them');
  if (typed.purchases !== undefined && c.detailedPurchases > 0 && !c.extraOk) {
    add('twice', 'You typed a purchase total and also recorded purchases one by one. They may be counted twice.', '#catch-up', 'Check the total', 'Remove the typed total, or confirm it leaves out the recorded ones.');
  }
  if (c.year >= Number(c.today.slice(0, 4))) add('open', `${c.year} isn't over yet. Come back after December 31 to finish.`, '', '', undefined, false);
  return out;
}

export type YearStatus = 'empty' | 'missing' | 'sofar' | 'ready';
export function yearStatus(c: CheckInput, items: CheckItem[]): YearStatus {
  if (c.empty) return 'empty';
  if (items.some((i) => i.blocking)) return 'missing';
  return c.year >= Number(c.today.slice(0, 4)) ? 'sofar' : 'ready';
}
