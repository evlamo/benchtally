import { M, mulDiv } from '../money.ts';
import { findUnit, toBase } from '../units.ts';
import { counted, type Cell, type Grid } from './grid.ts';
import { AMOUNT_WORD, BUY_WORD, CODE, COSTS, headingRole, isPerOne, isUnusedOnPurpose, MEASURE, OF_PRODUCT, MONEY_WORD, PER_BATCH, PERCENT, PERCENT_HEADING, tidy, USED_WORD, type Role } from './headings.ts';
import { batchIn, withWaste, type Shape } from './layout.ts';

// A recipe table says what was paid, what that bought, how much went in and perhaps what that came to. Headings only hint at which
// column is which. So every way to read the figures is tried as a whole, and given points for its headings, its order and the sheet's own sums.
// Two ways that come close and cost something else are a question for the maker, never a guess.

/** One way to read the figures of a table. Every field is a column. */
export interface Way {
  use: number;
  /** What the price buys. Null when the price is for one unit. */
  size: number | null;
  /** Null when the sheet only says what each line came to. */
  paid: number | null;
  line: number | null;
  /** Delivery paid on top of the price. */
  extra: number[];
}
interface Figure { n: number; unit: string | null }

export interface Table {
  grid: Grid; cells: Cell[][];
  /** Rows that list a material. */
  rows: number[];
  roles: Role[]; units: (string | null)[]; lots: Record<number, number>; shapes: Shape[]; heading: (c: number) => string;
}

/** Columns with a meaning of their own, which can't be a price, a cost or an amount as well. */
const APART: Role[] = ['product', 'variant', 'material', 'makes', 'salePrice', 'minutes', 'stock', 'oneCost', 'yield', 'more', 'waste', 'packs', 'delivery', 'packUnit', 'perUnit', 'unit'];
/** Points between two readings that are close enough to ask about. */
const CLOSE = 2.5;
const SUMS_FIT = 14;
/** Enough rows to tell, however long the sheet is. */
const LOOK_AT = 60;

const PAID_WORD = /\b(pack|package|pkg|purchased?|bought|buy|bulk|order|invoice|store|paid|pay|spent|full)\b/i;
const LINE_WORD = /\b(batch|recipe|used?|line|ext|extended|sub ?total|my costs?|comes to|costs me|materials?|ingredients?)\b/i;

const LISTED = /^(list|retail|wholesale) (price|cost)$/;
const TAX = /^(sales )?(tax|vat|gst|hst)( paid)?$/i;
/** What a table's own headings say its columns are for: points for each part a column could play. */
function points(t: Table, c: number) {
  const h = tidy(t.heading(c)); const role = headingRole(t.heading(c))?.role ?? null; const was = t.roles[c]!;
  const p = { use: 0, size: 0, paid: 0, each: 0, line: 0 };
  if (TAX.test(h) || CODE.test(t.heading(c))) return { use: -7, size: -7, paid: -7, each: -7, line: -7 };
  const used = USED_WORD.test(h) || PER_BATCH.test(h) || /^batch (qty|quantity|amount|amt)$/.test(h);
  // A price to sell at that changes from one material to the next is what the material costs, if no better price is there.
  if (LISTED.test(h)) p.paid -= 1;
  else if (!used && isUnusedOnPurpose(t.heading(c)) && role !== 'lineCost' && !BUY_WORD.test(h) && !holds(t, c)) return { use: -7, size: -7, paid: -7, each: -7, line: -7 };
  if (used) { p.use += 4; p.size -= 4; }
  else if (holds(t, c) || BUY_WORD.test(h) || role === 'packSize') { p.size += 4; p.use -= 4; }
  else if (/^total\b/.test(h)) { p.size += 1; p.use -= 1; }
  else if (/^(qty|quantity|amounts?|amt|how (much|many))$/.test(h)) { p.use += 0.5; p.size += 0.5; }
  // "Weight" beside "Amount" is mostly about something else, unless the sums say it is what was bought.
  if (setAside(t, c)) p.size -= 4;
  if (role === 'unitPrice') { p.each += 4; p.paid -= 4; p.line -= 4; }
  else if (LINE_WORD.test(h) || /\bcosts? (in|of|for)\b/.test(h)) { if (!PAID_WORD.test(h)) { p.line += 4; p.paid -= 4; p.each -= 4; } else p.paid += 3; }
  else if (PAID_WORD.test(h)) { p.paid += 4; p.line -= 4; p.each -= 3; }
  else if (/price/.test(h)) { p.paid += 1.5; p.each += 1; p.line -= 3; }
  else if (/^total\b/.test(h)) { p.line += 1.5; p.paid += 0.5; }
  else if (/cost/.test(h)) { p.line += 1; p.paid += 0.5; }
  else if (h) p.line -= 4;
  if (/\b(incl?|including|with|plus) (vat|tax|gst|hst)\b/.test(h)) { p.paid -= 3; p.line -= 3; }
  if (batchIn(t.heading(c))) p.size -= 7;
  if (was === 'amount') p.use += 0.5; if (was === 'packSize') p.size += 0.5; if (was === 'packPrice') p.paid += 0.5; if (was === 'unitPrice') p.each += 0.5; if (was === 'lineCost') p.line += 0.5;
  return p;
}

