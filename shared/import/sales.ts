import { M, parseNumber, type DecimalMark } from '../money.ts';
import { readCell, type Grid } from './grid.ts';

export type SaleRole = 'date' | 'order' | 'product' | 'qty' | 'price' | 'total' | 'postage' | 'discount' | 'fee' | 'refund' | 'canceled';
export const SALE_ROLES: { role: SaleRole; name: string; needed: boolean; hint: string }[] = [
  { role: 'date', name: 'Date', needed: true, hint: 'When it sold' },
  { role: 'product', name: 'Product name', needed: true, hint: 'The listing title' },
  { role: 'qty', name: 'How many', needed: false, hint: 'Counts as 1 if there is no column' },
  { role: 'price', name: 'Price each', needed: false, hint: 'For one item, without tax' },
  { role: 'total', name: 'Total for the line', needed: false, hint: 'Price times how many, without tax' },
  { role: 'order', name: 'Order number', needed: false, hint: 'Joins items and stops repeats' },
  { role: 'postage', name: 'Postage charged', needed: false, hint: 'What the buyer paid you' },
  { role: 'discount', name: 'Discount', needed: false, hint: '' },
  { role: 'fee', name: 'Selling fee', needed: false, hint: 'If it is not in the file, the fees you pick below are used' },
  { role: 'refund', name: 'Refund', needed: false, hint: '' },
  { role: 'canceled', name: 'Canceled or status', needed: false, hint: 'Canceled orders are skipped' },
];
export type SaleColumns = Partial<Record<SaleRole, number>>;

const PRIVATE = /e-?mail|buyer|customer|\bclient\b|purchaser|sold to|\bcontact\b|\btown\b|\bcounty\b|\btel\b|\bmobile\b|phone|address|street|\bcity\b|\bzip\b|postcode|postal|province|\bstate\b|country|company|billing|ship(ping)? (name|address|company|method|zip|city|province|country|phone|street)|full name|first name|last name|user ?name|recipient|ship to|card (type|number|last)|\bnote|gift message|\bip\b|vendor|token/i;
/** Columns about the buyer. They are never offered, sent or saved. */
export const isPrivate = (heading: string): boolean => PRIVATE.test(heading);

