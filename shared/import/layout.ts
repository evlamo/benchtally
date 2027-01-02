import { M, mulDiv } from '../money.ts';
import { findUnit, toBase } from '../units.ts';
import { batchKind, counted, inDigits, isName, isNumeric, piecesIn, weightIn, type Cell, type Grid } from './grid.ts';
import { AMOUNT_WORD, BUY_WORD, CODE, COST_OF, COST_PER, COSTS, FIGURES, headAndUnit, headingRole, isFinishedList, isPerOne, isUnusedOnPurpose, MADE, MATERIAL_WORD, MONEY_WORD, nameAndUnit, NOT_SHARE, PAID_FOR_ALL, PER_BATCH, PERCENT, PERCENT_HEADING, PRODUCT_NOUN, tidy, USED_WORD, WASTE, type Role } from './headings.ts';
import { cleanName } from './names.ts';
import { BOUGHT, labelOf, SOLD } from './sums.ts';
import { packOrUsed, readings, unitInWords, type Table } from './reading.ts';
export * from './headings.ts';

export type Kind = 'recipes' | 'grid' | 'gridRows' | 'prices' | 'ignore';
export const KIND_NAMES: Record<Kind, string> = {
  recipes: 'Recipes, one material per row', grid: 'Grid, products across the top', gridRows: 'Grid, products down the side',
  prices: 'Price list', ignore: 'Not needed',
};

export interface Section {
  /** First row, and one past the last row. */
  start: number;
  end: number;
  header: number | null;
  kind: Kind;
  roles: Role[];
  /** A unit named in the heading, as in "Amount (oz)" or "Cost/lb", or set by the user. PERCENT means a share of the batch. */
  units: (string | null)[];
  /** How much a price in this column is for, in millionths, when its heading says so, as in "Price per 100 g". */
  lots?: Record<number, number>;
  /** First column, and one past the last, when tables sit side by side. Without it the part spans the whole sheet. */
  cols?: [number, number];
  /** Which material of its row each column belongs to, for headings such as "Material 1, Qty 1, Material 2, Qty 2". Null is about the whole row. */
  sets?: (number | null)[];
  /** The user said a lone cost column holds pack prices. */
  packs?: true;
  /** The user said this part is not needed. */
  off?: true;
  /** Columns the user said play no part, so nobody asks about them. */
  out?: number[];
  /** A grid with names both ways and nothing to say which of them are the products. The user is asked. */
  either?: boolean;
  /** Ways to read the columns that are too close to call, the likeliest first. The user picks one. */
  doubt?: Role[][];
}

/** The same rows with everything outside the columns blanked, so cell numbers never change. */
export const inside = <T>(rows: T[][], cols: Section['cols'], blank: T): T[][] =>
  (cols ? rows.map((row) => row.map((x, c) => (c >= cols[0] && c < cols[1] ? x : blank))) : rows);
const EMPTY: Cell = { kind: 'empty' };

export const TOTAL = /^(sub ?|grand )?(total|totals|sum|summe|gesamt)\b|^.+ (sub ?)?totals?\s*:?$|\b(total|batch) cost\b|^cost (per|each)\b|^per (?!cent|hour)\S+$|^(total )?(materials? )?(cost|total)s?$/i;
export const MAKES_ROW = /^(makes?|yields?|servings|batch(?! (?:no|number|id|code|date)\b)( size| of| makes)?|recipe makes|(qty|quantity|number|units|pieces) (made|produced)|how many|(?!(cost|price|labou?r|time|min|hour|gram|weight))\p{L}+ (per|in a) batch|(?!batch)\p{L}+ (made|produced)$|(per batch|qty|quantity)(?=\s*:?$)|per batch(?=\s*[:=]))\b/iu;
export const SELLS_ROW = /^(sells?( for)?|selling price|retail( price)?|sale price|list price|price)\s*:?$/i;
const TIME_ROW = /^(labou?r|time|minutes|my (hourly )?(time|rate|wages?|pay)|wages?|hours|hourly( (rate|wage|pay))?|(rate|pay|wages?) (per|an|\/) ?hour|per hour|pay rate|arbeitszeit)\b/i;
/** "Sewing time" or "Kiln labor". Time that nobody works, such as a burn time, is a fact about the product. */
const ENDS_IN_TIME = /(?<!\b(burn|cur(e|ing)|dry(ing)?|set(ting)?|melt(ing)?|cool(ing)?|rest(ing)?|soak(ing)?|steep(ing)?|bak(e|ing)|lead|shelf|shipping|delivery) )\b(time|labou?r|wages?)(\s*\(.*\))?\s*:?$/i;
const HOUR_PRICE = /\d\s*(\/|per|an)\s*h(ou)?r\.?$/i;
/** A row about somebody's time. No material is priced by the hour, and one that is weighed or measured is a material whatever its name. */
export const isTimeRow = (item: string, row: string[], cells: Cell[]): boolean =>
  TIME_ROW.test(item) || (MAKES_ROW.test(item) && batchKind(item).kind === 'time') || row.some((t) => t !== item && HOUR_PRICE.test(t)) || (ENDS_IN_TIME.test(item) && !cells.some((c) => c.kind === 'amount' || c.kind === 'unit'));
/** "Hourly rate, $18" is what an hour is worth, not money spent on this batch. */
export const HOURLY = /\b(hourly|rate|(per|an) hour)\b|\/ ?h(ou)?r\b/i;
/** Rows about selling, which people keep under their materials. The whole cell has to say so: a shipping box is a material. */
export const SELLING_ROW = /^((etsy|shop|selling|listing|paypal|card|transaction|platform) )?(fees?|profits?|margin|mark ?up|wholesale( price)?|shipping( cost)?|postage|overheads?|(sales )?tax|vat|gst|mwst)\s*(\(?[\d.]*\s?%\)?)?\s*:?$/i;
/** "Pour temp, 135 F" or "Fragrance load, 10%": how a product is made, not what goes into it. */
const ABOUT = /\b(load|temp(erature)?|cur(e|ing)|super ?fat|burn time|melt point|(batch|lot) (no|number|id|code|date)|date|version|mou?ld( size)?|concentration|water ratio|ph|shelf life|difficulty|status|category|collection|batches made|made (this|last) [a-z]+|made so far|sold|in stock|on hand)\b\s*[.:]?$/i;
const MEASURED = /^~?\d[\d.,\s-]*(°|º|deg(rees)?\b|[FC]$|(second|sec|minute|min|hour|hr|day|week|month|year)s?\b)/i;
export const isAboutRow = (row: string[], cells: Cell[]): boolean => {
  const [name, at, more] = row.flatMap((t, c) => (t ? [c] : []));
  if (name === undefined || at === undefined || more !== undefined || cells[name]!.kind !== 'text' || isTimeRow(row[name]!, row, cells)) return false;
  const { kind } = cells[at]!;
  // "Yield, 90%" or "Batch weight, 1000" with no unit: a fact about the batch that is no number of products.
  const fact = MAKES_ROW.test(row[name]!) && (kind === 'percent' || (kind === 'number' && batchKind(row[name]!).kind !== 'count'));
  return kind !== 'money' && kind !== 'rate' && (fact || ABOUT.test(row[name]!) || (kind === 'text' && MEASURED.test(row[at]!)));
};
/** Words that head a group of materials inside a recipe. A product is never called only "Oils" or "Packaging". */
const GROUP_WORD = String.raw`(?:(?:raw|dry|wet|liquid|main|other|hard|soft|melted|base|essential|carrier|fragrance|finishing|shipping|packing) )?(?:oils?|butters?|fats?|wax(?:es)?|wicks?|additives?|add-?ins?|extras?|colou?rs?|colou?rants?|micas?|clays?|dyes?|pigments?|fragrances?|scents?|eos?|fos?|packaging|packing|containers?|vessels?|jars?|lids?|materials?|ingredients?|supplies|components?|parts?|findings?|hardware|metals?|beads?|stones?|gemstones?|embellishments?|toppings?|decorations?|botanicals?|herbs?|preservatives?|liquids?|base|other|misc(?:ellaneous)?|finishing|labels?|labels and packaging|exfoliants?|surfactants?|emulsifiers?|actives?|contents|inside|outside|fabrics?|notions|trims?)|\p{L}+(?:[ -]down)? (?:phase|solution)|(?:phase|part|step|stage|layer) (?:\d{1,2}|[a-z]|one|two|three|four)`;
const GROUP = new RegExp(`^(?:the )?(?:${GROUP_WORD})(?:\\s*(?:&|and|\\+|/|,)\\s*(?:${GROUP_WORD}))*(?:\\s*\\(.*\\))?\\s*:?$`, 'iu');
export const isGroupName = (text: string): boolean => GROUP.test(text.trim());

