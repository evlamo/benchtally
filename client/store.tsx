import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { M, money, mulDiv, plain, type Currency } from '../shared/money.ts';
import { belowZero } from '../shared/engine.ts';
import { costRecipe, NO_FEES, payFor, type Costing, type FeeRule, type Pay } from '../shared/recipe.ts';
import { amountText, perOne, toBase, unitName } from '../shared/units.ts';
import type { FeeSet, Item, Recipe, State } from '../shared/types.ts';
import { api, ApiFail } from './api.ts';
import type { Step } from './parts/ui.tsx';
import type { TapeData } from './parts/tape.tsx';

type Load = { status: 'loading' } | { status: 'none'; local: boolean } | { status: 'error'; message: string } | { status: 'ready'; state: State };
interface Store { load: Load; refresh: () => Promise<State | null>; ensure: () => Promise<State>; mine: () => Promise<State> }
const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const refresh = useCallback(async () => {
    try {
      const s = await api.get<State | { none: true; local: boolean }>('/state');
      if ('none' in s) { setLoad({ status: 'none', local: s.local }); return null; }
      setLoad({ status: 'ready', state: s });
      return s;
    } catch (e) {
      const message = e instanceof ApiFail ? e.message : 'Something went wrong.';
      setLoad((old) => (old.status === 'ready' ? old : { status: 'error', message }));
      return null;
    }
  }, []);
  /** Starts a guest shop the first time something has to be saved. */
  const ensure = useCallback(async () => {
    const now = await refresh();
    if (now) return now;
    await api.send('POST', '/guest');
    const s = await refresh();
    if (!s) throw new ApiFail('cookies', 'Your browser is blocking cookies, so work can\'t be saved. Allow cookies for this site and try again.');
    return s;
  }, [refresh]);
  /** Same, but never the sample shop, so real work cannot land in it. */
  const mine = useCallback(async () => {
    const now = await ensure();
    if (!now.shop.sample) return now;
    await api.send('POST', '/sample/clear');
    return ensure();
  }, [ensure]);
  useEffect(() => { void refresh(); }, [refresh]);
  // Coming back to a tab that was left open shows what was recorded somewhere else in the meantime.
  useEffect(() => {
    let left = 0;
    const seen = () => {
      if (document.visibilityState === 'hidden') { left = Date.now(); return; }
      if (left && Date.now() - left > 3000) api.get<State | { none: true }>('/state').then((s) => { if (!('none' in s)) setLoad((old) => (old.status === 'ready' && old.state.shop.id === s.shop.id ? { status: 'ready', state: s } : old)); }, () => {});
    };
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, []);
  const value = useMemo(() => ({ load, refresh, ensure, mine }), [load, refresh, ensure, mine]);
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

/** Everything a page says about a recipe, worked out in one place with the same code the server uses. */
export function viewRecipe(recipe: Recipe, s: Pick<State, 'items' | 'fees' | 'shop'>, byId = new Map(s.items.map((i) => [i.id, i]))): View {
  const costing = costRecipe(recipe, byId);
  const fee = feeRule(s.fees, recipe.feeId);
  const sums = recipe.price === null ? null : payFor(costing.each, recipe.price, fee, recipe.postage, recipe.minutes, recipe.makes, s.shop.hourly);
  const problems: string[] = [];
  if (!recipe.lines.length) problems.push('Add what goes in it');
  for (const l of costing.lines) {
    const name = byId.get(l.line.itemId)?.name ?? 'A material';
    if (l.problem === 'price') problems.push(`Add a price for ${name}`);
    if (l.problem === 'weigh') problems.push(`${name} needs a weight for 1 ${unitName(l.line.unit, M)}`);
    if (l.problem === 'units') problems.push(`${name} is bought by ${byId.get(l.line.itemId)?.dim} but used by another kind of unit`);
  }
  if (recipe.price === null) problems.push('Add a selling price');
  if (recipe.minutes === null || recipe.minutes === 0) problems.push('Add your time');
  const timeEach = recipe.minutes ? Math.round((recipe.minutes / recipe.makes) * s.shop.hourly / (60 * M)) : null;
  return {
    recipe, costing, fee, pay: costing.complete ? sums : null, problems,
    tape: { price: recipe.price, materials: costing.each, part: !costing.complete, fees: sums ? sums.fees + sums.postage : recipe.postage, time: sums ? sums.time : timeEach, currency: s.shop.currency },
  };
}
/** The cost of one, or that it is not known yet. A part of it is never shown as if it were all. */
export const eachText = (v: View, $: Shop['$']): string => (v.costing.complete ? $(v.costing.each, true) : 'Not finished');

export const perHourText = (n: number | null, currency: Currency): string => (n === null ? 'Add your time' : `${money(n, currency)} an hour`);

/** Batches this material can still cover, for the working recipe that needs it most. */
export function batchesLeft(item: Item, recipes: Recipe[], byId: Map<number, Item>): { n: number; recipe: string } | null {
  let worst: { n: number; recipe: string } | null = null;
  for (const r of recipes) {
    if (r.status !== 'working') continue;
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
  const { recipe, costing } = v; const batch = costing.complete ? $(costing.batch) : 'Part missing';
  return [
    ...costing.lines.map((l): Step => {
      const item = byId.get(l.line.itemId);
      if (l.problem || !item?.price) return { label: item?.name ?? 'Material', work: 'Not worked out yet', value: '?' };
      return { label: item.name, work: `${amountText(l.qty, item.unit, 4)}${recipe.waste && item.dim !== 'count' ? ' with waste' : ''} x ${$(item.price.cost)} / ${amountText(item.price.qty, item.unit, 4)}`, value: $(l.cost, true) };
    }),
    { label: 'One batch', value: batch, strong: true, ...(costing.complete ? {} : { work: `${$(costing.batch)} so far` }) },
    { label: 'Each', value: eachText(v, $), strong: true, ...(costing.complete ? { work: `${batch} / ${recipe.makes} made` } : {}) },
  ];
}

export function paySteps(v: View, $: Shop['$'], hourly: number): Step[] {
  const { recipe, pay, fee } = v;
  if (!pay || recipe.price === null) return [];
  return [
    { label: 'Selling price', value: $(recipe.price) },
    { label: 'Less materials', value: $(-pay.materials) },
    { label: 'Less selling fees', work: `${pct(fee.pct)} of ${$(recipe.price)} + ${$(fee.perOrder)} an order + ${$(fee.perItem)} an item`, value: $(-pay.fees) },
    { label: 'Less postage you pay', value: $(-pay.postage) },
    { label: 'Kept, before your time', value: $(pay.kept), strong: true },
    ...(pay.minutesEach !== null && pay.perHour !== null ? [
      { label: 'Minutes for each one', work: `${plain(recipe.minutes!, 2)} minutes / ${recipe.makes} made`, value: plain(pay.minutesEach, 2) },
      { label: 'Pay per hour', work: `${$(pay.kept)} x 60 / ${plain(pay.minutesEach, 2)} minutes`, value: $(pay.perHour), strong: true },
      { label: 'Your time on the tape', work: `${plain(pay.minutesEach, 2)} minutes at ${$(hourly)} an hour`, value: $(pay.time!) },
      { label: 'Kept, after your time', value: $(pay.keptAfterTime) },
    ] : []),
  ];
}