const RULES: Record<SaleRole, RegExp[]> = {
  date: [/^(sale|order) date$/i, /^date$/i, /created at|date (sold|paid|ordered)|sold on/i, /\bdate\b|paid at|^day$|datum/i],
  order: [/^order ?(id|no\.?|number|#|name)$/i, /^(receipt|sale|transaction) ?(id|no\.?|number|#)$/i, /^order$/i],
  product: [/^line ?item name$/i, /^(item|product|listing) ?(name|title)$/i, /^(item|product|listing|title)$/i, /description|what sold/i],
  qty: [/^line ?item quantity$/i, /^(qty|quantity)( sold)?$/i, /^(units|number sold|items|count|how many|pieces)$/i],
  price: [/^line ?item price$/i, /^(item|unit|sale) price$/i, /^(price( each| per item)?|each)$/i],
  total: [/^(line ?|item )(item )?(total|subtotal|amount)$/i, /^(amount|sales? amount|total|sub-?total|gross( sales?)?|net( sales?)?|revenue|sales?)$/i],
  postage: [/^(shipping|postage|delivery)$/i, /^(order )?(shipping|postage|delivery) ?(charged|paid|price|amount|total)?$/i],
  discount: [/^discount amount$/i, /^(order )?discounts?$/i],
  // Shopify's "Checkout fees" are extra charges the buyer paid, not what selling cost.
  fee: [/^(?!checkout\b).*\bfees?\b/i],
  refund: [/^refunded amount$/i, /^refund(s|ed)?( amount)?$/i],
  canceled: [/cancel/i, /^(order |financial )?status$/i],
};

/** Shopify calls its order number "Name". Anywhere else a column called that holds a person or a product. */
const isShopify = (heading: string[]): boolean => heading.some((h) => /^line ?item (name|price|quantity)$/i.test(h.trim()));
const nameColumn = (heading: string[]): number => heading.findIndex((h) => /^name$/i.test(h.trim()));

/** The column headed "Name", when the person has to say what it is: nothing else in the file is an order number. */
export function nameAsOrder(heading: string[], cols: SaleColumns): number | null {
  const i = nameColumn(heading);
  return i < 0 || isShopify(heading) || cols.product === i || (cols.order !== undefined && cols.order !== i) ? null : i;
}

export function guessColumns(heading: string[]): SaleColumns {
  const out: SaleColumns = {};
  const taken = new Set<number>();
  for (const role of ['product', 'date', 'qty', 'price', 'total', 'order', 'postage', 'discount', 'fee', 'refund', 'canceled'] as SaleRole[]) {
    // A total beside a price is about the whole order.
    if (role === 'total' && out.price !== undefined) continue;
    for (const re of RULES[role]) {
      const i = heading.findIndex((h, c) => !taken.has(c) && !isPrivate(h) && re.test(h.trim()));
      if (i >= 0) { out[role] = i; taken.add(i); break; }
    }
  }
  const name = nameColumn(heading);
  if (out.order === undefined && name >= 0 && !taken.has(name) && isShopify(heading)) out.order = name;
  return out;
}

/** The row that shows whether an "Amount" or "Total" is for one item or for the line, or null when the heading is clear or it makes no difference. */
export function unclearPrice(grid: Grid, cols: SaleColumns, mark: DecimalMark): { row: number; qty: number; amount: number } | null {
  const col = cols.price ?? cols.total;
  if (col === undefined || cols.qty === undefined || !/^(?!.*\b(line|item|unit|each|per)).*\b(amount|total|sub-?total|gross|net|revenue|sales?)\b/i.test(grid[0]?.[col] ?? '')) return null;
  for (let row = 1; row < grid.length; row++) {
    const qty = parseNumber(grid[row]![cols.qty] ?? '', mark); const amount = money(grid[row]![col] ?? '', mark);
    if (qty && qty > M && qty % M === 0 && amount) return { row, qty: qty / M, amount };
  }
  return null;
}

/** An amount of money without its sign. "(5.00)" and "-5.00" are both 5. */
function money(text: string, mark: DecimalMark): number | null {
  const c = readCell(text.trim().replace(/^\((.*)\)$/, '-$1').replace(/^-\s*(\D)/, '$1'), mark);
  return c.kind === 'money' || c.kind === 'number' ? Math.abs(c.n) : null;
}

/** Whether an amount is written as less than nothing, as "-5.00", "$-5.00" or "(5.00)". */
const belowZero = (text: string, mark: DecimalMark): boolean => /^\(.*\)$|^[^\d.,]*-\s*[^\d-]*[\d.,]/.test(text.trim()) && !!money(text, mark);

/** Shares a line total between its items to the cent, so the parts always add up to it. */
function share(label: string, qty: number, total: number): SaleLine[] {
  const step = total % CENT === 0 ? CENT : 1;
  const units = total / step; const each = Math.floor(units / qty); const over = units - each * qty;
  return [{ label, qty: qty - over, price: each * step }, ...(over ? [{ label, qty: over, price: (each + 1) * step }] : [])];
}
const CENT = 10_000;

export const hash = (text: string): string => {
  let a = 0xdeadbeef; let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  return ((a >>> 0).toString(36) + (b >>> 0).toString(36));
};
/** Remembers a file's layout without keeping any of its text. */
export const fingerprint = (heading: string[]): string => hash(heading.map((h) => h.trim().toLowerCase()).join('|'));

export type DateOrder = 'mdy' | 'dmy';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || m > 12 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 2000 || y > 2100) return null;
  return t.toISOString().slice(0, 10);
}

