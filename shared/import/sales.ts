import { M, parseNumber, type DecimalMark } from '../money.ts';
import { isStored, markAt, type Grid } from './grid.ts';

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
  { role: 'canceled', name: 'Canceled or status', needed: false, hint: 'Yes, Y, true or a date marks a cancellation' },
];
export type SaleColumns = Partial<Record<SaleRole, number>>;

import { resolveColumns, safeColumns } from './sale-columns.ts';
export { resolveColumns, safeColumns, splitRisk, isPrivate, nameAsOrder, guessColumns } from './sale-columns.ts';

/** Attach only possible order numbers, never whole rows or hidden cells. */
export function withNumbers(grid: Grid, read: SalesRead, reading = resolveColumns(grid)) {
  return read.orders.map(o => {
    const numbers = new Set<string>();
    for (const r of read.rows.get(o.key) ?? []) for (const i of reading.numbers) {
      const value = grid[r]![i]?.trim();
      if (value && value.length <= 80 && (!/^name$/i.test(grid[0]![i]!) || /\d/.test(value))) numbers.add(value);
    }
    return { ...o, numbers: [...numbers] };
  });
}

/** The row that shows whether an "Amount" or "Total" is for one item or for the line, or null when the heading is clear or it makes no difference. */
export function unclearPrice(grid: Grid, cols: SaleColumns, mark: DecimalMark, reading = resolveColumns(grid)): { row: number; qty: number; amount: number } | null {
  const col = cols.price ?? cols.total;
  if (col === undefined || cols.qty === undefined || !reading.ambiguousAmount(col)) return null;
  for (let row = 1; row < grid.length; row++) {
    const qty = parseNumber(grid[row]![cols.qty] ?? '', markAt(grid, row, cols.qty, mark)); const amount = money(grid[row]![col] ?? '', markAt(grid, row, col, mark));
    if (qty && qty > M && qty % M === 0 && amount) return { row, qty: qty / M, amount };
  }
  return null;
}

const bare = (text: string) => text.trim().replace(/^(?:CA|NZ|A)?[$£€]|^(?:USD|GBP|CAD|EUR|AUD|NZD)\s*|\s*(?:USD|GBP|CAD|EUR|AUD|NZD|[$£€])$/i, '').trim();
/** Never strip a sign, read a recipe expression, or round a seventh decimal. */
function money(text: string, mark: DecimalMark): number | null {
  const raw = bare(text);
  if (!/^[\d.,]+$/.test(raw) || /[.,]\d{6}\d*[1-9]\d*$/.test(raw)) return null;
  const n = parseNumber(raw, mark);
  return n !== null && n <= 9_000_000 * M ? n : null;
}

/** The mark a number can only have been written with, or null when it shows none or could be either. */
function markShown(t: string): DecimalMark | null {
  const m = /^\d*([.,])(\d+)$/.exec(t);
  if (m) return m[2]!.length === 3 && /^[1-9]\d{0,2}[.,]/.test(t) ? null : m[1] as DecimalMark;
  if (/^\d{1,3}(,\d{3})+\.\d+$|^\d{1,3}(,\d{3}){2,}$/.test(t)) return '.';
  return /^\d{1,3}(\.\d{3})+,\d+$|^\d{1,3}(\.\d{3}){2,}$/.test(t) ? ',' : null;
}
/** The decimal mark of the chosen money and quantity columns. `unclear` is an amount that reads two ways in a file that uses both marks. */
export function salesMark(grid: Grid, cols: SaleColumns): { mark: DecimalMark; unclear: { text: string; point: number; comma: number; money: boolean } | null } {
  const votes = { '.': 0, ',': 0 }; let open: { text: string; point: number; comma: number; money: boolean } | null = null;
  const used = (['price', 'total', 'postage', 'discount', 'fee', 'refund', 'qty'] as const).flatMap((role) => (cols[role] === undefined ? [] : [{ role, c: cols[role] }]));
  for (const { role, c } of used) for (let r = 1; r < grid.length; r++) {
    const text = grid[r]![c]?.trim(); if (!text || !/[.,]/.test(text) || isStored(grid, r, c)) continue;
    const t = role === 'qty' ? text : bare(unsigned(text)); if (!/^[\d.,]+$/.test(t)) continue;
    const shown = markShown(t); if (shown) { votes[shown]++; continue; }
    if (open) continue;
    const point = parseNumber(t, '.'); const comma = parseNumber(t, ',');
    if (point !== null && comma !== null && point !== comma) open = { text, point, comma, money: role !== 'qty' };
  }
  return { mark: votes[','] > votes['.'] ? ',' : '.', unclear: votes[','] && votes['.'] ? open : null };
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
  /** Extra money if identical item rows are line totals rather than one order total. */
  scope: Map<string, number>;
  /** The same amount on every line of an order. Counted once, unless the user says to add them up. */
  repeated: Partial<Record<OrderAmount, Counted>>;
  /** Different amounts on the lines of one order, which were added. */
  added: Partial<Record<OrderAmount, Counted>>;
  /** The file writes every one of these with a minus, so they were read as money taken off. */
  minus: Partial<Record<OrderAmount, Counted>>;
  orders: SaleOrder[];
  canceled: string[];
  unknown: { key: string; column: number; row: number; code: string; date: boolean }[];
  rows: Map<string, number[]>;
  problems: { row: number; reason: string }[];
}
const ON_ORDER: Record<OrderAmount, string> = { postage: 'postage charged', discount: 'discount', fee: 'selling fee', refund: 'refund' };
const kinds = Object.keys(ON_ORDER) as OrderAmount[];

