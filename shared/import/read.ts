import type { DecimalMark } from '../money.ts';
import { M, mulDiv, parseNumber, plain } from '../money.ts';
import { atRate, type Rate } from '../engine.ts';
import { POWER } from '../goods.ts';
import { convertDim, fromBase, toBase, unit, unitName, type Density, type Dim } from '../units.ts';
import { batchKind, counted, decimalMark, hasStored, inDigits, isStored, keepStored, isName, isNumeric, minutesIn, piecesIn, readCell, weightIn, type Cell, type Grid } from './grid.ts';
import { AMOUNT_WORD, batchIn, COST_OF, COSTS, countAfter, couldBeRecipe, countInName, findSections, findTables, headAndUnit, headingRole, HOURLY, inside, isAboutRow, isFinishedList, isGroupName, isLineRow, isMaterialLine, isNameRow, isPerOne, isSideways, isTimeRow, isTotalRow, isUnusedOnPurpose, labeledName, LIST_IN_CELL, MADE, MAKES_ROW, NAME_LABEL, nameAndUnit, OF_PRODUCT, pairName, PERCENT, PIECES_ROW, priceFor, REMARK, rolesFor, scaleOf, SELLING_ROW, SELLS_ROW, tidy, TOTAL, WASTE, weightAfter, withWaste, type Kind, type Role, type Section } from './layout.ts';
import { cleanName, closeness, nameKey } from './names.ts';
import { frame } from './frame.ts';
import { dateOrder, fingerprint, readDate } from './sales.ts';
import { findSums, labelOf, money, soundsBought, soundsSold, type MaybeSum } from './sums.ts';

export interface Priced { rate: Rate; dim: Dim; unit: string }

/** Everything the user has told us about this sheet. Reading is a pure function of the sheet and this. */
export interface Fixes {
  edits: Record<string, string>;
  sections?: Section[] | undefined;
  mark?: DecimalMark;
  /** Material key to the key it is the same as, or false when the user said they are different. */
  same: Record<string, string | false>;
  price: Record<string, Priced | 'skip'>;
  weigh: Record<string, Density>;
  oz: Record<string, 'fluid' | 'weight'>;
  unit: Record<string, string>;
  makes: Record<string, number>;
  conflict: Record<string, number>;
  /** What a whole batch weighs, for recipes written in percent. */
  weight: Record<string, { n: number; unit: string }>;
  /** Rows the user said are a group of materials (true) or a product (false). */
  groups: Record<number, boolean>;
  /** Recipes whose cost here is right although the sheet says otherwise, and columns that play no part in one. */
  agreed: string[];
  /** Materials that go by one name but cost something else in each recipe. */
  apart: string[];
  skip: string[];
  /** Rows that add up the lines above them (true) or are one more material (false), by the cell of their name. */
  sums: Record<string, boolean>;
  /** Lines the maker left out, by their id. */
  out: string[];
  /** Lines with only a cost that are a cost of selling (true) or a material (false), by name. */
  sold: Record<string, boolean>;
  /** Names the user typed, by recipe. */
  names: Record<string, string>;
  /** What the columns meant in earlier sheets with the same headings. */
  known: Record<string, Known>;
  /** How much a price buys, by the heading that named an amount we could not read. */
  priceFor?: Record<string, { n: number; unit: string }>;
}
export const NO_FIXES: Fixes = { names: {}, known: {}, edits: {}, same: {}, price: {}, weigh: {}, oz: {}, unit: {}, makes: {}, conflict: {}, weight: {}, groups: {}, agreed: [], apart: [], skip: [], sums: {}, out: [], sold: {} };

/** Where an offered batch size stands when it is not in the name: above a whole grid, beside the name, or in a column or a row. */
export type SizeAt = 'above' | 'beside' | { section: number; col: number; heading: string };
export type Question =
  | { id: string; kind: 'mark'; text: string }
  | { id: string; kind: 'same'; text: string; key: string; other: string; name: string; otherName: string }
  /** `cost` is what a pack costs, when only its size is missing. */
  | { id: string; kind: 'price'; text: string; key: string; unit: string; cost?: number }
  | { id: string; kind: 'weigh'; text: string; key: string; unit: string }
  | { id: string; kind: 'oz'; text: string; key: string }
  | { id: string; kind: 'unit'; text: string; key: string; suggest: string | null }
  | { id: string; kind: 'makes'; text: string; key: string; suggest: number | null; at?: SizeAt }
  /** `apart` when the prices come from the lines of different recipes, so each could have a material of its own. */
  | { id: string; kind: 'conflict'; text: string; key: string; apart: boolean; options: { price: Priced; rows: number[] }[] }
  | { id: string; kind: 'weight'; text: string; key: string }
  /** A row that may only add up the lines above it. */
  | { id: string; kind: 'sum'; text: string; cell: string; /** Its figure is what the lines above come to. */ same: boolean; /** The lines it was read as. */ lines: string[] }
  /** Lines with a cost and no amount: what goes into the product, or what it takes to sell it. Asked once, in one list, with our guess filled in. */
  | { id: string; kind: 'selling'; text: string; lines: { key: string; name: string; /** In the first recipe that has it. */ cost: number; recipes: string[]; sold: boolean }[] }
  /** Asked once for a whole part of the sheet. `unit` is the one its prices use. */
  | { id: string; kind: 'amountUnit'; text: string; section: number; unit: string }
  /** A price heading names what the price is for in a way we can't read, as in "Cost per 10-20 g". `unit` is a guess to start from. */
  | { id: string; kind: 'priceFor'; text: string; section: number; heading: string; unit: string | null }
  /** A grid with names both ways, and nothing to say which of them are made. */
  | { id: string; kind: 'either'; text: string; section: number; across: string[]; down: string[] }
  /** Names with one cost each, and nothing to say whether they were bought or used. */
  | { id: string; kind: 'list'; text: string; section: number }
  /** One column of figures under a word that could be a product's name. */
  | { id: string; kind: 'column'; text: string; section: number; col: number }
  /** The sheet's own costs for these lines are not what its amounts and prices come to. */
  | { id: string; kind: 'differs'; text: string; key: string; section: number; lines: { material: string; name: string; amount: number; unit: string; says: number; ours: number; price: Priced }[] }
  /** The sheet's own total is far from what the lines come to. */
  | { id: string; kind: 'total'; text: string; key: string; section: number; says: number; ours: number; lines: { id: string; name: string; amount: number; unit: string; cost: number }[] }
  /** A column of amounts beside a price that no cost was worked out from. */
  | { id: string; kind: 'unused'; text: string; section: number; col: number; example: string; /** The same column in parts laid out alike. */ also: { section: number; col: number }[]; /** The column holds money, so it is no amount. */ money: boolean; /** Its heading speaks of waste. */ waste: boolean }
  /** The columns can be read in more than one way. Each option is one line of the sheet, read that way. */
  | { id: string; kind: 'reading'; text: string; section: number; /** Other parts laid out alike. */ also: { section: number }[]; name: string; row: number; options: { roles: Role[]; use: Sized; buys: (Sized & { cost: number }) | null; cost: number }[] }
  /** `example` is a line of the sheet, so each answer can show what it would cost. */
  | { id: string; kind: 'costMeaning'; text: string; section: number; col: number; /** The same column in the other parts of the sheet. One answer settles them all. */ also: { section: number; col: number }[]; example: { row: number; name: string; amount: number; unit: string | null; cost: number } | null };

export interface Sized { n: number; unit: string | null }
export interface DraftLine {
  id: string;
  material: string;
  amount: number;
  unit: string;
  qty: number;
  cost: number;
  ok: boolean;
  cells: string[];
  row: number;
  section: number;
  /** What the sheet itself says this line costs. */
  says: number | null;
  /** The sheet gives the amount for one product, or adds waste to it. */
  of?: 'one' | 'waste';
}
export interface DraftRecipe {
  key: string;
  name: string;
  /** The sheet gives no name, so this one was made up. */
  unnamed: boolean;
  makes: number;
  minutes: number | null;
  price: number | null;
  lines: DraftLine[];
  batch: number;
  each: number;
  complete: boolean;
  skipped: boolean;
  cells: string[];
  /** Rows that hold only this name. Any of them could be a group inside the recipe above. */
  nameRows: number[];
  /** Lines left out, by the maker or as a cost of selling. They can be brought back. */
  out: { id: string; name: string; /** What it goes by among the costs of selling. */ sold?: string }[];
}
/** What the sheet says is on the shelf now. Saved only when the user asks for it. */
export interface DraftStock { key: string; amount: number; unit: string }
export interface DraftMaterial {
  key: string;
  name: string;
  dim: Dim;
  unit: string;
  price: Rate | null;
  density: Density | null;
  used: boolean;
  /** The row its price stands on, and whether it was worked out from what one line costs. */
  row: number | null;
  fromLine: boolean;
  /** Other spellings joined into this one. */
  joined: { key: string; name: string }[];
}
export interface Draft {
  recipes: DraftRecipe[];
  materials: DraftMaterial[];
  questions: Question[];
  notices: string[];
  stock: DraftStock[];
  /** Columns that hold names and amounts but were not read. `section` and `col` say where a new part could begin. */
  unread: Unread[];
  /** Why there are no recipes, in words, when there are none. */
  why: string | null;
  ignored: { row: number; text: string; reason: string }[];
  marks: Record<string, Role>;
  sections: Section[];
  mark: DecimalMark;
  /** The sheet with every heading in one row. */
  grid: Grid;
}

export interface Unread { section: number; col: number | null; text: string }

interface RawLine {
  recipe: string; name: string; amount: number; unit: string | null; cells: string[]; row: number; section: number;
  /** The unit comes from a heading, so it may not suit things bought by the piece. */
  headed?: boolean;
  /** The sheet gives a cost and no amount. `plain` when it has no money sign beside costs that do, so it may be a count. */
  bare?: boolean; plain?: boolean;
  /** `amount` is a percent of the batch, or the amount in one product. */
  of?: 'percent' | 'one';
  waste?: boolean;
  /** What the sheet itself says this line costs. */
  says?: number | null;
  /** What the sheet says it costs in one product. */
  one?: number | null;
}
interface RawPrice {
  name: string; cost: number; size: number; unit: string | null; rounded: boolean; row: number;
  /** Worked out from what a line of one recipe costs, so it may only be true there. Holds the recipe's key. */
  own?: string;
  /** The cost is for one product of this recipe, and the size for a whole batch. */
  each?: string;
  /** The recipe whose line gave this price. */
  from?: string;
  /** The heading that says what this buys in a way we can't read. Asked once for all prices under it. */
  waits?: string;
  /** Counted in pieces only because the word after the number is unknown. */
  guessed?: true;
}
interface RawRecipe {
  key: string; name: string; makes: number | null; minutes: number | null; price: number | null; cells: string[]; perPiece: boolean;
  /** What an hour is worth in the sheet. Only used to see why its total is higher. */
  hourly: number | null;
  /** The sheet's own totals, in the order they were met. The last one is usually for everything. */
  totals: number[];
  /** Money the sheet puts against the maker's time. It may be part of the sheet's own total. */
  labor: number;
  /** Overhead, fees and postage in the sheet, left out in the same way. */
  extra: number[];
  /** The sheet's own cost for one product. */
  each: number | null;
  weight: { n: number; unit: string } | null;
  nameRows: number[];
  /** "Balm - 6 jars": a likely batch size, and the name without it. Offered, never assumed. */
  hint: { n: number; name: string; at?: SizeAt } | null;
}

export const cellId = (r: number, c: number): string => `${r},${c}`;

export const applyEdits = (grid: Grid, edits: Record<string, string>): Grid =>
  Object.keys(edits).length ? grid.map((row, r) => row.map((cell, c) => edits[cellId(r, c)] ?? cell)) : grid;

/** "20 tubes" or "12 jars (8 oz)": a number of something that is no unit of measure. */
const THINGS = /^\d{1,4}(?: (?!drops?|dash|pinch|sprays?|scoops?|sprigs?|squirts?|parts?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|sizes?|colou?rs?|scents?|styles?|versions?|ways?|options?|left|sold|stars?|steps?)\p{L}+)?(?: \([^()]*\))?$/iu;
const BESIDE_NAME = /^(?:[(x]|(?:qty|quantity|count|pcs|pieces|units)\s*:?)?\s*(\d{1,4})\)?(?: per (?:set|pack|box|order))?$/i;
const MAKES_LABEL = /^(makes?|yields?|servings|batch( size| makes| yield)?|recipe makes)\s*:?$/i;
/** Every cell on its own first, then with what the cells around it say about it. */
/** `whole` is the sheet `grid` was cut from at row `from`, which knows the cells a workbook stored as numbers. */
const cellsOf = (grid: Grid, mark: DecimalMark, whole = grid, from = 0): Cell[][] => frame(grid, plainCells(grid, mark, hasStored(whole) && mark !== '.' ? (r, c) => isStored(whole, r + from, c) : null));
function plainCells(grid: Grid, mark: DecimalMark, stored: ((r: number, c: number) => boolean) | null): Cell[][] {
  // The same pack size or price can occur thousands of times. Only its reading in isolation is shared.
  const reader = (by: DecimalMark) => {
    const seen = new Map<string, Cell>();
    return (text: string) => {
      const prior = seen.get(text);
      if (prior) return prior;
      const cell = readCell(text, by);
      seen.set(text, cell);
      return cell;
    };
  };
  const typed = reader(mark); const exact = stored ? reader('.') : typed;
  const plainCell = (text: string, r: number, c: number) => (stored?.(r, c) ? exact(text) : typed(text));
  /** Lines with prices, or the headings over them. */
  const overLines = (at: number) => { const kinds = (grid[at] ?? []).map((t, c) => plainCell(t, at, c).kind).filter((k) => k !== 'empty'); return kinds.length > 2 && kinds.every((k) => k === 'text' || k === 'unit') ? 'headings' : kinds.slice(1).some((k) => k === 'money' || k === 'rate'); };
  // Columns whose heading says cents, from that heading down.
  const cents = new Set<number>();
  return grid.map((row, r) => {
    const cells = row.map((t, c): Cell => { const x = plainCell(t, r, c); return x.kind === 'number' && cents.has(c) ? { kind: 'money', n: Math.round(x.n / 100) } : { ...x }; });
    row.forEach((t, c) => { if (IN_CENTS.test(t)) cents.add(c); });
    const [name, many, more] = row.flatMap((t, i) => (t ? [i] : [])); const x = many === undefined ? undefined : cells[many]!;
    const count = x?.kind === 'amount' || (x?.kind === 'text' && THINGS.test(inDigits(row[many!]!))) ? piecesIn(row[many!]!, x) : null;
    // "Bath bombs | 24 ct" over lines with prices is a name and its batch size. A bare "4", "(4)" or "set of 4" above the headings, or above labels and then the headings, is likely one, so it is filled in.
    const below = count ? 0 : grid.slice(r + 1, r + 9).findIndex((y) => ![1, 2].includes(y.filter(Boolean).length)); const under = below < 0 ? -1 : r + 1 + below;
    const maybe = count || !x || overLines(under) !== 'headings' ? null : Number(BESIDE_NAME.exec(row[many!]!)?.[1] ?? 0) || (x.kind === 'amount' && unit(x.unit).dim === 'count' ? x.n / M : null);
    if ((count || maybe) && name !== undefined && more === undefined && cells[name]!.kind === 'text'
      && !grid[r - 1]?.some(Boolean) && !BY_PIECE.test(row[name]!) && !isGroupName(row[name]!) && !MAKES_ROW.test(row[name]!) && overLines(under)) {
      cells[many!] = count ? { kind: 'makes', n: count } : { kind: 'makes', n: maybe!, maybe: true }; return cells;
    }
    const label = row.findIndex((t) => MAKES_LABEL.test(t)); const c = label < 0 ? -1 : row.findIndex((t, i) => i > label && t !== '');
    if (c < 0) return cells;
    // "2 | dozen" and "500 | g" are one figure over two cells.
    const said = cells[c]!; const next = cells.findIndex((y, i) => i > c && y.kind !== 'empty'); const of = cells[next]; let text = row[c]!;
    if (said.kind === 'number' && of?.kind === 'unit') { text += ` ${row[next]}`; cells[c] = { kind: 'amount', n: said.n, unit: of.unit, loose: false }; cells[next] = { kind: 'empty' }; }
    // "Yield" beside "10 bars" is the number 10. Left as words, "bars" would pass for a product.
    const n = ['number', 'makes'].includes(cells[c]!.kind) ? null : piecesIn(text.replace(RANGE, '$1'), cells[c]!); if (n) cells[c] = { kind: 'number', n: n * M };
    // "Rose Bar | Makes | 10" is a name and its batch size.
    const size = cells[c]!; const first = row.findIndex(Boolean);
    if (size.kind === 'number' && size.n >= M && first < label && cells[first]!.kind === 'text' && cells.filter((y) => y.kind !== 'empty').length === (NAME_LABEL.test(row[first]!) ? 4 : 3)) {
      cells[label] = { kind: 'empty' }; cells[c] = { kind: 'makes', n: Math.round(size.n / M) };
    }
    return cells;
  });
}
const IN_CENTS = /^(?=.*\b(price|cost|each|per|paid)\b).*(\bcents?\b|¢|\bpence\b)/i;
/** "10-12 bars" or "10 to 12". */
const RANGE = /(\d+)\s*(?:-|\u2013|to)\s*\d+/i;