/** "Uses per pack" or "Makes how many", over figures that change with the material: how much one bought thing gives. */
const holds = (t: Table, c: number): boolean => /\b(makes?|yields?)\b|\b(per|from|in|out of) (a |one |each )?(pack|package|pkg|sheet|roll|box|bag|bottle)\b/i.test(t.heading(c)) && !PER_BATCH.test(tidy(t.heading(c))) && !MONEY_WORD.test(t.heading(c));

const setAside = (t: Table, c: number): boolean => t.roles[c] === 'ignore' && /weight/i.test(t.heading(c)) && !t.shapes[c]!.amount && !(t.shapes[c + 1]?.unit);
/** Whether a column of figures could be an amount. A heading that means nothing to us is left for the maker to explain. */
const isAmount = (t: Table, c: number): boolean => { const raw = t.heading(c); const h = tidy(raw); return !h || t.shapes[c]!.amount > 0 || AMOUNT_WORD.test(h) || BUY_WORD.test(h) || USED_WORD.test(h) || ['amount', 'packSize'].includes(headingRole(raw)?.role ?? '') || ['amount', 'packSize'].includes(t.roles[c]!); };
const BUY_UNIT = /\b(pack|package|pkg|purchased?|bought|buy|bulk|order)\b/i;

/** Which column of units belongs to which column of figures. A unit stands beside its amount, whatever comes first in the sheet. */
function unitColumns(t: Table, amounts: number[], coins: number[]) {
  const all = t.roles.flatMap((r, c) => (['unit', 'packUnit', 'note', 'ignore', 'perUnit'].includes(r) && t.shapes[c]!.unit * 2 > t.shapes[c]!.used && !(r === 'perUnit' && !/unit|uom/i.test(t.heading(c)) && !amounts.includes(c - 1)) ? [c] : []));
  const beside = new Map<number, number>(); let buy: number | null = null; let used: number | null = null; const bare = (c: number) => amounts.includes(c) && !t.shapes[c]!.amount && !beside.has(c);
  // When every amount is followed by a unit of its own, where they stand says more than what they are called.
  const pairs = amounts.filter((c) => all.includes(c + 1) && bare(c));
  if (pairs.length > 1) for (const c of pairs) beside.set(c, c + 1);
  const later: number[] = [];
  for (const u of all) {
    if (pairs.length > 1 && pairs.includes(u - 1)) continue;
    const h = tidy(t.heading(u));
    if (USED_WORD.test(h) || /\bbatch\b/.test(h)) used = u;
    else if (BUY_UNIT.test(h)) buy = u;
    else if (bare(u - 1)) beside.set(u - 1, u);
    else later.push(u);
  }
  for (const u of later) {
    if (bare(u + 1) && !all.includes(u + 2)) beside.set(u + 1, u);
    else if (coins.includes(u - 1)) beside.set(u - 1, u);
    else { const near = amounts.filter((c) => c < u && bare(c)).at(-1); if (near !== undefined) beside.set(near, u); }
  }
  const only = all.length === 1 ? all[0]! : null;
  return {
    all, only,
    ofUse: (w: Way) => used ?? beside.get(w.use) ?? null,
    ofSize: (w: Way) => (w.size === null ? null : buy ?? beside.get(w.size) ?? (w.paid === null ? null : beside.get(w.paid) ?? null)),
    ofPaid: (w: Way) => (w.paid === null ? null : beside.get(w.paid) ?? null),
  };
}
type Units = ReturnType<typeof unitColumns>;