/** A remark typed between the lines. */
export const REMARK = /^(\*|\(.*\)$|(?:nb|ps|notes?|reminder|to ?do|updated?)\s*[:-]|(?:remember|don't forget) to\b)|(?<!\bdoz)[.!?]$/i;
/** "Bars" or "Finished candles" beside a bare number: how many came out. After "# of" or "Total" it can be anything people sell. */
export const PIECES_ROW = new RegExp(String.raw`^(?:(?:finished|good) )?(bars|candles|soaps|balms|bombs|melts|loaves|servings|pieces|units)\s*:?$|^(?:total(?: (?:number|no\.?|#))?|number|no\.?|#)(?: ?of)? ?(${PRODUCT_NOUN}|loaves|servings|pieces|units)\s*:?$`, 'i');
/** What sets one version of a product apart, in a column beside its name. */
const VARIANT = /^(size|scent|fragrance|flavou?r|colou?r|variant|variation|version|style|option)$/i;
/** The same over the only names in a table, as in "Tote size": each row is a product. */
const VERSIONS = /\b(sizes?|scents?|flavou?rs?|colou?rs?|variants?|variations?|versions?|styles?|options?)$/i;

/** Headings over the parts of the work, never over what is made. */
const STEP = /^(no\.?|nr\.?|#|steps?|phases?|stages?|order|lines?|rows?|process|layers?|aisle)$/i;
/** Headings that sort materials, unless nothing else names the product. */
const KIND = /^(categor(y|ies)|types?|kinds?|groups?|sections?|class|areas?|location|department|where|bin|shelf|source)$/i;
export const NAME_LABEL = /^(item|product|recipe|name|title|(product|recipe|item) name)\s*:?$/i;

/** "Item: Rose bar" over two cells. Gives the column that holds the name. */
export function labeledName(row: string[], cells: Cell[]): number | null {
  const used = row.flatMap((t, c) => (t && cells[c]!.kind !== 'empty' && !isAside(cells[c]!) ? [c] : []));
  return used.length === 2 && NAME_LABEL.test(row[used[0]!]!) && isName(cells[used[1]!]!) && !NAME_LABEL.test(row[used[1]!]!) ? used[1]! : null;
}

/** A whole number after a label, as in "Batch size: 15" or "Makes 15 bars". */
export function countAfter(row: string[], cells: Cell[]): { col: number; n: number } | null {
  const lead = row.find(Boolean) ?? '';
  for (const [c, t] of row.entries()) {
    const n = piecesIn(t, cells[c]!, t === lead ? '' : lead); if (n && n > 0) return { col: c, n };
  }
  return null;
}

/** "Per batch" beside $9.50 is a total. Beside a plain 10 it is how many are made. */
export const isTotalRow = (row: string[], cells: Cell[]): boolean => {
  const lead = row.find(Boolean) ?? ''; if (TOTAL.test(lead)) return !((MAKES_ROW.test(lead) || (PIECES_ROW.test(lead) && !cells.some((c) => c.kind === 'money'))) && countAfter(row, cells) !== null);
  // In a long list the product comes first, as in "Rose, Total, $3.00".
  return /^(sub ?|grand )?totals?\b|^cost per one$/i.test(labelOf(row, cells));
};

/** What a whole batch weighs, or all the oils that percentages are taken from. */
const WEIGHT_ROW = /^(total (oils?|fats?|batch|weight)( weight)?|(oils?|fats?|batch|recipe) weight|weight of (the |all )?(oils?|batch))\s*(?:[(,]\s*(?:in )?\p{L}+\.?\)?|in \p{L}+\.?)?\s*:?$/iu;
/** "Total oils, 500 g", "Batch size, 500 g" and "Yield (g), 500" are what the batch weighs. */
export function weightAfter(row: string[], cells: Cell[]): { col: number; n: number; unit: string } | null {
  const lead = row.find(Boolean) ?? ''; if (!(WEIGHT_ROW.test(lead) || MAKES_ROW.test(lead))) return null;
  const used = cells.flatMap((x, c) => (x.kind === 'empty' ? [] : [c])); if (used.length !== 2) return null;
  const w = weightIn(lead, row[used[1]!]!, cells[used[1]!]!); return w && { col: used[1]!, ...w };
}

/** A row that says something about a product rather than listing a material. */
const isDetailRow = (row: string[], cells: Cell[]): boolean => {
  const lead = row.find(Boolean) ?? '';
  if (filled(row) > 0 && cells.every((c) => c.kind === 'empty' || isAside(c))) return true;
  if (isAboutRow(row, cells) || (filled(row) === 2 && isTotalRow(row, cells))) return true;
  if (filled(row) === 2 && (MAKES_ROW.test(lead) || PIECES_ROW.test(lead) || WEIGHT_ROW.test(lead)) && cells.some((c) => c.kind === 'amount' || (c.kind === 'number' && PIECES_ROW.test(lead)))) return true;
  if (weightAfter(row, cells)) return true;
  return labeledName(row, cells) !== null || (filled(row) <= 3 && ((MAKES_ROW.test(lead) && countAfter(row, cells) !== null) || ((SELLS_ROW.test(lead) || isTimeRow(lead, row, cells)) && filled(row) > 1)));
};

const filled = (row: string[]): number => row.filter(Boolean).length;
/** A word and what it says, in two cells. Money beside a word is a line, a price or a total, and those are told apart elsewhere, unless the word is a cost of selling. */
export const isLabelRow = (row: string[], cells: Cell[]): boolean => filled(row) === 2 && isName(cells.find((c) => c.kind !== 'empty')!) && (SELLING_ROW.test(row.find(Boolean)!) || !cells.some((c) => c.kind === 'money' || c.kind === 'rate'));
/** A figure for adding up or comparing, with amounts in one unit. */
const worth = (x: Cell): number => (x.kind === 'amount' ? toBase(x.n, x.unit) : x.kind === 'money' || x.kind === 'number' || x.kind === 'percent' ? x.n : 0);
/** Whether one column holds what the others come to on every row. */
const addsUp = (cells: Cell[][], rows: number[], parts: number[], whole: number): boolean => parts.length > 1 && rows.some((r) => parts.filter((c) => worth(cells[r]![c]!)).length > 1)
  && rows.every((r) => Math.abs(parts.reduce((a, c) => a + worth(cells[r]![c]!), 0) - worth(cells[r]![whole]!)) <= 5_100 * (parts.length + 1));

/** A fact about the whole product, in one cell. It can stand beside a name. */
const isAside = (c: Cell): boolean => c.kind === 'makes' || c.kind === 'weighs' || c.kind === 'fact';

/** A row that can start a product: one name, no amounts, except facts about it such as "makes 10" or "Price: 6.50". */
export function isNameRow(cells: Cell[]): boolean {
  const used = cells.filter((c) => c.kind !== 'empty');
  if (!used.length || !used.some(isName) || used.some(isNumeric)) return false;
  const asides = used.filter(isAside).length;
  return used.length === 1 || (used.length <= 4 && asides > 0 && (used.length <= 3 || used.length - asides <= 1));
}

/** A row that lists a material: a name followed by at least one figure. */
export function isLineRow(cells: Cell[]): boolean {
  const first = cells.findIndex((c) => c.kind !== 'empty'); const name = cells.findIndex((c) => c.kind === 'text');
  if (first < 0) return false;
  if (isName(cells[first]!)) return cells.slice(first + 1).some(isNumeric);
  if (name <= first) return false;
  const before = cells.slice(first, name); const after = cells.slice(name + 1); const plain = (c: Cell) => c.kind === 'number' || c.kind === 'amount' || c.kind === 'unit'; const paid = (c: Cell) => c.kind === 'money' || c.kind === 'rate';
  // The amount can come first, as in "16, oz, Tallow, $4.00/lb", and so can the cost, as in "$2.40, wax, 16 oz".
  return (before.every(plain) && after.some(paid)) || (before.every((c) => plain(c) || paid(c)) && before.some(paid) && after.some((c) => c.kind === 'number' || c.kind === 'amount'));
}

const BATCH_OF = /^((per|one|full|whole|1) )?batch of (\d+|(half )?an? dozen)\b/i;
const COUNTED = new RegExp(String.raw`^(?:${PRODUCT_NOUN}|ct|count|pk|packs?|pcs|pieces?|units|jars|tins|tubes|bottles|bags|loaves)$`, 'i');
/** A number of things at the end of a name, as in "Balm - 6 jars", "Soap (set of 12)" or "Fob 6 pack". Sizes such as "8 oz" are not counts. */
export function countInName(name: string): { n: number; name: string } | null {
  const lot = /\b(?:doz\w*|dz)\b\.?( \p{L}+)?[)\]]?$/iu.exec(name); const text = !lot ? name : lot[1] ? inDigits(name) : inDigits(name).replace(/[)\]]?$/, ' pieces$&');
  const m = /^(.*?)([-\u2013\u2014,:;/([\s]*)(?:(?:set|pack|box|bag|case|batch)s? of (\d{1,4})(?: \p{L}+)?|(?:\bx ?)?(\d{1,4})[ -](\p{L}+)|(?<=\()(\d{1,4})|\bx ?(\d{1,4}))[)\]]?$/iu.exec(text); if (!m) return null;
  const n = Number(m[3] ?? m[4] ?? m[6] ?? m[7]); const word = m[5]; const size = word ? findUnit(word) : null;
  // Without a dash or a bracket before it, only a word for things that are sold counts: "Candle 2 wick" is a kind of candle.
  if (word && ((size && size.dim !== 'count') || (!m[2]!.trim() && !COUNTED.test(word)) || /^(batch|version|v|test|recipes?|products?|items|copy|percent|minutes?|hours?|days?|weeks?)$/i.test(word))) return null;
  return (n > 1 || size?.id === 'pair') && n < 1000 ? { n, name: cleanName(/\p{L}/u.test(m[1]!) ? m[1]! : name) } : null;
}

/** "1 yd" with 25% waste takes 1.25 yd off the shelf. A plain 0.25 is how a spreadsheet writes 25% without its format. */
export const withWaste = (n: number, waste: Cell | undefined): number => (waste?.kind === 'percent' || waste?.kind === 'number' ? n + mulDiv(n, waste.n, waste.kind === 'number' && waste.n < M ? M : 100 * M) : n);

/** The batch size inside the heading of an amount column, as in "Batch of 12" or "For 12 jars". */
export function batchIn(heading: string): number | null {
  const text = inDigits(heading); const m = /\b(?:batch of|makes|for) (\d{1,4})(?: (\p{L}+))?/iu.exec(text); const u = m?.[2] ? findUnit(m[2]) : null;
  return m && Number(m[1]) > 1 && (!u || u.dim === 'count') && piecesIn(text.slice(m.index + m[0].indexOf(m[1]!)), { kind: 'text' }) ? Number(m[1]) : null;
}

const TIMES: [RegExp, number][] = [[/^(single|one|full|whole|regular|normal|standard|base|original)$/, 1], [/^(double|two|twice)$/, 2], [/^(triple|three)$/, 3], [/^(quadruple|four)$/, 4], [/^(half|½|1\/2)$/, 0.5], [/^(quarter|¼|1\/4)$/, 0.25]];
/** These only say which batch is larger, so the maker is asked which one is meant. */
const SIZED_BATCH: Record<string, number> = { test: 1.1, mini: 1.1, small: 1.2, medium: 1.3, large: 1.4, big: 1.4 };
/** "Double batch", "x2" or "12 candles" over a column: how many batches, or how many products, its figures are for. */
export function scaleOf(heading: string): { times: number } | { count: number } | null {
  heading = inDigits(heading); const text = tidy(heading).replace(/ (qty|quantity|amounts?|amt|weight|costs?|price|total|oz|lbs?|g|grams|ml|[$€£])$/, ''); const h = text.replace(/^(?:a |the |for |per )?(?:(?:batch(?:es)?|recipe) )?(.*?)(?: (?:batch(?:es)?|recipes?|pours?))?$/, '$1');
  const word = TIMES.find(([re]) => re.test(h)); const x = /^(?:x ?(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?) ?x)$/.exec(h); const n = Number(x?.[1] ?? x?.[2] ?? (h !== text && /^\d{1,2}$/.test(h) && /batch|recipe|pour/.test(text) && !/ of /.test(text) ? h : 0));
  const size = /\b(batch|recipe|pour)$/.test(text) ? SIZED_BATCH[h] : undefined;
  if (word || n > 0 || size) return { times: word?.[1] ?? size ?? n };
  const many = /^(?:makes |batch of |for )?(\d{1,4})(?: (\p{L}+))?$/u.exec(tidy(heading)); const u = many?.[2] ? findUnit(many[2]) : null;
  if (many && !many[2] && batchKind(heading).kind !== 'count') return null;
  return many && Number(many[1]) > 0 && (!u || u.dim === 'count') && !/^(packs?|pk|count|ct|days?|weeks?|months?|years?|hours?|min|minutes?)$/.test(many[2] ?? '') ? { count: Number(many[1]) } : null;
}

/** Names across the top with nothing over the first column, and a named row of figures under them. */
function blankCorner(grid: Grid, cells: Cell[][], r: number): boolean {
  const at = grid[r]!.flatMap((t, c) => (t ? [c] : [])); const under = cells.slice(r + 1, r + 6).filter((x) => x.some((c) => c.kind !== 'empty'));
  return at.length > 1 && at[0]! > 0 && at.every((c) => cells[r]![c]!.kind === 'text' || COSTS.includes(headingRole(grid[r]![c]!)?.role as Role)) && under.length > 1
    && under.every((x) => x.slice(0, at[0]).some(isName)) && at.filter((c) => under.filter((x) => isNumeric(x[c]!)).length * 2 > under.length).length > 1;
}