export function readDate(raw: string, order: DateOrder): string | null {
  const t = raw.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/.exec(t);
  if (m) return order === 'mdy' && t[m[1]!.length] !== '.' ? iso(+m[3]!, +m[1]!, +m[2]!) : iso(+m[3]!, +m[2]!, +m[1]!);
  m = /^(?:\w{3,9},?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(t);
  if (m) return iso(+m[3]!, MONTHS.indexOf(m[1]!.slice(0, 3).toLowerCase()) + 1, +m[2]!);
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})/.exec(t);
  if (m) return iso(+m[3]!, MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()) + 1, +m[1]!);
  return null;
}

/** 'mdy' or 'dmy' when the file settles it, null when every date could be read both ways. */
export function dateOrder(values: string[]): DateOrder | null {
  let unsure = false;
  for (const v of values) {
    const m = /^(\d{1,2})[-/](\d{1,2})[-/]\d{2,4}\b/.exec(v.trim());
    if (!m) continue;
    if (+m[1]! > 12) return 'dmy';
    if (+m[2]! > 12) return 'mdy';
    if (m[1] !== m[2]) unsure = true;
  }
  return unsure ? null : 'mdy';
}

export interface SaleLine { label: string; qty: number; price: number }
export interface SaleOrder {
  /** Stays the same when the file is imported again. */
  key: string;
  order: string;
  date: string;
  lines: SaleLine[];
  postage: number;
  discount: number;
  refund: number;
  fee: number | null;
}
/** Amounts about a whole order that files often repeat on every line of it. */
export type OrderAmount = 'postage' | 'discount' | 'fee' | 'refund';
/** How many orders it happened in, and one of them to show. */
export interface Counted { orders: number; example: { order: string; amounts: number[] } }

export interface SalesRead {
  /** The same amount on every line of an order. Counted once, unless the user says to add them up. */
  repeated: Partial<Record<OrderAmount, Counted>>;
  /** Different amounts on the lines of one order, which were added. */
  added: Partial<Record<OrderAmount, Counted>>;
  orders: SaleOrder[];
  canceled: string[];
  /** Rows that were left out. `amounts` is set when the reason names an amount the order does without. */
  problems: { row: number; reason: string; amounts?: true }[];
}
const ON_ORDER: Record<OrderAmount, string> = { postage: 'postage charged', discount: 'discount', fee: 'selling fee', refund: 'refund' };

