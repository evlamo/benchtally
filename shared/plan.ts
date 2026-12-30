import { mulDiv } from './money.ts';
import { recipeUses, type MaterialLike, type RecipeLike } from './recipe.ts';

export interface Stocked extends MaterialLike { onHand: number; tracked: boolean }
/** One material in a plan. Amounts are in its base unit. */
export interface Need {
  itemId: number;
  need: number;
  /** What is still missing. Everything, when the material has never been counted. */
  buy: number;
  /** What `buy` costs at the latest price, or null without one. */
  cost: number | null;
}

/** Packs to buy to cover an amount, and what they cost. A hair over a whole pack is rounding, not another pack. */
export function wholePacks(buy: number, pack: number, price: MaterialLike['price']): { n: number; cost: number | null } {
  const n = Math.max(1, Math.ceil(buy / pack - 1e-6));
  return { n, cost: price && price.qty > 0 ? mulDiv(price.cost, n * pack, price.qty) : null };
}

/** What to have on the shelf for these batches, the dearest gap first. */
export function planNeeds(plan: { recipe: RecipeLike; batches: number }[], materials: Map<number, Stocked>): Need[] {
  const total = new Map<number, number>();
  for (const { recipe, batches } of plan) for (const u of recipeUses(recipe, materials)) total.set(u.item, (total.get(u.item) ?? 0) + u.qty * batches);
  return [...total].flatMap(([itemId, need]) => {
    if (need <= 0) return [];
    const m = materials.get(itemId)!;
    // Below zero means a purchase was never written down, not that extra has to be bought.
    const buy = Math.max(0, need - (m.tracked ? Math.max(0, m.onHand) : 0));
    return [{ itemId, need, buy, cost: m.price && m.price.qty > 0 ? mulDiv(m.price.cost, buy, m.price.qty) : null }];
  }).sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.buy - a.buy);
}
