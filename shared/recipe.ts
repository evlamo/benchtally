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

export interface Pay {
  materials: number;
  fees: number;
  postage: number;
  /** Kept before the maker's own time. Whole cents, so the parts shown add up. */
  kept: number;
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
  const time = minutesEach === null ? null : cents(mulDiv(minutesEach, hourly, 60 * M));
  return {
    materials: each, fees, postage, kept, minutesEach, time,
    keptAfterTime: kept - (time ?? 0),
    perHour: minutesEach === null || minutesEach === 0 ? null : mulDiv(exact, 60 * M, minutesEach),
  };
}

/** The exact price that pays `target` an hour, and the lowest whole-cent price that still does once the fee is rounded. */
export function priceFor(each: number, fee: FeeRule, postage: number, minutesEach: number, target: number): { exact: number; price: number } | null {
  const rest = M - fee.pct;
  if (rest <= 0) return null;
  const need = each + postage + fee.perOrder + fee.perItem + mulDiv(minutesEach, target, 60 * M);
  const exact = mulDiv(need, M, rest);
  // What is left after fees never falls as the price rises, so the lowest price that reaches it can be searched for.
  const enough = (price: number): boolean => price - orderFees(price, 1, fee) - postage - each >= need - each - postage - fee.perOrder - fee.perItem;
  let low = 0; let high = Math.ceil(mulDiv(need + 2 * CENT, M, rest) / CENT) + 1;
  while (low < high) { const mid = Math.floor((low + high) / 2); if (enough(mid * CENT)) high = mid; else low = mid + 1; }
  return { exact, price: low * CENT };
}
