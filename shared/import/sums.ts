import { KNOWN_GOODS } from '../goods.ts';
import { M, mulDiv } from '../money.ts';
import { findUnit, toBase } from '../units.ts';
import { isNumeric, type Cell, type Grid } from './grid.ts';
import { PRODUCT_NOUN } from './headings.ts';
import { countAfter, isTimeRow, MAKES_ROW, SELLING_ROW, SELLS_ROW, TOTAL } from './layout.ts';

// "COGS, $3.00" under lines that come to $3.00 is their total, not one more material. People have endless names for that row,
// so what counts is that its figures are the lines above it added up. The name only decides whether the maker has to be asked.

const THINGS = 'materials?|suppl(?:y|ies)|ingredients?|components?|parts?';
/** Names for a cost that no material has. */
const COST_NAME = new RegExp(String.raw`^(?:(?:my|our|the|total|final|full|true|actual) )*(?:cogs|ttl|costs?(?: price| of (?:goods|sales|making|production|(?:the )?products?|(?:the |all )?(?:${THINGS}))(?: sold)?| to (?:make|produce|me|us)\b.*| me)?|(?:products?|production|items?|base|raw|making|manufacturing|build|piece|unit|raw materials?|${THINGS}) costs?|(?:what|how much) (?:it|this|they|i) (?:costs?|spend|spent|pay|paid)\b.*|overall|everything|altogether|all together|all in|(?:it )?comes (?:out )?(?:to|at)|adds up to|tally|bottom line|(?:(?:${THINGS}) )?(?:expenses?|spend))(?: (?:per|for|each|a)\b.*)?\s*:?$`, 'i');
/** Words for all the lines together. They could also be one more line, such as a few dollars of "Supplies". */
const ALL_NAME = new RegExp(String.raw`^(?:(?:all|the|my|raw) )*(?:${THINGS}|goods)(?: used| needed)?\s*:?$`, 'i');
/** Things people buy. A jar that happens to cost what the lines above it come to is still a jar. */
export const BOUGHT = /\b(jars?|tins?|bottles?|labels?|box(es)?|bags?|lids?|caps?|wicks?|tubes?|pumps?|stickers?|pouch(es)?|packaging|cards?|wax(es)?|oils?|butters?|water|clays?|micas?|fragrances?|scents?|colou?rs?|dyes?|salts?|soda|acid|wire|chains?|clasps?|hooks?|beads?|stones?|charms?|pearls?|rings?|posts?|silver|gold|copper|brass|fabrics?|cotton|canvas|yarn|thread|zips?|zippers?|buttons?|ribbons?|lining|batting|paper|vinyl|resin|glitter|paint|glue|leather|wood|wrap(per)?s?|twine|string|tape|mou?lds?|inserts?|tissue|mailers?|honey|milk|oats?|herbs?|foam|snaps?|elastic|frames?|(hang)?tags?|ink|thinner|felt|magnets?|corks?|straps?)\b/i;
/** "Each, $0.50" under the total of ten. */
const ONE_NAME = /^(?:(?:for|per|cost|just|only|a) )*(?:each|one|1|single|apiece|a piece)\b/i;
/** Money that comes in, such as "Etsy price" or "I keep". */
export const SOLD = /\b(prices?|profits?|mark ?up|margin|retail|wholesale|msrp|rrp|sells?|selling|sold|keep|charged?|earn(ings?|ed)?|revenue|payout)\b/i;

