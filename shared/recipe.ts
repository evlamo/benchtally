import { CENT, M, cents, mulDiv } from './money.ts';
import { atRate, type Rate, type Use } from './engine.ts';
import { convertDim, toBase, unit, type Density, type Dim } from './units.ts';

export interface FeeRule {
  /** Millionths, so 9.5% is 95,000. */
  pct: number;
  perOrder: number;
  perItem: number;
}

export const NO_FEES: FeeRule = { pct: 0, perOrder: 0, perItem: 0 };

/** Selling fees on one order, in whole cents as a shop charges them. `total` is what the buyer paid, without sales tax. */
export function orderFees(total: number, items: number, fee: FeeRule): number {
  return cents(mulDiv(Math.max(0, total), fee.pct, M) + fee.perOrder + fee.perItem * items);
}

/** Names in a sentence: "one", "one and two", "one, two and three". */
export const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '');

/** Says which recipes are left without fees when their set of fees is deleted. */
export const losesFees = (names: string[]): string => {
  const said = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} others`] : names;
  return names.length ? `${listed(said)} ${names.length > 1 ? 'use' : 'uses'} these fees and would have none.` : 'No recipe uses these fees.';
};

/** What a recipe says, as text. A copy that was opened before someone else changed it reads differently. */
export const recipeMark = (r: RecipeLike & { name: string; feeId: number | null; note: string }): string =>
  JSON.stringify([r.name, r.makes, r.waste, r.minutes, r.price, r.postage, r.feeId, r.note, r.lines.map((l) => [l.itemId, l.amount, l.unit])]);

/**
 * The fees and postage an order starts with, taken from the recipes sold in it. An order is one parcel and is charged
 * once, so a mixed order uses the fees of its first product and the highest postage. `mixed` says that rule decided something.
 */
export function orderDefaults(recipes: { feeId: number | null; postage: number }[], usualFee: number | null): { feeId: number | null; postage: number; mixed: boolean } {
  const first = recipes[0];
  return {
    feeId: first ? first.feeId : usualFee,
    postage: Math.max(0, ...recipes.map((r) => r.postage)),
    mixed: recipes.some((r) => r.feeId !== first!.feeId || r.postage !== first!.postage),
  };
}

export interface MaterialLike { id: number; dim: Dim; density: Density | null; price: Rate | null; name: string }
export interface LineLike { itemId: number; amount: number; unit: string }

export type LineProblem = 'units' | 'weigh' | 'price';

/** Amount of one recipe line in the material's own kind of unit, or why it cannot be worked out. */
export function lineQty(line: LineLike, material: MaterialLike): { qty: number } | { problem: LineProblem } {
  const dim = unit(line.unit).dim;
  const qty = convertDim(toBase(line.amount, line.unit), dim, material.dim, material.density);
  if (qty !== null) return { qty };
  const weighable = (dim === 'weight' && material.dim === 'volume') || (dim === 'volume' && material.dim === 'weight');
  return { problem: weighable ? 'weigh' : 'units' };
}

export interface RecipeLike {
  lines: LineLike[];
  /** Whole pieces a batch makes. */
  makes: number;
  /** Millionths, so 5% is 50,000. */
  waste: number;
  /** Millionths of a minute for the whole batch, or null when not entered. */
  minutes: number | null;
  price: number | null;
  postage: number;
}

export interface CostedLine { line: LineLike; qty: number; cost: number; problem: LineProblem | null }
export interface Costing {
  lines: CostedLine[];
  batch: number;
  each: number;
  /** False when a price or a unit is still missing, so the total is only part of the cost. */
  complete: boolean;
}

export const withWaste = (qty: number, waste: number): number => qty + mulDiv(qty, waste, M);

export function costRecipe(recipe: RecipeLike, materials: Map<number, MaterialLike>): Costing {
  let batch = 0;
  let complete = recipe.lines.length > 0 && recipe.makes > 0;
  const lines = recipe.lines.map((line): CostedLine => {
    const material = materials.get(line.itemId);
    if (!material) { complete = false; return { line, qty: 0, cost: 0, problem: 'price' }; }
    const got = lineQty(line, material);
    if ('problem' in got) { complete = false; return { line, qty: 0, cost: 0, problem: got.problem }; }
    // Wax stays in the pot and chain gets trimmed, but nobody loses 2% of a jar.
    const qty = material.dim === 'count' ? got.qty : withWaste(got.qty, recipe.waste);
    if (!material.price) { complete = false; return { line, qty, cost: 0, problem: 'price' }; }
    const cost = atRate(qty, material.price);
    batch += cost;
    return { line, qty, cost, problem: null };
  });
  return { lines, batch, each: recipe.makes > 0 ? mulDiv(batch, 1, recipe.makes) : 0, complete };
}

/** What one batch takes from the shelf. Lines that cannot convert are left out and reported by costRecipe. */
export function recipeUses(recipe: RecipeLike, materials: Map<number, MaterialLike>): Use[] {
  const totals = new Map<number, number>();
  for (const { line, qty, problem } of costRecipe(recipe, materials).lines) {
    if (problem === 'units' || problem === 'weigh' || qty <= 0) continue;
    totals.set(line.itemId, (totals.get(line.itemId) ?? 0) + qty);
  }
  return [...totals].map(([item, qty]) => ({ item, qty }));
}

/**
 * A recipe line nobody could work out when it was recorded, kept beside what was used so it can be filled in later. Its quantity is 0,
 * so an earlier version reads it as nothing used. `item` comes last because Service.onRecord looks for one that has something after it.
 */
export interface OpenUse { qty: 0; amount: number; unit: string; waste: number; item: number }
export type SavedUse = Use | OpenUse;
const isOpen = (u: SavedUse): u is OpenUse => u.qty === 0 && 'amount' in u;
export const usedOnly = (uses: SavedUse[]): Use[] => uses.filter((u) => !isOpen(u)).map(({ item, qty }) => ({ item, qty }));

export function openUses(recipe: RecipeLike, materials: Map<number, MaterialLike>): OpenUse[] {
  return costRecipe(recipe, materials).lines.flatMap(({ line, problem }) =>
    problem === 'units' || problem === 'weigh' ? [{ qty: 0 as const, amount: line.amount, unit: line.unit, waste: recipe.waste, item: line.itemId }] : []);
}
/** True when every line can be turned into an amount off the shelf. Prices are another matter: those fill in by themselves. */
export const canUse = (recipe: RecipeLike, materials: Map<number, MaterialLike>): boolean => recipe.lines.length > 0 && !openUses(recipe, materials).length;

/**
 * Fills in what was missing when a batch or a sale was recorded, for `size` pieces, or gives null while something still is.
 * What is known to have been used stays. A line that can be worked out now is taken as it read then. Only when it cannot,
 * the recipe as it is now says how much it was.
 */
export function finishUses(saved: SavedUse[], size: number, materials: Map<number, MaterialLike>, now: RecipeLike | null): Use[] | null {
  const uses = new Map(usedOnly(saved).map((u) => [u.item, u.qty]));
  const open = saved.filter(isOpen);
  const stuck: OpenUse[] = [];
  for (const u of open) {
    const material = materials.get(u.item);
    const got = material ? lineQty({ itemId: u.item, amount: u.amount, unit: u.unit }, material) : { problem: 'units' };
    if ('problem' in got) { stuck.push(u); continue; }
    uses.set(u.item, (uses.get(u.item) ?? 0) + (material!.dim === 'count' ? got.qty : withWaste(got.qty, u.waste)));
  }
  if (open.length && !stuck.length) return asUses(uses);
  if (!now || !canUse(now, materials)) return null;
  const today = new Map(recipeUses(now, materials).map((u) => [u.item, mulDiv(u.qty, size, now.makes * M)]));
  // Something else took its place, or an earlier version did not write down what was missing.
  const all = !open.length || stuck.some((u) => !today.has(u.item));
  const mixed = new Set(now.lines.filter((l) => unit(l.unit).dim !== materials.get(l.itemId)?.dim).map((l) => l.itemId));
  for (const u of stuck) { const qty = today.get(u.item); if (qty !== undefined) uses.set(u.item, qty); }
  if (all) for (const [item, qty] of today) if (!uses.has(item) || (!open.length && mixed.has(item))) uses.set(item, qty);
  return asUses(uses);
}
const asUses = (m: Map<number, number>): Use[] => [...m].filter(([, qty]) => qty > 0).map(([item, qty]) => ({ item, qty }));

export interface Pay {
  materials: number;
  fees: number;
  postage: number;
  /** Kept before the maker's own time. Whole cents, so the parts shown add up. */
  kept: number;
  batchMinutes: number | null;
  makes: number;
  minutesEach: number | null;
  time: number | null;
  keptAfterTime: number;
  perHour: number | null;
}

/** Where the selling price goes when one is sold on its own. Pay an hour comes from the exact cost, so quick work is not rounded away. */
export function payFor(each: number, price: number, fee: FeeRule, postage: number, minutes: number | null, makes: number, hourly: number): Pay {
  const fees = orderFees(price, 1, fee);
  const exact = price - fees - postage - each;
  const kept = price - fees - postage - cents(each);
  const minutesEach = minutes !== null && minutes > 0 && makes > 0 ? mulDiv(minutes, 1, makes) : null;
  const time = minutesEach === null ? null : cents(mulDiv(minutes!, hourly, 60 * M * makes));
  return {
    materials: each, fees, postage, kept, batchMinutes: minutes, makes, minutesEach, time,
    keptAfterTime: kept - (time ?? 0),
    perHour: minutesEach === null ? null : mulDiv(exact, 60 * M * makes, minutes!),
  };
}

/** The exact price that pays `target` an hour, and the lowest whole-cent price that still does once the fee is rounded. */
export function priceFor(each: number, fee: FeeRule, postage: number, batchMinutes: number, target: number, makes = 1): { exact: number; price: number } | null {
  const rest = M - fee.pct;
  if (rest <= 0) return null;
  const need = each + postage + fee.perOrder + fee.perItem + mulDiv(batchMinutes, target, 60 * M * makes);
  const exact = mulDiv(need, M, rest);
  // What is left after fees never falls as the price rises, so the lowest price that reaches it can be searched for.
  const enough = (price: number): boolean => price - orderFees(price, 1, fee) - postage - each >= need - each - postage - fee.perOrder - fee.perItem;
  let low = 0; let high = Math.ceil(mulDiv(need + 2 * CENT, M, rest) / CENT) + 1;
  while (low < high) { const mid = Math.floor((low + high) / 2); if (enough(mid * CENT)) high = mid; else low = mid + 1; }
  return { exact, price: low * CENT };
}
