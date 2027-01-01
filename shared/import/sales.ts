import { M, parseNumber, type DecimalMark } from '../money.ts';
import type { Grid } from './grid.ts';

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

const PRIVATE = /e-?mail|buyer|customer|\bclient\b|purchaser|sold to|\bcontact\b|\btown\b|\bcounty\b|\btel\b|\bmobile\b|phone|address|street|\bcity\b|\bzip\b|postcode|postal|province|\bstate\b|country|company|billing|ship(ping)? (name|address|company|method|zip|city|province|country|phone|street)|full name|first name|last name|user ?name|recipient|ship to\b|card (type|number|last)|\bnote|gift message|\bip\b|vendor|token/i;
/** "order_number", "Order-ID" and "orderNumber" are the same words with other marks between them. */
const words = (heading: string): string => heading.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[\s_./:-]+/g, ' ').trim();
/** What shipping cost, and how an order stands, are about the sale: "Ship_Total", "Shipping-Method-Cost", "order_state". */
const ABOUT_SALE = /^(?:ship|shipping|postage|delivery)\b.*\b(?:costs?|price|amount|total|charged?|fees?|paid)$|^(?:order|sale|payment|transaction|financial|fulfil+ment|refund) (?:state|status)$/i;
/** With marks between its words a heading is only taken for the buyer's when it doesn't name an amount or a status. */
const AMOUNT = /\b(?:costs?|price|amount|total|charged?|fees?|paid|tax|discount|refund(?:ed)?|qty|quantity|status)\b/i;
/** Columns about the buyer. They are never offered, sent or saved. */
export const isPrivate = (heading: string): boolean => {
  const plain = words(heading);
  return !ABOUT_SALE.test(plain) && (PRIVATE.test(heading) || (PRIVATE.test(plain) && !AMOUNT.test(plain)));
};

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
  canceled: [/cancel/i, /^(order |financial )?status$/i, /^(order|sale|payment|financial)[ _-](state|status)$/i],
};

/** Shopify calls its order number "Name". Anywhere else a column called that holds a person or a product. */
const isShopify = (heading: string[]): boolean => ['created at', 'financial status', 'lineitem name', 'lineitem price', 'lineitem quantity'].every((key) => heading.some((h) => h.trim().toLowerCase() === key));
const nameColumn = (heading: string[]): number => heading.findIndex((h) => /^name$/i.test(h.trim()));

/** Also check remembered choices. A generic Name is not a safe source of labels or numbers. */
export function safeColumns(grid: Grid, cols: SaleColumns): SaleColumns {
  const head = grid[0] ?? []; const safe = { ...cols };
  for (const role of Object.keys(safe) as SaleRole[]) {
    const i = safe[role]!; const h = head[i] ?? '';
    if (isPrivate(h) || (/^name$/i.test(h.trim()) && (role !== 'order' || !isShopify(head)))) delete safe[role];
  }
  return safe;
}

/** The column headed "Name", when the person has to say what it is: nothing else in the file is an order number. */
export function nameAsOrder(heading: string[], cols: SaleColumns): number | null {
  const i = nameColumn(heading);
  return i < 0 || isShopify(heading) || cols.product === i || (cols.order !== undefined && cols.order !== i) ? null : i;
}