/** Every sensible way to read the figures, best first. */
export function readings(t: Table): { best: Way; rivals: Way[]; /** The sheet's own costs come out this way. */ proven: boolean; set: (w: Way) => Role[] } | null {
  const { grid, cells, shapes, units } = t; const rows = t.rows.slice(0, LOOK_AT); const figures = (c: number) => shapes[c]!.numeric * 2 > shapes[c]!.used;
  // A batch size or a selling price is the same all the way down a product. One that changes with the material is a figure like any other.
  const by = t.roles.indexOf('product'); let name = ''; const products = [...Map.groupBy(t.rows, (r) => (name = (by < 0 ? '' : grid[r]![by]) || name)).values()];
  const changes = (c: number) => products.some((list) => new Set(list.map((r) => grid[r]![c]).filter(Boolean)).size > 1);
  const open = t.roles.flatMap((r, c) => ((!APART.includes(r) || (OF_PRODUCT.includes(r) && changes(c))) && shapes[c]!.used && units[c] !== PERCENT && !PERCENT_HEADING.test(t.heading(c).trim()) && !isPerOne(t.heading(c)) ? [c] : []));
  /** Beside figures with a money sign, a plain number is no money unless its heading says so. */
  const signs = shapes.some((s) => (s.money + s.rate) * 2 > s.used && s.used > 0);
  const isCoin = (c: number) => { const s = shapes[c]!; return s.money + s.rate > 0 ? (s.money + s.rate) * 2 > s.used : (!signs || MONEY_WORD.test(t.heading(c))) && figures(c) && !s.amount && (MONEY_WORD.test(t.heading(c)) || !(AMOUNT_WORD.test(t.heading(c)) || ['amount', 'packSize'].includes(t.roles[c]!))) && (MONEY_WORD.test(t.heading(c)) || COSTS.includes(t.roles[c]!) || COSTS.includes(headingRole(t.heading(c))?.role as Role)); };
  // A second name further right, with an amount and a price of its own, is another material. Its figures are not about this one.
  const next = t.roles.findIndex((r, c) => (r === 'note' || r === 'ignore') && c > t.roles.indexOf('material') && t.heading(c) !== '' && headingRole(t.heading(c)) === null && shapes[c]!.text * 2 > shapes[c]!.used
    && [open.filter((x) => x < c), open.filter((x) => x > c)].every((side) => side.some(isCoin) && side.some((x) => !isCoin(x) && figures(x))));
  if (next >= 0) open.splice(0, open.length, ...open.filter((c) => c < next));
  const score = new Map(open.map((c) => [c, points(t, c)]));
  /** Words we don't know. The maker is asked about them, unless the sheet's own sums show what they are. */
  const strange = (c: number) => !!t.heading(c) && !isAmount(t, c) && !isCoin(c) && figures(c) && headingRole(t.heading(c)) === null;
  /** Figures that all end in cents, under a heading that doesn't speak of money. */
  const cents = (c: number) => !isCoin(c) && figures(c) && !shapes[c]!.amount && t.rows.every((r) => !grid[r]![c] || /^\d*[.,]\d\d$/.test(grid[r]![c]!));
  const top = (list: number[], by: (c: number) => number) => (list.length > 6 ? [...list].sort((a, b) => by(b) - by(a)).slice(0, 6).sort((a, b) => a - b) : list);
  const coins = top(open.filter((c) => isCoin(c) || cents(c) || (strange(c) && !shapes[c]!.amount)), (c) => Math.max(score.get(c)!.paid, score.get(c)!.each, score.get(c)!.line));
  const amounts = top(open.filter((c) => !isCoin(c) && figures(c) && !shapes[c]!.money && (isAmount(t, c) || strange(c))), (c) => Math.max(score.get(c)!.use, score.get(c)!.size));
  if (!amounts.length || !coins.length) return null;
  const unitCols = unitColumns(t, amounts, coins); const sent = t.roles.flatMap((r, c) => (r === 'delivery' && figures(c) ? [c] : []));
  const [plainAmounts, plainCoins] = [amounts, coins.filter((c) => !cents(c))].map((list) => list.filter((c) => !strange(c)).length) as [number, number];
  if (amounts.length + coins.length < 3) return null;

  const unitAt = (r: number, c: number | null) => { const x = c === null ? undefined : cells[r]![c]; return x?.kind === 'unit' ? x.unit : null; };
  /** `loose` when the unit had to be borrowed from the only column of units. */
  const amount = (r: number, c: number, unitCol: number | null): Figure | null => {
    const x = counted(grid[r]![c]!, cells[r]![c]); if (x?.kind !== 'amount' && x?.kind !== 'number') return null;
    return { n: x.n, unit: x.kind === 'amount' ? x.unit : unitAt(r, unitCol) ?? units[c] ?? unitAt(r, unitCols.only) };
  };
  const money = (r: number, c: number | null): number | null => { const x = c === null ? undefined : cells[r]![c]; return x?.kind === 'money' || x?.kind === 'number' ? x.n : null; };
  /** How many times one amount holds the other. Null when they can't be compared. */
  const times = (a: Figure, b: Figure): number | null => {
    if (!a.unit || !b.unit) return b.n ? a.n / b.n : null;
    const down = toBase(b.n, b.unit); return down && findUnit(a.unit)!.dim === findUnit(b.unit)!.dim ? toBase(a.n, a.unit) / down : null;
  };
  const waste = t.roles.indexOf('waste');
  /** What a way makes of one row: how many packs or units went in, and what that comes to. */
  const work = (r: number, w: Way): { share: number; cost: number } | null => {
    const u = amount(r, w.use, unitCols.ofUse(w)); if (!u) return null; if (waste >= 0) u.n = withWaste(u.n, cells[r]![waste]);
    if (w.paid === null) { const n = money(r, w.line); return n === null ? null : { share: 0, cost: n }; }
    const x = cells[r]![w.paid]!;
    if (x.kind === 'rate') { const share = times(u, { n: x.per, unit: x.unit ?? u.unit }); return share === null ? null : { share, cost: x.n * share }; }
    const price = money(r, w.paid); const per = t.roles.indexOf('perUnit');
    const s = w.size === null ? { n: t.lots[w.paid] ?? M, unit: units[w.paid] ?? unitAt(r, unitCols.ofPaid(w)) ?? unitAt(r, per < 0 ? null : per) ?? u.unit } : amount(r, w.size, unitCols.ofSize(w));
    const share = s && times(u, s); if (price === null || share === null) return null;
    return { share, cost: (price + w.extra.reduce((a, c) => a + (money(r, c) ?? 0), 0)) * share };
  };
  /** Whether the sheet's own costs come out on every line. */
  const proof = (w: Way): boolean => {
    if (w.line === null || w.paid === null) return false;
    let good = 0; let telling = 0; let seen = 0;
    for (const r of rows) {
      const says = money(r, w.line); if (!says) continue;
      seen++; const x = work(r, w); if (!x) continue;
      if (Math.abs(x.cost - says) > Math.max(10_000, says * 0.02)) return false;
      good++; if (Math.abs(x.share - 1) > 0.05) telling++;
    }
    return good > 1 && telling > 0 && good * 2 > seen;
  };
  const sameCosts = (a: Way, b: Way): boolean => rows.every((r) => { const x = work(r, a); const y = work(r, b); return x && y ? Math.abs(x.cost - y.cost) <= Math.max(10_000, x.cost * 0.02) : !x === !y; });
  /** A price with its delivery and tax already added, as in "Price, Shipping, Total paid". Gives the price inside it. */
  const inside = new Map<number, number>();
  const parts = [...new Set([...sent, ...t.roles.flatMap((_, c) => (TAX.test(tidy(t.heading(c))) && figures(c) ? [c] : []))])];
  for (const whole of coins) for (const part of coins) {
    if (whole === part) continue;
    const subsets = parts.filter((c) => c !== whole && c !== part).reduce<number[][]>((all, c) => [...all, ...all.map((x) => [...x, c])], [[]]).filter((x) => x.length);
    if (subsets.some((x) => rows.length > 1 && rows.every((r) => { const total = money(r, whole); const base = money(r, part); return total !== null && base !== null && Math.abs(base + x.reduce((a, c) => a + (money(r, c) ?? 0), 0) - total) <= 15_000; }))) inside.set(whole, part);
  }

  /** Whether this money is this amount times the price of one, on every row. Then it was paid for exactly that much. */
  const buysAll = (sum: number, much: number): boolean => rows.length > 1 && coins.some((one) => one !== sum && score.get(one)!.each >= 4 && rows.every((r) => {
    const n = amount(r, much, null)?.n; const says = money(r, sum); const each = money(r, one); return !!n && !!says && !!each && Math.abs(mulDiv(n, each, M) - says) <= Math.max(10_000, says * 0.02);
  }));
  const has = (r: Role) => { const c = t.roles.indexOf(r); return c < 0 ? null : c; };
  const nowSize = has('packSize'); const nowUse = has('amount'); const each = has('unitPrice');
  const now: Way | null = nowUse === null || (each ?? has('packPrice') ?? has('lineCost')) === null ? null
    : { use: nowUse, size: each === null && has('packPrice') !== null ? nowSize : null, paid: each ?? has('packPrice'), line: has('lineCost'), extra: each === null && has('packPrice') !== null && nowSize !== null ? sent : [] };

  const rate = (w: Way): number => {
    const { use, size, paid, line } = w; const p = (c: number) => score.get(c)!; let n = p(use).use;
    if (size !== null) n += p(size).size; if (line !== null) n += p(line).line; if (paid !== null) n += size === null ? p(paid).each : p(paid).paid;
    // Columns read as nothing count against a way, unless their headings say why.
    for (const c of amounts) if (![use, size, paid, line].includes(c) && p(c).use > -7 && !setAside(t, c) && !strange(c)) n -= 3.5;
    for (const c of coins) if (![paid, line].includes(c) && p(c).paid > -7 && !strange(c) && !cents(c)) n -= (paid !== null && inside.get(paid) === c) || p(c).each >= 4 ? 0 : 1;
    // Small habits of order: what a pack costs stands near what it holds, and what a line came to stands last.
    if (size !== null && paid !== null && Math.abs(size - paid) <= 1 + [...unitCols.all, ...sent, ...coins].filter((c) => c > Math.min(size, paid) && c < Math.max(size, paid)).length) n += 0.75;
    if (line !== null) n += (line === Math.max(...coins) ? 0.5 : 0) + (line > use ? 0.5 : 0) + (paid !== null && paid < line ? 0.5 : 0);
    if (paid !== null && inside.has(paid)) n += 6;
    // A price, or that price with its delivery, is never what a line came to.
    if (paid !== null && line !== null && (inside.get(paid) === line || inside.get(line) === paid)) n -= 8;
    if (line !== null && amounts.some((a) => a !== use && buysAll(line, a))) n -= 8;
    if (paid !== null && size !== null && [...inside.values()].includes(paid) && w.extra.length < parts.length) n -= 6;
    if (paid !== null && size === null && !shapes[paid]!.rate && sent.length) n -= 1;
    // A price for one times what was bought is only what was paid, so with two amounts that sum proves less.
    if (proof(w)) n += size === null && amounts.length > 1 ? SUMS_FIT / 4 : SUMS_FIT;
    else if (size !== null && paid !== null && buysAll(paid, size)) n += SUMS_FIT / 4;
    // Nobody uses more than a whole pack of everything.
    if (size !== null) {
      const taken = rows.flatMap((r) => { const x = work(r, w); const one = counted(grid[r]![size]!, cells[r]![size]); return x ? [{ share: x.share, one: score.get(size)!.size >= 4 && !!one && 'n' in one && one.n === M }] : []; });
      const over = holds(t, size) ? [] : taken.filter((x) => x.share > 1.0001 && !x.one);
      if (over.length) n -= taken.length > 1 && taken.every((x) => x.share > 0.9999) ? 8 : 4;
    }
    if (now && w.use === now.use && w.size === now.size && w.paid === now.paid) n += 0.5;
    return n;
  };
  const deliveries = sent.length ? whoseDelivery(t, sent) : [[]];
  const ways: { w: Way; n: number }[] = [];
  const add = (w: Way) => {
    const cols = [w.use, w.size, w.paid, w.line].filter((c) => c !== null);
    const known = !cols.some(strange) && ![w.paid, w.line].some((c) => c !== null && cents(c));
    if (new Set(cols).size === cols.length && (known || proof(w))) ways.push({ w, n: rate(w) });
  };
  for (const use of amounts) {
    for (const line of [null, ...coins]) {
      if (line !== null && shapes[line]!.rate) continue;
      if (line !== null) add({ use, size: null, paid: null, line, extra: [] });
      for (const paid of coins) {
        if (paid === line) continue;
        add({ use, size: null, paid, line, extra: [] });
        for (const size of amounts) if (size !== use) for (const extra of inside.has(paid) ? [[]] : deliveries) add({ use, size, paid, line, extra });
      }
    }
  }
  ways.sort((a, b) => b.n - a.n);
  const [first] = ways; if (!first) return null;
  // With one amount there is no pack to mix it up with. Only the sheet's own sums say more than the headings did.
  if ((plainAmounts < 2 || plainAmounts + plainCoins < 3) && !proof(first.w)) return null;
  const rivals = ways.slice(1).filter((x) => x.n > first.n - CLOSE && !sameCosts(x.w, first.w));
  const different = rivals.filter((x, i) => rivals.slice(0, i).every((y) => !sameCosts(x.w, y.w)));
  return { best: first.w, rivals: different.slice(0, 2).map((x) => x.w), proven: proof(first.w), set: (w) => rolesOf(t, w, [...coins, ...amounts], sent, unitCols) };
}