/**
 * Product names on one row, and the same headings repeated under each on the next:
 * the headings take the name above them, so "Qty" under "Rose" reads as "Rose Qty".
 */
function joinHeadings(sheet: Grid): Grid {
  const grid = joinBands(joinUnits(sheet)); const out = [...grid];
  for (let r = 0; r + 1 < grid.length; r++) {
    const names = grid[r]!.flatMap((t, c) => (t ? [c] : [])); const row = grid[r + 1]!;
    if (names.length < 2 || names.some((c) => /\d/.test(grid[r]![c]!) || !row[c])) continue;
    const under = names.map((c, i) => row.slice(c, names[i + 1] ?? row.length).filter(Boolean).join('|').toLowerCase());
    // The first name may sit over the materials, as in "Recipes | Rose | | Mint".
    const from = under[0] === under[1] ? 0 : 1;
    if (names.length - from < 2 || !under[from]!.includes('|') || under.slice(from).some((u) => u !== under[from])) continue;
    out[r + 1] = row.map((t, c) => { const at = names.slice(from).findLast((n) => n <= c); return t && at !== undefined ? `${grid[r]![at]} ${t}` : t; });
  }
  return out;
}

const BOUGHT = /\b(buy|bought|buying|purchas\w*|bulk|suppliers?|vendors?|packs?|package|store|ordered|orders?)\b/i;
const TAKEN = /\b(uses?|used|using|usage|batch|recipe|needs?|needed|formula|makes?|making)\b/i;
/** "Purchased" over some headings and "Used" over others. Each amount and unit takes the word above it, so the two can be told apart. */
function joinBands(grid: Grid): Grid {
  const out = [...grid];
  for (let r = 0; r + 1 < grid.length; r++) {
    const row = grid[r]!; const under = grid[r + 1]!; const first = under.findIndex(Boolean);
    const bands = row.flatMap((t, c) => (t && c > first ? [{ c, word: TAKEN.test(t) ? 'Used' : BOUGHT.test(t) ? 'Bought' : '' }] : []));
    if (first < 0 || !['Used', 'Bought'].every((w) => bands.some((b) => b.word === w)) || row.some((t) => /\d/.test(t)) || under.some((t) => parseNumber(t) !== null)) continue;
    const roles = under.map((t) => headingRole(t)?.role);
    // "Item, Bought, Used" is a heading by itself: figures stand under it, not more headings.
    if (roles.filter(Boolean).length < 3 || !roles.some((x) => x === 'amount' || x === 'packSize' || x === 'unit')) continue;
    out[r] = row.map((t, c) => (c > first ? '' : t));
    out[r + 1] = under.map((t, c) => { const word = bands.findLast((b) => b.c <= c)?.word; return t && word && ['amount', 'packSize', 'unit'].includes(roles[c]!) && !TAKEN.test(t) && !BOUGHT.test(t) ? `${word} ${t}` : t; });
  }
  return out;
}

/** Units on a row of their own under the headings, as in "Amount" over "oz" and "Price" over "per lb". */
function joinUnits(grid: Grid): Grid {
  const out = [...grid];
  for (let r = 0; r + 1 < grid.length; r++) {
    const row = grid[r]!; const under = grid[r + 1]!; const c = row.findIndex(Boolean);
    const isUnitWord = (t: string) => { const x = readCell(t.replace(/^[([]|[)\]]$/g, ''), '.'); return x.kind === 'unit' || /^[$£€]$/.test(t); };
    if (c < 0 || under[c] || !under.some(Boolean) || row.filter((t) => headingRole(t)).length < 2 || under.some((t, i) => t !== '' && (!row[i] || !isUnitWord(t)))) continue;
    out[r] = row.map((t, i) => { const x = under[i]!.replace(/^[([]|[)\]]$/g, ''); return !x || /^[$£€]$/.test(x) ? t : /^(per\b|\/)/i.test(x) ? `${t} ${x}` : `${t} (${x})`; });
    out[r + 1] = under.map(() => '');
  }
  return out;
}

/** Works out one section again after the user picks a different layout for it. */
export function resection(sheet: Grid, section: Section, kind: Kind, mark: DecimalMark, header = section.header): Section {
  const { off: _, lots: __, sets: ___, doubt: ____, either, ...rest } = section; const whole = keepStored(sheet, joinHeadings(sheet));
  if (kind === 'ignore') return { ...rest, header, kind, roles: section.roles.map(() => 'ignore'), off: true };
  const grid = keepStored(whole, inside(whole, section.cols, ''));
  return { ...rest, header, ...rolesFor(grid, cellsOf(grid, mark), { ...section, header }, kind), kind, ...(either === undefined ? {} : { either: false }) };
}

/** Cuts one part in two where the user says a new one starts: below a row, or to the right of a column. The new part is read afresh. */
export function splitSection(sheet: Grid, sections: Section[], index: number, at: { row: number } | { col: number }, mark: DecimalMark): Section[] {
  const s = sections[index]!; const grid = keepStored(sheet, joinHeadings(sheet));
  const [lo, hi] = s.cols ?? [0, grid[0]!.length];
  const fresh = (start: number, end: number, cols: Section['cols']): Section[] => {
    const found = findTables(grid, cellsOf(grid, mark), start, end, cols);
    if (found.some((x) => x.kind !== 'ignore')) return found;
    return [resection(grid, { start, end, header: null, kind: 'recipes', roles: [], units: [], ...(cols ? { cols } : {}) }, 'recipes', mark)];
  };
  const parts = 'row' in at
    ? [{ ...s, end: at.row, header: s.header !== null && s.header < at.row ? s.header : null }, ...fresh(at.row, s.end, s.cols)]
    : [...fresh(s.start, s.end, [lo, at.col]), ...fresh(s.start, s.end, [at.col, hi])];
  return sections.flatMap((x, i) => (i === index ? parts : [x]));
}

/** What the maker confirmed about one layout. Column numbers count from the part's first column. */
export type Known = Pick<Section, 'kind' | 'roles' | 'units' | 'lots' | 'sets' | 'packs' | 'out'>;
/** Two sheets with the same headings are laid out the same. Without headings nothing can be told. */
export function layoutKey(grid: Grid, s: Section): string | null {
  const heading = s.header === null ? [] : grid[s.header]!.slice(s.cols?.[0] ?? 0, s.cols?.[1]);
  while (heading.at(-1) === '') heading.pop();
  return heading.length ? `r-${fingerprint(heading)}` : null;
}
function recall(grid: Grid, s: Section, known: Fixes['known']): Section {
  const key = Object.keys(known).length ? layoutKey(grid, s) : null; const was = key ? known[key] : undefined; const lo = s.cols?.[0] ?? 0;
  if (!was) return s;
  const wide = <T>(list: T[], blank: T): T[] => s.roles.map((_, c) => list[c - lo] ?? blank);
  return {
    start: s.start, end: s.end, header: s.header, ...(s.cols ? { cols: s.cols } : {}), kind: was.kind, roles: wide(was.roles, 'ignore'), units: wide(was.units, null),
    ...(was.lots ? { lots: Object.fromEntries(Object.entries(was.lots).map(([c, n]) => [Number(c) + lo, n])) } : {}),
    ...(was.sets ? { sets: wide(was.sets, null) } : {}), ...(was.packs ? { packs: true as const } : {}), out: (was.out ?? []).map((c) => c + lo),
  };
}
/** The answers to keep for the next sheet with these headings. Whatever is left out now was left out on purpose. */
export function remember(draft: Draft): Record<string, Known> {
  return Object.fromEntries(draft.sections.flatMap((s): [string, Known][] => {
    const key = s.kind === 'ignore' ? null : layoutKey(draft.grid, s); if (!key) return [];
    const [lo, hi] = s.cols ?? [0, s.roles.length]; const roles = s.roles.slice(lo, hi);
    const lots = Object.entries(s.lots ?? {}).map(([c, n]) => [Number(c) - lo, n]);
    return [[key, { kind: s.kind, roles, units: roles.map((_, c) => s.units[c + lo] ?? null), ...(lots.length ? { lots: Object.fromEntries(lots) } : {}), ...(s.sets ? { sets: s.sets.slice(lo, hi) } : {}), ...(s.packs ? { packs: true as const } : {}), out: roles.flatMap((r, c) => (r === 'ignore' || r === 'note' ? [c] : [])) }]];
  }));
}

export function readSheet(original: Grid, fixes: Fixes): Draft {
  // What the maker retyped is text like any other.
  const joined = keepStored(original, joinHeadings(applyEdits(original, fixes.edits)), fixes.edits);
  const guessed = decimalMark(joined);
  const mark = fixes.mark ?? guessed.mark;
  const cells = cellsOf(joined, mark);
  const { grid, maybe, was } = findSums(joined, cells, fixes.sums);
  const found = fixes.sections ?? findSections(grid, cells).map((s) => recall(grid, s, fixes.known));
  const unread = findUnread(grid, cells, found);
  const { raw, sections } = collect(grid, cells, found, fixes, unread);
  const questions: Question[] = [];
  // "1,5" and "2.50" can only be read one way. "1,500" cannot.
  keepStored(joined, grid);
  if (guessed.mixedMarks && !fixes.mark && grid.some((row, r) => row.some((t, c) => /(?<![\d.,])[1-9]\d{0,2}[.,]\d{3}(?!\d)/.test(t) && !isStored(joined, r, c)))) {
    questions.push({ id: 'mark', kind: 'mark', text: 'Some amounts use a point and some use a comma. Which one marks the cents in this sheet?' });
  }
  if (!fixes.sections) questions.push(...askLayout(grid, cells, sections, raw));
  questions.push(...askSums(maybe, raw));
  const draft = finish(raw, fixes, sections, questions, mark);
  // Rows left out are listed in the maker's own words.
  for (const x of draft.ignored) for (const [now, before] of was.get(x.row) ?? []) x.text = x.text.replace(now, before);
  return { ...draft, grid, unread, why: draft.recipes.length ? null : whyNone(grid, sections, draft) };
}

const lineId = (l: RawLine): string => `${l.row}:${l.recipe}:${nameKey(l.name)}`;
/** Only a row that was read as a material can be counted twice. */
const askSums = (maybe: MaybeSum[], raw: Collected): Question[] => maybe.flatMap(({ row, col, name, says, same }): Question[] => {
  const cell = cellId(row, col); const lines = raw.lines.filter((l) => l.cells.includes(cell)).map(lineId); if (!lines.length) return [];
  return [{ id: `sum:${cell}`, kind: 'sum', cell, same: same !== null, lines, text: `Row ${row + 1} says "${name}, ${says}". ${same === 'all' ? 'The lines above it come to the same.' : same ? 'The lines above it come to the same, shared over the batch.' : 'It has a cost but no amount.'} Is it one more material?` }];
});