/** "-$2.00", "$-2.00" and "($2.00)" without the sign. Only one is taken off, so "--2" stays unreadable. */
const unsigned = (text: string) => text.replace(/^\((.*)\)$|^([^\d-]*)-\s*/, '$1$2');

const ordinaryStatus = /^(?:(?:part(?:ly|ially)?[ _-]?)?(?:paid|refunded|fulfilled|shipped)|unpaid|unfulfilled|pending|authorized|open|closed|complete|completed|processed|processing|active|sold|delivered|sent|scheduled|on[ _-]hold|success|succeeded|settled|new|restocked|in[ _-]progress)$/i;

/** Group first. Only complete, consistent orders reach the preview. */
export function readSales(grid: Grid, chosen: SaleColumns, order: DateOrder, mark: DecimalMark, addUp: OrderAmount[] = [], whole = false, decisions = new Map<string, boolean>()): SalesRead {
  const out: SalesRead = { scope: new Map(), orders: [], canceled: [], unknown: [], problems: [], repeated: {}, added: {}, minus: {}, rows: new Map() };
  const reading = resolveColumns(grid); const { shopify } = reading;
  const cols = safeColumns(grid, chosen, reading);
  const cell = (r: number, role: SaleRole) => grid[r]?.[cols[role] ?? -1]?.trim() ?? '';
  const markOf = (r: number, role: SaleRole) => markAt(grid, r, cols[role], mark);
  const statuses = new Set(reading.statuses);
  if (cols.canceled !== undefined) statuses.add(cols.canceled);
  const codes = new Map<string, string>();
  const asked = new Set<string>();
  const seen = new Map<string, number>();
  const shopifyName = shopify && /^name$/i.test(cell(0, 'order'));
  const data = grid.map((_, i) => i).filter(i => i && grid[i]!.some(Boolean));
  const valid = (r: number) => !shopifyName || /\d/.test(cell(r, 'order'));
  const priced: SaleRole = cols.price === undefined ? 'total' : 'price';
  // Square writes what comes off a sale with a minus. That is only clear when no ordinary sale in the file has one without.
  // A minus on a fee could also be money given back, so there every sale has to carry a fee.
  const sold = data.filter(r => valid(r) && !/[-(]/.test(cell(r, priced) + cell(r, 'qty')));
  const signed = (['discount', 'fee'] as const).filter(k => sold.every(r => (/[1-9]/.test(cell(r, k)) ? /[-(]/.test(cell(r, k)) : k === 'discount' || cell(r, k) !== '')));
  const get = (r: number, role: SaleRole) => signed.some(k => k === role) || (/^(discount|fee)$/.test(role) && !/[1-9]/.test(cell(r, role))) ? unsigned(cell(r, role)) : cell(r, role);
  // A status can be on a continuation with neither a date nor a number.
  // Don't save the preceding order by itself or guess at extra items.
  let previous: string | number = 0;
  const groups = Map.groupBy(data, r => {
    if (cols.order !== undefined && previous && !get(r, 'order') && !get(r, 'date')) {
      if ([...statuses].some(i => grid[r]![i]?.trim())) return previous;
      return r;
    }
    previous = get(r, 'order') || r;
    return previous;
  });
  for (const [id, rows] of groups) {
    const number = typeof id === 'string' ? id : ''; const row = rows[0]!;
    if (!valid(row)) {
      out.problems.push({ row, reason: `Rows: ${rows.map(r => r + 1).join(', ')}. The order number in Name needs at least one digit` });
      continue;
    }
    const name = number || `row ${row + 1}`;
    const reasons: string[] = []; const lines: SaleLine[] = [];
    const items: number[] = []; const summaries: number[] = [];
    const uncertain: SalesRead['unknown'] = [];
    let date = ''; let canceled = false; let refunded = false;
    for (const r of rows) {
      const label = get(r, 'product'); const raw = get(r, priced);
      const summary = !label && !raw; (summary ? summaries : items).push(r);
      const count = get(r, 'qty');
      const qty = summary || cols.qty === undefined ? M : /^[\d.,]+$/.test(count) && !/[.,]\d{6}\d*[1-9]/.test(count) ? parseNumber(count, markOf(r, 'qty')) : null;
      const day = get(r, 'date');
      if (r !== row && !get(r, 'order') && !day && !summary) reasons.push(`Row ${r + 1}: missing order number and date. Check which sale it belongs to`);
      const back = /[-(]/.test(raw) || (!summary && /[-(]/.test(count)) || kinds.some(k => /[-(]/.test(get(r, k)))
        || (summary && (money(get(r, 'refund'), markOf(r, 'refund')) ?? 0) > 0);
      for (const i of statuses) {
        const value = grid[r]![i]?.trim();
        if (!value || /^(?:no|false|n|not[ _-]?(?:cancell?ed|refunded|void(?:ed)?))$/i.test(value)) continue;
        if (/refund/i.test(value)) refunded = true;
        // "Yes" or a date means canceled under a cancel heading or one picked by hand. Under "Payment status" it may mean paid.
        const dated = Boolean(readDate(value, 'mdy') || readDate(value, 'dmy'));
        const tick = dated || /^(?:yes|y|true)$/i.test(value);
        const own = reading.flags.has(i) || !reading.statuses.includes(i);
        if (tick && !own && /refund/i.test(grid[0]![i]!)) { refunded = true; continue; }
        const clear = /^(?:cancell?ed|cancel|void(?:ed)?)$/i.test(value) || (tick && own)
          || (reading.flags.has(i) && /reason/i.test(grid[0]![i]!) && /^[a-z]+(?: [a-z]+)+$/i.test(value) && !/cancel|void|refund/i.test(value));
        if (!clear) {
          if (!reading.flags.has(i) && ordinaryStatus.test(value)) continue;
          // The key identifies a value within this column without exposing free text.
          const entry = `${i}:${dated ? 'date' : value}`;
          const key = codes.get(entry) ?? `${i}:${r}`;
          codes.set(entry, key);
          const code = !reading.hidden.has(i) && /^(?:[a-z0-9?]{1,3}|true)$/i.test(value) ? value : '';
          uncertain.push({ key, column: i, row: r, code, date: dated });
          if (!decisions.get(key)) continue;
        }
        if (back) reasons.push(`Row ${r + 1}: cancellation only on a row taking something back. It may be partial`);
        else canceled = true;
      }
      if (day) {
        const d = readDate(day, order); // A numbered order has only one sale date.
        if (!d || (date && date !== d)) reasons.push(`Row ${r + 1}: invalid or conflicting date ${day}`);
        else date = d;
      }
      if (summary) continue;
      const price = money(raw, markOf(r, priced));
      if (!label) reasons.push(`Row ${r + 1}: no product name`);
      if (price === null) reasons.push(`Row ${r + 1}: price ${raw || '(blank)'} is ${/[-(]/.test(raw) ? 'below zero' : 'unreadable'}`);
      if (!qty || qty < M || qty % M || qty > 100_000 * M) reasons.push(`Row ${r + 1}: quantity ${get(r, 'qty') || '(blank)'} must be a whole number, 1 or more, up to 100,000`);
      else if (price !== null) lines.push(...(cols.price === undefined ? share(label, qty / M, price) : [{ label, qty: qty / M, price }]));
    }
    // A known cancellation needs no interpretation of the other columns.
    if (!canceled || uncertain.some(q => decisions.has(q.key))) {
      for (const q of uncertain) if (!asked.has(q.key)) { asked.add(q.key); out.unknown.push(q); }
      if (uncertain.some(q => !decisions.has(q.key))) continue;
    }
    if (canceled) { out.canceled.push(name); out.rows.set(`c:${name}`, rows); continue; }
    if (!date) reasons.push('No date');
    if (!items.length) reasons.push('No item and price');
    const amounts = (rs: number[], k: OrderAmount) => rs.flatMap(r => {
      const text = get(r, k); if (!text) return [];
      const value = money(text, markOf(r, k));
      if (value === null || value % CENT) {
        reasons.push(`Row ${r + 1}: ${ON_ORDER[k]} ${text} is ${/[-(]/.test(text) ? 'below zero' : 'not a readable amount in whole cents'}`); return [];
      }
      return [value];
    });
    // Compare the original rows, not the parts produced by cent rounding.
    let extra = 0;
    if (!reasons.length && items.length > 1 && cols[priced] !== undefined && reading.ambiguousAmount(cols[priced])) {
      const total = money(get(items[0]!, priced), markOf(items[0]!, priced));
      if (total && items.every(r => money(get(r, priced), markOf(r, priced)) === total)) {
        extra = lines.reduce((sum, line) => sum + line.qty * line.price, 0) - total;
        if (whole) {
          // No individual prices were supplied. Divide across units without losing a cent.
          const step = total % CENT === 0 ? CENT : 1;
          const qty = lines.reduce((n, l) => n + l.qty, 0);
          const each = Math.floor(total / step / qty);
          let remainder = total / step - each * qty;
          const shared = lines.flatMap(l => {
            const over = Math.min(l.qty, remainder); remainder -= over;
            return share(l.label, l.qty, (each * l.qty + over) * step);
          });
          lines.splice(0, lines.length, ...shared);
        }
      }
    }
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
    if (refunded && !refund && paid > 0) reasons.push('Marked refunded but no refund amount given');
    if (paid < 0) reasons.push('Discount is more than the sale');
    else if (refund > paid) {
      // Tax is not a sale. Only remove it when the file proves the entire order was refunded.
      const confirms = (heading: string, expected: number) => {
        const col = grid[0]!.findIndex(h => h.trim().toLowerCase() === heading);
        const values = rows.flatMap(r => { const v = grid[r]![col]?.trim(); return v ? [money(v, markAt(grid, r, col, mark))] : []; });
        return values.length > 0 && values.every(v => v === expected);
      };
      if (shopify && /^refunded amount$/i.test(cell(0, 'refund')) && paid % CENT === 0 && confirms('total', refund) && confirms('taxes', refund - paid)) refund = paid;
      else reasons.push('Refund is more than the sale before tax');
    }
    if (reasons.length) {
      out.problems.push({ row, reason: [number && `Order ${number}`, `Rows: ${rows.map(r => r + 1).join(', ')}`, ...reasons].filter(Boolean).join('. ') }); continue;
    }
    let key = number ? `o:${number}` : `r:${hash(`${date}|${lines.map(l => `${l.label}|${l.qty}|${l.price}`).join('|')}`)}`;
    if (!number) { const n = seen.get(key) ?? 0; seen.set(key, n + 1); key += `#${n}`; }
    if (extra) out.scope.set(key, extra);
    out.rows.set(key, rows);
    for (const k of signed) {
      const n = k === 'fee' ? fee : discount;
      if (n && rows.some(r => cell(r, k) !== get(r, k))) (out.minus[k] ??= { orders: 0, example: { order: number, amounts: [n] } }).orders++;
    }
    out.orders.push({ key, order: number, date, lines, postage, discount, refund, fee });
  }
  return out;
}