/**
 * Delivery beside what was paid belongs to the pack. In a list of several products it may be the buyer's parcel instead,
 * which is the same all the way down each product. When neither is clear, both are tried.
 */
function whoseDelivery(t: Table, sent: number[]): number[][] {
  const product = t.roles.indexOf('product'); if (product < 0) return [sent];
  let name = ''; const groups = Map.groupBy(t.rows, (r) => (name = t.grid[r]![product] || name));
  const lists = [...groups.values()].filter((g) => g.length > 1); if (!lists.length) return [sent, []];
  return lists.every((g) => sent.every((c) => new Set(g.map((r) => t.grid[r]![c]).filter(Boolean)).size < 2)) ? [[]] : [sent, []];
}

/** The columns' roles under one way of reading them. */
function rolesOf(t: Table, w: Way, figures: number[], sent: number[], units: Units): Role[] {
  const roles = [...t.roles]; const put = (c: number | null, r: Role) => { if (c !== null) roles[c] = r; };
  for (const c of [...figures, ...sent]) roles[c] = 'ignore';
  for (const c of units.all) if (roles[c] === 'unit' || roles[c] === 'packUnit') roles[c] = 'ignore';
  if (w.size === null && w.paid !== null && units.ofPaid(w) !== null) put(units.ofPaid(w), 'perUnit');
  put(units.ofSize(w), 'packUnit'); put(units.ofUse(w), 'unit');
  // One column of units is about both amounts.
  if (units.only !== null && roles[units.only] === 'ignore') roles[units.only] = 'unit';
  put(w.line, 'lineCost'); put(w.paid, w.size === null ? 'unitPrice' : 'packPrice'); put(w.size, 'packSize'); put(w.use, 'amount');
  for (const c of w.extra) roles[c] = 'delivery';
  return roles;
}