/** Two layouts only the maker can tell apart. Any layout change of theirs answers both. */
function askLayout(whole: Grid, wholeCells: Cell[][], sections: Section[], raw: Collected): Question[] {
  return sections.flatMap((s, section): Question[] => {
    if (!raw.recipes.size && couldBeRecipe(inside(whole, s.cols, ''), inside<Cell>(wholeCells, s.cols, { kind: 'empty' }), s)) {
      return [{ id: `list:${section}`, kind: 'list', section, text: 'Is this a recipe or a price list?' }];
    }
    if (s.either) {
      const mine = raw.lines.filter((l) => l.section === section); const [recipes, materials] = [new Set(mine.map((l) => raw.recipes.get(l.recipe)!.name)), new Set(mine.map((l) => l.name))].map((x) => [...x]) as [string[], string[]];
      return [{ id: `either:${section}`, kind: 'either', section, text: 'Which of these do you make?', ...(s.kind === 'grid' ? { across: recipes, down: materials } : { across: materials, down: recipes }) }];
    }
    const cols = s.kind === 'grid' && s.header !== null ? s.roles.flatMap((r, c) => (r === 'grid' ? [c] : [])) : [];
    const name = cols.length === 1 ? whole[s.header!]![cols[0]!]! : '';
    // Two words, a unit or a word for a product all say it is a name. So does a batch size or a price under it.
    const recipe = raw.recipes.get(nameKey(name));
    return !name || /\s|\(/.test(name) || headingRole(name)?.role === 'product' || recipe?.makes || recipe?.price
      ? [] : [{ id: `column:${section}`, kind: 'column', section, col: cols[0]!, text: `Is "${name}" something you make, or how much is used?` }];
  });
}

/** The rows of a part, without its headings. */
const rowsOf = (s: Section): number[] => Array.from({ length: s.end - s.start }, (_, i) => s.start + i).filter((r) => r !== s.header);

/** Rows that hold a name and a figure side by side where neither was read. Dropping those without a word would lose a recipe. */
function findUnread(whole: Grid, wholeCells: Cell[][], sections: Section[]): Unread[] {
  return sections.flatMap((s, section): Unread[] => {
    if (s.off) return [];
    const grid = inside(whole, s.cols, ''); const cells = inside<Cell>(wholeCells, s.cols, { kind: 'empty' });
    if (s.kind === 'ignore') {
      if (s.header !== null && isFinishedList(grid[s.header]!)) return [];
      if (isSideways(grid, cells, s.start, s.end)) return [{ section, col: null, text: `Rows ${s.start + 1} to ${s.end} have the materials across the top, with their amounts and prices down the side. Turn that part round so each material has its own row, then paste it again. In your spreadsheet, copy it and use Paste special, Transpose.` }];
      const lines = cells.slice(s.start, s.end).filter((x, i) => isMaterialLine(grid[s.start + i]!, x)).length;
      return lines > 1 ? [{ section, col: null, text: `Rows ${s.start + 1} to ${s.end} hold names and figures that were not read. If they are recipes or prices, say above what they are.` }] : [];
    }
    // A pack size only counts when there is a pack price to go with it.
    const free = (c: number) => ['ignore', 'note', ...(s.roles.includes('packPrice') ? [] : ['packSize'])].includes(s.roles[c]!) && (s.header === null || headingRole(grid[s.header]![c]!)?.role !== 'note');
    for (let c = 1; c < s.roles.length - 1; c++) {
      if (!free(c)) continue;
      const rows = rowsOf(s).filter((r) => { const next = cells[r]!.findIndex((x, i) => i > c && x.kind !== 'empty'); return cells[r]![c]!.kind === 'text' && !TOTAL.test(grid[r]![c]!) && next > c && free(next) && isNumeric(cells[r]![next]!); });
      if (rows.length < 2) continue;
      const example = grid[rows[0]!]!.slice(c).filter(Boolean).slice(0, 2).join(', ');
      const left = s.roles.flatMap((_, i) => (i >= c && free(i) && grid.slice(s.start, s.end).some((row) => row[i]) ? [i] : []));
      return [{ section, col: c, text: `${columnNames(grid, s, left)} hold names and amounts that were not read, such as "${example}".` }];
    }
    return [];
  });
}

/** 'Column 7 ("Tax") and column 8 ("Blend")' */
function columnNames(grid: Grid, s: Section, cols: number[]): string {
  const names = cols.map((c, i) => { const h = s.header === null ? '' : grid[s.header]![c]!.slice(0, 40); return `${i ? 'c' : 'C'}olumn ${c + 1}${h ? ` ("${h}")` : ''}`; });
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '';
}

/** Columns of figures beside the materials that had no part in any cost. Whoever made the sheet should hear about them. */
function findUnused(grid: Grid, cells: Cell[][], s: Section, marks: Record<string, Role>): number[] {
  const rows = rowsOf(s).filter((r) => grid[r]!.some((_, c) => ['material', 'amount', 'lineCost'].includes(marks[cellId(r, c)]!)));
  const value = (r: number, c: number) => { const x = counted(grid[r]![c]!, cells[r]![c]); return x && x.kind !== 'makes' ? figure(x) : null; };
  const heading = (c: number) => (s.header === null ? '' : grid[s.header]![c]!);
  // A price for one unit needs no pack, so a column only guessed to be one says nothing.
  const guessed = (c: number) => s.roles[c] === 'packSize' && s.roles.includes('unitPrice') && !s.roles.includes('packPrice') && s.header !== null && headingRole(heading(c))?.role !== 'packSize';
  const used = (c: number) => !['ignore', 'note'].includes(s.roles[c]!) && !guessed(c);
  /** The price already holds this column and one more, as in "Price, Tax, Total paid". */
  const insidePrice = (c: number) => { const p = roleCol(s, 'packPrice'); return p >= 0 && s.roles.some((_, b) => b !== p && b !== c && cells[rows[0]!]?.[b]!.kind === 'money' && rows.every((r) => (value(r, b) ?? 0) + (value(r, c) ?? 0) <= (value(r, p) ?? 0) + 15_000)); };
  return s.roles.flatMap((_, c) => {
    // "Total" over amounts, such as "Total qty", is no total of money.
    if (used(c) || (isUnusedOnPurpose(heading(c)) && !(headingRole(heading(c))?.role === 'lineCost' && AMOUNT_WORD.test(heading(c))))) return [];
    // Beside a pack and its price, what one ounce costs says nothing new.
    if (headingRole(heading(c))?.role === 'unitPrice' && s.roles.includes('packPrice') && s.roles.includes('packSize')) return [];
    const mine = rows.filter((r) => value(r, c));
    // Packs of one change nothing.
    if (!mine.length || (headingRole(heading(c))?.role === 'packs' && mine.every((r) => value(r, c) === M))) return [];
    // "Bill, Shipping, Delivered cost": the first two make up the third, so nothing was left out.
    const all = roleCol(s, 'packPrice');
    if (all >= 0 && s.roles.some((_, b) => b !== c && b !== all && mine.every((r) => cells[r]![b]!.kind === 'money' && Math.abs(value(r, b)! + value(r, c)! - (value(r, all) ?? 0)) <= 15_000))) return [];
    // What the line came to is only the amount times its price.
    const a = roleCol(s, 'amount'); const p = roleCol(s, 'unitPrice');
    if (a >= 0 && p >= 0 && mine.every((r) => Math.abs(mulDiv(value(r, a) ?? 0, value(r, p) ?? 0, M) - value(r, c)!) <= Math.max(10_000, value(r, c)! / 50))) return [];
    // The same amount in another unit, or a share of it, keeps one ratio all the way down. So does a delivery charge at a flat rate.
    const repeats = !isGrid(s) && !isStrangeMoney(grid, cells, s, c) && !batchIn(heading(c)) && !(TAX.test(heading(c)) && !insidePrice(c)) && s.roles.some((_, d) => {
      if (!used(d)) return false;
      const both = mine.filter((r) => value(r, d)); const ratio = (r: number) => value(r, c)! / value(r, d)!;
      return both.length === mine.length && (both.length > 1 ? both.every((r) => Math.abs(ratio(r) / ratio(both[0]!) - 1) < 0.02) : ratio(both[0]!) === 1);
    });
    return repeats ? [] : [c];
  });
}
const isGrid = (s: Section): boolean => s.kind === 'grid' || s.kind === 'gridRows';
const TAX = /\b(tax|vat|gst|hst)\b/i;
/** Money under a word we don't know. It may be part of what was paid, so only the maker can say. */
const isStrangeMoney = (grid: Grid, cells: Cell[][], s: Section, c: number): boolean =>
  s.header !== null && grid[s.header]![c] !== '' && !scaleOf(grid[s.header]![c]!) && !TAX.test(grid[s.header]![c]!) && headingRole(grid[s.header]![c]!) === null && cells.slice(s.start, s.end).some((row) => row[c]!.kind === 'money');
const isAmountColumn = (grid: Grid, cells: Cell[][], s: Section, c: number): boolean => {
  const heading = s.header === null ? '' : grid[s.header]![c]!; const role = headingRole(heading)?.role;
  return !batchIn(heading) && !isPerOne(heading) && (role === 'amount' || role === 'packSize' || (AMOUNT_WORD.test(heading) && role !== 'packs' && role !== 'note')) && !cells.slice(s.start, s.end).some((row) => row[c]!.kind === 'money');
};
function askUnused(grid: Grid, cells: Cell[][], s: Section, section: number, col: number): Question {
  const name = roleCol(s, s.kind === 'gridRows' ? 'product' : 'material'); const row = grid.slice(s.start, s.end).find((x, i) => s.start + i !== s.header && x[col] && x[name]);
  return { id: `unused:${section}:${col}`, kind: 'unused', section, col, text: `What does the "${grid[s.header!]![col]}" column mean? No cost was worked out from it.`, example: row ? `${row[name]}, ${row[col]}` : '',
    also: [], money: cells.slice(s.start, s.end).some((x) => x[col]!.kind === 'money'), waste: WASTE.test(tidy(grid[s.header!]![col]!)) };
}

function whyNone(grid: Grid, sections: Section[], draft: Omit<Draft, 'unread' | 'why' | 'grid'>): string {
  if (grid.filter((row) => row.some((t) => LIST_IN_CELL.test(t) && !parseNumber(t))).length > 1) {
    return 'Some cells here hold several things at once, such as a list of materials. Put each material on its own row, with its name, amount and price in separate cells. Then paste it again, or type the recipe in.';
  }
  if (sections.some((s) => s.header !== null && isFinishedList(grid[s.header]!))) {
    return 'This looks like a list of finished products with what each one costs. Benchtally works that cost out itself, so it needs what goes into each product: the materials, and how much of each. Paste the sheet where you worked those costs out, or type a recipe in.';
  }
  if (draft.materials.length) return 'This looks like a price list, a list of what you buy. Prices alone do not say what goes into each product. Paste your recipes too, in one go with this list, or say below which rows are recipes.';
  return 'A recipe needs three things in the sheet: a product name, the materials in it, and how much of each. If yours has them, say below what each part and column means.';
}

interface Collected {
  recipes: Map<string, RawRecipe>;
  lines: RawLine[];
  prices: RawPrice[];
  density: Map<string, Density>;
  notices: string[];
  ignored: Draft['ignored'];
  marks: Record<string, Role>;
  meaning: Question[];
  stock: { name: string; amount: number; unit: string | null }[];
}

const blank = (): Collected => ({ recipes: new Map(), lines: [], prices: [], density: new Map(), notices: [], ignored: [], marks: {}, meaning: [], stock: [] });

function collect(whole: Grid, wholeCells: Cell[][], sections: Section[], fixes: Fixes, unread: Unread[]): { raw: Collected; /** With what the sheet's own totals settled. */ sections: Section[] } {
  const out = blank(); const settled = [...sections];
  sections.forEach((section, index) => {
    const grid = inside(whole, section.cols, ''); const cells = inside<Cell>(wholeCells, section.cols, { kind: 'empty' });
    if (section.kind === 'ignore') {
      for (let r = section.start; r < section.end; r++) drop(out, grid, r, section.off ? 'You marked this part as not needed' : isNameRow(cells[r]!) ? 'Title or note' : 'Not part of a recipe or a price list');
      return;
    }
    const groups = section.kind === 'recipes' ? groupRows(grid, cells, section, fixes, sections[index - 1]) : new Set<number>(); const first = out.prices.length;
    // After a gap, with more than one recipe above, the sheet does not say whose a group of lines is: it stands alone until the maker says.
    if (out.recipes.size > 1 && !grid[section.start - 1]?.some(Boolean) && fixes.groups[section.header ?? -1] === undefined) groups.delete(section.header ?? -1);
    const views = viewsOf(withBasis(grid, section, fixes.priceFor ?? {}));
    const asked = out.meaning.length;
    const s = section.kind === 'recipes' ? settleCost(grid, cells, views[0]!, index, out, groups) : views[0]!;
    if (section.kind === 'recipes' && !section.sets && out.meaning.length === asked) settled[index] = s === views[0] ? section : { ...section, roles: s.roles, units: s.units === views[0]!.units ? section.units : s.units };
    if (s.kind === 'recipes') {
      if (s.doubt) out.meaning.push(...askReading(grid, cells, s, index, groups));
      readRows(grid, cells, s, index, out, groups);
      // The other materials of each row, read the way the first one was settled. Rows left out are listed once.
      const changed = s.roles.findIndex((r, c) => r !== views[0]!.roles[c]);
      for (const v of views.slice(1)) {
        const marks: Collected['marks'] = {};
        const roles = v.roles.map((r, c) => (changed >= 0 && v.sets![c] !== null && r === views[0]!.roles[changed] ? s.roles[changed]! : r));
        readRows(grid, cells, { ...v, roles }, index, { ...out, ignored: [], marks }, groups);
        for (const [id, role] of Object.entries(marks)) if (role !== 'ignore') out.marks[id] = role;
      }
    } else if (s.kind === 'prices') readPrices(grid, cells, s, out);
    else readGrid(grid, cells, s, index, out, fixes.priceFor ?? {});
    for (const p of out.prices.slice(first)) if (p.waits !== undefined && !out.meaning.some((q) => q.id === `priceFor:${p.waits}`)) {
      const b = priceFor(p.waits); const near = out.lines.find((l) => l.section === index && l.unit)?.unit ?? null;
      out.meaning.push({ id: `priceFor:${p.waits}`, kind: 'priceFor', section: index, heading: p.waits, unit: (b?.kind === 'unread' ? b.unit : null) ?? near, text: `We could not read how much each price in "${p.waits}" buys. How much is it for?` });
    }
    const left = section.sets || s.doubt || unread.some((u) => u.section === index) ? [] : findUnused(grid, cells, s, out.marks).filter((c) => !section.out?.includes(c) && !fixes.agreed.includes(`unused:${index}:${c}`) && ![...out.recipes.values()].some(({ hint }) => typeof hint?.at === 'object' && hint.at.section === index && hint.at.col === c));
    // An amount beside a price could be the very one the cost should have used, and unknown money may belong to it. Both are asked about and not just mentioned.
    if (s.kind === 'recipes' && s.header !== null && !s.sets) for (const col of costsApart(grid, cells, s, index, out)) if (!section.out?.includes(col) && !fixes.agreed.includes(`unused:${index}:${col}`)) { out.meaning.push(askUnused(grid, cells, s, index, col)); left.splice(0, left.length, ...left.filter((c) => c !== col)); }
    const doubtful = s.kind === 'recipes' && s.roles.some((r) => ['packPrice', 'unitPrice', 'lineCost'].includes(r)) ? left.filter((c) => isAmountColumn(grid, cells, s, c) || isStrangeMoney(grid, cells, s, c) || (s.header !== null && WASTE.test(tidy(grid[s.header]![c]!))))
      // Plain numbers under a word we don't know, beside what each material costs: that cost without its sign, or a count.
      : s.header !== null && isGrid(s) && out.lines.some((l) => l.section === index && l.bare) ? left.filter((c) => [undefined, 'product', 'material'].includes(headingRole(grid[s.header!]![c]!)?.role)) : [];
    for (const col of doubtful) out.meaning.push(askUnused(grid, cells, s, index, col));
    const unused = left.filter((c) => !doubtful.includes(c));
    if (unused.length) out.notices.push(`${columnNames(grid, s, unused)} ${unused.length > 1 ? 'were' : 'was'} not used in any cost. If ${unused.length > 1 ? 'they matter' : 'it matters'}, say above what ${unused.length > 1 ? 'they mean' : 'it means'}.`);
  });
  // Parts laid out alike mean the same thing by the same words, so one answer does for all of them.
  const asked = new Map<string, { also: { section: number; col: number }[] }>();
  out.meaning = out.meaning.filter((q) => {
    if (q.kind !== 'costMeaning' && q.kind !== 'unused' && q.kind !== 'reading') return true;
    const key = q.kind === 'costMeaning' ? q.text : JSON.stringify([layoutKey(whole, sections[q.section]!), sections[q.section]!.header === null && q.section, q.kind === 'reading' ? q.options.map((o) => o.roles) : q.text]);
    const first = asked.get(key);
    if (first) first.also.push({ section: q.section, col: 'col' in q ? q.col : 0 }); else asked.set(key, q as { also: { section: number; col: number }[] });
    return !first;
  });
  return { raw: out, sections: settled };
}

/** A part while it is read. `waits` holds the price headings whose amount the maker has yet to say. */
type Reading = Section & { waits?: Record<number, string> };
/** A part with the maker's answer for each price heading we could not read. */
function withBasis(grid: Grid, s: Section, said: NonNullable<Fixes['priceFor']>): Reading {
  if (s.header === null) return s;
  let out: Reading = s;
  s.roles.forEach((role, col) => {
    if (role !== 'unitPrice' || s.lots?.[col] || s.units[col]) return;
    const heading = grid[s.header!]![col]!; if (headingRole(heading)?.role !== 'unitPrice' || priceFor(heading)?.kind !== 'unread') return;
    const a = said[heading];
    out = a ? { ...out, lots: { ...out.lots, [col]: a.n }, units: out.roles.map((_, c) => (c === col ? a.unit : out.units[c] ?? null)) } : { ...out, waits: { ...out.waits, [col]: heading } };
  });
  return out;
}

/** Columns headed as a cost that nothing was worked out from, where they say something else than we do. */
function costsApart(grid: Grid, cells: Cell[][], s: Section, index: number, out: Collected): number[] {
  const prices = new Map(out.prices.map((p) => [p.row, p])); const lines = out.lines.filter((l) => l.section === index);
  /** The same figure on every line of a product is what its whole batch costs. */
  const wholeBatch = (c: number) => { const groups = [...Map.groupBy(lines, (l) => l.recipe).values()]; return groups.some((g) => g.length > 1) && groups.every((g) => new Set(g.map((l) => grid[l.row]![c])).size === 1); };
  return s.roles.flatMap((r, c) => (r === 'ignore' && /^((total|line|batch|my|materials?) )?(costs?|total)$/.test(tidy(grid[s.header!]![c]!)) && !wholeBatch(c) && lines.some((l) => {
    const x = cells[l.row]![c]!; const p = prices.get(l.row); const cost = costAtPrice(l, p);
    return x.kind === 'money' && p && cost !== null && far(cost, x.n, 20) && far(p.cost, x.n, 20);
  }) ? [c] : []));
}

/** Reads the sheet each way that is still possible, and shows one line of it where they come to different costs. */
function askReading(grid: Grid, cells: Cell[][], s: Section, index: number, groups: Set<number>): Question[] {
  const ways = s.doubt!.map((roles) => {
    const out = blank(); readRows(grid, cells, { ...s, roles }, index, out, groups);
    const prices = new Map(out.prices.map((p) => [p.row, p]));
    return { roles, lines: new Map(out.lines.map((l) => { const p = prices.get(l.row); const cost = costAtPrice(l, p); return [l.row, { l, p, cost: cost === null ? null : Math.round(cost) }]; })) };
  });
  const [first, ...others] = ways; const at = [...first!.lines].find(([row, x]) => x.cost !== null && others.every((w) => { const c = w.lines.get(row)?.cost; return c != null && far(c, x.cost!, 50); })) ?? [...first!.lines].find(([, x]) => x.cost !== null);
  if (!at) return [];
  const [row, { l }] = at;
  const options = ways.flatMap(({ roles, lines }) => { const x = lines.get(row); return x?.p && x.cost !== null ? [{ roles, use: { n: x.l.amount, unit: x.l.unit }, buys: x.p.rounded ? null : { n: x.p.size, unit: x.p.unit, cost: x.p.cost }, cost: x.cost }] : []; });
  return options.length > 1 ? [{ id: `reading:${index}`, kind: 'reading', section: index, also: [], row, name: l.name, text: `Which is right for ${l.name}?`, options }] : [];
}
/** What a line costs at its price. */
const costAtPrice = (l: RawLine, p: RawPrice | undefined): number | null => { const share = p && p.size > 0 ? shareOf(l, p) : null; return p && share !== null ? p.cost * share : null; };
/** How much of what a price buys goes into one line. */
const shareOf = (l: RawLine, p: RawPrice): number | null => {
  if (!l.unit || !p.unit) return l.amount / p.size;
  const size = toBase(p.size, p.unit); return size && unit(l.unit).dim === unit(p.unit).dim ? toBase(l.amount, l.unit) / size : null;
};

/** One view for each material in a row, with the columns of the others blanked. */
const viewsOf = (s: Section): Section[] => (s.sets
  ? [...new Set(s.sets.filter((n) => n !== null))].map((n) => ({ ...s, roles: s.roles.map((r, c): Role => (s.sets![c] === null || s.sets![c] === n ? r : 'ignore')) }))
  : [s]);

function drop(out: Collected, grid: Grid, row: number, reason: string) {
  const text = grid[row]!.filter(Boolean).join(', ');
  if (!text) return;
  out.ignored.push({ row, text, reason });
  grid[row]!.forEach((t, c) => { if (t) out.marks[cellId(row, c)] = 'ignore'; });
}

const figure = (c: Cell | undefined): number | null =>
  c && (c.kind === 'number' || c.kind === 'money' || c.kind === 'amount' || c.kind === 'rate' || c.kind === 'makes') ? (c.kind === 'makes' ? c.n * M : c.n) : null;

const bare = (c: Cell | undefined): number | null => (c?.kind === 'number' ? c.n : null);
const roleCol = (s: Section, role: Role): number => s.roles.indexOf(role);

/**
 * A lone "Cost" column can mean the cost of the amount used or the price of one unit.
 * The sheet's own totals decide when they can. Otherwise the user is asked once for the column.
 */
function settleCost(grid: Grid, cells: Cell[][], s: Section, index: number, out: Collected, groups: Set<number>): Section {
  const col = roleCol(s, 'packPrice');
  if (col < 0 || s.packs || s.roles.includes('packSize') || s.roles.includes('yield') || s.roles.includes('perUnit') || s.roles.includes('unitPrice')) return s;
  let plainCosts = 0; let asCost = 0; let asUnit = 0; let totals = 0; let sum = { cost: 0, unit: 0, time: 0 };
  const amountCol = roleCol(s, 'amount'); let example: Extract<Question, { kind: 'costMeaning' }>['example'] = null;
  for (let r = s.start; r < s.end; r++) {
    if (r === s.header) continue;
    const c = cells[r]![col]!;
    const lead = grid[r]!.find(Boolean) ?? '';
    if (isTotalRow(grid[r]!, cells[r]!)) {
      if (/\b(per|each)\b/i.test(TOTAL.test(lead) ? lead : labelOf(grid[r]!, cells[r]!))) continue;
      const total = figure(c); const comesTo = (n: number) => [n, n + sum.time].some((x) => Math.abs(x - total!) <= total! / 50);
      if (total) { totals++; asCost += +comesTo(sum.cost); asUnit += +comesTo(sum.unit); }
      sum = { cost: 0, unit: 0, time: 0 }; continue;
    }
    if (groups.has(r)) continue;
    if (isNameRow(cells[r]!)) { sum = { cost: 0, unit: 0, time: 0 }; continue; }
    if (isTimeRow(grid[r]![roleCol(s, 'material')] || lead, grid[r]!, cells[r]!)) { sum.time += cells[r]!.flatMap((x) => (x.kind === 'money' ? [x.n] : [])).at(-1) ?? 0; continue; }
    if (c.kind !== 'money' && c.kind !== 'number') continue;
    const a = amountCol >= 0 ? figure(cells[r]![amountCol]) : null;
    plainCosts++; sum.cost += c.n; sum.unit += a === null ? c.n : mulDiv(a, c.n, M);
    if (!example && a && a !== M && c.n > 0) {
      const x = cells[r]![amountCol]!; const u = roleCol(s, 'unit') < 0 ? undefined : cells[r]![roleCol(s, 'unit')];
      example = { row: r, name: nameAndUnit(cleanName(grid[r]![roleCol(s, 'material')] ?? lead)).name, amount: a, unit: x.kind === 'amount' ? x.unit : u?.kind === 'unit' ? u.unit : s.units[amountCol] ?? null, cost: c.n };
    }
  }
  if (!plainCosts) return s;
  // "Cost per sheet" beside "10 sheets", or beside "Packs used" for "Cost per pack".
  const noun = /\bper (\p{L}{3,})$/iu.exec(s.header === null ? '' : grid[s.header]![col]!)?.[1]?.toLowerCase();
  const byNoun = !!noun && amountCol >= 0 && grid.slice(s.start, s.end).some((row) => row[amountCol]!.toLowerCase().includes(noun));
  const as = (role: Role): Section => ({ ...s, ...(byNoun && !s.units[col] ? { units: s.units.map((u, i) => (i === col ? 'each' : u)) } : {}), roles: s.roles.map((x, i) => (i === col ? (x === 'packPrice' && s.roles.includes(role) ? 'ignore' : role) : x)) });
  if (totals && asCost === totals && asUnit < totals) return as('lineCost');
  if (totals && asUnit === totals && asCost < totals) return as('unitPrice');
  if (s.roles.includes('lineCost') || byNoun) return as('unitPrice');
  if (amountCol < 0) return as('lineCost');
  const title = s.header !== null ? grid[s.header]![col] : '';
  out.meaning.push({
    id: `cost:${index}`, kind: 'costMeaning', section: index, col, also: [], example,
    text: title ? `What does the "${title}" column mean?` : 'What do the prices in this sheet mean?',
  });
  // Until it is answered. In numbered columns each cost sits beside its own quantity, which is how unit prices are laid out.
  return as(s.sets ? 'unitPrice' : 'lineCost');
}

/** Units people buy in but rarely measure in. An amount with no unit beside one of these is asked about, since it is often ounces or grams. */
const BIG = new Set(['lb', 'kg', 'gal', 'l', 'quart']);

/** Things bought by the piece. A heading such as "Amount (g)" is about the ingredients, not about these. */
const BY_PIECE = /\b(jars?|tins?|bottles?|labels|box|boxes|bags|lids?|caps|wicks|tubes|pumps?|stickers?|pouch|pouches|droppers?|vials?)$/i;

function recipeFor(out: Collected, name: string, perPiece = false): RawRecipe {
  const part = /\(?\b(?:makes|yields?|batch of)\b[^)]*\)?/i.exec(name) ?? /\(?\b\d+(?: doz\w*| dz)? per batch\b\)?/i.exec(name); const size = part && readCell(part[0].replace(/^\(|\)$/g, ''), '.');
  const makes = size?.kind === 'makes' ? size.n : null; const label = cleanName(makes ? name.replace(part![0], '').replace(/[\s,:;-]+$/, '') : name).replace(/^((recipe|product|item|style|design)( name| \d+)?|name|title)\s*:\s*/i, '');
  const key = nameKey(label) || 'my product';
  let r = out.recipes.get(key);
  if (!r) {
    r = { key, name: label || 'My product', makes, minutes: null, price: null, totals: [], cells: [], perPiece, labor: 0, hourly: null, extra: [], each: null, weight: null, nameRows: [], hint: makes ? null : countInName(label) };
    out.recipes.set(key, r);
  }
  return r;
}