function isHeading(grid: Grid, cells: Cell[][], r: number): boolean {
  const row = grid[r]!;
  // "Batch of 12" heads a column of amounts when the other cells are headings too.
  const batches = row.filter((t) => BATCH_OF.test(t));
  const sizes = /^(materials?|ingredients?|components?|supplies)$/i.test(row.find(Boolean) ?? '') && cells[r]!.filter((c) => c.kind === 'amount').length > 1;
  // So do "x1, x2, x3" and "6, 12, 18", which are numbers of batches or products.
  const scales = headingRole(row.find(Boolean) ?? '')?.role === 'material' && row.filter(scaleOf).length > 1 && row.some((t, i) => COSTS.includes(headingRole(t)?.role as Role) || (scaleOf(t) && cells[r + 1]?.[i]!.kind === 'money'));
  if (filled(row) < 2 || cells[r]!.some((c, i) => (isNumeric(c) && !(sizes && c.kind === 'amount') && !(scales && scaleOf(row[i]!))) || (c.kind === 'makes' && !BATCH_OF.test(row[i]!) && !(scales && scaleOf(row[i]!))))) return false;
  if (batches.length && !row.some((t) => headingRole(t)?.role === 'material')) return false;
  if (blankCorner(grid, cells, r) || (filled(row) > 2 && columnsAddUp(grid, cells, r, Math.min(grid.length, r + 60)))) return true;
  const roles = new Set<Role>();
  let hits = 0;
  for (const text of row) { const role = headingRole(text)?.role ?? (PERCENT_HEADING.test(text) ? 'amount' : VERSIONS.test(text) ? 'product' : null); if (role) { roles.add(role); hits++; } }
  // Whatever its words are, a row of nothing but words over rows of a name and figures in the same columns is their heading.
  const at = row.flatMap((t, c) => (t ? [c] : [])); const below = cells.slice(r + 1, r + 3);
  if (at.length > 2 && hits > 0 && at.every((c) => cells[r]![c]!.kind === 'text') && below.length === 2 && below.every((x) => isName(x[at[0]!]!) && at.slice(1).filter((c) => isNumeric(x[c]!)).length > 1 && x.every((c, i) => c.kind === 'empty' || at.includes(i)))) return true;
  if (roles.size < 2 && !(hits >= 1 && (roles.has('material') || roles.has('product')) && filled(row) >= 3)) return false;
  const next = cells.slice(r + 1, r + 6).filter((x) => x.some((c) => c.kind !== 'empty'));
  if (labeledName(row, cells[r]!) !== null && (/:\s*$/.test(row.find(Boolean)!) || !next[0] || !isLineRow(next[0]))) return false;
  return next.some((x) => x.some(isNumeric));
}

export interface Shape { /** Every value is different. */ distinct: boolean; /** At least two are. */ varied: boolean; text: number; numeric: number; percent: number; rate: number; money: number; amount: number; unit: number; used: number }

function shapeOf(grid: Grid, cells: Cell[][], start: number, end: number, col: number, skip: (r: number) => boolean): Shape {
  const rows = Array.from({ length: end - start }, (_, i) => start + i).filter((r) => !skip(r) && cells[r]![col]!.kind !== 'empty'); const values = new Set(rows.map((r) => grid[r]![col]!)).size;
  const s: Shape = { distinct: rows.length > 1 && values === rows.length, varied: values > 1, text: 0, numeric: 0, percent: 0, rate: 0, money: 0, amount: 0, unit: 0, used: rows.length };
  for (const r of rows) {
    const c = cells[r]![col]!;
    if (isNumeric(c)) s.numeric++; else if (isName(c)) s.text++;
    if (c.kind === 'unit' || c.kind === 'percent' || c.kind === 'rate' || c.kind === 'money' || (c.kind === 'amount' && !c.loose)) s[c.kind]++;
  }
  // "1 scoop" among real amounts is an amount too.
  if (s.amount && s.text) for (const r of rows) if (cells[r]![col]!.kind === 'text' && counted(grid[r]![col]!, cells[r]![col])?.kind === 'amount') { s.text--; s.numeric++; s.amount++; }
  return s;
}