/** Other ways to head the number of an order. A word such as Sale or Purchase needs Number or ID after it: alone it is often an amount. */
const ORDER_LIKE = /^(?:(?:(?:web|shop|store|etsy|shopify|square|ebay|amazon|external|original) )?(?:orders?|invoices?|receipts?|tickets?|cart|basket|checkout|booking|confirmation|po)(?: ?(?:id|no|nr|num|numbers?|#|code|key|ref|reference|name))*|(?:sales?|purchase|transaction)(?: ?(?:id|no|nr|num|number|#|code|key|ref|reference))+|(?:ref|reference|no|nr|num|number|#|id)(?: ?(?:id|no|nr|num|number|#|code))*)$/i;

/** Words a column such as Invoice or Receipt can hold instead of a number. Repeating them says nothing about orders. */
const NOT_A_NUMBER = /^(?:yes|no|y|n|true|false|ok|none|null|n\/?a|-+|paid|unpaid|part(?:ly|ially)? paid|sent|not sent|unsent|open|closed|new|done|draft|due|overdue|pending|complete|completed|issued|printed|emailed|e-?mail|paper|digital|shipped|fulfilled|unfulfilled|refunded|cancell?ed|void|voided)$/i;

/** An unused order heading can hide several rows of one order. Never return the cells themselves. */
export function splitRisk(grid: Grid, cols: SaleColumns): string | undefined {
  return grid[0]?.find((h, i) => {
    const heading = h.trim();
    if (i === cols.order || isPrivate(h)) return false;
    const known = /^(name|id|reference)$/i.test(heading) || RULES.order.some(re => re.test(heading));
    // A column already used for something else, such as Number for how many, is not a forgotten order number.
    if (!known && (!ORDER_LIKE.test(words(h)) || Object.values(cols).includes(i))) return false;
    const seen = new Map<string, string>();
    for (let r = 1; r < grid.length; r++) {
      const value = grid[r]![i]?.trim(); if (!value || (!known && NOT_A_NUMBER.test(value))) continue;
      const order = grid[r]![cols.order ?? -1]?.trim() ?? '';
      if (seen.has(value) && (!order || order !== seen.get(value))) return true;
      seen.set(value, order);
    }
    return false;
  });
}

/** The columns that could hold the order number, going by the heading. */
const orderColumns = (heading: string[]): number[] => heading.flatMap((h, i) => (!isPrivate(h) && (/^(name|id|reference)$/i.test(h.trim()) || RULES.order.some((re) => re.test(h.trim())) || ORDER_LIKE.test(words(h))) ? [i] : []));

/**
 * The orders this file gives when another column, or none, is read as the order number, with the rows each came from.
 * An earlier import that read it that way saved them under these keys, so the same sales would not be seen as repeats.
 */
export function otherWays(grid: Grid, chosen: SaleColumns, order: DateOrder, mark: DecimalMark, addUp: OrderAmount[] = []): { key: string; paid: number; rows: number[] }[] {
  const cols = safeColumns(grid, chosen);
  const used = new Set((Object.keys(cols) as SaleRole[]).filter((k) => k !== 'order').map((k) => cols[k]));
  return [undefined, ...orderColumns(grid[0] ?? [])].filter((i) => i !== cols.order && !used.has(i ?? -1)).flatMap((i) => {
    const { order: _, ...rest } = cols;
    const r = readSales(grid, i === undefined ? rest : { ...rest, order: i }, order, mark, addUp);
    return r.orders.map((o) => ({ key: o.key, paid: o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.postage - o.discount - o.refund, rows: r.rows.get(o.key) ?? [] }));
  });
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

/** Never strip a sign, read a recipe expression, or round a seventh decimal. */
function money(text: string, mark: DecimalMark): number | null {
  const raw = text.trim().replace(/^(?:CA|NZ|A)?[$£€]|^(?:USD|GBP|CAD|EUR|AUD|NZD)\s*|\s*(?:USD|GBP|CAD|EUR|AUD|NZD|[$£€])$/i, '').trim();
  if (!/^[\d.,]+$/.test(raw) || /[.,]\d{6}\d*[1-9]\d*$/.test(raw)) return null;
  const n = parseNumber(raw, mark);
  return n !== null && n <= 9_000_000 * M ? n : null;
}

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
  /** The file writes every one of these with a minus, so they were read as money taken off. */
  minus: Partial<Record<OrderAmount, Counted>>;
  orders: SaleOrder[];
  canceled: string[];
  rows: Map<string, number[]>;
  problems: { row: number; reason: string }[];
}
const ON_ORDER: Record<OrderAmount, string> = { postage: 'postage charged', discount: 'discount', fee: 'selling fee', refund: 'refund' };
const kinds = Object.keys(ON_ORDER) as OrderAmount[];

/** "-$2.00", "$-2.00" and "($2.00)" without the sign. Only one is taken off, so "--2" stays unreadable. */
const unsigned = (text: string) => text.replace(/^\((.*)\)$|^([^\d-]*)-\s*/, '$1$2');

/** Group first. Only complete, consistent orders reach the preview. */
export function readSales(grid: Grid, chosen: SaleColumns, order: DateOrder, mark: DecimalMark, addUp: OrderAmount[] = []): SalesRead {
  const out: SalesRead = { orders: [], canceled: [], problems: [], repeated: {}, added: {}, minus: {}, rows: new Map() };
  const cols = safeColumns(grid, chosen);
  const cell = (r: number, role: SaleRole) => grid[r]?.[cols[role] ?? -1]?.trim() ?? '';
  const flag = /cancel/i.test(cell(0, 'canceled'));
  const seen = new Map<string, number>();
  const shopify = isShopify(grid[0] ?? []);
  const shopifyName = shopify && /^name$/i.test(cell(0, 'order'));
  const data = grid.map((_, i) => i).filter(i => i && grid[i]!.some(Boolean));
  const valid = (r: number) => !shopifyName || /\d/.test(cell(r, 'order'));
  const priced: SaleRole = cols.price === undefined ? 'total' : 'price';
  // Square writes what comes off a sale with a minus. That is only clear when no ordinary sale in the file has one without.
  // A minus on a fee could also be money given back, so there every sale has to carry a fee.
  const sold = data.filter(r => valid(r) && !/[-(]/.test(cell(r, priced) + cell(r, 'qty')));
  const signed = (['discount', 'fee'] as const).filter(k => sold.every(r => (/[1-9]/.test(cell(r, k)) ? /[-(]/.test(cell(r, k)) : k === 'discount' || cell(r, k) !== '')));
  const get = (r: number, role: SaleRole) => signed.some(k => k === role) || (/^(discount|fee)$/.test(role) && !/[1-9]/.test(cell(r, role))) ? unsigned(cell(r, role)) : cell(r, role);
  for (const [id, rows] of Map.groupBy(data, r => get(r, 'order') || r)) {
    const number = typeof id === 'string' ? id : ''; const row = rows[0]!;
    if (!valid(row)) {
      out.problems.push({ row, reason: `Rows: ${rows.map(r => r + 1).join(', ')}. The order number in Name needs at least one digit` });
      continue;
    }
    const name = number || `row ${row + 1}`;
    const reasons: string[] = []; const lines: SaleLine[] = [];
    const items: number[] = []; const summaries: number[] = [];
    let date = ''; let canceled = false;
    for (const r of rows) {
      const label = get(r, 'product'); const raw = get(r, priced);
      const summary = !label && !raw; (summary ? summaries : items).push(r);
      const count = get(r, 'qty');
      const qty = summary || cols.qty === undefined ? M : /^[\d.,]+$/.test(count) && !/[.,]\d{6}\d*[1-9]/.test(count) ? parseNumber(count, mark) : null;
      const status = get(r, 'canceled'); const day = get(r, 'date');
      const back = /[-(]/.test(raw) || (!summary && /[-(]/.test(count)) || kinds.some(k => /[-(]/.test(get(r, k)))
        || (summary && (money(get(r, 'refund'), mark) ?? 0) > 0);
      if (flag ? status && !/^(no|false|0|n)$/i.test(status) : /cancel|void/i.test(status)) {
        if (back) reasons.push(`Row ${r + 1}: cancellation only on a row taking something back. It may be partial`);
        else canceled = true;
      }
      if (day) {
        const d = readDate(day, order); // A numbered order has only one sale date.
        if (!d || (date && date !== d)) reasons.push(`Row ${r + 1}: invalid or conflicting date ${day}`);
        else date = d;
      }
      if (summary) continue;
      const price = money(raw, mark);
      if (!label) reasons.push(`Row ${r + 1}: no product name`);
      if (price === null) reasons.push(`Row ${r + 1}: price ${raw || '(blank)'} is ${/[-(]/.test(raw) ? 'below zero' : 'unreadable'}`);
      if (!qty || qty < M || qty % M || qty > 100_000 * M) reasons.push(`Row ${r + 1}: quantity ${get(r, 'qty') || '(blank)'} must be a whole number, 1 or more, up to 100,000`);
      else if (price !== null) lines.push(...(cols.price === undefined ? share(label, qty / M, price) : [{ label, qty: qty / M, price }]));
    }
    if (canceled) { out.canceled.push(name); out.rows.set(`c:${name}`, rows); continue; }
    if (!date) reasons.push('No date');
    if (!items.length) reasons.push('No item and price');
    const amounts = (rs: number[], k: OrderAmount) => rs.flatMap(r => {
      const text = get(r, k); if (!text) return [];
      const value = money(text, mark);
      if (value === null || value % CENT) {
        reasons.push(`Row ${r + 1}: ${ON_ORDER[k]} ${text} is ${/[-(]/.test(text) ? 'below zero' : 'not a readable amount in whole cents'}`); return [];
      }
      return [value];
    });
    const canAsk = !reasons.length;
    const amount = (k: OrderAmount) => {
      const list = amounts(items, k); const totals = amounts(summaries, k);
      const same = list.length === items.length && list.every(n => n === list[0]);
      const positive = list.filter(n => n > 0);
      if (positive.length > 1 && canAsk) {
        const note = (same ? out.repeated : out.added)[k] ??= { orders: 0, example: { order: number, amounts: positive } };
        note.orders++;
      }
      const n = !list.length ? totals[0] : same && !addUp.includes(k) ? list[0] : list.reduce((a, b) => a + b, 0);
      if (n && n > 9_000_000 * M) reasons.push('Amount too large to save');
      if (totals.some(t => t !== n)) reasons.push(`Conflicting amounts for ${ON_ORDER[k]}`);
      return n;
    };
    const postage = amount('postage') ?? 0; const discount = amount('discount') ?? 0;
    const fee = amount('fee') ?? null; let refund = amount('refund') ?? 0;
    const paid = lines.reduce((a, l) => a + l.qty * l.price, postage) - discount;
    if (!Number.isSafeInteger(paid) || lines.length > 200 || number.length > 80 || lines.some(l => l.label.length > 300)) reasons.push('Order too large to save');
    if (paid < 0) reasons.push('Discount is more than the sale');
    else if (refund > paid) {
      // Tax is not a sale. Only remove it when the file proves the entire order was refunded.
      const confirms = (heading: string, expected: number) => {
        const col = grid[0]!.findIndex(h => h.trim().toLowerCase() === heading);
        const values = rows.map(r => grid[r]![col]?.trim()).filter(Boolean);
        return values.length > 0 && values.every(v => money(v!, mark) === expected);
      };
      if (shopify && /^refunded amount$/i.test(cell(0, 'refund')) && paid % CENT === 0 && confirms('total', refund) && confirms('taxes', refund - paid)) refund = paid;
      else reasons.push('Refund is more than the sale before tax');
    }
    if (reasons.length) {
      out.problems.push({ row, reason: [number && `Order ${number}`, `Rows: ${rows.map(r => r + 1).join(', ')}`, ...reasons].filter(Boolean).join('. ') }); continue;
    }
    let key = number ? `o:${number}` : `r:${hash(`${date}|${lines.map(l => `${l.label}|${l.qty}|${l.price}`).join('|')}`)}`;
    if (!number) { const n = seen.get(key) ?? 0; seen.set(key, n + 1); key += `#${n}`; }
    out.rows.set(key, rows);
    for (const k of signed) {
      const n = k === 'fee' ? fee : discount;
      if (n && rows.some(r => cell(r, k) !== get(r, k))) (out.minus[k] ??= { orders: 0, example: { order: number, amounts: [n] } }).orders++;
    }
    out.orders.push({ key, order: number, date, lines, postage, discount, refund, fee });
  }
  return out;
}