/**
 * Name rows that only head a group of materials: known words, a name that repeats under different products, or what the user said.
 * So is any name without a batch size inside a recipe that has one, such as "Notions". It is a product again after that recipe's total or its batch size,
 * and after a gap or a name like the title's when the recipe had lines before its first name.
 * Headings can head a group as well: "Packaging, Amount, Cost" under a recipe, with no name or batch size of its own, goes on with that recipe.
 * So does a part with the same columns as the one above and no product's name in its first heading.
 */
function groupRows(grid: Grid, cells: Cell[][], s: Section, fixes: Fixes, before?: Section): Set<number> {
  const names: { r: number; key: string; plain: boolean; under: boolean }[] = []; let title = ''; let sized = false; let lines = 0; let grouped = false; let closed = false; let gap = false;
  const isName = (r: number) => isNameRow(cells[r]!) && !TOTAL.test(grid[r]!.find(Boolean)!) && !MAKES_ROW.test(grid[r]!.find(Boolean)!);
  const isSize = (r: number) => cells[r]!.some((x) => x.kind === 'makes') || (MAKES_ROW.test(grid[r]!.find(Boolean) ?? '') && countAfter(grid[r]!, cells[r]!) !== null);
  const last = (text: string) => nameKey(text).split(' ').at(-1);
  for (let r = s.start; r < s.end; r++) {
    const row = grid[r]!; const text = row.find(Boolean); if (r === s.header) continue;
    if (!text) { gap = true; continue; }
    if (isName(r) || labeledName(row, cells[r]!) !== null) {
      let own = countInName(text) !== null || isSize(r); for (let k = r + 1; k < s.end && !own && !isName(k); k++) own = isSize(k);
      const plain = cells[r]!.filter((x) => x.kind !== 'empty' && !(x.kind === 'fact' && x.role === 'total')).length === 1; const under = sized && plain && !own && !closed && s.header !== null && r > s.header && !s.roles.includes('product') && (grouped || !lines || !(gap || last(text) === last(title)));
      if (under) grouped ||= !lines; else { title = text; sized = own; lines = 0; grouped = false; closed = false; }
      if (isName(r)) names.push({ r, key: nameKey(text), plain, under });
    } else if (isTotalRow(row, cells[r]!) || isSize(r)) closed ||= lines > 0 && !/^sub/i.test(text); else if ((s.header === null || r > s.header) && isMaterialLine(row, cells[r]!)) lines++;
    gap = false;
  }
  const again = Map.groupBy(names, (n) => n.key); const first = names.find((n) => again.get(n.key)!.length === 1 && !isGroupName(n.key));
  const top = s.header === null || s.start !== s.header ? '' : grid[s.header]!.find(Boolean) ?? ''; const rest = (x: Section) => grid[x.header!]!.slice(grid[x.header!]!.findIndex(Boolean) + 1).join('|').toLowerCase();
  const goesOn = top !== '' && (fixes.groups[s.header!] ?? (isGroupName(top) || (before?.kind === 'recipes' && before.header !== null && rest(before) === rest(s) && nameInHeading(top) === null && before.end === s.start)));
  return new Set([...(goesOn ? [s.header!] : []), ...names.filter((n) => fixes.groups[n.r] ?? (n.under || n.plain && (isGroupName(n.key) || (again.get(n.key)!.length > 1 && first !== undefined && first.r < n.r)))).map((n) => n.r)]);
}

/** People often type the product's name as the heading over its materials: "Oat Bar | Amount | Cost". */
function nameInHeading(heading: string): string | null {
  const role = headingRole(heading)?.role ?? null;
  return /\S \S/.test(heading) && (role === null || role === 'product') && !/\b(products?|recipes?|names?|titles?|listings?|designs?|skus?|pieces?|finished|raw|goods|stuff|things?|used)\b/i.test(heading) ? heading : null;
}

/** Two tables with no names are two products, not one. */
function unnamed(out: Collected): string {
  let name = 'My product'; for (let n = 2; out.recipes.has(nameKey(name)); n++) name = `My product ${n}`;
  return name;
}

/** "12 candles" over the amounts for twelve. */
const countOver = (heading: string): number | null => { const x = scaleOf(heading); return x && 'count' in x && x.count > 1 ? x.count : null; };
/** Puts a fact about a product on its recipe, and gives what its cell turned out to be. "$10.00" under "Labor" is money for the time, not ten minutes. */
function tell(recipe: RawRecipe, role: Role, x: Cell | undefined, text: string, heading: string, add = false): Role | null {
  const n = figure(x); const pieces = role === 'makes' && x && x.kind !== 'empty' ? piecesIn(text, x, heading) : null; const minutes = role === 'minutes' ? minutesIn(text, bare(x), heading) ?? n : null;
  const heavy = role === 'makes' && x ? weightIn(heading, text, x) : null;
  if (pieces) recipe.makes = pieces;
  else if (heavy) recipe.weight ??= heavy;
  else if (role === 'salePrice' && n) recipe.price = n;
  else if (minutes && HOURLY.test(heading)) { recipe.hourly = n; return null; }
  else if (minutes && x?.kind === 'money') { recipe.labor = x.n + (add ? recipe.labor : 0); return 'ignore'; }
  else if (minutes) recipe.minutes = minutes; else return null;
  return role;
}

/** Offers a number in a column nobody has explained as the batch size: one under "Qty made", or one that `fits`. It may as well be all that was made this year, so the maker has to say. */
function offer(recipe: RawRecipe, s: Section, section: number, row: string[], c: Cell[], fits: (x: { n: number }, col: number) => boolean, head: (col: number) => string) {
  const col = recipe.makes ? -1 : c.findIndex((x, i) => x.kind === 'number' && !s.out?.includes(i) && !['product', 'variant', 'grid', ...COSTS, ...OF_PRODUCT].includes(s.roles[i]!) && (MADE.test(head(i)) || fits(x, i)));
  const n = col < 0 ? null : piecesIn(row[col]!, c[col]!, head(col)); if (n) recipe.hint ??= { n, name: recipe.name, at: { section, col, heading: head(col) } };
}

/** `written` is a unit written after the material's name. */
function priceFrom(s: Reading, texts: string[], row: Cell[], name: string, r: number, amount: { n: number; unit: string | null } | null, piece = false, written: string | null = null): RawPrice | null {
  const at = (role: Role) => { const c = roleCol(s, role); return c < 0 ? undefined : role === 'perUnit' || role === 'packSize' ? counted(texts[c]!, row[c]) : row[c]; };
  const base = { name, row: r, rounded: false };
  const pieces = amount?.unit && unit(amount.unit).dim === 'count' ? 'each' : null;
  const perCell = at('perUnit');
  const packUnit = at('packUnit'); const ofPack = packUnit?.kind === 'unit' ? packUnit.unit : null;
  // "Per" can name a unit, or how much the price buys: "lb", "10 lb", "100 sheets" or "24".
  const lot = perCell?.kind === 'amount' || perCell?.kind === 'number' ? { size: perCell.n, unit: perCell.kind === 'amount' ? perCell.unit : ofPack ?? written ?? pieces } : null;
  const per = perCell?.kind === 'unit' ? perCell.unit : null;
  const cost = money(at('unitPrice')) ?? money(at('packPrice'));
  if (cost !== null && lot) return { ...base, cost, ...lot, ...(perCell?.kind === 'amount' && perCell.guessed ? { guessed: true as const } : {}) };
  // A blank, or a word such as "box", doesn't say how much the price buys.
  if (cost !== null && (perCell?.kind === 'text' || perCell?.kind === 'empty')) return { ...base, cost, size: 0, unit: null };
  // A pack with its unit beats a "cost per unit" that names none.
  const vague = !piece && !per && !written && !s.units[roleCol(s, 'unitPrice')] && money(at('packPrice')) !== null && at('packSize')?.kind === 'amount';
  // The first of these that holds a figure is the price.
  const role = (['unitPrice', 'packPrice', 'lineCost'] as const).find((x) => !(vague && x === 'unitPrice') && (at(x)?.kind === 'rate' || money(at(x)) !== null)); const paid = role && at(role);
  if (paid?.kind === 'rate') return { ...base, cost: paid.n, size: paid.per, unit: paid.unit ?? amount?.unit ?? 'each' };
  const n = money(paid); if (n === null) return null;
  if (role === 'unitPrice') { const col = roleCol(s, role); const waits = s.waits?.[col]; if (waits !== undefined) return { ...base, cost: n, size: 0, unit: null, waits }; return { ...base, cost: n, size: s.lots?.[col] ?? M, unit: piece ? 'each' : s.units[col] ?? per ?? written ?? amount?.unit ?? null }; }
  if (role === 'packPrice') {
    const size = at('packSize');
    // "Total oz" over a box of 180 is about the oils, not about the boxes.
    const beside = at('unit');
    const named = ofPack ?? (piece ? 'each' : s.units[roleCol(s, 'packSize')] ?? written ?? (!packUnit && beside?.kind === 'unit' ? beside.unit : null));
    const sent = s.roles.reduce((a, role, c) => a + (role === 'delivery' ? money(row[c]) ?? 0 : 0), 0); const packs = at('packs');
    const bought = packs?.kind === 'number' && packs.n > 0 ? packs.n : M;
    if (size?.kind === 'amount' || size?.kind === 'number') return { ...base, cost: n + sent, size: mulDiv(size.n, bought, M), unit: size.kind === 'amount' ? size.unit : named ?? pieces, ...(size.kind === 'amount' && size.guessed ? { guessed: true as const } : {}) };
    if (size?.kind === 'unit') return { ...base, cost: n + sent, size: bought, unit: size.unit };
    if (size?.kind === 'text') return { ...base, cost: n, size: 0, unit: null };
    if (roleCol(s, 'packSize') >= 0 && !per) return null;
    if (s.packs && !per) return { ...base, cost: n, size: 0, unit: null };
    return { ...base, cost: n, size: M, unit: per ?? named ?? amount?.unit ?? 'each' };
  }
  return amount && amount.n > 0 ? { ...base, cost: n, size: amount.n, unit: amount.unit, rounded: true } : null;
}