/** Reads only the chosen columns. Nothing else in the file is looked at. */
export function readSales(grid: Grid, cols: SaleColumns, order: DateOrder, mark: DecimalMark, addUp: OrderAmount[] = []): SalesRead {
  const out: SalesRead = { orders: [], canceled: [], problems: [], repeated: {}, added: {} };
  const heading = grid[0] ?? [];
  const get = (r: number, role: SaleRole): string => (cols[role] === undefined ? '' : grid[r]![cols[role]!] ?? '');
  const statusIsFlag = cols.canceled !== undefined && /cancel/i.test(heading[cols.canceled] ?? '');
  const isCanceled = (text: string): boolean => (statusIsFlag ? text !== '' && !/^(no|false|0|n)$/i.test(text) : /cancel|void/i.test(text));
  /** An amount about the whole order as one row writes it. `is` tells amounts apart, also given back from paid. */
  interface Cell { kind: OrderAmount; n: number; text: string; is: string }
  interface Group {
    order: string; date: string | null; lines: SaleLine[]; items: number; canceled: boolean; row: number; extra: Record<OrderAmount, number[]>;
    /** From the rows that are left out: a date to fall back on, and their amounts. `kept` has the amounts of the good rows. */
    spareDate: string | null; left: { problem: SalesRead['problems'][number]; cells: Cell[] }[]; kept: Set<string>;
  }
  const groups: Group[] = [];
  const byOrder = new Map<string, Group>();
  let last: Group | null = null;
  for (let r = 1; r < grid.length; r++) {
    if (!grid[r]!.some(Boolean)) continue;
    const number = get(r, 'order').trim();
    const label = get(r, 'product').trim();
    const rawDate = get(r, 'date').trim();
    const date = rawDate ? readDate(rawDate, order) : null;
    let g: Group | null = number ? byOrder.get(number) ?? null : cols.order !== undefined && !rawDate ? last : null;
    if (!g) {
      g = { order: number, date: null, lines: [], items: 0, canceled: false, row: r, extra: { postage: [], discount: [], fee: [], refund: [] }, spareDate: null, left: [], kept: new Set() };
      groups.push(g);
      if (number) byOrder.set(number, g);
    }
    last = g;
    const byLine = cols.price === undefined; const rawPrice = get(r, byLine ? 'total' : 'price');
    const price = money(rawPrice, mark);
    const rawQty = get(r, 'qty').trim();
    const qty = (rawQty ? parseNumber(rawQty, mark) : M) ?? 0;
    const back = belowZero(rawPrice, mark);
    const why = back ? `${rawPrice.trim()} for ${label || 'a row with no product name'} is below zero. If it is a refund, type it on the sale it belongs to`
      : !label ? (rawPrice ? 'No product name' : null)
      : price === null ? `No price for ${label}`
      : qty <= 0 || qty % M !== 0 || qty > 100_000 * M ? `"${rawQty}" is not a whole number of items` : null;
    if (!back && rawDate && !date) out.problems.push({ row: r, reason: `"${rawDate}" is not a date` });
    if (!back && isCanceled(get(r, 'canceled').trim())) g.canceled = true;
    const cells = (Object.keys(ON_ORDER) as OrderAmount[]).flatMap((kind): Cell[] => {
      const text = get(r, kind).trim(); const n = money(text, mark);
      return n === null ? [] : [{ kind, n, text, is: `${kind}${belowZero(text, mark) ? '-' : ''}${n}` }];
    });
    // Nothing on a row that is left out may be added to the order it stands on.
    if (why) {
      const problem = { row: r, reason: why }; out.problems.push(problem); g.left.push({ problem, cells });
      if (!back && qty >= 0) g.spareDate ??= date;
      continue;
    }
    g.date ??= date;
    for (const x of cells) { g.extra[x.kind].push(x.n); g.kept.add(x.is); }
    if (!label) continue;
    g.items++;
    g.lines.push(...(byLine ? share(label, qty / M, price!) : [{ label, qty: qty / M, price: price! }]));
  }
  const once = (g: Group, kind: OrderAmount): number => {
    const list = g.extra[kind]; const sum = list.reduce((a, b) => a + b, 0);
    const amounts = list.filter((n) => n > 0);
    if (amounts.length < 2) return sum;
    const same = list.length === g.items && list.every((n) => n === list[0]);
    const seen = (same ? out.repeated : out.added)[kind] ??= { orders: 0, example: { order: g.order, amounts } };
    seen.orders++;
    return same && !addUp.includes(kind) ? list[0]! : sum;
  };
  const seen = new Map<string, number>();
  for (const g of groups) {
    const name = g.order || `row ${g.row + 1}`;
    if (g.canceled) { out.canceled.push(name); continue; }
    for (const { problem, cells } of g.left) {
      const lost = cells.filter((x) => x.n > 0 && !(g.lines.length && g.kept.has(x.is)));
      if (lost.length) Object.assign(problem, { amounts: true, reason: `${problem.reason}. Not counted: ${lost.map((x) => `${ON_ORDER[x.kind]} ${x.text}`).join(', ')}. If this belongs to the order, type it on the sale` });
    }
    g.date ??= g.spareDate;
    if (!g.lines.length) continue;
    if (!g.date) { out.problems.push({ row: g.row, reason: 'No date, so this order was left out' }); continue; }
    let key = g.order ? `o:${g.order}` : `r:${hash(`${g.date}|${g.lines.map((l) => `${l.label}|${l.qty}|${l.price}`).join('|')}`)}`;
    if (!g.order) { const n = seen.get(key) ?? 0; seen.set(key, n + 1); key += `#${n}`; }
    out.orders.push({
      key, order: g.order, date: g.date, lines: g.lines,
      postage: once(g, 'postage'), discount: once(g, 'discount'), refund: once(g, 'refund'), fee: g.extra.fee.length ? once(g, 'fee') : null,
    });
  }
  return out;
}