/** Words for what it costs to sell. This is only ever our first guess: the maker says which it is. The first kind say so beside any other word, as in "Card fee". */
const CHARGE = /\b(fees?|charges|commissions?|processing|pay ?pal|usps|ads|advert\w*|insurance|tax)\b|\bcard (charge|reader|cost)s?\b|\b(credit|debit) cards?\b|\b(first class|priority|ground|media|parcel) (mail|post)\b/i;
const SELLING = /\b(mail(ing)?|ship|stamps|first class|priority|listings?|discounts?|coupons?|refunds?|gallery|craft (fair|show)|facebook|instagram|website|processors?|stripe|venmo|klarna|afterpay|shop ?pay|etsy|shopify|amazon|ebay|faire|ups|fed ?ex|dhl|royal mail|courier|freight|postage|shipping|delivery|marketing|promot\w+|booth|stall|consignment|vat|rent|donation|overheads?)\b|^square$/i;
/** Whether a line sounds like a cost of selling. A shipping box is a material, a shipping label mostly is not, and delivery of supplies is part of what they cost. */
export const soundsSold = (name: string): boolean => CHARGE.test(name) || (SELLING.test(name) || SOLD.test(name)) && !BOUGHT.test(name.replace(/\b(shipping|postage|postal|usps|ups|return) labels?\b|\blabels? \(?(shipping|postage)\b/i, 'shipping')) && !/\b(suppl(y|ies)|materials?|inbound|from)\b/i.test(name);
/** A thing people buy, or a word for all of them. */
const PRODUCT = new RegExp(String.raw`\b${PRODUCT_NOUN}\b`, 'i');
export const soundsBought = (name: string): boolean => [BOUGHT, KNOWN_GOODS, ALL_NAME, PRODUCT].some((re) => re.test(name));

/** A row that may be the sum of the lines above it. Only the maker can say. */
export interface MaybeSum { row: number; col: number; name: string; /** The figure as it was typed. */ says: string; /** The lines above come to the same, or do when shared over the batch. */ same: 'all' | 'one' | null }

export const money = (c: Cell | undefined): number | null => (c?.kind === 'money' || c?.kind === 'number' ? c.n : null);
const figure = (c: Cell): number | null => ('n' in c && c.kind !== 'makes' && c.kind !== 'rate' ? c.n : null);
/** An amount times its price, where the sheet has no cost for the line. */
function worked(c: Cell[], price: Cell): number | null {
  const [a, more] = c.filter((x) => x.kind === 'amount' || x.kind === 'number'); if (!a || more || price === a) return null;
  if (price.kind === 'money') return a.kind === 'amount' || a.kind === 'number' ? mulDiv(price.n, a.n, M) : null;
  if (price.kind !== 'rate') return null;
  if (a.kind !== 'amount' || !price.unit) return 'n' in a ? mulDiv(price.n, a.n, price.per) : null;
  return findUnit(a.unit)!.dim === findUnit(price.unit)!.dim ? mulDiv(price.n, toBase(a.n, a.unit), toBase(price.per, price.unit)) : null;
}

interface Above { /** The figure is all of the lines above, or one product's share of them. */ found: 'all' | 'one' | null; lines: number; /** Those lines have amounts or prices beside their cost. */ sized: boolean; /** There is a total between them and this row. */ after: boolean; sum: number; aside: number; /** A title stands above. */ titled: boolean }
/** What the lines above a row come to, wherever a sum could begin: at its group, its product or the headings. `costs` when its name speaks of a cost. */
function above(grid: Grid, cells: Cell[][], sums: Set<string>, r: number, name: number, cost: number, others: number[], costs: boolean): Above {
  const n = money(cells[r]![cost])!; const from = Math.max(cells[r]!.findLastIndex((x, i) => i < name && x.kind === 'money'), grid[r]!.findLastIndex((_, i) => i < name && grid.every((row) => !row[i]))) + 1;
  const product = (k: number) => grid[k]!.slice(from, name).find((t, i) => t !== '' && cells[k]![i + from]!.kind === 'text') ?? '';
  const left = product(r); const rest = others.map(() => 0); let times = 0; let size: number | null = null; let headed = false;
  const out: Above = { found: null, lines: 0, sized: false, after: false, sum: 0, aside: 0, titled: false };
  const look = () => {
    const near = 5_100 * (out.lines + 1); const meets = (x: number) => Math.abs(x - n) <= near;
    if (out.found || !out.lines || !others.every((c, i) => { const x = cells[r]![c]!; return x.kind === 'percent' ? Math.abs(x.n - 100 * M) <= 2 * M : Math.abs(figure(x)! - rest[i]!) <= near; })) return;
    for (const x of [out.sum, times]) if (meets(x) || (out.aside > 0 && meets(x + out.aside))) out.found = 'all'; else if (size && size > 1 && Math.abs(x / size - n) <= 5_100) out.found ??= 'one';
  };
  for (let k = r - 1; k >= 0; k--) {
    const row = grid[k]!.map((t, i) => (i < from ? '' : t)); const c = cells[k]!.map((x, i): Cell => (i < from ? { kind: 'empty' } : x));
    const at = c.flatMap((x, i) => (x.kind === 'empty' ? [] : [i])); if (!at.length) continue;
    const made = c.find((x) => x.kind === 'makes'); const lead = row[at[0]!]!; const label = row.slice(0, cost).findLast((t, i) => t !== '' && c[i]!.kind === 'text') ?? lead;
    if (made || MAKES_ROW.test(lead)) { look(); size ??= made?.n ?? countAfter(row, c)?.n ?? null; look(); out.titled = true; if (headed || (!out.lines && !MAKES_ROW.test(lead))) break; continue; }
    // In a long list the product stands left of its materials, on every row or only on the first.
    const own = product(k); if (left && own && own !== left) break;
    const x = c[cost]!; const paid = money(x) ?? worked(c, x);
    if (paid === null) { look(); if (at.length > 2 && at.every((i) => c[i]!.kind === 'text' || c[i]!.kind === 'unit' || x.kind === 'text')) headed = true; else if (at.length === 1) { out.titled = true; if (headed || (!out.lines && !costs)) break; } continue; }
    if (headed) break;
    // Plain numbers beside money are amounts, and amounts are no cost.
    if (x.kind === 'number' && c.some((y) => y.kind === 'money' || y.kind === 'rate')) return { ...out, found: null, lines: 0 };
    if (TOTAL.test(label) || at.some((i) => sums.has(`${k},${i}`))) { out.after ||= !out.lines; look(); continue; }
    if (SELLS_ROW.test(label)) continue;
    if (SELLING_ROW.test(label) || soundsSold(label) || isTimeRow(label, row, c)) { out.aside += paid; continue; }
    out.lines++; out.sum += paid; times += worked(c, x) ?? paid; out.sized ||= at.length > (own ? 3 : 2) || c.some((y) => y.kind === 'rate');
    others.forEach((o, i) => { rest[i]! += figure(c[o]!) ?? 0; });
    if (!left && own) break;
  }
  look(); return out;
}

interface Below { total: number; between: number }
/** Read a column from the bottom once. A blank row carries the next total up; a heading or selling price ends it. */
function totalsBelow(grid: Grid, cells: Cell[][], cost: number): (Below | null)[] {
  const below: (Below | null)[] = [];
  let next: Below | null = null;
  for (let k = grid.length - 1; k >= 0; k--) {
    below[k] = next;
    const row = grid[k]!; if (!row.some(Boolean)) continue;
    const paid = money(cells[k]![cost]);
    if (paid === null) { next = null; continue; }
    const label = row.slice(0, cost).findLast(t => t !== '') ?? '';
    if (TOTAL.test(label) || COST_NAME.test(label)) next = { total: paid, between: 0 };
    else if (next && (SELLING_ROW.test(label) || SELLS_ROW.test(label))) next = null;
    else if (next) next = { total: next.total, between: next.between + paid };
  }
  return below;
}

/** Does the total include this row, exclude it, or tell us neither? */
function inTotal(next: Below | null, n: number, up: Above): boolean | null {
  if (!next) return null;
  const meets = (x: number) => [x, x + up.aside].some(y => Math.abs(next.total - y) <= 5_100 * (up.lines + 2));
  return meets(up.sum + n + next.between) ? true : meets(up.sum + next.between) ? false : null;
}

/**
 * Finds the rows that add up the lines above them, and heads them "Total" so everything after this treats them as one.
 * `said` holds the maker's own answers, by cell. `was` gives the words a renamed row had, by row.
 */
export function findSums(grid: Grid, cells: Cell[][], said: Record<string, boolean>): { grid: Grid; maybe: MaybeSum[]; was: Map<number, [now: string, was: string][]> } {
  let out = grid; const sums = new Set<string>(); const maybe: MaybeSum[] = []; const was = new Map<number, [string, string][]>();
  const below = new Map<number, (Below | null)[]>();
  const rename = (r: number, name: number, to: string) => { if (out === grid) out = [...grid]; was.set(r, [...was.get(r) ?? [], [to, grid[r]![name]!]]); out[r] = out[r]!.map((t, i) => (i === name ? to : t)); };
  grid.forEach((row, r) => cells[r]!.forEach((cell, name) => {
    if (cell.kind !== 'text' && cell.kind !== 'unit') return;
    const c = cells[r]!; const text = row[name]!; const id = `${r},${name}`; const stop = c.findIndex((x, i) => i > name && x.kind === 'text'); if (cell.kind === 'unit' && row.slice(0, name).some(Boolean)) return;
    const figures = c.flatMap((x, i) => (i > name && (stop < 0 || i < stop) && x.kind !== 'empty' ? [i] : [])); const cost = figures.findLast((i) => c[i]!.kind === 'money') ?? figures.findLast((i) => c[i]!.kind === 'number');
    const others = figures.filter((i) => i !== cost); const lone = !others.length;
    if (cost === undefined || (c[cost]!.kind === 'number' && c.some((x, i) => i < name && x.kind === 'money')) || others.some((i) => figure(c[i]!) === null) || [SELLS_ROW, SELLING_ROW].some((re) => re.test(text)) || (TOTAL.test(text) && !MAKES_ROW.test(text)) || isTimeRow(text, row, c)) return;
    const makes = MAKES_ROW.test(text); const costs = makes || COST_NAME.test(text); const up = above(grid, cells, sums, r, name, cost, others, costs || ALL_NAME.test(text)); const { found, lines, sized, after } = up;
    // "Batch, 12" is how many are made. "Batch, $6.50" is what it costs, and so is a figure with cents that the lines come to.
    if (makes && c[cost]!.kind === 'number' && !(found && /[.,]\d\d$/.test(row[cost]!))) return;
    // "Cost to make, $3.00" under the title, before any line.
    if (!lines) { if (costs && lone && up.titled && grid.slice(r + 1, r + 4).some((t) => t.filter(Boolean).length > 2)) rename(r, name, 'Total'); return; }
    if (!below.has(cost)) below.set(cost, totalsBelow(grid, cells, cost));
    const held = inTotal(below.get(cost)![r] ?? null, money(c[cost])!, up); const all = ALL_NAME.test(text) || /\bcosts?\s*:?$/i.test(text);
    if (!(said[id] ?? (costs ? found !== null || lone : found !== null && held !== true && (all || held === false || (found === 'one' && (after || ONE_NAME.test(text))))))) {
      if (said[id] !== undefined || held || BOUGHT.test(text)) return;
      if (lone && (sized || after) && SOLD.test(text)) { rename(r, name, 'Profit'); return; }
      if (soundsSold(text)) return;
      // Two things at the same price are common. One line with an amount and a cost, and then the same cost alone, are not.
      const same = found !== null && (lines > 1 || (lone && sized)); if (same || (lone && sized && (all || after))) maybe.push({ row: r, col: name, name: text, says: row[cost]!, same: same ? found : null });
      return;
    }
    sums.add(id); rename(r, name, found === 'one' || (!found && /\b(per|each)\b/i.test(text)) ? 'Cost per one' : 'Total');
  }));
  return { grid: out, maybe, was };
}

/** What a row is called: its first words, or the last ones before its money when a product comes first, as in "Rose, 10, Total, $3.00". */
export const labelOf = (row: string[], cells: Cell[]): string => { const last = cells.findLastIndex(isNumeric); return row.slice(0, Math.max(0, last)).findLast((t, i) => t !== '' && cells[i]!.kind === 'text') ?? row.find(Boolean) ?? ''; };