function readRows(grid: Grid, cells: Cell[][], s: Section, index: number, out: Collected, groups: Set<number>) {
  const pCol = roleCol(s, 'product'); const mCol = roleCol(s, 'material'); const aCol = roleCol(s, 'amount');
  const uCol = roleCol(s, 'unit'); const kCol = roleCol(s, 'makes'); const sCol = roleCol(s, 'salePrice'); const tCol = roleCol(s, 'minutes');
  const heading = s.header === null ? null : grid[s.header]!.join('|').toLowerCase(); const above = (r: number) => s.header !== null && r < s.header;
  /** The only units in the table stand beside the packs. They are about the amounts too, as long as no line then takes more than its pack. */
  const packUnits = roleCol(s, 'packUnit'); const packSizes = roleCol(s, 'packSize');
  const shared = uCol < 0 && packUnits >= 0 && packSizes >= 0 && aCol >= 0 && cells.slice(s.start, s.end).every((x) => !(bare(x[aCol]) !== null && bare(x[packSizes]) !== null && bare(x[aCol])! > bare(x[packSizes])!));
  // Where other amounts or materials name a unit, a bare whole number such as "8 labels" is a count.
  const counts = aCol >= 0 && uCol < 0 && !s.units[aCol] && cells.slice(s.start, s.end).some((x, i) => x[aCol]?.kind === 'amount' || (isNumeric(x[aCol]!) && mCol >= 0 && nameAndUnit(grid[s.start + i]![mCol]!).unit !== null));
  const head = (col: number) => (s.header === null ? 'minutes' : grid[s.header]![col]!);
  const vCol = roleCol(s, 'variant'); let family = '';
  // A cost only on the rows that name a product is what its whole batch comes to.
  const lCol = roleCol(s, 'lineCost'); const oneCol = roleCol(s, 'oneCost'); const yCol = roleCol(s, 'yield'); const data = rowsOf(s).filter((r) => isNumeric(cells[r]![aCol] ?? { kind: 'empty' }));
  const wholeBatch = lCol >= 0 && pCol >= 0 && data.some((r) => !grid[r]![pCol]) && data.every((r) => !grid[r]![pCol] === !grid[r]![lCol]);
  let cur: RawRecipe | null = null;
  // A batch size written above the name it belongs to.
  let early: Partial<Pick<RawRecipe, 'makes' | 'weight'>> = {}; const start = (r: RawRecipe): RawRecipe => { Object.assign(r, early); early = {}; return r; };
  /** Facts typed beside a name, or in a cell of their own. */
  const facts = (c: Cell[], mark: (col: number, role: Role) => void) => c.forEach((x, i) => {
    if (x.kind === 'makes' && x.maybe) { const year = x.n >= 1900 && x.n <= 2100; if (cur && !cur.makes && !year) cur.hint ??= { n: x.n, name: cur.name, at: 'beside' }; mark(i, year ? 'ignore' : 'makes'); } // a year is no batch size
    else if (x.kind === 'makes') { (cur ?? early).makes = x.n; mark(i, 'makes'); }
    if (x.kind === 'weighs') { (cur ?? early).weight = x; mark(i, 'makes'); }
    if (x.kind === 'fact' && cur) { if (x.role === 'total') cur.totals.push(x.n); else if (x.role === 'salePrice') cur.price = x.n; else cur.minutes = x.n; mark(i, x.role === 'total' ? 'ignore' : x.role); }
  });
  const perOne = s.header !== null && aCol >= 0 && isPerOne(grid[s.header]![aCol]!);
  // "Batch of 12" over amounts, or "Cost for 12" over costs.
  const bCol = aCol >= 0 ? aCol : lCol; const batch = s.header !== null && bCol >= 0 ? batchIn(grid[s.header]![bCol]!) ?? countOver(grid[s.header]![bCol]!) : null;
  const percent = aCol >= 0 && s.units[aCol] === PERCENT;
  const amountUnit = aCol >= 0 && !percent ? s.units[aCol] ?? null : null; const nameUnit = mCol >= 0 ? s.units[mCol] ?? null : null;
  const moreCol = roleCol(s, 'more'); const wCol = roleCol(s, 'waste');
  const firstLine = out.lines.length; const firstPrice = out.prices.length;
  for (let r = s.start; r < s.end; r++) {
    const row = grid[r]!; const c = cells[r]!;
    if (!row.some(Boolean)) continue;
    if (r === s.header || (heading !== null && row.join('|').toLowerCase() === heading)) { drop(out, grid, r, 'Column headings'); continue; }
    const lead = row.find(Boolean)!;
    const mark = (col: number, role: Role) => { if (col >= 0 && row[col]) out.marks[cellId(r, col)] = role; };
    // "Total oils, 500 g" and "Batch size (g), 500" are what the batch weighs.
    const heavy = weightAfter(row, c);
    if (heavy) { (cur ?? early).weight ??= { n: heavy.n, unit: heavy.unit }; mark(heavy.col, 'makes'); continue; }
    if (isTotalRow(row, c) && !(pCol >= 0 && mCol >= 0 && row[mCol] && !TOTAL.test(row[mCol]!))) {
      // "Total, 600" under a grams column is a weight, not money.
      const figures = c.flatMap((x, i) => (i !== oneCol && (x.kind === 'money' || (x.kind === 'number' && !['amount', 'packSize', 'makes', 'minutes', 'yield'].includes(s.roles[i]!))) ? [x.n] : []));
      const here = lCol < 0 ? null : figure(c[lCol]); if (here && figures.includes(here)) figures.push(here);
      if (cur && figures.length) { if (/\b(per|each)\b/i.test(TOTAL.test(lead) ? lead : labelOf(row, c))) cur.each = figures.at(-1)!; else cur.totals.push(figures.at(-1)!); }
      if (cur && oneCol >= 0) cur.each ??= figure(c[oneCol]);
      drop(out, grid, r, 'A total. Used to check the reading');
      continue;
    }
    /** A product begins at this cell. Marked last, so a cell that also holds a fact shows as the name. */
    const begin = (col: number) => { cur = start(recipeFor(out, row[col]!)); facts(c, mark); mark(col, 'product'); cur.cells.push(cellId(r, col)); return cur; };
    const labeled = pCol < 0 ? labeledName(row, c) : null;
    if (labeled !== null) { begin(labeled); continue; }
    if (groups.has(r)) { drop(out, grid, r, 'A group of materials, not a product'); row.forEach((_, i) => mark(i, 'group')); continue; }
    if (isNameRow(c) && REMARK.test(lead)) { drop(out, grid, r, 'Title or note'); continue; }
    if (isAboutRow(row, c)) { drop(out, grid, r, 'A detail about the product, not a material'); continue; }
    if (c.every((x) => x.kind === 'empty' || x.kind === 'fact' || x.kind === 'weighs')) { facts(c, mark); continue; }
    if (pCol < 0) {
      // "Rose bomb (makes 12)" is a name and a batch size in one cell. "Makes 12" is only a batch size.
      const nameAt = c.findIndex((x, i) => x.kind !== 'empty' && (x.kind !== 'makes' || !MAKES_ROW.test(row[i]!)));
      if (isNameRow(c) && nameAt >= 0) {
        let next = r + 1;
        while (next < s.end && (!grid[next]!.some(Boolean) || next === s.header || isAboutRow(grid[next]!, cells[next]!) || groups.has(next) || (isNameRow(cells[next]!) && REMARK.test(grid[next]!.find(Boolean)!)) || (heading !== null && grid[next]!.join('|').toLowerCase() === heading) || (above(next) && !isNameRow(cells[next]!)))) next++;
        const label = MAKES_ROW.test(row[nameAt]!);
        if (!label && next < s.end && (isLineRow(cells[next]!) || (mCol >= 0 && isName(cells[next]![mCol]!) && cells[next]!.some(isNumeric)) || MAKES_ROW.test(grid[next]!.find(Boolean) ?? ''))) {
          const rows = begin(nameAt).nameRows; if (!rows.includes(r)) rows.push(r);
          continue;
        }
        if (cur && c.some((x) => x.kind === 'makes')) { facts(c, mark); continue; }
        drop(out, grid, r, 'Title or note');
        continue;
      }
    }
    const size = MAKES_ROW.test(lead) && !(pCol >= 0 && mCol >= 0 && row[mCol]) ? countAfter(row, c) : null;
    if (size) {
      (cur ?? early).makes = size.n; mark(size.col, 'makes');
      if (RANGE.test(row[size.col]!)) out.notices.push(`"${row[size.col]}" was read as ${size.n}. Change how many it makes if you usually get more.`);
      continue;
    }
    const version = vCol >= 0 ? row[vCol]! : '';
    if (pCol >= 0 && (row[pCol] || (version && family))) {
      family = row[pCol] || family;
      cur = recipeFor(out, version ? `${family} ${version}` : family);
      mark(pCol, 'product'); mark(vCol, 'variant');
      cur.cells.push(...[pCol, vCol].flatMap((col) => (col >= 0 && row[col] ? [cellId(r, col)] : [])));
    }
    if (cur) for (const col of [kCol, sCol, tCol]) if (col >= 0) mark(col, tell(cur, s.roles[col]!, c[col], row[col]!, head(col)) ?? 'ignore');
    if (cur && s.header !== null) offer(cur, s, index, row, c, () => false, head);
    const sells = SELLS_ROW.test(lead) ? c.findIndex((x) => figure(x) !== null) : -1;
    if (cur && sells >= 0) { cur.price = figure(c[sells]); mark(sells, 'salePrice'); continue; }
    const item = mCol >= 0 && row[mCol] ? row[mCol]! : lead;
    if (cur && (isTimeRow(item, row, c) || isSpan(row[aCol]) || /^(hrs?|hours?|mins?|minutes?)\.?$/i.test(row[uCol] ?? ''))) {
      if (HOURLY.test(item)) { cur.hourly = c.map(figure).find((n) => n) ?? null; drop(out, grid, r, 'What an hour of your time is worth. It is not a material, and you can set it in Settings'); continue; }
      const spent = row.map((t, i) => (i === mCol ? null : minutesIn(t, bare(c[i]), i === aCol && row[uCol] ? `${item} ${row[uCol]}` : item))).find((n) => n) ?? hoursPaid(c) ?? null;
      const paid = c.flatMap((x) => (x.kind === 'money' ? [x.n] : [])).at(-1);
      if (spent && !cur.minutes) cur.minutes = spent;
      if (paid) cur.labor += paid;
      drop(out, grid, r, spent ? `Time is not a material. ${plain(spent)} minutes went onto the recipe instead` : 'Time is not a material. Add your minutes to the recipe instead');
      continue;
    }
    if (cur && !cur.makes && piecesMade(item, cur.name, c)) { const n = countAfter(row, c)!; cur.makes = n.n; mark(n.col, 'makes'); out.notices.push(`Row ${r + 1}, "${row.filter(Boolean).join(' ')}", was read as how many ${cur.name} a batch makes.`); continue; }
    const over = /^overheads?\b/i.test(item);
    if (cur && (over || SELLING_ROW.test(item))) {
      const cost = c.flatMap((x) => (x.kind === 'money' || x.kind === 'number' ? [x.n] : [])).at(-1); if (cost) cur.extra.push(cost);
      drop(out, grid, r, over ? 'Overhead is not a material, so it is not in the cost' : 'Not a material. Fees, postage and profit are worked out on the recipe');
      if (cost && over) out.notices.push(`${cur.name}: ${item} of ${say(cost)} was left out, because a cost here is materials only. Keep it in mind when you set your price.`);
      continue;
    }
    const lost = cur && WASTE.test(tidy(item)) ? c.find((x) => x.kind === 'percent' || (x.kind === 'number' && /%|percent|pct/i.test(item))) : undefined;
    if (cur && lost) {
      drop(out, grid, r, 'Waste is not a material. It can be set on the recipe'); out.notices.push(`${cur.name}: waste of ${plain((lost as { n: number }).n)}% is not in the cost yet. Open the recipe after saving and set its waste, then it is.`);
      continue;
    }
    // Between the name and the headings a row says something about the product. "Output, 6" may be how many it makes.
    if (above(r)) { const n = cur && !cur.makes && /^(output|qty|quantity|count|pieces|units)\b/i.test(lead) ? countAfter(row, c) : null; if (n) cur!.hint ??= { n: n.n, name: cur!.name, at: { section: index, col: -1, heading: lead } }; drop(out, grid, r, 'A detail about the product, not a material'); continue; }
    const { name, unit: written } = nameAndUnit(mCol >= 0 ? cleanName(row[mCol]!) : '');
    if (!name) { if (!(pCol >= 0 && row[pCol])) drop(out, grid, r, 'No material name on this row'); continue; }
    if (!cur) {
      // Headings that only name a group, right under a recipe with a name, go on with that recipe.
      const last = s.header !== null && groups.has(s.header) ? out.lines.at(-1) : undefined; const on = last?.section === index - 1 ? out.recipes.get(last.recipe)! : null;
      const title = s.header === null ? null : nameInHeading(grid[s.header]![mCol]!);
      cur = on && !/^My product( \d+)?$/.test(on.name) ? on : start(recipeFor(out, title ?? unnamed(out)));
      if (cur === on) out.marks[cellId(s.header!, grid[s.header!]!.findIndex(Boolean))] = 'group';
      else if (title) { const id = cellId(s.header!, mCol); out.marks[id] = 'product'; cur.cells.push(id); }
      // A part with no name of its own may belong to the recipe above. One tap says so.
      else if (s.header !== null && s.start === s.header) cur.nameRows.push(s.header);
    }

    if (perOne) cur.perPiece = true;
    if (batch && !cur.makes) { cur.makes = batch; out.marks[cellId(s.header!, bCol)] = 'makes'; }
    const first = aCol >= 0 ? counted(row[aCol]!, c[aCol]) : undefined; const extra = moreCol >= 0 ? bare(c[moreCol]) : null;
    const a: Cell | undefined = extra && amountUnit && s.units[moreCol] ? { kind: 'amount', n: (bare(first) ?? 0) + fromBase(toBase(extra, s.units[moreCol]!), amountUnit), unit: amountUnit, loose: false } : first;
    // "$4.80/lb" is a price, even in a column of costs.
    const lineCost = lCol >= 0 && !wholeBatch && c[lCol]!.kind !== 'rate' ? figure(c[lCol]) : null;
    if (wholeBatch && figure(c[lCol])) cur.totals.push(figure(c[lCol])!);
    let amount: { n: number; unit: string | null } | null = null;
    let piece = false; let headed = false; let of: RawLine['of'] = perOne ? 'one' : undefined;
    const inOne = oneCol >= 0 ? figure(c[oneCol]) : null; const fromPack = yCol >= 0 ? figure(c[yCol]) : null;
    /** Only a cost, so the line is one lot at that price. */
    let flat = false;
    if (a?.kind === 'amount') { amount = { n: a.n, unit: a.unit }; weighed(out, name, a); }
    else if (a?.kind === 'percent' || (a?.kind === 'number' && percent)) { amount = { n: a.n, unit: null }; of = 'percent'; }
    else if (a?.kind === 'number') {
      const u = uCol >= 0 ? c[uCol] : shared ? c[packUnits] : undefined;
      piece = u?.kind !== 'unit' && !written && (amountUnit ?? nameUnit) !== null && a.n % M === 0 && BY_PIECE.test(name);
      headed = !piece && u?.kind !== 'unit' && !written;
      amount = { n: a.n, unit: piece ? 'each' : u?.kind === 'unit' ? u.unit : written ?? amountUnit ?? nameUnit };
    } else if (a?.kind === 'empty' || !a) {
      if (lineCost !== null || fromPack || inOne !== null) { amount = { n: M, unit: 'each' }; flat = true; }
      if (flat && lineCost === null) { of = 'one'; cur.perPiece = true; }
    }
    if (!amount) {
      if (s.header === null && r === s.start && isName(a ?? { kind: 'empty' }) && !c.some(isNumeric)) { drop(out, grid, r, 'Column headings'); if (cur && !out.lines.some((l) => l.recipe === cur!.key)) { out.recipes.delete(cur.key); cur = null; } continue; }
      if (a && a.kind !== 'empty') out.notices.push(`Row ${r + 1}: could not read "${row[aCol]}" as an amount of ${name}. Fix that cell to include it.`);
      else if (c.some(isNumeric)) out.notices.push(`Row ${r + 1}: ${name} has a figure but no amount used, so it was left out. Fill in its amount to include it.`);
      drop(out, grid, r, a && a.kind !== 'empty' ? 'The amount could not be read' : 'No amount on this row');
      continue;
    }
    if (amount.n <= 0) { drop(out, grid, r, 'The amount is zero or less'); continue; }
    const net = amount.n; if (wCol >= 0) amount.n = withWaste(net, c[wCol]);
    for (const x of c) if (x.kind === 'amount' && x !== a) weighed(out, name, x);
    const packPrice = flat && fromPack ? figure(c[roleCol(s, 'packPrice')]) : null;
    const price: RawPrice | null = packPrice !== null ? { name, row: r, rounded: false, cost: packPrice, size: fromPack!, unit: 'each' } : priceFrom(wholeBatch ? { ...s, roles: s.roles.map((x) => (x === 'lineCost' ? 'ignore' : x)) } : s, row, c, name, r, of === 'percent' ? null : amount, piece, written ?? (roleCol(s, 'packSize') >= 0 ? null : nameUnit))
      ?? (inOne === null ? null : { name, row: r, rounded: true, cost: inOne, size: amount.n, unit: amount.unit, ...(of ? {} : { each: cur.key }) });
    if (price && flat) price.own = cur.key;
    if (price?.rounded) price.from = cur.key;
    // The sheet's own line cost can show that the price is for one of whatever the amount is in.
    const agrees = price?.size === M && !amount.unit && lineCost !== null && Math.abs(mulDiv(price.cost, amount.n, M) - lineCost) <= Math.max(10_000, lineCost / 100);
    if (price && !price.unit && (agrees || (counts && amount.n % M === 0))) price.unit = 'each';
    if (price) out.prices.push(price);
    s.roles.forEach((role, col) => { if (role !== 'product' && role !== 'variant' && role !== 'makes' && role !== 'salePrice' && role !== 'minutes') mark(col, role); });
    out.lines.push({
      recipe: cur.key, name, amount: amount.n, unit: amount.unit, row: r, section: index, headed, says: lineCost, one: price?.rounded && lineCost === null ? null : inOne, ...(of ? { of } : {}), bare: flat && !fromPack, waste: amount.n !== net,
      cells: s.roles.flatMap((role, col) => (row[col] && !['product', 'variant', 'makes', 'note', 'ignore', 'salePrice', 'minutes'].includes(role) ? [cellId(r, col)] : [])),
    });
  }
  if (wCol >= 0) out.notices.push(`Waste was added to the amounts, so they are what one batch really uses up. That is also what comes off your shelf.`);
  if (pCol >= 0) keepLatest(grid, cells, s, index, out);
  readStock(grid, cells, s, out);
  sayDelivery(grid, s, out);
  countPieces(s, out.lines.slice(firstLine), out.prices.slice(firstPrice), out.notices);
}

