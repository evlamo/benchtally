import { atRate, sameRate, type Rate } from '../engine.ts';
import { mulDiv } from '../money.ts';
import type { Item } from '../types.ts';
import { unit } from '../units.ts';
import type { Grid } from './grid.ts';
import { nameKey } from './names.ts';
import { readSheet, type Draft, type Fixes, type Priced } from './read.ts';

/** A material the shop already has, at another price than the sheet's. */
export interface PriceClash { key: string; item: Item; mine: Rate; sheet: Rate; useSheet: boolean }

/**
 * A sheet read for a shop that already has materials. Prices the sheet leaves out come from the shop. Where both have one,
 * the shop's stays unless the maker picks the sheet's, because other recipes are costed with it.
 */
export function readForShop(grid: Grid, fixes: Fixes, items: Item[], useSheet: Record<string, boolean> = {}): { draft: Draft; clashes: PriceClash[]; filled: string[] } {
  const mine = new Map(items.filter((i) => i.kind === 'material' && !i.archived && i.price && i.price.qty > 0).map((i) => [nameKey(i.name), i]));
  let draft = readSheet(grid, fixes);
  const known: Record<string, Priced> = {}; const filled: string[] = [];
  for (const q of draft.questions) {
    const item = q.kind === 'price' && q.cost === undefined ? mine.get(q.key) : undefined;
    if (q.kind !== 'price' || !item || unit(q.unit).dim !== item.dim) continue;
    known[q.key] = { rate: item.price!, dim: item.dim, unit: item.unit }; filled.push(item.name);
  }
  if (filled.length) draft = readSheet(grid, { ...fixes, price: { ...known, ...fixes.price } });

  const clashes = draft.materials.flatMap((m): PriceClash[] => {
    const item = mine.get(nameKey(m.name));
    return item && m.price && item.dim === m.dim && !sameRate(item.price!, m.price) ? [{ key: m.key, item, mine: item.price!, sheet: m.price, useSheet: useSheet[m.key] === true }] : [];
  });
  return { draft: atPrices(draft, new Map(clashes.filter((c) => !c.useSheet).map((c) => [c.key, c.mine]))), clashes, filled };
}

/** The same recipes costed with other prices, so the page shows what will be saved. */
function atPrices(draft: Draft, prices: Map<string, Rate>): Draft {
  if (!prices.size) return draft;
  const recipes = draft.recipes.map((r) => {
    const lines = r.lines.map((l) => { const rate = prices.get(l.material); return rate && l.ok ? { ...l, cost: atRate(l.qty, rate) } : l; });
    const batch = lines.reduce((a, l) => a + l.cost, 0);
    return { ...r, lines, batch, each: mulDiv(batch, 1, r.makes) };
  });
  return { ...draft, recipes };
}