/** "2 wires, 2 pearls" or "Wax 8 oz, jar 1" in one cell. */
export const LIST_IN_CELL = /\d\s*\p{L}[^,;+]*[,;+]\s*\d|\p{L}[^,;+]*\d[^,;+]*[,;+]\s*\p{L}[^,;+]*\d/u;
type Layout = Pick<Section, 'kind' | 'roles' | 'units' | 'lots' | 'sets' | 'doubt' | 'either'>;
const stemOf = (heading: string): { stem: string; n: number | null } => { const m = /^(.*[^\d\s#(.-])[\s#(.-]*(\d{1,2})\)?$/.exec(heading.trim()); return m ? { stem: m[1]!, n: Number(m[2]) } : { stem: heading.trim(), n: null }; };

/** "Material 1, Qty 1, Material 2, Qty 2", or the same headings over and over. Gives the set each column is in, or null when there is one material to a row. */
function setsIn(headings: string[]): (number | null)[] | null {
  const stems = headings.map(stemOf); const roles = stems.map((x) => headingRole(x.stem)?.role ?? null);
  const works = (sets: (number | null)[]) => {
    const of = new Set(sets.filter((n, c) => n !== null && roles[c] === 'material'));
    return of.size > 1 && [...of].every((n) => roles.some((r, c) => sets[c] === n && (r === 'amount' || COSTS.includes(r!)))) ? sets.map((n) => (of.has(n) ? n : null)) : null;
  };
  const same = headings.map((h) => headings.flatMap((x, c) => (h && x.toLowerCase() === h.toLowerCase() ? [c] : [])));
  // "Component 1, Cost, Component 2, Cost": a plain heading that comes back belongs to the number before it.
  let last: number | null = null;
  const numbered = works(stems.map((x) => x.n)) ?? works(stems.map((x, c) => (x.n !== null ? (last = x.n) : same[c]!.length > 1 ? last : null)));
  if (numbered) return numbered;
  const times = same.find((at, c) => roles[c] === 'material' && at.length > 1)?.length;
  return times ? works(headings.map((_, c) => (same[c]!.length === times ? same[c]!.indexOf(c) + 1 : null))) : null;
}

/** Works out the first material's columns as if they were alone, then gives the others the same meanings. */
function manyMaterials(grid: Grid, cells: Cell[][], section: Pick<Section, 'start' | 'end' | 'header'>, sets: (number | null)[]): Layout {
  const heading = grid[section.header!]!; const stem = heading.map((h, c) => (sets[c] === null ? h : stemOf(h).stem).toLowerCase());
  const first = sets.find((n) => n !== null)!;
  // Beside the materials' own costs, a lone price is what the product sells for, and a total only repeats them.
  const whole = heading.map((h, c) => (sets[c] === null ? headingRole(h)?.role ?? null : null));
  const costly = heading.some((_, c) => sets[c] === first && COSTS.includes(headingRole(stem[c]!)?.role as Role));
  const apart = (c: number) => costly && COSTS.includes(whole[c] as Role);
  const alone = <T>(rows: T[][], blank: T) => rows.map((row) => row.map((x, c) => ((sets[c] !== null && sets[c] !== first) || apart(c) ? blank : x)));
  const g = alone(grid, ''); g[section.header!] = g[section.header!]!.map((t, c) => (t && sets[c] !== null ? stemOf(t).stem : t));
  const out = rolesFor(g, alone(cells, EMPTY), section, 'recipes');
  // Whatever names the row, left of the first material, is the product, even under "Item name".
  const name = heading.findIndex((_, c) => sets[c] === null && cells.slice(section.header! + 1, section.end).some((row) => isName(row[c]!)));
  if (!out.roles.includes('product') && name >= 0 && name < sets.findIndex((n) => n !== null)) out.roles[name] = 'product';
  const twin = (c: number) => (sets[c] === null ? c : stem.findIndex((t, i) => sets[i] === first && t === stem[c]));
  return {
    kind: 'recipes', sets,
    roles: heading.map((_, c) => (apart(c) ? (whole[c] === 'packPrice' ? 'salePrice' : 'ignore') : out.roles[twin(c)] ?? 'ignore')),
    units: heading.map((_, c) => out.units[twin(c)] ?? null),
    ...(out.lots ? { lots: Object.fromEntries(heading.flatMap((_, c) => (out.lots![twin(c)] ? [[c, out.lots![twin(c)]!]] : []))) } : {}),
  };
}

/** Gives every column a meaning for one kind of section, using its heading first and its contents second. */
export function rolesFor(grid: Grid, cells: Cell[][], section: Pick<Section, 'start' | 'end' | 'header'>, kind: Kind | null): Layout {
  const width = grid[0]?.length ?? 0;
  const { start, end, header } = section;
  const sets = header !== null && (kind === null || kind === 'recipes') ? setsIn(grid[header]!) : null;
  if (sets) return manyMaterials(grid, cells, section, sets);
  const skip = (r: number) => r === header || (header !== null && r < header) || !isDataRow(cells[r]!) || isDetailRow(grid[r]!, cells[r]!) || isTotalRow(grid[r]!, cells[r]!);
  const shapes = Array.from({ length: width }, (_, c) => shapeOf(grid, cells, start, end, c, skip));
  const units: (string | null)[] = Array.from({ length: width }, () => null);
  const roles: Role[] = Array.from({ length: width }, () => 'ignore');
  const known = Array.from({ length: width }, () => false);
  const heading = (c: number) => (header === null || c < 0 ? '' : grid[header]![c]!);
  const lots: Record<number, number> = {};
  const title = titleOf(grid, cells, section);
  /** "Bars" over whole numbers: how many each product makes. */
  const isPieces = (c: number) => PIECES_ROW.test(heading(c)) && isWhole(c);
  const isWhole = (c: number) => cells.slice(start, end).every((x, i) => { const v = x[c]!; return skip(start + i) || v.kind === 'empty' || (v.kind === 'number' && v.n % 1_000_000 === 0); });
  const rows = Array.from({ length: end - start }, (_, i) => start + i).filter((r) => !skip(r) && !grid[r]!.some((t) => t !== '' && isTimeRow(t, grid[r]!, cells[r]!)));
  if (header !== null && (kind === null || kind === 'recipes')) {
    /** The table read without some of its columns, with new words over others. */
    const without = (off: number[], word: (t: string, c: number) => string) => {
      const less = <T>(list: T[][], blank: T) => list.map((row) => row.map((x, c) => (off.includes(c) ? blank : x)));
      const g = less(grid, ''); g[header] = g[header]!.map(word); return rolesFor(g, less(cells, EMPTY), section, kind);
    };
    const used = (unit: string | null) => `Amount used${unit ? ` (${unit})` : ''}`;
    const scaled = batchSizes(cells, rows, grid[header]!, shapes, title.n, title.name !== null);
    if (scaled) {
      const ways = scaled.map(({ off, kept }) => without(off, (t, c) => (!kept.includes(c) ? t : shapes[c]!.money ? 'Cost used' : used(headAndUnit(t).unit))));
      return ways.length > 1 ? { ...ways[0]!, doubt: ways.map((w) => w.roles) } : ways[0]!;
    }
    // The amount for one says nothing new beside the amount for the batch.
    const pair = batchAndOne(grid, cells, rows, header, shapes, title.n);
    if (pair) return without([pair.one], (t, c) => (c === pair.batch ? used(headAndUnit(t).unit ?? unitInWords(t)) : t));
  }
  let doubt: Role[][] | null = null;
  const costsOf = header === null ? [] : grid[header]!.flatMap((h, c) => (COST_OF.test(h.trim()) && shapes[c]!.money * 2 > shapes[c]!.used ? [c] : []));
  // "Qty made" helped to see what every row is. How many a batch makes is for the maker to say.
  const done = (k: Kind) => { roles.forEach((x, c) => { if (x === 'makes' && MADE.test(heading(c))) roles[c] = 'ignore'; }); if (k === 'gridRows') roles.forEach((x, c) => { if (['ignore', 'note', 'material', 'product'].includes(x) && c !== roles.indexOf('product') && VARIANT.test(heading(c).trim()) && shapes[c]!.text > 0) roles[c] = 'variant'; else if (x === 'product' && c !== roles.indexOf('product') && !shapes[c]!.text) roles[c] = 'ignore'; }); return { kind: k, roles, units, ...(Object.keys(lots).length ? { lots } : {}), ...(doubt ? { doubt } : {}) }; };
  const isUnits = (c: number) => !!shapes[c] && shapes[c].unit * 2 > shapes[c].used;
  /** Words, with no other column that names a material. Two things in one cell are not a name. */
  const onlyNames = (c: number) => shapes[c]!.text * 2 > shapes[c]!.used && !grid.slice(start, end).some((row) => LIST_IN_CELL.test(row[c]!))
    && !shapes.some((s, i) => i !== c && s.text > 0 && s.unit * 2 <= s.used && (headingRole(heading(i))?.role === 'material' || (headingRole(heading(i))?.role === 'product' && !MATERIAL_WORD.test(heading(c)) && !CODE.test(heading(i)))));
  /** Amounts under a heading that says they are used. A batch size stays the same from one material to the next. */
  const isUsed = (c: number) => { const s = shapes[c]!; const h = tidy(heading(c)); return (USED_WORD.test(h) || (/^batch (qty|quantity|amount|amt)$/.test(h) && s.varied)) && s.numeric * 2 > s.used && !s.money && !s.rate && !isPerOne(heading(c)) && !MONEY_WORD.test(h) && headingRole(h)?.role !== 'yield' && (s.amount > 0 || AMOUNT_WORD.test(h) || headingRole(h)?.role !== 'lineCost'); };
  const uses = shapes.flatMap((_, c) => (isUsed(c) ? [c] : []));

  const pairs = kind === null || kind === 'grid' || kind === 'gridRows' ? pairsIn(Array.from({ length: width }, (_, c) => (shapes[c]!.numeric ? heading(c) : '')), (c) => shapes[c]!.money > 0) : [];
  if (pairs.length > 1) {
    for (const p of pairs) { roles[p.amount] = 'grid'; roles[p.cost] = 'lineCost'; units[p.amount] = p.unit; }
    const side = shapes.findIndex((s, c) => roles[c] === 'ignore' && s.text > 0);
    if (side >= 0) {
      const rest = roles.flatMap((r, c) => (r === 'ignore' && c !== side ? [{ c, role: headingRole(heading(c))?.role }] : []));
      // One product per row, when the first column is headed as one or every row says how many it makes or sells for.
      const down = kind === 'gridRows' || (kind === null && (headingRole(heading(side))?.role === 'product' || rest.some((x) => x.role === 'makes' || x.role === 'salePrice')));
      roles[side] = down ? 'product' : 'material';
      for (const { c, role } of rest) {
        if (down && isPieces(c)) roles[c] = 'makes';
        else if (role && (down ? ['makes', 'salePrice', 'minutes'] : ['unit', 'stock']).includes(role)) roles[c] = role;
        // The materials have costs of their own, so a lone price is what the product sells for.
        else if (down && /^price$/i.test(heading(c).trim())) roles[c] = 'salePrice';
      }
      return done(down ? 'gridRows' : 'grid');
    }
  }

  const signs = shapes.some((s) => (s.money + s.rate) * 2 > s.used && s.used > 0);
  // One pack, what it gives and what one of those costs. The sheet's sums can't say whether a whole pack went in or one piece of it.
  let stories: ReturnType<typeof packOrUsed> = null;
  if (header !== null) {
    for (let c = 0; c < width; c++) {
      const s = shapes[c]!; const coins = s.money * 2 > s.used;
      const h = coins && PER_BATCH.test(heading(c).trim()) ? { role: 'lineCost' as Role, unit: null } : VERSIONS.test(heading(c).trim()) && onlyNames(c) ? { role: 'product' as Role, unit: null } : headingRole(heading(c));
      // What the cells hold beats what the heading sounds like: "Recipe unit" over lb and oz is no product.
      if (s.unit * 2 > s.used && !['perUnit', 'packUnit'].includes(h?.role ?? '')) { roles[c] = 'unit'; known[c] = true; continue; }
      if (uses.length === 1 && uses[0] === c && h?.role !== 'packSize') { roles[c] = 'amount'; units[c] = h?.unit ?? nameAndUnit(heading(c)).unit ?? unitInWords(heading(c)); known[c] = true; continue; }
      if (costsOf.length > 1 && costsOf.includes(c)) continue;
      if (WASTE.test(tidy(heading(c))) && (s.percent * 2 > s.used || (/%|percent|pct/i.test(heading(c)) && s.numeric * 2 > s.used))) { roles[c] = 'waste'; known[c] = true; continue; }
      // "Line 1, 2, 3" numbers the rows.
      if (STEP.test(heading(c).trim()) && !s.money && !s.rate && !s.amount && !s.unit) { if (s.numeric) { roles[c] = 'note'; known[c] = true; } continue; }
      if (!h || (MADE.test(heading(c)) && !isWhole(c))) continue;
      let { role } = h;
      // "Use" over words, beside a real column of amounts, says what a material is for.
      if (role === 'amount' && s.used && s.text === s.used && shapes.some((x, b) => b !== c && x.numeric * 2 > x.used && headingRole(heading(b))?.role === 'amount') && !onlyNames(c)) continue;
      // Beside figures with a money sign, a plain number is no money unless its heading says so. "Total" and "Each" can be amounts.
      if (COSTS.includes(role) && signs && s.numeric && !s.money && !s.rate && !s.amount && !MONEY_WORD.test(heading(c))) role = 'amount';
      // "Materials needed" and "Things I use" sound like amounts. Over the only names in the table they can't be.
      if (FIGURES.includes(role) && onlyNames(c)) role = 'material';
      if (COSTS.includes(role) && s.used && !s.money && !s.rate && s.numeric === s.amount) {
        // The heading says price and the cells don't, as when "Price per" heads what a pack holds.
        if (s.text === s.used && !s.unit) continue;
        if (s.amount || s.unit) role = role === 'lineCost' && s.amount ? 'packSize' : 'perUnit';
      }
      if (role === 'amount' && coins && isPerOne(heading(c))) role = 'oneCost';
      // "Units" over "128 oz" or 90 says how much, not in what.
      if ((role === 'unit' || role === 'packUnit') && s.numeric * 2 > s.used) role = role === 'unit' ? 'amount' : 'packSize';
      if ((role === 'perUnit' && s.money) || (role === 'material' && s.numeric && !s.text)) role = 'packPrice';
      // A plain number with its unit in the next column is an amount, whatever total its heading speaks of.
      if (role === 'lineCost' && !s.money && !s.rate && !MONEY_WORD.test(heading(c)) && (BUY_WORD.test(heading(c)) || isUnits(c + 1))) role = 'packSize';
      roles[c] = role; units[c] = h.unit ?? (role === 'amount' || role === 'packSize' || role === 'lineCost' ? unitInWords(heading(c)) : null); known[c] = true; if (h.lot) lots[c] = h.lot;
    }
    // What one product's share of a line costs, beside the cost of the line. Its heading may only name the product, as in "Bar $".
    const coinAt = (r: number, c: number) => worth(cells[r]![c]!);
    // With no money sign, figures in cents beside the cost of the line are money too.
    const inCents = (c: number, sure: boolean) => { const s = shapes[c]!; return s.money * 2 > s.used || (!signs && sure && s.used > 1 && s.numeric === s.used && rows.every((r) => /^(\d*[.,]\d\d)?$/.test(grid[r]![c]!))); };
    const share = title.n ?? 0;
    if (share > 1 && !roles.includes('oneCost')) {
      const one = shapes.findIndex((s, c) => inCents(c, true) && s.used > 1 && !['packPrice', 'packSize'].includes(roles[c]!) && shapes.some((_, b) => b !== c && inCents(b, COSTS.includes(roles[b]!)) && rows.every((r) => !coinAt(r, c) === !coinAt(r, b) && Math.abs(coinAt(r, c) * share - coinAt(r, b)) <= 5_100 * share) && rows.some((r) => coinAt(r, c))));
      if (one >= 0 && (roles[one] === 'product' || (roles[one] === 'amount' && roles.filter((x) => x === 'amount').length > 1))) { roles[one] = 'oneCost'; known[one] = true; }
    }
    // Pounds in one column and ounces in the next are one amount, unless both say the same thing.
    const amounts = roles.flatMap((r, c) => (r === 'amount' && units[c] && findUnit(units[c]!)!.dim === 'weight' && findUnit(tidy(heading(c))) ? [c] : []));
    if (amounts.length === 2) {
      const [a, b] = amounts as [number, number]; const n = (r: number, c: number) => { const x = cells[r]![c]!; return x.kind === 'number' ? x.n : 0; };
      if (rows.some((r) => Math.abs(toBase(n(r, a), units[a]!) - toBase(n(r, b), units[b]!)) > toBase(n(r, a), units[a]!) * 0.05)) roles[b] = 'more';
    }
    // "Batch" over the same whole number all the way down a product is how many it makes. An amount changes from line to line.
    const batch = known.findIndex((k, c) => !k && /^batch$/i.test(heading(c).trim()) && isWhole(c)); const by = roles.indexOf('product');
    if (batch >= 0 && roles.includes('amount') && rows.length > 1) {
      let name = ''; const sizes = Map.groupBy(rows, (r) => (name = (by < 0 ? '' : grid[r]![by]) || name));
      if ([...sizes.values()].every((list) => new Set(list.map((r) => grid[r]![batch]).filter(Boolean)).size === 1) && (sizes.size > 1 || rows.length > 2)) { roles[batch] = 'makes'; known[batch] = true; }
    }
    packMakes(roles, grid, rows);
    settle(roles, known, shapes, grid[header]!, title);
    costInOne(roles, grid[header]!, title);
    stories = kind === null || kind === 'recipes' ? packOrUsed({ cells, rows, shapes, heading }, title.name ?? '') : null;
    // With no name above, only headings that speak of uses make it a recipe. Otherwise it may be a list of what things cost to buy.
    if (!title.name && !(stories?.length === 1 && Object.values(stories[0]!).includes('oneCost'))) stories = null;
    if (stories) roles.forEach((r, c) => { const mine = stories![0]![c]; if (mine) known[c] = true; if (mine || COSTS.includes(r) || r === 'amount') roles[c] = mine ?? 'ignore'; });
  }
  // Shares of a batch. They are the amounts only when nothing else is.
  const shares = shapes.flatMap((s, c) => ((PERCENT_HEADING.test(heading(c).trim()) && !s.amount && !s.money && !s.rate || (!known[c] && s.percent * 2 > s.used)) && s.used > 0 && !NOT_SHARE.test(heading(c)) ? [c] : []));
  for (const c of shares) { roles[c] = 'ignore'; known[c] = true; units[c] = null; }
  const has = (r: Role) => roles.includes(r);
  // Two or more columns of money under names of their own are what goes into each product, beside its total.
  const costly = shapes.filter((s, c) => s.used > 1 && s.money * 2 > s.used && headingRole(heading(c)) === null).length > 1;
  if (kind === null && header !== null && !costly && !stories && !(title.name && title.makes) && isFinishedList(grid[header]!) && !shapes.some((s) => s.unit * 2 > s.used) && shapes.filter((s, c) => s.amount * 2 > s.used || (s.numeric * 2 > s.used && nameAndUnit(heading(c)).unit)).length < 2) return { kind: 'ignore', roles: roles.map(() => 'ignore'), units };
  const free = (c: number) => !known[c] && shapes[c]!.used > 0;
  const mostly = (c: number, k: Exclude<keyof Shape, 'distinct' | 'varied'>) => shapes[c]!.used > 0 && shapes[c]![k] * 2 > shapes[c]!.used;

  // Headings that mean nothing by themselves are settled when the sheet's own sums come out with them.
  const table: Table = { grid, cells, rows, roles, units, lots, shapes, heading };
  if (header !== null && kind === null && has('material')) {
    const found = readings(table);
    // What was bought times its price is a price list, so it takes more than that.
    if (found?.proven && (found.best.size !== null || !known[found.best.use])) kind = 'recipes';
  }

  // A "Total" row under the columns they add up settles that the products are across the top, whatever stands in the corner.
  const summed = header !== null && kind === null ? columnsAddUp(grid, cells, header, end) : null;
  if (summed) {
    roles.fill('ignore'); known.fill(true); roles[summed.side] = 'material';
    for (const c of summed.across) { roles[c] = 'grid'; units[c] = headAndUnit(heading(c)).unit; }
    return done('grid');
  }

  // Grids: headings that are names, with figures underneath.
  if (header !== null && kind !== 'recipes' && kind !== 'prices') {
    // Amounts with a unit after each of them are what was bought and used, not two products.
    const measured = shapes.filter((s, c) => s.numeric * 2 > s.used && isUnits(c + 1)).length > 1;
    // "Size, Fabric, Strap, Total" where every total is the money left of it: each row is a product, whatever stands in the corner.
    const parts = kind === 'grid' ? null : rowsAddUp(cells, rows, heading, shapes);
    const across = measured ? [] : parts?.across ?? Array.from({ length: width }, (_, c) => c).filter((c) => heading(c) && mostly(c, 'numeric') && (!known[c] || roles[c] === 'product') && !SOLD.test(heading(c)));
    const twoNames = roles.some((x, c) => x === 'product' && !across.includes(c) && shapes[c]!.text > 0);
    const sideMaterial = roles.findIndex((r) => r === 'material');
    let sideProduct = roles.findIndex((r, c) => r === 'product' && !across.includes(c));
    // A blank corner above a list of names is the product column when the other headings describe products.
    if (sideProduct < 0 && (has('makes') || has('salePrice'))) sideProduct = shapes.findIndex((s, c) => (!heading(c) || !known[c]) && !across.includes(c) && s.text > 0);
    const pieces = sideProduct >= 0 && sideMaterial < 0 && !has('makes') ? across.find(isPieces) : undefined;
    // Under a product's own name, one more column of figures is how much is used, whatever it is called.
    const only = across[0];
    const used = kind === null && across.length === 1 && title.name && sideMaterial >= 0 && !has('amount') && !shapes[only!]!.money && (title.makes || (roles[only!] !== 'product' && !/\s/.test(heading(only!).trim()))) ? only : undefined;
    for (const [c, role] of [[pieces, 'makes'], [used, 'amount']] as const) if (c !== undefined) { roles[c] = role; known[c] = true; across.splice(across.indexOf(c), 1); }
    // Beside columns written with a money sign, plain numbers count something. They are no cost unless the maker says so, or they are all written with cents.
    if (across.filter((c) => mostly(c, 'money')).length > 1) for (const c of across.filter((c) => !shapes[c]!.money && !shapes[c]!.amount && !headAndUnit(heading(c)).unit && !rows.every((r) => !grid[r]![c] || /[.,]\d\d$/.test(grid[r]![c]!)))) { across.splice(across.indexOf(c), 1); roles[c] = 'ignore'; known[c] = true; }
    let guess: Kind | null = null;
    if (sideMaterial < 0 && sideProduct < 0 && across.length > 1) {
      const corner = shapes.findIndex((s, c) => !heading(c) && !across.includes(c) && s.text > 0);
      if (corner >= 0 && corner < across[0]!) { roles[corner] = 'material'; known[corner] = true; guess = 'grid'; }
    }
    // A product column beside a material column says what every row is, so nothing across the top is a product.
    // One column of money beside pack prices, such as "Tax", is no product either.
    if (across.length && sideMaterial >= 0 && !has('amount') && !twoNames && !(across.length === 1 && shapes[across[0]!]!.money && (has('packPrice') || title.makes))) guess = 'grid';
    else if (across.length >= 2 && sideProduct >= 0 && sideMaterial < 0) {
      // "Oat soap, Small, Large" over "Makes, 10, 20": the products are the columns, whatever stands in the corner.
      const sized = cells.slice(header + 1, end).some((x, i) => MAKES_ROW.test(grid[header + 1 + i]![sideProduct]!) && across.filter((c) => isNumeric(x[c]!)).length > 1);
      guess = sized ? 'grid' : 'gridRows';
      if (sized) roles[sideProduct] = 'material';
    }
    const names = parts?.side ?? roles.indexOf('material'); let either = false; const price = roles.findIndex((x, c) => x === 'salePrice' || /^price$/i.test(heading(c).trim()));
    if (kind === null && across.length > 1 && names >= 0 && (parts || (guess === 'grid' && !MATERIAL_WORD.test(heading(names)) && rows.every((r) => across.every((c) => ['money', 'empty'].includes(cells[r]![c]!.kind)))))) {
      const bought = (list: string[]) => list.filter((t) => BOUGHT.test(t)).length / list.length; const down = bought(rows.map((r) => grid[r]![names]!)); const over = bought(across.map(heading));
      // When the materials have costs of their own, a price beside them is what the product sells for. A batch size is about a product too.
      if (roles[names] === 'product' || price >= 0 || has('makes') || has('yield') || (parts && down <= over)) guess = 'gridRows';
      // Names both ways and nothing to say which of them are made. Only when nothing across the top is a thing people buy is it plain. Otherwise the maker is asked.
      else if (parts || ((over > 0 || !down) && !grid.slice(header, end).some((row) => MAKES_ROW.test(row[names]!)))) { either = true; guess = over > down ? 'gridRows' : 'grid'; }
      roles[names] = guess === 'gridRows' ? 'product' : 'material';
    }
    if (kind === 'grid' || kind === 'gridRows' || guess) {
      const k: Kind = kind === 'grid' || kind === 'gridRows' ? kind : guess!;
      // "Oil $" with no amount beside it is no product's name. Better to say so than to make products up.
      if (kind === null && across.some((c) => PAIR_COST.test(heading(c))) && across.some((c) => !PAIR_COST.test(heading(c)))) return { kind: 'ignore', roles: roles.map(() => 'ignore'), units };
      // "Both" or "All in" after them, holding what the others add up to, is no product or material of its own.
      const sum = rows.length > 1 && addsUp(cells, rows, across.slice(0, -1), across.at(-1)!) ? across.pop()! : -1;
      if (sum >= 0) roles[sum] = 'ignore';
      if (k === 'gridRows') { if (parts) roles[parts.whole] = 'lineCost'; if (price >= 0) roles[price] = 'salePrice'; if (has('yield')) roles[roles.indexOf('yield')] = 'makes'; }
      for (const c of across) { roles[c] = 'grid'; units[c] = headAndUnit(heading(c)).unit; }
      const side: Role = k === 'grid' ? 'material' : 'product';
      if (!roles.includes(side)) {
        const c = shapes.findIndex((s, i) => roles[i] !== 'grid' && s.text > 0);
        if (c >= 0) roles[c] = side;
      }
      return { ...done(k), ...(either ? { either } : {}) };
    }
  }

  // A heading that sounds like a product, over plain numbers, beside a real product column.
  // Money never names a product, and neither do plain numbers unless they are its code.
  const byName = roles.some((x, c) => x === 'product' && shapes[c]!.text > 0);
  roles.forEach((x, c) => { if (x === 'product' && mostly(c, 'numeric') && (byName || shapes[c]!.money || title.name || !CODE.test(heading(c)))) { roles[c] = 'ignore'; known[c] = false; } });
  // Under a title with its batch size, "Phase A" or "Bin 4" left of the materials is not their name.
  const words = header !== null && title.name && title.makes && !has('material') ? shapes.flatMap((_, c) => (free(c) && mostly(c, 'text') ? [c] : [])) : [];
  const own = words.filter((c) => !STEP.test(heading(c).trim()) && !KIND.test(heading(c).trim()) && !rows.every((r) => !grid[r]![c] || /\d/.test(grid[r]![c]!)));
  const main = own.find((c) => shapes[c]!.distinct) ?? own[0] ?? roles.findIndex((x, c) => x === 'product' && shapes[c]!.text > 0); if (words.length > (own.length ? 1 : 0) && main >= 0) { roles[main] = 'material'; known[main] = true; }
  // Fill what the headings did not say, from left to right.
  for (let c = 0; c < width; c++) {
    if (!free(c)) continue;
    const s = shapes[c]!;
    let role: Role = 'note';
    if (mostly(c, 'unit')) role = !has('unit') && has('amount') ? 'unit' : has('packSize') && !has('packUnit') ? 'packUnit' : 'note';
    else if (mostly(c, 'rate') || (s.rate > 0 && (s.rate + s.money) * 2 > s.used)) role = has('unitPrice') || has('packPrice') ? 'lineCost' : 'unitPrice';
    else if (mostly(c, 'numeric')) {
      // A column of figures that all end in cents, such as 4,50, is money even with no sign.
      const cents = has('amount') && !s.money && !s.amount && grid.slice(start, end).every((row, i) => skip(start + i) || !row[c] || /^\d*[.,]\d\d$/.test(row[c]!));
      if (s.money * 2 > s.used || cents) role = has('unitPrice') || has('packPrice') ? (has('lineCost') || heading(c) ? 'ignore' : 'lineCost') : 'packPrice';
      else if (!has('amount') && kind !== 'prices') role = 'amount';
      else if (!has('packSize') && (s.amount > 0 || !has('packPrice'))) role = 'packSize';
      else role = has('packPrice') || has('unitPrice') ? 'ignore' : 'packPrice';
    } else if (s.text > 0) {
      if (!has('material')) role = 'material';
      else if (!has('product') && kind !== 'prices' && c > roles.indexOf('material') && !has('amount') && mostly(c, 'text')) {
        // Two columns of words before any amount: the first is the product.
        roles[roles.indexOf('material')] = 'product';
        role = 'material';
      }
    }
    roles[c] = role;
  }
  if (!has('material')) {
    const c = roles.findIndex((r, i) => (r === 'product' || r === 'note' || r === 'ignore') && shapes[i]!.text > 0);
    if (c >= 0) roles[c] = 'material';
  }
  const priced = has('packPrice') || has('unitPrice');
  if (!has('amount') && kind !== 'prices' && has('material') && (priced || kind === 'recipes') && !has('packSize') && shares.length) { roles[shares[0]!] = 'amount'; units[shares[0]!] = PERCENT; }
  const log = header !== null && !has('product') && !title.makes && has('amount') && grid[header]!.some((h) => /\bdate\b|\bordered\b|\binvoice\b/i.test(h));
  const stockList = (has('packSize') || has('stock')) && !has('product') && (priced || has('lineCost'));
  // A name with a batch size, then materials with only a cost each: that is a recipe, not a list of what things cost to buy.
  const named = title.name !== null && title.makes && onlyCosts(roles, units, shapes);
  const guess: Kind = log ? 'prices' : has('amount') || has('oneCost') || has('yield') || named ? 'recipes' : stockList ? 'prices' : has('lineCost') ? 'recipes' : has('material') && priced ? 'prices' : 'ignore';
  const k = kind ?? guess;
  if (k === 'prices') {
    for (let c = 0; c < width; c++) {
      if (roles[c] === 'amount') roles[c] = has('packSize') ? 'ignore' : 'packSize';
      if (roles[c] === 'unit') roles[c] = has('packUnit') ? 'ignore' : 'packUnit';
      if (roles[c] === 'product') roles[c] = 'note';
      if (roles[c] === 'yield') roles[c] = has('packSize') ? 'ignore' : 'packSize';
      if (roles[c] === 'lineCost' || roles[c] === 'oneCost') roles[c] = has('packPrice') || has('unitPrice') ? 'ignore' : 'packPrice';
    }
  }
  const found = k === 'recipes' && !stories ? readings(table) : null;
  if (found) {
    const ways = [found.best, ...found.rivals].map(found.set);
    if (found.rivals.length && [found.best, ...found.rivals].some((w) => w.size !== null)) doubt = ways;
    ways[0]!.forEach((r, c) => { roles[c] = r; });
    // The sheet's own costs came out, so an amount with no unit is in the unit of the amount beside it.
    const { size, use } = found.best;
    if (found.proven && size !== null && !roles.includes('unit') && !roles.includes('packUnit') && !shapes[size]!.amount && !shapes[use]!.amount) { units[size] ??= units[use] ?? null; units[use] ??= units[size] ?? null; }
  }
  // Delivery can only be shared over a pack.
  const shared = has('packPrice') && has('packSize');
  // How many packs were bought only matters when the price is for all of them together.
  roles.forEach((r, c) => { if ((r === 'delivery' && !shared) || (r === 'packs' && !(has('packSize') && PAID_FOR_ALL.test(heading(roles.indexOf('packPrice')))))) roles[c] = 'ignore'; });
  if (stories && stories.length > 1 && k === 'recipes') doubt = stories.map((way) => roles.map((r, c) => way[c] ?? r));
  return done(k);
}

/** A single plain cost for each material, with nothing about how much is bought or used. */
const onlyCosts = (roles: Role[], units: (string | null)[], shapes: Shape[]): boolean => {
  const c = roles.findIndex((r) => r === 'packPrice' || r === 'unitPrice');
  return c >= 0 && !units[c] && !shapes[c]!.rate && !roles.some((r, i) => i !== c && [...COSTS, 'amount', 'packSize', 'packUnit', 'perUnit', 'unit', 'stock', 'packs', 'delivery'].includes(r));
};

/** Two or more columns of money that a "Total" row adds up, under headings that are names. */
function columnsAddUp(grid: Grid, cells: Cell[][], header: number, end: number): { side: number; across: number[] } | null {
  const rows = Array.from({ length: end - header - 1 }, (_, i) => header + 1 + i).filter((r) => filled(grid[r]!)); const heading = grid[header]!;
  const total = rows.find((r) => /^(sub ?|grand )?totals?\b/i.test(grid[r]!.find(Boolean)!)); const lines = rows.filter((r) => total !== undefined && r < total);
  if (total === undefined || lines.length < 2) return null;
  const side = cells[total]!.findIndex((c) => c.kind !== 'empty');
  const across = heading.flatMap((h, c) => (c > side && filled([h]) ? [c] : []));
  // Headings that say what kind of figure stands under them, such as "Cost" and "Price", are no products.
  const names = across.every((c) => { const role = headingRole(heading[c]!)?.role; return role === undefined || role === 'product'; });
  // "Both" at the end, holding what the others add up to, is no product of its own.
  if (addsUp(cells, lines, across.slice(0, -1), across.at(-1)!)) across.pop();
  return across.length > 1 && names && lines.every((r) => isName(cells[r]![side]!)) && across.every((c) => cells[total]![c]!.kind === 'money' && Math.abs(lines.reduce((a, r) => a + worth(cells[r]![c]!), 0) - worth(cells[total]![c]!)) <= 15_000) ? { side, across } : null;
}

/** The first column of money that is the sum of the columns left of it on every row, when their headings are names. */
function rowsAddUp(cells: Cell[][], rows: number[], heading: (c: number) => string, shapes: Shape[]): { side: number; across: number[]; whole: number } | null {
  const side = shapes.findIndex((s) => s.text > 0); const across: number[] = [];
  if (side < 0 || MATERIAL_WORD.test(heading(side))) return null;
  for (let c = side + 1; c < shapes.length; c++) {
    if (shapes[c]!.money * 2 <= shapes[c]!.used || !heading(c)) continue;
    if (addsUp(cells, rows, across, c) && rows.every((r) => worth(cells[r]![c]!))) return { side, across, whole: c };
    const role = headingRole(heading(c))?.role; if (role !== undefined && !['product', 'material', 'delivery'].includes(role)) return null;
    across.push(c);
  }
  return null;
}

/**
 * "Single, Double, Triple" over figures that grow in step are one recipe written out for several batches. Gives the columns to leave out,
 * so what is left is about the batch the title speaks of. More than one list means only the maker can say which column that is.
 */
function batchSizes(cells: Cell[][], rows: number[], heading: string[], shapes: Shape[], makes: number | null, titled: boolean): { off: number[]; kept: number[] }[] | null {
  const all = heading.flatMap((h, c) => { const s = shapes[c]!; const x = s.numeric * 2 > s.used && !s.rate && !s.percent ? scaleOf(h) : null; return x ? [{ c, coin: s.money > 0, n: 'times' in x ? x.times : x.count, count: 'count' in x }] : []; });
  const [first] = all; if (!first) return null;
  // "Qty, x2, x3": the plain column is the single batch.
  if (!first.count && !first.coin && !all.some((x) => x.n === 1)) {
    const plain = heading.findIndex((h, c) => { const s = shapes[c]!; return !!h && !scaleOf(h) && s.numeric * 2 > s.used && !s.money && !s.rate && !s.percent && !BUY_WORD.test(h) && rows.every((r) => { const x = cells[r]![c]!; const y = cells[r]![first.c]!; return 'n' in x && 'n' in y && Math.abs(y.n / x.n / first.n - 1) < 0.03; }); });
    if (plain >= 0) all.push({ c: plain, coin: false, n: 1, count: false });
  }
  const ns = [...new Set(all.map((x) => x.n))].sort((a, b) => a - b);
  // Without a title, "Small batch, Large batch" are two products.
  if ((makes === null || !titled) && ns.some((n) => Object.values(SIZED_BATCH).includes(n))) return null;
  if (ns.length < 2 || all.some((x) => x.count !== first.count)) return null;
  const at = (r: number, c: number) => worth(cells[r]![c]!);
  // A jar or a wick may not grow with the batch, so most rows are enough. "Double batch" says what it is, so there more only has to be more.
  const inStep = all.every((x) => { const one = all.find((y) => y.coin === x.coin)!; const both = rows.filter((r) => at(r, x.c) && at(r, one.c)); return both.length > 0 && both.filter((r) => (first.count ? Math.abs((at(r, x.c) / at(r, one.c)) * (one.n / x.n) - 1) < 0.03 : Math.sign(at(r, x.c) - at(r, one.c)) === Math.sign(x.n - one.n))).length * 2 > both.length; });
  if (!inStep) return null;
  const but = (n: number) => ({ off: all.flatMap((x) => (x.n === n ? [] : [x.c])), kept: all.flatMap((x) => (x.n === n ? [x.c] : [])) });
  if (!first.count) return ns.includes(1) ? [but(1)] : ns.map(but);
  // "10 bars, 1 bar" is an amount for the batch beside one for each.
  if (makes === null) return ns.includes(1) ? null : [but(ns[0]!)];
  return ns.includes(makes) ? [but(makes)] : ns.map(but);
}

const FOR_ONE = /\b(each|ea|single|one|1|apiece)\b|\bper (?!batch|pour|run|recipe|loaf|mou?ld|pack|package)\p{L}+/iu;
/** Two columns of amounts where one is always the batch size times the other, as in "Total, Each". */
function batchAndOne(grid: Grid, cells: Cell[][], rows: number[], header: number, shapes: Shape[], makes: number | null): { batch: number; one: number } | null {
  const heading = grid[header]!; const sizes = heading.findIndex((h) => headingRole(h)?.role === 'makes' && !PER_BATCH.test(h.trim()));
  const amounts = shapes.flatMap((s, c) => (heading[c] && c !== sizes && !MONEY_WORD.test(heading[c]!) && s.numeric * 2 > s.used && !s.money && !s.rate && !s.percent ? [c] : []));
  const at = (r: number, c: number) => worth(cells[r]![c]!);
  const bought = (c: number) => { const h = tidy(heading[c]!); return (BUY_WORD.test(h) && !PER_BATCH.test(h)) || headingRole(h)?.role === 'packSize'; };
  for (const batch of amounts) for (const one of amounts) {
    if (batch === one || bought(batch) || bought(one) || USED_WORD.test(tidy(heading[one]!)) || PER_BATCH.test(tidy(heading[one]!))) continue;
    const both = rows.filter((r) => at(r, batch) && at(r, one)); let size = makes; let times: number | null = null; let known = true;
    const same = both.every((r) => {
      if (sizes >= 0) { const n = cells[r]![sizes]!; if (n.kind === 'number') { size = n.n / 1_000_000; times = null; } }
      const n = at(r, batch) / at(r, one); times ??= n; known &&= size !== null && Math.abs(n / size - 1) < 0.01;
      return n > 1.5 && Math.abs(n / times - 1) < 0.01;
    });
    if (both.length > 1 && same && (known || (Math.abs(times! - Math.round(times!)) < 0.01 && FOR_ONE.test(heading[one]!)))) return { batch, one };
  }
  return null;
}

interface Title { name: string | null; makes: boolean; /** The batch size, when it is a plain number. */ n: number | null }
/** The name written above the first material, and whether a batch size stands with it. */
function titleOf(grid: Grid, cells: Cell[][], { start, end, header }: Pick<Section, 'start' | 'end' | 'header'>): Title {
  const out: Title = { name: null, makes: false, n: null };
  for (let r = start; r < end; r++) {
    const row = grid[r]!; const c = cells[r]!;
    if (r === header || !filled(row)) continue;
    if ((header === null || r > header) && isMaterialLine(row, c)) break;
    const lead = row.find(Boolean)!; const label = labeledName(row, c);
    const size = c.find((x) => x.kind === 'makes')?.n ?? (isNameRow(c) ? countInName(lead)?.n : undefined) ?? (MAKES_ROW.test(lead) ? countAfter(row, c)?.n : undefined);
    if (size) { out.makes = true; out.n = size; }
    if (label !== null) out.name = row[label]!;
    else if (isNameRow(c) && ![MAKES_ROW, TOTAL, REMARK].some((re) => re.test(lead))) out.name ??= lead;
  }
  return out;
}

const PRICE_TITLE = /^((my|our|material|supply|ingredient) )?(prices?|price (list|book|sheet)|costs|what (i|we) (pay|paid))( \d{4})?\s*:?$/i;
const LIST_TITLE = /\b(prices?|supply|supplies|materials?|ingredients?|costs?|shopping|inventory|stock|expenses?|spending|list|purchases|bought|buy|invoice|orders?|suppliers?|vendors?)\b/i;
/** Names with a cost each could be one product's materials, or what things cost to buy. A product's name above them or a total under them hints at the first. So do several names, when each has a total or the same materials come back. */
export function couldBeRecipe(grid: Grid, cells: Cell[][], s: Section): boolean {
  if (s.kind !== 'prices') return false;
  const rows = Array.from({ length: s.end - s.start }, (_, i) => s.start + i).filter((r) => r !== s.header && filled(grid[r]!));
  if (!onlyCosts(s.roles, s.units, s.roles.map((_, c) => shapeOf(grid, cells, s.start, s.end, c, (r) => r === s.header || !isDataRow(cells[r]!))))) return false;
  const heads = rows.filter((r) => isNameRow(cells[r]!)); const names = heads.length; const { name } = titleOf(grid, cells, s);
  const isProduct = (text: string) => !LIST_TITLE.test(text) && !isGroupName(text);
  if (names > 1 && heads.every((r) => isProduct(grid[r]!.find(Boolean)!))) {
    const lines = rows.filter((r) => isMaterialLine(grid[r]!, cells[r]!)).map((r) => grid[r]!.find(Boolean)!.toLowerCase());
    return new Set(lines).size < lines.length || rows.filter((r) => TOTAL.test(grid[r]!.find(Boolean)!)).length >= names;
  }
  return name ? names === 1 && isProduct(name) : !names && rows.some((r) => TOTAL.test(grid[r]!.find(Boolean)!));
}

/** Tells what a pack makes from what a batch makes. A batch size stays the same from one material of a product to the next. */
function packMakes(roles: Role[], grid: Grid, rows: number[]) {
  const has = (r: Role) => roles.includes(r);
  const makes = roles.indexOf('makes'); const product = roles.indexOf('product');
  if (makes >= 0 && has('packPrice') && !has('yield') && !has('packSize') && !has('amount')) {
    let last = ''; let n = '';
    for (const r of rows) {
      const name = (product >= 0 && grid[r]![product]) || last; const now = grid[r]![makes]!;
      if (name === last && n && now && now !== n) { roles[makes] = 'yield'; break; }
      n = now || (name === last ? n : ''); last = name;
    }
  }
  if (has('packSize') || has('amount') || !has('packPrice')) roles.forEach((r, c) => { if (r === 'yield') roles[c] = 'ignore'; });
}

/** Tells the cost in one product from the price of one unit or pack. */
function costInOne(roles: Role[], heading: string[], title: Title) {
  const has = (r: Role) => roles.includes(r);
  // "Cost for 12" beside "Cost for 1", or "Each" beside "Batch".
  if (has('oneCost')) heading.forEach((h, c) => { if (/^costs? (for|of) (?!1$)\d+$/i.test(tidy(h)) && !has('lineCost')) roles[c] = 'lineCost'; });
  heading.forEach((h, c) => {
    if (roles[c] === 'unitPrice' && has('lineCost') && !has('amount') && /^(each|ea|apiece|per (one|unit|piece|item))\.?$/i.test(tidy(h))) roles[c] = 'oneCost';
    const noun = COST_PER.exec(tidy(h))?.[1]?.toLowerCase(); const u = noun ? findUnit(noun) : null;
    if (!noun || (u && u.dim !== 'count') || !['packPrice', 'unitPrice', 'ignore'].includes(roles[c]!)) return;
    const inName = !u && (title.name?.toLowerCase().includes(noun.replace(/s$/, '')) ?? false);
    const alone = !has('amount') && !has('packSize') && !roles.some((r, i) => i !== c && COSTS.includes(r));
    if (has('yield') || inName || (alone && (!u || title.makes))) roles[c] = 'oneCost';
  });
  for (const c of roles.flatMap((r, i) => (r === 'oneCost' ? [i] : [])).slice(1)) roles[c] = 'ignore';
}

const isDataRow = (cells: Cell[]): boolean => cells.some((c) => c.kind !== 'empty') && !isNameRow(cells);

/** Sorts out headings that could mean two things, such as "Item" next to "Ingredient". */
function settle(roles: Role[], known: boolean[], shapes: Shape[], heading: string[], above: Title) {
  /** The product and its batch size stand above the table. */
  const titled = above.name !== null && above.makes;
  const at = (r: Role) => roles.flatMap((x, i) => (x === r ? [i] : []));
  const vagueName = (i: number) => /^(items?|what|description)$/i.test(heading[i]!.trim());
  const isCode = (i: number) => CODE.test(heading[i]!);
  // "Pieces" beside "Pack cost" is what the pack holds.
  if (at('amount').length === 1 && !at('packSize').length && at('packPrice').some((i) => /pack|package/i.test(heading[i]!)) && /^(count|ct|pcs|pieces)$/i.test(heading[at('amount')[0]!]!.trim())) roles[at('amount')[0]!] = 'packSize';
  const codes = [...at('product'), ...at('material')].filter(isCode);
  const words = at('material').filter((i) => !isCode(i));
  const named = at('product').some((i) => !isCode(i)) || (words.length > 1 && words.some(vagueName));
  // A different code on every row belongs to the materials, not to a product.
  const names = words.length > 0 || (titled && heading.some((h, i) => h !== '' && !known[i] && shapes[i]!.text > 0));
  for (const i of codes) roles[i] = named || (names && shapes[i]!.distinct) ? 'note' : 'product';
  const mats = at('material');
  if (mats.length > 1) {
    const vague = mats.filter(vagueName);
    const pick = vague.length && vague.length < mats.length ? vague[0]! : null;
    if (pick !== null) roles[pick] = at('product').length || pick > mats.find((i) => i !== pick)! ? 'note' : 'product';
    for (const i of at('material').slice(1)) roles[i] = 'note';
  }
  const name = at('product').find((i) => shapes[i]!.text > 0 && !VARIANT.test(heading[i]!.trim())); const material = at('material')[0];
  if (name !== undefined && material !== undefined) {
    const variant = heading.findIndex((h, i) => i !== name && i !== material && VARIANT.test(h.trim()) && shapes[i]!.used > 0 && (shapes[i]!.text > 0 || i < material));
    if (variant >= 0) { roles[variant] = 'variant'; known[variant] = true; }
  }
  if (!at('material').length && at('product').length) {
    const products = at('product').filter((i) => shapes[i]!.text > 0);
    const unread = heading.findIndex((h, i) => h !== '' && !known[i] && shapes[i]!.text * 2 > shapes[i]!.used && shapes[i]!.used > 0);
    if (at('amount').length && unread > products[0]!) { roles[unread] = 'material'; known[unread] = true; }
    else if (products.length > 1) roles[products[1]!] = 'material';
  }
  if (at('material').length && !at('product').length && at('amount').length) {
    const m = at('material')[0]!;
    const left = heading.findIndex((h, i) => i < m && h !== '' && !known[i] && shapes[i]!.text > 0 && !(isCode(i) && shapes[i]!.distinct));
    // Under a title with its batch size, such a column is about the materials: a step, a store or a kind.
    if (left >= 0) { roles[left] = titled || STEP.test(heading[left]!.trim()) || (above.name !== null && KIND.test(heading[left]!.trim())) ? 'note' : 'product'; known[left] = true; }
  }
  // "Weight" beside "Amount" is about something else.
  if (at('amount').length > 1 && at('amount').some((i) => !/weight/i.test(heading[i]!))) for (const i of at('amount')) if (/weight/i.test(heading[i]!) && !/used|needed/i.test(heading[i]!)) roles[i] = 'ignore';
  // "Per jar" beside "Batch of 12": the batch is what gets made.
  if (at('amount').length > 1 && at('amount').some((i) => !isPerOne(heading[i]!))) for (const i of at('amount')) if (isPerOne(heading[i]!)) roles[i] = 'ignore';
  // "Cost" beside "Cost per kg" is what the amount used came to.
  if (at('unitPrice').length && !(['packSize', 'packUnit', 'perUnit', 'yield'] as Role[]).some((r) => at(r).length)) for (const i of at('packPrice')) roles[i] = at('lineCost').length ? 'ignore' : 'lineCost';
  // "Old price" beside "New price": what is paid now counts.
  // "Qty bought" beside "Size" is how many packs, not what is in one.
  if (at('packSize').length > 1) for (const i of at('packSize')) if (at('packSize').length > 1 && /\b(bought|purchased|qty|quantity|packs)\b/i.test(heading[i]!) && !/\b(size|in|per|of)\b/i.test(heading[i]!) && !shapes[i]!.amount) roles[i] = 'packs';
  for (const r of ['packPrice', 'unitPrice'] as Role[]) if (at(r).length > 1) for (const i of at(r)) if (/\b(old|previous|last|was|before)\b/i.test(heading[i]!) && at(r).length > 1) roles[i] = 'ignore';
  for (const r of ['amount', 'packPrice', 'packSize', 'unit', 'makes', 'lineCost', 'unitPrice', 'salePrice', 'minutes'] as Role[]) {
    for (const i of at(r).slice(1)) {
      // A second cost, beside a pack and an amount, is what the line came to. Kept, so it can be checked.
      if (r === 'packPrice' && at('amount').length && at('packSize').length && !at('lineCost').length && /\bcosts?\b/i.test(heading[i]!) && !/\b(vat|tax)\b/i.test(heading[i]!) && !isUnusedOnPurpose(heading[i]!)) { roles[i] = 'lineCost'; continue; }
      roles[i] = r === 'amount' && !at('packSize').length && !batchIn(heading[i]!) ? 'packSize' : r === 'unit' && !at('packUnit').length ? 'packUnit' : 'ignore';
    }
  }
}

type Cols = [number, number];
export const isMaterialLine = (row: string[], cells: Cell[]): boolean => {
  const lead = row.find(Boolean) ?? '';
  return isLineRow(cells) && !isAboutRow(row, cells) && ![TOTAL, MAKES_ROW, SELLS_ROW, SELLING_ROW].some((re) => re.test(lead)) && !isTimeRow(lead, row, cells);
};

/** The columns of each table when several sit side by side in these rows, or null for the usual single table. */
function columnParts(grid: Grid, cells: Cell[][], start: number, end: number): Cols[] | null {
  const width = grid[0]?.length ?? 0;
  const rows = Array.from({ length: end - start }, (_, i) => start + i);
  const used = Array.from({ length: width }, (_, c) => rows.some((r) => grid[r]![c]));
  const cuts = new Set([0]); const cut = (list: number[]) => list.forEach((c) => { if (!rows.some((r) => isNumeric(cells[r]![c]!))) cuts.add(c); });
  for (let c = 1; c < width; c++) if (used[c] && !used[c - 1]) cuts.add(c);
  for (const r of rows) {
    const at = grid[r]!.flatMap((t, c) => (t && !(cells[r]![c]!.kind === 'makes' && MAKES_ROW.test(t)) ? [c] : []));
    if (at.length < 2 || at.length > 24 || at.some((c) => !isName(cells[r]![c]!))) continue;
    // The same heading again further right, or a row of names that each have their own lines underneath. No table starts at a column of figures.
    const role = headingRole(grid[r]![at[0]!]!)?.role;
    if (role === 'material' || role === 'product') cut(at.slice(1).filter((c) => grid[r]![c]!.toLowerCase() === grid[r]![at[0]!]!.toLowerCase()));
    const lines = (c: number, to: number) => cells.slice(r + 1, Math.min(end, r + 5)).filter((x) => isName(x[c]!) && x.slice(c + 1, to).some(isNumeric)).length;
    if (at.every((c, i) => lines(c, at[i + 1] ?? width) >= 2)) cut(at.slice(1));
  }
  if (cuts.size < 2) return null;
  const edges = [...cuts].sort((a, b) => a - b);
  /** What a set of columns would start with if it were a table of its own: its headings, a name, or nothing usable. */
  const opening = (cols: Cols): Set<Role> | null => {
    const g = inside(rows.map((r) => grid[r]!), cols, ''); const x = inside(rows.map((r) => cells[r]!), cols, EMPTY);
    const first = g.findIndex((row) => row.some(Boolean));
    const lines = x.filter(isLineRow).length; const materials = g.filter((row, i) => isMaterialLine(row, x[i]!)).length;
    // Totals, a batch size and a price in a box of their own, beside the recipe they are about.
    if (first >= 0 && lines > 1 && !materials) return new Set();
    if (first < 0 || x[first]!.some(isNumeric) || materials < 2) return null;
    const roles = new Set(g[first]!.flatMap((t) => headingRole(t)?.role ?? []));
    return isNameRow(x[first]!) || labeledName(g[first]!, x[first]!) !== null || roles.has('material') || roles.has('product') ? roles : null;
  };
  const groups: Cols[] = [];
  edges.forEach((lo, i) => {
    const hi = edges[i + 1] ?? width;
    const last = groups.at(-1);
    const left = last && opening(last); const right = last && opening([lo, hi]);
    // "Product, Makes" to the left of "Material, Amount" is one table with a gap in it.
    if (!last || (left && right && !(left.has('product') && left.has('makes') && right.has('material')))) groups.push([lo, hi]);
    else last[1] = hi;
  });
  return groups.length > 1 ? groups : null;
}

const PAIR_AMOUNT = /^(.+?)[\s:-]+(?:qty|quantity|amount|amt|used?|weight)$/i;
const PAIR_COST = /^(.+?)[\s:-]+(?:cost|price|total|[$€£]|\([$€£]\))$/i;
/** "Rose qty", "Rose oz" or "Rose (oz)". */
const pairAmount = (heading: string): { name: string; unit: string | null } | null => { const word = PAIR_AMOUNT.exec(heading)?.[1]; const u = headAndUnit(heading); return word ? { name: word, unit: null } : u.unit ? u : null; };
const NOT_PRODUCT = /^(the )?(pack|package|purchase|bulk|unit|total|line|batch|recipe|material|ingredient|item|stock|net|gross|sub|buy|each|per)\b/i;
/** "Rose qty" beside "Rose cost", again for each product. A bare "Beads" beside "Bead cost" says the same, unless it holds money. */
const pairsIn = (headings: string[], money: (c: number) => boolean): { amount: number; cost: number; unit: string | null }[] => {
  const same = (name: string) => name.trim().toLowerCase().replace(/s$/, '');
  return headings.flatMap((h, amount) => {
    const x = pairAmount(h) ?? (h.trim() && !money(amount) ? { name: h, unit: null } : null); const cost = PAIR_COST.exec(headings[amount + 1] ?? '')?.[1];
    return x && cost && !NOT_PRODUCT.test(x.name) && same(cost) === same(x.name) ? [{ amount, cost: amount + 1, unit: x.unit }] : [];
  });
};
/** The product's name in a pair's first heading. */
export const pairName = (heading: string): string => pairAmount(heading)?.name ?? heading;

/** Finds the tables in a sheet and works out what each one is. */
export function findSections(grid: Grid, cells: Cell[][]): Section[] {
  const n = grid.length;
  const whole = columnParts(grid, cells, 0, n);
  if (whole) return whole.flatMap((cols) => findTables(grid, cells, 0, n, cols));
  const out: Section[] = [];
  let from = 0;
  for (let start = 0; start < n; start++) {
    if (!filled(grid[start]!)) continue;
    let end = start + 1;
    while (end < n && filled(grid[end]!)) end++;
    const parts = end - start > 2 ? columnParts(grid, cells, start, end) : null;
    if (parts) {
      if (from < start) out.push(...findTables(grid, cells, from, start));
      for (const cols of parts) out.push(...findTables(grid, cells, start, end, cols));
      from = end;
    }
    start = end;
  }
  if (from < n) out.push(...findTables(grid, cells, from, n));
  return out;
}

/** Where recipes with no heading of their own begin under a price list, or `end` when they never do. */
function recipesUnder(grid: Grid, cells: Cell[][], header: number, end: number, priceCols: number[]): number {
  const nameOf = (r: number) => (grid[r]!.find(Boolean) ?? '').toLowerCase();
  const listed = new Set<string>();
  const grouped = isNameRow(cells[header + 1] ?? []);
  for (let r = header + 1; r < end - 1; r++) {
    if (!filled(grid[r]!)) continue;
    const name = labeledName(grid[r]!, cells[r]!) !== null || (isNameRow(cells[r]!) && !MAKES_ROW.test(nameOf(r)));
    if (!name) { listed.add(nameOf(r)); continue; }
    let next = r + 1; let detail = cells[r]!.some((c) => c.kind === 'makes');
    while (next < end && (!filled(grid[next]!) || isDetailRow(grid[next]!, cells[next]!) || MAKES_ROW.test(nameOf(next)))) { detail ||= filled(grid[next]!) > 0; next++; }
    if (next >= end || !isMaterialLine(grid[next]!, cells[next]!)) continue;
    // A group title inside a price list has priced materials under it. A product has details, unpriced lines or materials listed above.
    const unpriced = !priceCols.some((c) => isNumeric(cells[next]![c]!));
    if (r > header + 1 && (detail || unpriced || listed.has(nameOf(next)) || (!grouped && !filled(grid[r - 1]!)))) return r;
  }
  return end;
}

/** Materials across the top with "Amount" and "Price" down the side. Read as usual, the labels would pass for materials. */
export function isSideways(grid: Grid, cells: Cell[][], start: number, end: number): boolean {
  const rows = Array.from({ length: end - start }, (_, i) => start + i).filter((r) => filled(grid[r]!));
  const figures = rows.filter((r) => cells[r]!.filter(isNumeric).length > 1);
  if (rows.length > 12 || figures.length < 2 || filled(grid[rows[0]!]!) < 3) return false;
  const roles = figures.map((r) => { const lead = grid[r]!.find(Boolean)!; return isName(cells[r]!.find((c) => c.kind !== 'empty')!) || findUnit(lead) ? headingRole(lead)?.role : undefined; });
  return roles.every((r) => r !== undefined && r !== 'material' && r !== 'product') && roles.includes('amount') && roles.some((r) => COSTS.includes(r!));
}

/** Splits rows `from` to `to` into tables, one under another. */
export function findTables(sheet: Grid, sheetCells: Cell[][], from: number, to: number, cols?: Cols): Section[] {
  const grid = inside(sheet, cols, ''); const cells = inside(sheetCells, cols, EMPTY);
  const headings: number[] = [];
  let lastText = '';
  for (let r = from; r < to; r++) {
    if (!isHeading(grid, cells, r)) continue;
    const text = grid[r]!.join('|').toLowerCase();
    if (text === lastText) continue; // the same heading again is part of the same table
    headings.push(r);
    lastText = text;
  }
  const starts = headings.map((h, i) => {
    const stop = i ? headings[i - 1]! + 1 : from;
    const about = (r: number) => isNameRow(cells[r]!) || isDetailRow(grid[r]!, cells[r]!);
    // Labels between a name and the headings, such as "SKU, SOL-1" or "Size, 8 oz", say something about the product. Materials stand under the headings.
    const isTitle = (r: number) => labeledName(grid[r]!, cells[r]!) !== null || (isNameRow(cells[r]!) && cells[r]!.some((c) => c.kind === 'text') && ![MAKES_ROW, TOTAL, REMARK].some((re) => re.test(grid[r]!.find(Boolean)!)));
    const climb = (r: number) => { while (r - 1 >= stop && about(r - 1)) r--; return r; };
    // A name with a figure that comes again under the headings is a line of a recipe, priced by the list below it.
    const below = new Set(grid.slice(h + 1, headings[i + 1] ?? to).map((row) => row.find(Boolean)?.toLowerCase()));
    const label = (r: number) => isLabelRow(grid[r]!, cells[r]!) && !(cells[r]!.some(isNumeric) && below.has(grid[r]!.find(Boolean)!.toLowerCase()));
    const labels = (r: number) => { let t = r; while (t - 1 >= stop && r - t < 8 && !isTitle(t - 1) && (about(t - 1) || label(t - 1))) t--; return t - 1 >= stop && isTitle(t - 1) ? t - 1 : r; };
    const named = (a: number, b: number) => cells.slice(a, b).some((c, k) => labeledName(grid[a + k]!, c) !== null || isNameRow(c));
    const s = climb(labels(h));
    // A total between the lines above and these headings closes the table above.
    if (i && s < h && grid.slice(s, h).every((row) => TOTAL.test(row.find(Boolean)!))) return h;
    if (named(s, h)) return s;
    // Details can stand apart from their table, but only when nothing else is in that block.
    let gap = s;
    while (gap - 1 >= stop && !filled(grid[gap - 1]!)) gap--;
    const top = climb(gap);
    return top < gap && named(top, gap) && (top === stop || !filled(grid[top - 1]!)) ? top : s;
  });
  const out: Section[] = [];
  const place = cols ? { cols } : {};
  const push = (start: number, end: number, header: number | null) => {
    if (start >= end) return;
    const rows = Array.from({ length: end - start }, (_, i) => start + i);
    if (isSideways(grid, cells, start, end) || (header === null && !rows.some((r) => (cols ? isMaterialLine(grid[r]!, cells[r]!) : isLineRow(cells[r]!))))) {
      if (rows.some((r) => filled(grid[r]!))) out.push({ start, end, header: null, ...place, kind: 'ignore', roles: grid[0]!.map(() => 'ignore'), units: grid[0]!.map(() => null) });
      return;
    }
    // "Prices" on a row of its own, under a recipe: what follows is what things cost to buy.
    const list = rows.slice(1).find((r) => r > (header ?? -1) && isNameRow(cells[r]!) && PRICE_TITLE.test(grid[r]!.find(Boolean)!) && rows.some((x) => x < r && isMaterialLine(grid[x]!, cells[x]!)));
    if (list !== undefined) { push(start, list, header); push(list, end, null); return; }
    out.push({ start, end, header, ...place, ...rolesFor(grid, cells, { start, end, header }, null) });
  };
  push(from, starts[0] ?? to, null);
  headings.forEach((h, i) => {
    const end = starts[i + 1] ?? to;
    const { kind, roles } = rolesFor(grid, cells, { start: starts[i]!, end, header: h }, null);
    const priceCols = roles.flatMap((r, c) => (r === 'packPrice' || r === 'unitPrice' ? [c] : []));
    const cut = kind === 'prices' ? recipesUnder(grid, cells, h, end, priceCols) : end;
    push(starts[i]!, cut, h);
    push(cut, end, null);
  });
  return out;
}