/** Columns that tell one batch from the next in a log. */
const LOG = /\bdate\b|^(day|when)$|^(made|poured|mixed) ?(on)?$|\b(batch|lot|pour) ?(no\.?|number|#|id|code)$/i;
/** The same product on several dates is a log of batches, not one recipe with everything in it twice. The latest one is the recipe. */
function keepLatest(grid: Grid, cells: Cell[][], s: Section, index: number, out: Collected) {
  const col = s.header === null ? -1 : grid[s.header]!.findIndex((h, c) => LOG.test(h.trim()) && ['note', 'ignore'].includes(s.roles[c]!));
  if (col < 0) return;
  let last = ''; const when = new Map<number, string>();
  for (let r = s.header! + 1; r < s.end; r++) { last = grid[r]![col] || last; when.set(r, last); }
  const order = dateOrder([...new Set(when.values())]) ?? 'mdy'; const day = (t: string) => readDate(t, order) ?? '';
  for (const recipe of out.recipes.values()) {
    const lines = out.lines.filter((l) => l.recipe === recipe.key && l.section === index); const batches = Map.groupBy(lines, (l) => when.get(l.row) ?? '');
    if (batches.size < 2) continue;
    const names = [...batches.values()].map((list) => new Set(list.map((l) => nameKey(l.name)))); const [first, ...rest] = names;
    // Dates that belong to each purchase differ from line to line. In a log the same materials come back.
    if (!rest.every((set) => [...set].filter((n) => first!.has(n)).length * 2 >= Math.min(set.size, first!.size))) continue;
    const keep = [...batches.keys()].reduce((a, b) => (day(b) >= day(a) ? b : a));
    const old = new Set(lines.filter((l) => when.get(l.row) !== keep).map((l) => l.row));
    out.lines = out.lines.filter((l) => l.section !== index || !old.has(l.row)); out.prices = out.prices.filter((p) => !old.has(p.row));
    for (const r of old) drop(out, grid, r, `An earlier batch of ${recipe.name}`);
    const makes = roleCol(s, 'makes'); const size = makes < 0 ? null : batches.get(keep)!.map((l) => piecesIn(grid[l.row]![makes]!, cells[l.row]![makes]!, s.header === null ? '' : grid[s.header]![makes])).find((n) => n); if (size) recipe.makes = size;
    out.notices.push(`${recipe.name} is in your sheet ${batches.size} times, as a log of batches. The recipe was taken from the latest one, ${keep}. The others are listed under the rows left out.`);
  }
}

/** With no unit anywhere, an amount and its pack are taken to be in the same one. Said out loud, because the sheet may mean otherwise. */
function countPieces(s: Section, lines: RawLine[], prices: RawPrice[], notices: string[]) {
  const whole = (n: number, u: string | null) => (u === null || u === 'each') && n % M === 0;
  if (!prices.length || !lines.every((l) => whole(l.amount, l.unit) && l.of !== 'percent') || !prices.every((p) => whole(p.size, p.unit)) || [...lines, ...prices].every((x) => x.unit)) return;
  for (const x of [...lines, ...prices]) x.unit = 'each';
  notices.push(`Rows ${s.start + 1} to ${s.end} name no units, so everything is counted in pieces. If you buy something by the pound and use it by the ounce, write the unit in those cells.`);
}

/** Stock on the shelf is never part of a recipe or a price. It is kept aside in case the user wants it. */
function readStock(grid: Grid, cells: Cell[][], s: Section, out: Collected) {
  const col = roleCol(s, 'stock'); const mCol = roleCol(s, 'material');
  if (col < 0 || mCol < 0) return;
  for (const r of rowsOf(s)) {
    const c = cells[r]![col]!; const { name, unit: written } = nameAndUnit(cleanName(grid[r]![mCol]!));
    if (!name || (c.kind !== 'amount' && c.kind !== 'number') || c.n < 0) continue;
    out.stock.push({ name, amount: c.n, unit: c.kind === 'amount' ? c.unit : s.units[col] ?? written });
    out.marks[cellId(r, col)] = 'stock';
  }
}

/** "1 gal (7.6 lb)" says what a volume of this material weighs, so nobody has to be asked. */
function weighed(out: Collected, name: string, c: Cell) {
  if (c.kind !== 'amount' || !c.also) return;
  const sides = [{ n: c.n, unit: c.unit }, c.also].map((x) => ({ dim: unit(x.unit).dim, qty: toBase(x.n, x.unit) }));
  const weight = sides.find((x) => x.dim === 'weight')?.qty; const volume = sides.find((x) => x.dim === 'volume')?.qty;
  if (weight && volume && !out.density.has(nameKey(name))) out.density.set(nameKey(name), { weight, volume });
}

function readPrices(grid: Grid, cells: Cell[][], s: Section, out: Collected) {
  const mCol = roleCol(s, 'material');
  for (let r = s.start; r < s.end; r++) {
    const row = grid[r]!;
    if (!row.some(Boolean)) continue;
    const { name, unit: written } = nameAndUnit(mCol >= 0 ? cleanName(row[mCol]!) : ''); const price = priceFrom(s, row, cells[r]!, name, r, null, false, written);
    const why = r === s.header ? 'Column headings' : TOTAL.test(row.find(Boolean)!) ? 'A total' : !name || isNameRow(cells[r]!) ? 'Title or note' : 'No price on this row';
    if (!price || why !== 'No price on this row') { drop(out, grid, r, why); continue; }
    for (const x of cells[r]!) weighed(out, name, x);
    if (!price.unit && price.size) price.unit = 'each';
    out.prices.push(price);
    s.roles.forEach((role, col) => { if (row[col]) out.marks[cellId(r, col)] = role; });
  }
  readStock(grid, cells, s, out);
  sayDelivery(grid, s, out);
}

function sayDelivery(grid: Grid, s: Section, out: Collected) {
  for (const c of s.roles.flatMap((r, i) => (r === 'delivery' ? [i] : []))) out.notices.push(`What is in ${s.header === null ? `column ${c + 1}` : `"${grid[s.header]![c]}"`} was added to the price of each pack.`);
}

/** "Bars, 10" with no price. Words that could also be a material only count when they are in the product's own name. */
function piecesMade(item: string, product: string, c: Cell[]): boolean {
  const said = PIECES_ROW.exec(item); const word = (said?.[1] ?? said?.[2])?.toLowerCase(); const [only, more] = c.filter(isNumeric);
  return !!word && !more && (only?.kind === 'number' || only?.kind === 'amount') && only.n % M === 0 && (!!said![2] || /^(bars|loaves|servings|units|pieces)$/.test(word) || nameKey(product).includes(word.replace(/s$/, '')));
}

/** "45 min" or "1.5 hours", where an amount should be. */
const isSpan = (text: string | undefined): boolean => /^\d[\d.,/ ]*(hrs?|hours?|mins?|minutes?)\.?$/i.test(text ?? '');
/** "0.75, $20.00, $15.00": the rate says that the time is in hours. */
function hoursPaid(c: Cell[]): number | null {
  const [time, rate, paid] = c.flatMap((x) => (x.kind === 'number' || x.kind === 'money' ? [x.n] : []));
  return time && rate && paid && rate >= 3 * M && !far(mulDiv(time, rate, M), paid) ? time * 60 : null;
}

const SIZE_WORD = /^(extra |x-?)?(small|medium|large|mini|big|full|half|single|double|travel|regular|standard|sample)\b/i;

function readGrid(grid: Grid, cells: Cell[][], s: Section, index: number, out: Collected, answers: NonNullable<Fixes['priceFor']>) {
  if (s.header === null) return;
  const cols = s.roles.flatMap((role, c) => (role === 'grid' ? [c] : [])); const head = (col: number) => grid[s.header!]![col]!;
  const across = s.kind === 'grid';
  const sideCol = s.roles.indexOf(across ? 'material' : 'product');
  /** Where each product, or each material, has a cost column of its own beside its amounts. */
  const costAt = (c: number) => (cols.length > 1 && cols.every((x) => s.roles[x + 1] === 'lineCost') && cells.slice(s.header! + 1, s.end).every((x) => x[c]!.kind !== 'money') ? c + 1 : -1);
  // "Oat soap" in the corner over "Small" and "Large" is what the sizes are sizes of.
  const corner = across && sideCol >= 0 ? nameInHeading(grid[s.header]![sideCol]!) : null; const sizes = corner !== null && cols.every((c) => SIZE_WORD.test(grid[s.header!]![c]!));
  const headName = (t: string) => { const of = COST_OF.exec(t)?.[1]; return sizes ? `${corner}, ${t.toLowerCase()}` : of ? of[0]!.toUpperCase() + of.slice(1) : t; };
  const heads = new Map(cols.map((c) => [c, { name: headName(costAt(c) < 0 ? headAndUnit(grid[s.header!]![c]!).name : pairName(grid[s.header!]![c]!)), unit: s.units[c] ?? null }]));
  const mark = (r: number, c: number, role: Role) => { if (c >= 0 && grid[r]![c]) out.marks[cellId(r, c)] = role; };
  for (const c of cols) mark(s.header, c, across ? 'product' : 'material');
  const recipeAt = (c: number) => recipeFor(out, heads.get(c)!.name, true);
  if (across) {
    // A batch size above the grid may be about every product in it. That is offered, never assumed.
    const size = cells.slice(s.start, s.header).flatMap((c, i) => { const row = grid[s.start + i]!; const made = c.find((x) => x.kind === 'makes')?.n ?? (MAKES_ROW.test(row.find(Boolean) ?? '') ? countAfter(row, c)?.n : 0); return made ? [made] : []; })[0];
    for (const c of cols) { const x = recipeAt(c); x.cells.push(cellId(s.header, c)); if (size && !x.makes) x.hint ??= { n: size, name: x.name, at: 'above' }; }
  }
  grid[s.header]!.forEach((t, c) => { if (t && !cols.includes(c)) mark(s.header!, c, 'ignore'); });
  const uCol = roleCol(s, 'unit'); const perCol = roleCol(s, 'perUnit'); const sideUnit = sideCol >= 0 ? s.units[sideCol] ?? null : null;
  if (across) readStock(grid, cells, s, out);
  const isFact = (side: string) => [MAKES_ROW, SELLS_ROW, TOTAL, PIECES_ROW, SELLING_ROW].some((re) => re.test(side)) || isTimeRow(side, [], []);
  // Money in most cells means the grid holds costs. Each becomes one piece at that price, and one name when every product has the same.
  const inner = cells.slice(s.start, s.end).flatMap((c, i) => (s.start + i === s.header || (across && isFact(grid[s.start + i]![sideCol] ?? '')) ? [] : cols.map((col) => c[col]!.kind)));
  const costs = cols.every((c) => costAt(c) < 0) && inner.filter((k) => k === 'money').length * 2 > inner.filter((k) => k !== 'empty').length;
  if (costs) out.notices.push(`${across ? `Rows ${s.start + 1} to ${s.end}` : 'These rows'} hold what each material costs in each product, not how much is used. The costs are right, and each counts as one piece. Put real amounts in the recipes if you want stock to come off by itself.`);
  /** One cell of the grid. `own` is a unit the material has on its row, and `usual` the one its price is in. */
  const take = (recipe: RawRecipe, name: string, r: number, col: number, ids: string[], own: string | null = null, usual: string | null = null) => {
    const x = cells[r]![col]!; const line = { recipe: recipe.key, name, row: r, section: index }; if (x.kind === 'empty') return;
    if (costs && x.kind !== 'amount' && figure(x) && !(x.kind === 'number' && heads.get(col)!.unit)) {
      out.prices.push({ name, cost: figure(x)!, size: M, unit: 'each', rounded: false, row: r, own: recipe.key }); mark(r, col, 'lineCost');
      out.lines.push({ ...line, amount: M, unit: 'each', cells: [...ids, cellId(r, col)], bare: true, plain: across && x.kind === 'number' && !/[.,]\d\d$/.test(grid[r]![col]!) }); return;
    }
    if ((x.kind !== 'amount' && x.kind !== 'number') || x.n <= 0) { if (!('n' in x) || x.n > 0) out.notices.push(`Row ${r + 1}: could not read "${grid[r]![col]}" as an amount of ${name}.`); mark(r, col, 'ignore'); return; }
    const head = heads.get(col)!.unit ?? sideUnit; const at = costAt(col); const cost = at < 0 ? null : figure(cells[r]![at]); mark(r, col, 'amount');
    const u = x.kind === 'amount' ? x.unit : !own && head !== null && x.n % M === 0 && BY_PIECE.test(name) ? 'each' : own ?? head ?? usual;
    if (cost !== null) { out.prices.push({ name, cost, size: x.n, unit: u ?? 'each', rounded: true, row: r, ...(across ? { from: recipe.key } : { own: recipe.key }) }); mark(r, at, 'lineCost'); }
    out.lines.push({ ...line, amount: x.n, unit: u, headed: x.kind === 'number' && !own, cells: [...ids, cellId(r, col), ...(cost === null ? [] : [cellId(r, at)])] });
  };
  for (let r = s.start; r < s.end; r++) {
    const row = grid[r]!; const c = cells[r]!;
    if (r === s.header || !row.some(Boolean)) continue;
    const { name: side, unit: written } = nameAndUnit(sideCol >= 0 ? cleanName(row[sideCol]!) : '');
    if (!side) { drop(out, grid, r, across ? 'No material name on this row' : 'No product name on this row'); continue; }
    if (isNameRow(c)) { drop(out, grid, r, 'Title or note'); continue; }
    if (across) {
      if (MADE.test(side) && (costs || !MAKES_ROW.test(side)) && cols.every((col) => ['number', 'empty'].includes(c[col]!.kind))) {
        for (const col of cols) { const recipe = recipeAt(col); const n = piecesIn(row[col]!, c[col]!, row[sideCol]!); if (n && !recipe.makes) recipe.hint ??= { n, name: recipe.name, at: { section: index, col: -1, heading: side } }; }
        drop(out, grid, r, 'How many were made. It is offered as the batch size'); continue;
      }
      const pieces = PIECES_ROW.test(side) && !s.roles.some((role, i) => ['packPrice', 'unitPrice'].includes(role) && row[i]) && cols.every((col) => c[col]!.kind === 'empty' || (bare(c[col]) ?? 1) % M === 0);
      const label = row[sideCol]!; const special = MAKES_ROW.test(side) && batchKind(label).kind === 'time' ? 'minutes' : MAKES_ROW.test(side) || pieces ? 'makes' : SELLS_ROW.test(side) ? 'salePrice' : isTimeRow(side, row, c) || (cols.some((col) => isSpan(row[col])) && cols.every((col) => !row[col] || isSpan(row[col]))) ? 'minutes' : TOTAL.test(side) ? 'total' : null;
      if (special) {
        for (const col of cols) {
          const recipe = recipeAt(col); const x = figure(c[col]) === null ? c[costAt(col)] ?? c[col] : c[col]; const n = figure(x);
          if (special !== 'total') { if (tell(recipe, special, x, row[col]!, MAKES_ROW.test(side) ? label : side, true)) mark(r, col, special); }
          else if (n !== null) { if (/\b(per|each)\b/i.test(side)) recipe.each = n; else recipe.totals.push(n); }
        }
        if (special === 'total') drop(out, grid, r, 'A total. Used to check the reading');
        continue;
      }
      if (SELLING_ROW.test(side)) {
        for (const col of cols) { const n = figure(c[col]); if (n && c[col]!.kind === 'money') recipeAt(col).extra.push(n); }
        drop(out, grid, r, 'Not a material. Fees, postage and profit are worked out on the recipe'); continue;
      }
      const per = c[perCol]; const u = c[uCol]; const own = u?.kind === 'unit' ? u.unit : written;
      const usual = own ?? (per?.kind === 'unit' && !BIG.has(per.unit) ? per.unit : null);
      const price = priceFrom(s, row, c, side, r, { n: M, unit: usual }, false, written);
      if (price && roleCol(s, 'lineCost') < 0) out.prices.push(price);
      s.roles.forEach((role, col) => { if (role !== 'grid') mark(r, col, role); });
      const ids = [cellId(r, sideCol), ...s.roles.flatMap((role, i) => (['packPrice', 'perUnit', 'packSize', 'packUnit', 'unitPrice', 'unit'].includes(role) && row[i] ? [cellId(r, i)] : []))];
      for (const col of cols) {
        const x = c[col]!;
        if (!costs && x.kind === 'rate' && row.filter(Boolean).length === 2) { out.prices.push({ name: side, cost: x.n, size: x.per, unit: x.unit ?? 'each', rounded: false, row: r }); mark(r, col, 'unitPrice'); } else take(recipeAt(col), side, r, col, ids, own, usual);
      }
      continue;
    }
    if (/^(cost|price|preis|unit (cost|price))/i.test(side)) {
      const label = row[sideCol]!; const b = priceFor(label); const said = b?.kind === 'unread' ? answers[label] : undefined;
      // "Price each" leaves the unit to each column.
      const by = said?.unit ?? (b?.kind === 'some' && b.unit && (b.lot || unit(b.unit).dim !== 'count') ? b.unit : null);
      for (const col of cols) {
        const x = c[col]!; const { name, unit: u } = heads.get(col)!; if (x.kind !== 'rate' && x.kind !== 'money' && x.kind !== 'number') continue;
        const basis = x.kind === 'rate' ? { size: x.per, unit: x.unit ?? u ?? 'each' } : b?.kind === 'unread' && !said ? { size: 0, unit: u, waits: label } : { size: said?.n ?? (b?.kind === 'some' ? b.lot : null) ?? M, unit: by ?? u ?? 'each' };
        out.prices.push({ name, cost: x.n, ...basis, rounded: false, row: r }); mark(r, col, 'unitPrice');
      }
      continue;
    }
    if (TOTAL.test(side)) { drop(out, grid, r, 'A total'); continue; }
    const vCol = roleCol(s, 'variant'); const recipe = recipeFor(out, vCol >= 0 && row[vCol] ? `${side} ${row[vCol]}` : side);
    recipe.cells.push(cellId(r, sideCol));
    s.roles.forEach((role, col) => {
      if (role === 'grid') return;
      mark(r, col, role);
      const n = figure(c[col]);
      // What the sheet says each product costs. Not ours to use, but it has to agree.
      if (role !== 'lineCost' && role !== 'oneCost') tell(recipe, role, c[col], row[col]!, head(col)); else if (n !== null) { if (role === 'oneCost' || isPerOne(head(col))) recipe.each = n; else recipe.totals.push(n); }
    });
    // "Bars, 24" where $24.00 for the batch is $1.00 for one says how many a batch makes, whatever the heading is.
    const whole = recipe.totals.at(-1) ?? cols.reduce((a, col) => a + (figure(c[col]) ?? 0), 0);
    offer(recipe, s, index, row, c, (x, col) => PIECES_ROW.test(head(col)) || (!!recipe.each && x.n > M && Math.abs(mulDiv(recipe.each, x.n, M) - whole) <= mulDiv(5_100, x.n, M)), head);
    for (const col of cols) take(recipe, heads.get(col)!.name, r, col, [cellId(s.header, col)]);
  }
}

const closeEnough = (a: Priced, b: Priced, slack: number): boolean => { const [x, y] = [a, b].map((p) => p.rate.cost / p.rate.qty) as [number, number]; return a.dim === b.dim && Math.abs(x - y) <= Math.max(x, y) * slack; };

/**
 * Costs taken from the lines of recipes can differ from one recipe to the next, as when each soap has its own scent.
 * Those are kept as materials of their own, so every recipe costs what the sheet says.
 */
function keepApart(raw: Collected, asked: string[]) {
  const byName = Map.groupBy(raw.prices, (p) => nameKey(p.name));
  // Each cost was rounded to a cent, so two that differ by less can be the same price.
  const same = (a: RawPrice, b: RawPrice) => a.unit === b.unit && Math.abs(a.cost * b.size - b.cost * a.size) < 4990 * (a.size + b.size);
  const apart = [...byName].filter(([key, list]) => (asked.includes(key) ? list.every((p) => p.own ?? p.from) : list.every((p) => p.own) && list.some((p) => !same(p, list[0]!)))).map(([, list]) => list);
  if (!apart.length) return;
  const keys = new Set(apart.map((list) => nameKey(list[0]!.name))); const names = apart.map((list) => list[0]!.name);
  const called = (name: string, recipe: string) => (keys.has(nameKey(name)) ? `${name} for ${raw.recipes.get(recipe)!.name}` : name);
  const example = called(names[0]!, (apart[0]![0]!.own ?? apart[0]![0]!.from)!);
  for (const l of raw.lines) l.name = called(l.name, l.recipe);
  for (const p of raw.prices) { const of = p.own ?? p.from; if (of) p.name = called(p.name, of); }
  if (apart.flat().some((p) => p.rounded)) raw.notices.push(`${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''} ${names.length > 1 ? 'do' : 'does'} not cost the same in every recipe, so each recipe has its own, such as "${example}".`);
}

/** Lines that say what they cost and not how much is used can be fees, postage or ads as well as materials. */
function sellingLines(raw: Collected, fixes: Fixes, sections: Section[], questions: Question[]): { /** With their cost. */ sold: Map<RawLine, number>; ask: Question | null } {
  const totals = new Set(questions.flatMap((q) => (q.kind === 'sum' ? q.lines : []))); const amounts = new Set(raw.lines.flatMap((l) => (l.bare ? [] : [l.recipe])));
  const priceAt = Map.groupBy(raw.prices, (p) => p.row); const sold = new Map<RawLine, number>(); const list = new Map<string, Extract<Question, { kind: 'selling' }>['lines'][number]>(); let unsure = false;
  // Where both ways round are possible and no name is known, the maker says which are the products, and the rest is what goes into them.
  const named = new Set(raw.lines.filter((l) => soundsBought(l.name) || soundsSold(l.name)).map((l) => l.section));
  for (const l of raw.lines) {
    const id = lineId(l); const key = nameKey(l.name); const price = priceAt.get(l.row)?.find((p) => nameKey(p.name) === key); const one = l.bare || (l.amount === M && (l.unit ?? 'each') === 'each' && price?.size === M);
    if (totals.has(id) || fixes.out.includes(id) || l.cells.some((c) => fixes.sums[c] === false) || (!one && soundsBought(l.name))) continue;
    const guess = soundsSold(l.name) || (!!l.plain && !soundsBought(l.name)); const said = fixes.sold[key]; const cost = price ? (l.of === 'percent' || !price.size ? price.cost : Math.round(price.cost * (shareOf(l, price) ?? 1))) : 0;
    // Beside lines with amounts, every line without one is worth a look. In a list of plain costs only those that are no known material are, and any number that may be an amount.
    if (!guess && !l.plain && (!one || !cost || soundsBought(l.name) || (!l.bare && POWER.test(l.name)) || (sections[l.section]!.either !== undefined && !named.has(l.section))) && !(l.bare && amounts.has(l.recipe))) continue;
    if (said ?? guess) sold.set(l, cost);
    if (said !== undefined || fixes.skip.includes(l.recipe)) continue;
    unsure ||= guess || !!l.plain || !soundsBought(l.name);
    const seen = list.get(key); const recipe = raw.recipes.get(l.recipe)!.name; if (seen) { if (!seen.recipes.includes(recipe)) seen.recipes.push(recipe); } else list.set(key, { key, name: l.name, cost, recipes: [recipe], sold: guess });
  }
  const lines = [...list.values()];
  return { sold, ask: unsure ? { id: 'selling', kind: 'selling', text: 'Material or cost of selling?', lines } : null };
}

function finish(raw: Collected, fixes: Fixes, sections: Section[], questions: Question[], mark: DecimalMark): Omit<Draft, 'unread' | 'why' | 'grid'> {
  const { sold, ask: selling } = sellingLines(raw, fixes, sections, questions); if (selling) questions.push(selling);
  const outs = raw.lines.filter((l) => fixes.out.includes(lineId(l)) || sold.has(l));
  if (outs.length) {
    raw.lines = raw.lines.filter((l) => !outs.includes(l));
    for (const [l, cost] of sold) { raw.recipes.get(l.recipe)!.extra.push(cost); raw.ignored.push({ row: l.row, text: `${l.name}, ${say(cost)}`, reason: 'A cost of selling, not a material. Fees and postage are worked out on the recipe' }); }
    // Its price goes too, unless another recipe on that row still needs it.
    raw.prices = raw.prices.filter((p) => !outs.some((l) => l.row === p.row && nameKey(l.name) === nameKey(p.name)) || raw.lines.some((l) => l.row === p.row && nameKey(l.name) === nameKey(p.name)));
    for (const l of outs) for (const id of l.cells) if (!raw.lines.some((x) => x.cells.includes(id))) raw.marks[id] = 'ignore';
  }
  const ids = new Map(raw.lines.map((l) => [l, lineId(l)]));
  // Nobody has to be asked what a jar is counted in.
  for (const [x, n] of [...raw.lines.map((l) => [l, l.of === 'percent' ? 1 : l.amount] as const), ...raw.prices.map((p) => [p, p.size] as const)]) if (!x.unit && n > 0 && n % M === 0 && BY_PIECE.test(x.name)) x.unit = 'each';
  const nameless = new Set([...raw.recipes.values()].filter((r) => /^My product( \d+)?$/.test(r.name)).map((r) => r.key));
  const makesOf = (r: RawRecipe) => fixes.makes[r.key] ?? r.makes ?? (r.perPiece && !r.hint ? 1 : 0);
  for (const p of raw.prices) if (p.each) p.cost *= Math.max(1, makesOf(raw.recipes.get(p.each)!));
  keepApart(raw, fixes.apart);
  for (const r of raw.recipes.values()) if (fixes.names[r.key]) { r.name = fixes.names[r.key]!; if (r.hint) r.hint = { ...r.hint, name: r.name }; }
  // The first spelling wins, and one from a price list before one from a recipe.
  const names = new Map([...raw.prices, ...raw.lines].reverse().map((x) => [nameKey(x.name), x.name]));
  const order = [...new Set([...raw.lines, ...raw.prices].map((x) => nameKey(x.name)))];
  /** The spelling this one was joined to, also when that one was joined to another. */
  const rootOf = (key: string, seen: string[] = []): string => { const to = fixes.same[key]; return typeof to === 'string' && !seen.includes(key) ? rootOf(to, [...seen, key]) : key; };

  // Units bought in, gathered per material after joining spellings.
  const groups = new Map<string, { price: Priced; rounded: boolean; rows: number[]; size: number; from: string | null }[]>();
  const unitless = new Set<string>();
  /** Pack prices whose size the sheet does not give. */
  const packs = new Map<string, number>(); const waiting = new Set<string>(); const guessed = new Set<string>();
  for (const p of raw.prices) {
    const key = rootOf(nameKey(p.name));
    if (p.waits !== undefined) { waiting.add(key); continue; }
    if (p.size === 0 && p.cost > 0) packs.set(key, p.cost);
    if (p.size <= 0 || p.cost < 0) continue;
    if (p.guessed) guessed.add(key);
    const u = p.unit ?? fixes.unit[key] ?? null;
    if (!u) { unitless.add(key); continue; }
    const price: Priced = { rate: { cost: p.cost, qty: toBase(p.size, u) }, dim: unit(u).dim, unit: u };
    if (price.rate.qty <= 0) continue;
    const list = groups.get(key) ?? [];
    const found = list.find((g) => closeEnough(g.price, price, p.rounded || g.rounded ? 0.03 + 6000 / Math.max(1, Math.min(p.cost, g.price.rate.cost)) : 0.005));
    if (found) {
      found.rows.push(p.row);
      // The larger rounded cost carries less rounding error, and a real price beats both.
      if (found.rounded && (!p.rounded || p.cost > found.price.rate.cost)) { found.price = price; found.rounded = p.rounded; }
    } else list.push({ price, rounded: p.rounded, rows: [p.row], size: p.size, from: p.from ?? null });
    groups.set(key, list);
  }

  const materials = new Map<string, DraftMaterial>();
  const blocked = new Set<string>();
  const roots = [...new Set(order.map((k) => rootOf(k)))];
  const linesOf = (key: string) => raw.lines.filter((l) => rootOf(nameKey(l.name)) === key);

  for (const key of roots) {
    const name = names.get(key) ?? key;
    const lines = linesOf(key);
    const options = groups.get(key) ?? [];
    const answer = fixes.price[key]; const said = answer && answer !== 'skip' ? answer : null; const real = options.filter((o) => !o.rounded);
    let from = said ? undefined : options.length < 2 ? options[0] : options[fixes.conflict[key] ?? -1] ?? (real.length === 1 ? real[0] : undefined);
    if (!said && !from && options.length) {
      questions.push({ id: `conflict:${key}`, kind: 'conflict', key, text: `${name} has different prices in your sheet. Which one do you pay now?`, apart: options.every((o) => o.from) && new Set(options.map((o) => o.from)).size === options.length, options: options.map((o) => ({ price: o.price, rows: o.rows })) });
      from = options.at(-1); blocked.add(key);
    }
    const priced = said ?? from?.price ?? null;
    const lineUnit = lines.find((l) => l.unit)?.unit ?? null;
    const u = priced?.unit ?? lineUnit ?? fixes.unit[key] ?? 'each';
    materials.set(key, {
      key, name, dim: unit(u).dim, unit: u, price: priced?.rate ?? null, density: fixes.weigh[key] ?? order.filter((k) => rootOf(k) === key).map((k) => raw.density.get(k)).find(Boolean) ?? null, used: lines.length > 0, row: from?.rows[0] ?? null, fromLine: from?.rounded ?? false,
      joined: order.filter((k) => k !== key && rootOf(k) === key).map((k) => ({ key: k, name: names.get(k) ?? k })),
    });
  }

  for (const m of materials.values()) {
    if (m.price || !m.used || fixes.price[m.key]) continue;
    blocked.add(m.key);
    if (waiting.has(m.key)) continue;
    if (unitless.has(m.key)) {
      questions.push({ id: `unit:${m.key}`, kind: 'unit', key: m.key, text: `What unit is ${m.name} sold in?`, suggest: linesOf(m.key).find((l) => l.unit)?.unit ?? null });
      continue;
    }
    const pack = packs.get(m.key);
    const near = !pack && fixes.same[m.key] === undefined ? [...materials.values()].find((o) => o.key !== m.key && o.price && closeness(m.name, o.name) !== null) : undefined;
    questions.push(near ? { id: `same:${m.key}`, kind: 'same', key: m.key, other: near.key, name: m.name, otherName: near.name, text: `Is "${m.name}" the same as "${near.name}"?` }
      : { id: `price:${m.key}`, kind: 'price', key: m.key, unit: m.unit, ...(pack ? { cost: pack } : {}), text: pack ? `How much ${m.name} is in the pack?` : `What do you pay for ${m.name}?` });
  }
  questions.push(...raw.meaning);

  const asked = new Set<string>(questions.map((q) => q.id));
  const ask = (q: Question) => { if (!asked.has(q.id)) { asked.add(q.id); questions.push(q); } };
  const recipes: DraftRecipe[] = [];
  const plainAmounts = new Map<number, { unit: string; names: Set<string> }>();
  for (const r of raw.recipes.values()) {
    const lines = raw.lines.filter((l) => l.recipe === r.key);
    if (!lines.length) {
      for (const id of r.cells) { raw.marks[id] = 'ignore'; raw.ignored.push({ row: Number(id.split(',')[0]), text: r.name, reason: 'A name with no materials under it' }); }
      continue;
    }
    let makes = makesOf(r);
    const skipped = fixes.skip.includes(r.key);
    if (!makes) {
      // Until it is known which way round a grid is, its products may be materials.
      if (!skipped && !(!fixes.sections && lines.some((l) => sections[l.section]!.either))) ask({ id: `makes:${r.key}`, kind: 'makes', key: r.key, suggest: r.hint?.n ?? null, ...(r.hint?.at ? { at: r.hint.at } : {}), text: `How many does one batch of ${r.name} make?` });
      makes = 1;
    }
    let complete = true;
    const weight = fixes.weight[r.key] ?? r.weight;
    if (!weight && !skipped && lines.some((l) => l.of === 'percent')) ask({ id: `weight:${r.key}`, kind: 'weight', key: r.key, text: `${r.name} is written in percent. What does one whole batch weigh?` });
    const done = lines.map((l): DraftLine => {
      const key = rootOf(nameKey(l.name));
      const m = materials.get(key)!;
      const line: DraftLine = { id: ids.get(l)!, material: key, amount: l.of === 'one' ? l.amount * makes : l.amount, unit: l.unit ?? '', qty: 0, cost: 0, ok: false, cells: l.cells, row: l.row, section: l.section, says: (l.of === 'one' ? null : l.says) ?? (l.one ? l.one * makes : null), ...(l.of === 'one' ? { of: 'one' as const } : l.waste ? { of: 'waste' as const } : {}) };
      const fail = () => { complete = false; return line; };
      if (l.of === 'percent') {
        if (!weight) return fail();
        line.amount = mulDiv(weight.n, l.amount, 100 * M); line.unit = weight.unit;
      }
      // "Amount (g)" over a row of jars: the heading is about the ingredients. A count that was only guessed never outweighs it.
      if (l.headed && line.unit && m.dim === 'count' && m.price && l.amount % M === 0 && (!guessed.has(key) || fixes.price[key])) line.unit = 'each';
      if (!line.unit) {
        const perOne = m.price && raw.prices.some((p) => rootOf(nameKey(p.name)) === key && p.size === M && p.unit === m.unit);
        if (m.dim === 'count' && m.price) line.unit = m.unit === 'pair' || m.unit === 'dozen' ? 'each' : m.unit;
        else if (fixes.unit[key]) line.unit = fixes.unit[key]!;
        else {
          line.unit = m.unit;
          if (!perOne || BIG.has(m.unit)) {
            if (perOne && !skipped) { const g = plainAmounts.get(l.section) ?? { unit: m.unit, names: new Set<string>() }; g.names.add(m.name); plainAmounts.set(l.section, g); }
            else if (!skipped && !asked.has(`price:${key}`) && !asked.has(`same:${key}`)) ask({ id: `unit:${key}`, kind: 'unit', key, suggest: m.price ? m.unit : null, text: `${r.name} uses ${l.amount / M} of ${m.name}. What unit is that?` });
            return fail();
          }
        }
      }
      let dim = unit(line.unit).dim;
      if (line.unit === 'oz' && m.dim === 'volume' && m.price) {
        const answer = fixes.oz[key];
        if (!answer) {
          if (!skipped) ask({ id: `oz:${key}`, kind: 'oz', key, text: `You buy ${m.name} by volume. Does "oz" in your recipe mean fluid ounces or weight?` });
          return fail();
        }
        if (answer === 'fluid') { line.unit = 'floz'; dim = 'volume'; }
      }
      const qty = convertDim(toBase(line.amount, line.unit), dim, m.dim, m.density);
      if (qty === null) {
        if (skipped) return fail();
        const pair = [dim, m.dim].sort().join();
        if (pair === 'volume,weight') ask({ id: `weigh:${key}`, kind: 'weigh', key, unit: dim === 'volume' ? line.unit : 'tbsp', text: `How much does 1 ${unitName(dim === 'volume' ? line.unit : 'tbsp', M)} of ${m.name} weigh?` });
        else ask({ id: `price:${key}`, kind: 'price', key, unit: line.unit, text: `You buy ${m.name} by ${m.dim} but use it by ${dim}. What do you pay for it by ${dim}?` });
        return fail();
      }
      line.qty = qty;
      if (!m.price) return fail();
      line.cost = atRate(qty, m.price);
      line.ok = !blocked.has(key);
      if (!line.ok) complete = false;
      return line;
    });
    const batch = done.reduce((a, l) => a + l.cost, 0); const each = mulDiv(batch, 1, makes);
    if (!skipped && !fixes.agreed.includes(r.key) && !lines.some((l) => sections[l.section]!.doubt)) {
      // Once the maker has corrected an amount or a price, the sheet's own cost is the old one.
      const edited = (l: RawLine, what: boolean) => l.cells.some((id) => id in fixes.edits && ['lineCost', 'oneCost'].includes(raw.marks[id]!) === what);
      const off = differing(lines, done, makes, materials).filter((x) => !fixes.price[x.material] && fixes.conflict[x.material] === undefined && (!edited(x.line, false) || edited(x.line, true)));
      if (off.length) ask({ id: `differs:${r.key}`, kind: 'differs', key: r.key, section: off[0]!.line.section, lines: off.map(({ line: _, ...x }) => x), text: differsText(r.name, off) });
      // While a line may still turn out to be a total, comparing with the sheet's total says nothing.
      else if (complete && !questions.some((q) => q.kind === 'sum' && lines.some((l) => l.cells.includes(q.cell)))) {
        const { notice, asks } = checkAgainstSheet(r, { batch, each, sized: makesOf(r) > 0, before: recipes.reduce((a, x) => a + x.batch, 0) });
        // A figure the maker has put right here is not held against the old total. One that was missing, or taken from the sheet, is.
        const mine = outs.some((l) => l.recipe === r.key) || lines.some((l, i) => { const d = done[i]!; return edited(l, false) || fixes.conflict[d.material] !== undefined || (fixes.price[d.material] && groups.has(d.material) && !(l.says && !far(d.cost, l.says, 20))); });
        if (notice && asks && !mine) ask({ id: `total:${r.key}`, kind: 'total', key: r.key, section: lines[0]!.section, says: asks.says, ours: asks.ours, text: `${notice} Which is right?`, lines: done.map((d) => ({ id: d.id, name: materials.get(d.material)!.name, amount: d.amount, unit: d.unit, cost: d.cost })) });
        else if (notice) raw.notices.push(notice);
      }
    }
    recipes.push({ key: r.key, name: r.hint && r.hint.n === makes ? r.hint.name : r.name, unnamed: nameless.has(r.key) && !fixes.names[r.key], makes, minutes: r.minutes, price: r.price, lines: done, batch, each, complete, skipped, cells: r.cells, nameRows: r.nameRows, out: outs.flatMap((l) => (l.recipe === r.key ? [{ id: lineId(l), name: l.name, ...(sold.has(l) ? { sold: nameKey(l.name) } : {}) }] : [])) });
  }
  const ones = recipes.filter((r) => { const x = raw.recipes.get(r.key)!; return !r.skipped && !x.makes && !x.hint && fixes.makes[r.key] === undefined && raw.lines.some((l) => l.recipe === r.key && sections[l.section]!.kind === 'grid') && !raw.prices.some((p) => p.own === r.key); }).map((r) => r.name);
  if (ones.length) raw.notices.push(`${ones.slice(0, 3).join(', ')}${ones.length > 3 ? ` and ${ones.length - 3} more` : ''}: your sheet doesn't say how many a batch makes, so each was read as making one. If the amounts are for more, open the recipe below and change it.`);
  for (const [section, { unit: per, names: used }] of plainAmounts) {
    const list = [...used];
    questions.push({ id: `amountUnit:${section}`, kind: 'amountUnit', section, unit: per, text: `The amounts of ${list.slice(0, 3).join(', ')}${list.length > 3 ? ` and ${list.length - 3} more` : ''} have no unit, and the price is per ${unitName(per, M)}. What are the amounts in?` });
  }
  const live = new Set(recipes.filter((r) => !r.skipped).flatMap((r) => r.lines.map((l) => l.material)));
  const open = questions.filter((q) => !('key' in q) || ABOUT_RECIPE.has(q.kind) || live.has(q.key));
  return {
    recipes, materials: [...materials.values()], questions: open, notices: [...new Set(raw.notices)], stock: stockOf(raw, materials, rootOf),
    ignored: raw.ignored.sort((a, b) => a.row - b.row), marks: raw.marks, sections, mark,
  };
}

/** Stock in a unit the material can use. A bare number is taken as pieces only for things counted in pieces. */
function stockOf(raw: Collected, materials: Map<string, DraftMaterial>, rootOf: (key: string) => string): DraftStock[] {
  const out = new Map<string, DraftStock>();
  for (const x of raw.stock) {
    const key = rootOf(nameKey(x.name)); const m = materials.get(key);
    const u = x.unit ?? (m?.dim === 'count' ? 'each' : null);
    if (m && u && unit(u).dim === m.dim && !out.has(key)) out.set(key, { key, amount: x.amount, unit: u });
  }
  return [...out.values()];
}

/** Questions whose `key` is a recipe. The others are about a material. */
export const ABOUT_RECIPE = new Set<Question['kind']>(['makes', 'weight', 'differs', 'total']);

const say = (n: number) => (n / M).toFixed(2);
const far = (a: number, b: number, share = 100) => Math.abs(a - b) > Math.max(b / share, 10_000);
type Differing = Extract<Question, { kind: 'differs' }>['lines'];

/** Lines whose own cost in the sheet is not what their amount and price come to. A wrong unit, price or batch size shows up here. */
function differing(lines: RawLine[], done: DraftLine[], makes: number, materials: Map<string, DraftMaterial>): (Differing[number] & { line: RawLine })[] {
  return lines.flatMap((l, i) => {
    const d = done[i]!; const m = materials.get(d.material)!;
    const own = l.of === 'one' ? null : l.says; const says = own ?? (l.one ? l.one * makes : null);
    // A cost for one is rounded to a cent, and a batch has as many of those as it makes.
    if (!d.ok || !says || !d.qty || !far(d.cost, says, 20) || (!own && Math.abs(d.cost - says) <= 5000 * makes)) return [];
    return [{ line: l, material: d.material, name: m.name, amount: d.amount, unit: d.unit, says, ours: d.cost, price: { rate: { cost: says, qty: d.qty }, dim: m.dim, unit: m.unit } }];
  });
}
const differsText = (recipe: string, off: Differing): string =>
  `${recipe}: ${off.slice(0, 3).map((x) => `${x.name} is ${say(x.says)} in your sheet and ${say(x.ours)} here`).join(', ')}${off.length > 3 ? `, and ${off.length - 3} more differ` : ''}. Which is right?`;

/** Every way to add up some of these, none and all of them included. */
const sums = (list: number[]): number[] => list.slice(0, 6).reduce((all, n) => [...all, ...all.map((x) => x + n)], [0]);

/** The sheet often holds its own totals. Where they differ from ours the maker hears about it, and is asked when it is by more than 5%. */
function checkAgainstSheet(r: RawRecipe, ours: { batch: number; each: number; sized: boolean; /** What the recipes above it come to. */ before: number }): { notice?: string; asks?: { says: number; ours: number } } {
  const total = r.totals.at(-1); const aside = sums(r.extra); const labor = r.labor || mulDiv(r.hourly ?? 0, r.minutes ?? 0, 60 * M);
  // Time, overhead and fees may be in the sheet's total. They are never in ours.
  const meets = (says: number, labor: number) => aside.some((x) => says - labor - x > 0 && !far(ours.batch, says - labor - x));
  if (total && far(ours.batch, total)) {
    if (labor && meets(total, labor)) return { notice: `${r.name}: your sheet's total of ${say(total)} counts ${say(labor)} for your time. Benchtally keeps time apart from materials, so a batch shows ${say(ours.batch)}.` };
    // A grand total under the last recipe is for all of them.
    if (ours.before && !far(ours.before + ours.batch, total) && (r.totals.length === 1 || r.totals.some((t) => !far(ours.batch, t)))) return {};
    // Totals for each group of materials add up to the whole.
    if (meets(total, 0) || !far(ours.batch, r.totals.reduce((a, b) => a + b, 0))) return {};
    return { notice: `${r.name}: your sheet's total is ${say(total)} and the lines here add up to ${say(ours.batch)}.`, ...(far(ours.batch, total, 20) ? { asks: { says: total, ours: ours.batch } } : {}) };
  }
  if (!total && r.each && ours.sized && far(ours.each, r.each, 20) && !meets(r.each * (ours.batch / Math.max(1, ours.each)), labor)) {
    return { notice: `${r.name}: your sheet says ${say(r.each)} for one and the materials here come to ${say(ours.each)}. A wrong amount, or how many it makes, could be why.`, asks: { says: r.each, ours: ours.each } };
  }
  return r.price && ours.sized && ours.each > r.price ? { notice: `${r.name} costs ${say(ours.each)} each in materials and sells for ${say(r.price)}. If that looks wrong, check the units and prices.` } : {};
}

// Answers that change how a part of the sheet is read

const change = (sections: Section[], index: number, how: (s: Section) => Section): Section[] => sections.map((s, i) => (i === index ? how(s) : s));

/** Sets the unit of every amount in a part that has none. */
export const setAmountUnit = (sections: Section[], index: number, unitId: string): Section[] =>
  change(sections, index, (s) => ({ ...s, units: s.roles.map((r, c) => (r === 'amount' || r === 'grid' ? s.units[c] ?? unitId : s.units[c] ?? null)) }));

/** Says what a column of amounts that was left over means. */
export const answerUnused = (grid: Grid, sections: Section[], index: number, col: number, role: 'amount' | 'packSize' | 'lineCost' | 'delivery' | 'waste' | 'grid'): Section[] =>
  change(sections, index, (s) => {
    if (role !== 'amount' && role !== 'packSize') return { ...s, roles: s.roles.map((r, c): Role => (c === col ? role : r === role && role !== 'delivery' && role !== 'grid' ? 'ignore' : r)) };
    // The column that had this meaning until now takes the other one, unless something else already has it.
    const other: Role = role === 'amount' && !s.roles.includes('packSize') ? 'packSize' : 'ignore';
    const paid = role === 'packSize' && !s.roles.includes('packPrice') ? s.roles.indexOf(s.roles.includes('unitPrice') ? 'unitPrice' : 'lineCost') : -1;
    const unitThere = s.header === null ? null : headAndUnit(grid[s.header]![col]!).unit;
    return { ...s, units: s.roles.map((_, c) => s.units[c] ?? (c === col ? unitThere : null)), roles: s.roles.map((r, c): Role => (c === col ? role : c === paid || (role === 'amount' && other === 'packSize' && r === 'unitPrice') ? 'packPrice' : r === role ? other : r)) };
  });

/** Takes one of the ways the columns could be read. */
export const answerReading = (sections: Section[], index: number, roles: Role[]): Section[] => change(sections, index, ({ doubt: _, ...s }) => ({ ...s, roles }));

/** Says what a lone cost column means. For pack prices, a column of figures nobody has read yet is taken as the pack size. */
export function answerCost(grid: Grid, sections: Section[], index: number, col: number, role: 'lineCost' | 'unitPrice' | 'packPrice', mark: DecimalMark): Section[] {
  return change(sections, index, ({ doubt: _, ...s }) => {
    const same = (c: number) => c === col || (!!s.sets && s.sets[c] !== null && s.roles[c] === s.roles[col]);
    const roles = s.roles.map((r, c): Role => (same(c) ? role : r === role ? 'ignore' : r));
    if (role !== 'packPrice') return { ...s, roles };
    const cells = cellsOf(grid.slice(s.start, s.end), mark, grid, s.start);
    const size = roles.findIndex((r, c) => (r === 'ignore' || r === 'note') && s.units[c] !== PERCENT && cells.filter((row) => isNumeric(row[c]!) && row[c]!.kind !== 'money').length > 1);
    if (size >= 0) roles[size] = 'packSize';
    return { ...s, roles, packs: true };
  });
}