const USED_COUNT = /\b(used?|usage|need(s|ed)?|consumed)\b|\b(per|in|into|for) (the |a |one |each )?(batch|recipe|pour)\b/i;
const USED_SUM = /\b(total|line|ext|extended|sub ?total|batch|recipe|used?)\b/i;
/** What comes out of a pack: uses, servings, or the product itself. One of those goes into each product. */
const GIVES = /\b(uses|servings|portions|makes?|yields?)\b|\b(pieces|pcs)\b.*\bpack/i;
const BOUGHT_COUNT = /\b(pack|package|pkg|purchased?|bought|buy|bulk|order(ed)?|box|bag|case|roll|sheet)\b/i;

/**
 * "$24.00, 6, $4.00" says that 6 were used at $4.00 each, or that a pack of 6 cost $24.00 and one goes into each product.
 * The sums come out both ways, so they prove neither. Headings and order have to agree before one is taken, and otherwise the maker is asked.
 * Gives the columns' roles for the likelier story, then for the other one when it is still open. Null when the table is not laid out like this.
 */
export function packOrUsed(t: Pick<Table, 'cells' | 'rows' | 'shapes' | 'heading'>, product: string): Partial<Record<number, Role>>[] | null {
  const { cells, rows, shapes } = t; const at = (r: number, c: number) => { const x = cells[r]![c]!; return x.kind === 'money' || x.kind === 'number' ? x.n : null; };
  const figures = shapes.flatMap((s, c) => (s.used && s.numeric * 2 > s.used && !PERCENT_HEADING.test(t.heading(c).trim()) ? [c] : []));
  const coins = figures.filter((c) => shapes[c]!.money * 2 > shapes[c]!.used); const counts = figures.filter((c) => !coins.includes(c));
  // Another column of amounts says how much is used, and an amount with a unit is no number of uses.
  const [count, more] = counts; if (count === undefined || more !== undefined || coins.length < 2 || shapes[count]!.amount || shapes[count]!.rate || shapes.some((s) => s.unit * 2 > s.used && s.used > 0)) return null;
  const fits = (whole: number, one: number) => {
    const full = rows.filter((r) => at(r, whole) && at(r, count) && at(r, one));
    return full.length > 0 && full.length * 2 >= rows.length && full.some((r) => at(r, count) !== M)
      && full.every((r) => { const [w, n, o] = [at(r, whole)!, at(r, count)!, at(r, one)!]; return Math.abs(mulDiv(o, n, M) - w) <= 5_100 || Math.abs(mulDiv(w, M, n) - o) <= 5_100; });
  };
  const found = coins.flatMap((whole) => coins.flatMap((one) => (whole !== one && fits(whole, one) ? [{ whole, one }] : [])));
  if (found.length !== 1) return null;
  const { whole, one } = found[0]!; const [w, n, o] = [whole, count, one].map((c) => tidy(t.heading(c))) as [string, string, string];
  const per = /(?:\bper|\/) ?(\p{L}+)$/u.exec(o)?.[1] ?? ''; const measure = findUnit(per);
  // "Cost per mug" under "Sublimation mug", or per use: what goes into one product.
  const forOne = /^(use|serving|portion)s?$/.test(per) || isPerOne(t.heading(one)) || (per.length > 2 && !measure && !/^(unit|item|piece|pc|each|ea|qty|quantity)$/.test(per) && product.toLowerCase().includes(per.replace(/s$/, '')));
  const gives = GIVES.test(n) || forOne; const bought = PAID_WORD.test(w) || (BOUGHT_COUNT.test(n) && !USED_COUNT.test(n));
  const used = USED_SUM.test(w) || USED_COUNT.test(n) || (!!measure && measure.dim !== 'count');
  const last = Math.max(whole, count, one);
  // "Batches per pack" and "Cost per batch": one batch takes its share of the pack, however many products that makes.
  if (/\bbatches\b/.test(n) || /\b(per|a|each|one) (batch|pour|run|recipe)\b|\bbatch cost\b/.test(o)) return [{ [whole]: 'packPrice', [count]: 'yield', [one]: 'lineCost' }];
  const asPack = { [whole]: 'packPrice', [count]: 'yield', [one]: 'oneCost' } as const; const asUsed = { [whole]: 'lineCost', [count]: 'amount', [one]: 'unitPrice' } as const;
  if (gives && !used && last !== whole) return [asPack];
  if (!gives && !bought && (last === whole || (used && last !== one) || USED_COUNT.test(n))) return [asUsed];
  return gives || (bought && !used) || last === one ? [asPack, asUsed] : [asUsed, asPack];
}

/** The unit named in a heading such as "Oz used" or "Total oz". */
export const unitInWords = (heading: string): string | null => (AMOUNT_WORD.test(heading) ? findUnit(tidy(heading).split(' ').find((w) => MEASURE.test(w)) ?? '')?.id ?? null : null);
