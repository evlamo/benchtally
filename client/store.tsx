import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { SAMPLE } from '../backend/tab.ts';
import { cents, full, M, money, mulDiv, plain, type Currency } from '../shared/money.ts';
import { belowZero } from '../shared/engine.ts';
import { costRecipe, NO_FEES, payFor, type Costing, type FeeRule, type Pay } from '../shared/recipe.ts';
import { displayUnit, amountText, perOne, toBase, unitName } from '../shared/units.ts';
import type { FeeSet, Item, Recipe, State } from '../shared/types.ts';
import { api, ApiFail, isGone, onGone } from './api.ts';
import { onSaved, show, showing } from './desk.ts';
import { forgetTyping } from './drafts.ts';
import type { Step } from './parts/ui.tsx';
import type { TapeData } from './parts/tape.tsx';

type Load = { status: 'loading' } | { status: 'none' } | { status: 'error'; message: string } | { status: 'ready'; state: State };
interface Store {
  load: Load;
  /** Why the shop on this page is no longer the one saved here, or null. The page keeps showing it until the maker moves on. */
  gone: ApiFail | null;
  refresh: () => Promise<State | null>;
  /** Goes to the maker's own shop, from the sample or from no shop at all. */
  mine: () => Promise<State>;
  /** Leaves a shop that is gone for the one that is here now. */
  moveOn: () => Promise<void>;
}
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [gone, setGone] = useState<ApiFail | null>(null);
  const ready = useRef(false);
  const go = useNavigate();
  const refresh = useCallback(async (): Promise<State | null> => {
    try {
      const s = await api.get<State | { none: true }>('/state');
      ready.current = true;
      if ('none' in s) { setLoad({ status: 'none' }); return null; }
      // An answer that was asked for before this tab went into another shop.
      if (s.shop.mark !== showing()) return null;
      setLoad({ status: 'ready', state: s });
      return s;
    } catch (e) {
      const fail = e instanceof ApiFail ? e : new ApiFail('client', 'Something went wrong.');
      // A page that has only just been opened shows nothing old that has to be explained.
      if (isGone(fail) && !ready.current) { show(undefined); setGone(null); return refresh(); }
      setLoad((old) => (old.status === 'ready' ? old : { status: 'error', message: fail.message }));
      return null;
    }
  }, []);
  const mine = useCallback(async () => {
    const was = showing();
    try {
      if (was?.startsWith(SAMPLE)) { await api.send('POST', '/sample/clear'); forgetTyping(was); }
      await api.send('POST', '/shop');
    } catch (e) {
      // The shop this tab knew was replaced or deleted. This only asks for the way in, so the one that is here now will do.
      if (!(e instanceof ApiFail) || !isGone(e)) throw e;
      show(undefined);
      await api.send('POST', '/shop');
    }
    setGone(null);
    const s = await refresh();
    if (!s) throw new ApiFail('storage', "This browser isn't letting Benchtally save. Turn storage on for this page, or leave the private window, and try again.");
    return s;
  }, [refresh]);
  const moveOn = useCallback(async () => {
    forgetTyping(showing()); show(undefined); setGone(null);
    // A number in the address belongs to the shop that is gone.
    if (/\/\d/.test(location.pathname)) await go('/bench', { replace: true });
    await refresh();
  }, [refresh, go]);
  useEffect(() => { onGone(setGone); void refresh(); }, [refresh]);
  // What another tab saved is shown here too, at once or when this tab is looked at again.
  useEffect(() => {
    let late = false; let left = 0;
    const look = () => { if (document.visibilityState === 'hidden') late = true; else if (ready.current) { late = false; void refresh(); } };
    const seen = () => {
      if (document.visibilityState === 'hidden') left = Date.now();
      else if (late || (left && Date.now() - left > 3000)) look();
    };
    const stop = onSaved(look);
    document.addEventListener('visibilitychange', seen);
    return () => { stop(); document.removeEventListener('visibilitychange', seen); };
  }, [refresh]);
  const value = useMemo(() => ({ load, gone, refresh, mine, moveOn }), [load, gone, refresh, mine, moveOn]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useStore = (): Store => useContext(Ctx)!;

export interface Shop extends State {
  refresh: () => Promise<State | null>;
  byId: Map<number, Item>;
  materials: Item[];
  /** Money in the shop's currency. `fine` keeps four decimals under ten cents. */
  $: (n: number, fine?: boolean) => string;
}
const ShopCtx = createContext<Shop | null>(null);
export function ShopProvider({ state, children }: { state: State; children: ReactNode }) {
  const { refresh } = useStore();
  const value = useMemo((): Shop => ({
    ...state, refresh, byId: new Map(state.items.map((i) => [i.id, i])), materials: state.items.filter((i) => i.kind === 'material' && !i.archived),
    $: (n, fine = false) => money(n, state.shop.currency, { fine }),
  }), [state, refresh]);
  return <ShopCtx.Provider value={value}>{children}</ShopCtx.Provider>;
}
export const useShop = (): Shop => useContext(ShopCtx)!;

export const feeRule = (fees: FeeSet[], id: number | null): FeeRule => fees.find((f) => f.id === id) ?? NO_FEES;

/** `pay` is null while the price or part of the cost is missing: what a sale keeps is not known then. */
export interface View { recipe: Recipe; costing: Costing; fee: FeeRule; pay: Pay | null; tape: TapeData; problems: string[] }

/** Everything a page says about a recipe, worked out in one place with the same code that records a sale. */
export function viewRecipe(recipe: Recipe, s: Pick<State, 'items' | 'fees' | 'shop'>, byId = new Map(s.items.map((i) => [i.id, i]))): View {
  const costing = costRecipe(recipe, byId);
  const fee = feeRule(s.fees, recipe.feeId);
  const sums = recipe.price === null ? null : payFor(costing.each, recipe.price, fee, recipe.postage, recipe.minutes, recipe.makes, s.shop.hourly);
  const problems: string[] = [];
  if (!recipe.lines.length) problems.push('Add what goes in it');
  for (const l of costing.lines) {
    const name = byId.get(l.line.itemId)?.name ?? 'A material';
    if (l.problem === 'price') problems.push(`Add a price for ${name}`);
    if (l.problem === 'weigh') problems.push(`Say what 1 ${unitName(l.line.unit, M)} of ${name} weighs`);
    if (l.problem === 'units') problems.push(`Use a unit of ${byId.get(l.line.itemId)?.dim} for ${name}`);
  }
  if (recipe.price === null) problems.push('Add a selling price');
  if (recipe.minutes === null || recipe.minutes === 0) problems.push('Add your time');
  const timeEach = recipe.minutes ? Math.round((recipe.minutes / recipe.makes) * s.shop.hourly / (60 * M)) : null;
  return {
    recipe, costing, fee, pay: costing.complete ? sums : null, problems,
    tape: { price: recipe.price, materials: costing.each, part: !costing.complete, fees: sums ? sums.fees + sums.postage : recipe.postage, time: sums ? sums.time : timeEach, hourly: s.shop.hourly, currency: s.shop.currency },
  };
}
/** The cost of one, or that it is not known yet. A part of it is never shown as if it were all. */
export const eachText = (v: View, $: Shop['$']): string => (v.costing.complete ? $(v.costing.each, true) : 'Not finished');

/** A loss is said in words, so nobody has to read a minus as one. Less than half a cent is neither. */
export const keptWord = (n: number): 'Kept' | 'Lost' => (cents(n) < 0 ? 'Lost' : 'Kept');
/** A list with a total: each line is a whole cent first, so the total is what adding them by hand gives. */
export const sumCents = (values: number[]): number => values.reduce((a, v) => a + cents(v), 0);

export const perHourText = (n: number | null, currency: Currency): string => (n === null ? 'Add your time' : `${money(n, currency)} an hour`);

/** Batches this material can still cover, for the recipe that needs it most. */
export function batchesLeft(item: Item, recipes: Recipe[], byId: Map<number, Item>): { n: number; recipe: string } | null {
  let worst: { n: number; recipe: string } | null = null;
  for (const r of recipes) {
    const need = costRecipe(r, byId).lines.filter((l) => l.line.itemId === item.id).reduce((a, l) => a + l.qty, 0);
    if (need <= 0) continue;
    const n = Math.max(0, Math.floor(item.onHand / need));
    if (!worst || n < worst.n) worst = { n, recipe: r.name };
  }
  return worst;
}

export const below = (i: Item): boolean => belowZero(i.kind, { q: i.onHand, tracked: i.tracked });
/** A deleted product that still owes stock stays in sight until it is put right. */
export const onShelf = (i: Item): boolean => !i.archived || below(i);

export type Stock = 'uncounted' | 'below' | 'low' | 'fine';
export function stockOf(item: Item, recipes: Recipe[], byId: Map<number, Item>): Stock {
  if (below(item)) return 'below';
  if (!item.tracked) return 'uncounted';
  if (item.kind === 'product') return 'fine';
  if (item.lowAt !== null) return item.onHand <= item.lowAt ? 'low' : 'fine';
  // Bought but never counted: there may be more under the table, so only a mark the maker set can call it low.
  if (!item.known) return 'fine';
  const left = batchesLeft(item, recipes, byId);
  return left && left.n < 2 ? 'low' : 'fine';
}

export const rateText = (item: Item, $: Shop['$']): string => {
  if (!item.price || item.price.qty <= 0) return 'No price yet';
  return `${$(mulDiv(item.price.cost, toBase(M, item.unit), item.price.qty), true)} ${perOne(item.unit)}`;
};

export const pct = (n: number): string => `${plain(n * 100, 2)}%`;

// The steps behind each main figure

export function batchSteps(v: View, byId: Map<number, Item>, $: Shop['$']): Step[] {
  const { recipe, costing } = v; const batch = costing.complete ? $(costing.batch) : 'Part missing'; const $$ = (n: number) => full(n, v.tape.currency);
  return [
    ...costing.lines.map((l): Step => {
      const item = byId.get(l.line.itemId);
      if (l.problem || !item?.price) return { label: item?.name ?? 'Material', work: 'Not worked out yet', value: '?' };
      const unit = displayUnit(l.qty, item.unit);
      return { label: item.name, work: `${amountText(l.qty, unit, 4)}${recipe.waste && item.dim !== 'count' ? ' with waste' : ''} x ${$$(item.price.cost)} / ${amountText(item.price.qty, unit, 4)}`, value: $$(l.cost) };
    }),
    { label: 'One batch', value: batch, strong: true, ...(costing.complete ? {} : { work: `${$(costing.batch)} so far` }) },
    { label: 'Materials for each', value: eachText(v, $), strong: true, ...(costing.complete ? { work: `${$$(costing.batch)} / ${recipe.makes} made` } : {}) },
  ];
}

/** What is kept before the cost of one is rounded, as the pay an hour is worked out from that. */
export const payWork = (p: Pay, currency: Currency): string => `${full(p.kept + cents(p.materials) - p.materials, currency, 6)} x ${p.makes} x 60 / ${plain(p.batchMinutes!)} minutes`;

export function paySteps(v: View, $: Shop['$'], hourly: number): Step[] {
  const { recipe, pay, fee } = v;
  if (!pay || recipe.price === null) return [];
  return [
    { label: 'Selling price', value: $(recipe.price) },
    { label: 'Less materials', value: $(-pay.materials) },
    { label: 'Less selling fees', work: `${plain(fee.pct * 100, 4)}% of ${$(recipe.price)} + ${$(fee.perOrder)} an order + ${$(fee.perItem)} an item`, value: $(-pay.fees) },
    { label: 'Less postage you pay', value: $(-pay.postage) },
    { label: `${keptWord(pay.kept)}, before your time`, value: $(Math.abs(pay.kept)), strong: true },
    ...(pay.minutesEach !== null && pay.perHour !== null ? [
      { label: 'Minutes for each one', work: `${plain(recipe.minutes!, 2)} minutes / ${recipe.makes} made`, value: plain(pay.minutesEach) },
      { label: 'Pay per hour', work: payWork(pay, v.tape.currency), value: $(pay.perHour), strong: true },
      { label: 'Your time on the tape', work: `${plain(recipe.minutes!)} minutes x ${$(hourly)} / 60 / ${recipe.makes} made`, value: $(pay.time!) },
      { label: `${keptWord(pay.keptAfterTime ?? 0)}, after your time`, value: $(Math.abs(pay.keptAfterTime ?? 0)) },
    ] : []),
  ];
}
