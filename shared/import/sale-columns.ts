import type { Grid } from './grid.ts';
import type { SaleColumns, SaleRole } from './sales.ts';

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}]/gu, '')
  .replace(/(?:usd|gbp|cad|eur|aud|nzd)$/, '').replace(/amt$/, 'amount');
const status = /status(?:code|text|description)?$|(?:order|sale|payment|financial|transaction|fulfil+ment|refund|invoice|purchase)state$|(?:cancell?ed|cancellation|voided|void)(?:at|date|flag|reason|on)?$/;
const aboutSomeone = /(?:purchased|bought|placed|ordered|paid|requested|created)by|sendto|sentto|mailto|attention|attn|shopper|payer|accountholder|consignee|addressee|contact|member|employee|cashier/;
const person = /(?<!in)person|buyer|customer|client|purchaser|recipient|contact|staff|employee|user|vendor|seller|company|soldto|billing|billto|ship(?:ping)?to(?!tal)|deliver(?:y)?to(?!tal)|addr|street|city|town|county|zip|postcode|postal|province|country|phone|mobile|email|telephone|^tel|fax|card|giftmessage|note|token/;
const named = /^(?:(?:line)?item|product|listing|order)name$/;
export function isPrivate(heading: string): boolean {
  const h = plain(heading);
  return person.test(h) || aboutSomeone.test(h) || (h.includes('name') && h !== 'name' && !named.test(h)) ||
    (h.includes('state') && !status.test(h)) || /^(?:ship(?:ping)?method|ip|ipaddress|first|last|surname|postcode)$/.test(h);
}

const order = /(?:orders?|invoices?|receipts?|tickets?|cart|basket|checkout|booking|confirmation|^po)(?:id|no|nr|num|numbers?|code|key|ref|reference|name)*$|(?:ref|reference)(?:id|no|nr|num|number|code)?$|^(?:sales?|purchase|transaction|web|shop|store|external|online|pos|payment|marketplace|original)?(?:no|nr|num|number|id)$|^(?:sale|purchase|transaction)code$/;
const answer = /^(?:yes|no|y|n|true|false|ok|none|null|n\/?a|-+|paid|unpaid|part(?:ly|ially)? paid|sent|not sent|unsent|requested|not requested|received|delivered|open|closed|new|done|draft|due|overdue|pending|complete|completed|issued|printed|e[- ]?mail(?:ed)?|paper|digital|shipped|fulfilled|unfulfilled|refunded|cancell?ed|void|voided)$/i;
const roles: Record<SaleRole, RegExp> = {
  canceled: status,
  date: /^(?:(?:sale|sales|order|payment|transaction|created|purchase|invoice|paid|sold|receipt|shipping|delivery)?date|createdat|date(?:sold|paid|ordered|created)|soldon|orderedat|paidat|day|datum)$/,
  order,
  product: /^(?:(?:lineitem|item|product|listing)(?:name|title|description)?|title|description|whatsold)$/,
  qty: /^(?:(?:lineitem|item|product|order)?(?:qty|quantity|units|count|pieces)(?:sold)?|numbersold|items|howmany)$/,
  price: /^(?:(?:lineitem|item|unit|sale|selling|product|list)?price(?:each|peritem|perunit)?|each|rate|unitamount)$/,
  total: /^(?:(?:line|lineitem|item|sale|sales|order|gross|net)?(?:total|subtotal|amount)|(?:gross|net)(?:sales?)?|revenue|sales?)$/,
  postage: /^(?:(?:order|total|paid|buyer)?(?:ship|shipping|postage|delivery|freight)(?:method)?(?:costs?|charged?|charges|paid|price|amount|total|fees?|rate)?|(?:fees?|cost)(?:for)?(?:shipping|postage|delivery))$/,
  discount: /^(?:lineitem|order|sale|total|coupon)?discounts?(?:amount|total)?$/,
  refund: /^(?:order|sale|total)?refund(?:s|ed)?(?:amount|total)?$/,
  fee: /^(?!.*(?:checkout|ship|postage|delivery|freight))(?:(?:selling|sales?|transaction|service|processing|payment|platform|marketplace|commission|order|total|listing|card|etsy|square|shopify|paypal|stripe|merchant|seller|online|site|item|finalvalue|other)*fees?(?:amount|total)?|commission)$/,
};
const keys = Object.keys(roles) as SaleRole[];
const plainValue = (s: string) => /^(?:\d{4}[-/.]\d\d?[-/.]\d\d?|\d\d?[-/.]\d\d?[-/.]\d{2,4}|-?[$£€]?\d+(?:[.,]\d+)*|(?=.{1,18}$)(?=.*\d)#?[a-zA-Z\d]+(?:[-_/][a-zA-Z\d]+)*|[A-Z]{1,5})$/.test(s);

/** Only the fields with a defined meaning in a published layout take precedence. */
function layout(h: string[]) {
  const has = (...fields: string[]) => fields.every(f => h.includes(f));
  const shopify = has('createdat', 'financialstatus', 'lineitemname', 'lineitemquantity', 'lineitemprice');
  const fixed: Partial<Record<SaleRole, string>> = shopify ? {
    date: 'createdat', order: 'name', product: 'lineitemname', price: 'lineitemprice', qty: 'lineitemquantity',
    postage: 'shipping', discount: 'discountamount', refund: 'refundedamount', canceled: 'cancelledat',
  } : has('transactionid','grosssales','item','qty','date','netsales') ? {
    date: 'date', product: 'item', order: 'transactionid', total: 'grosssales', qty: 'qty', discount: 'discounts',
  } : has('saledate','orderid','itemname','quantity','price','ordershipping') ? {
    date: 'saledate', order: 'orderid', product: 'itemname', qty: 'quantity', price: 'price', postage: 'ordershipping', discount: 'discountamount',
  } : {};
  return { shopify, fixed };
}

interface Question { role: SaleRole; columns: number[]; row: number }
/** One reading serves the pickers, saved choices, order checks and parser. Never sample only the first row. */
export function resolveColumns(grid: Grid) {
  const head = grid[0] ?? []; const h = head.map(plain); const rows = grid.slice(1);
  const { shopify, fixed } = layout(h);
  const candidates = new Map<SaleRole, number[]>(); const hidden = new Set<number>(); const answers = new Set<number>();
  const flags = new Set<number>();
  const allowed = (i: number, role: SaleRole) => h[i] !== undefined && !hidden.has(i) && (h[i] !== 'name' || role === 'order');
  head.forEach((heading, i) => {
    const word = h[i]!;
    if (isPrivate(heading) || (word === 'name' && !shopify)) { hidden.add(i); return; }
    const role = word === 'name' || heading.trim() === '#' ? 'order' : keys.find(k => roles[k].test(word));
    if (role === 'canceled' && /cancel|void/.test(word)) flags.add(i);
    const values = rows.map(r => r[i]?.trim() ?? '').filter(Boolean);
    if (!role) { if (!values.length || !values.every(plainValue)) hidden.add(i); return; }
    if (role === 'order' && word !== 'name' && values.length && values.every(v => answer.test(v))) { answers.add(i); return; }
    const list = candidates.get(role) ?? []; list.push(i); candidates.set(role, list);
  });
  const cols: SaleColumns = {}; const questions: Question[] = [];
  const choices = (role: SaleRole) => {
    const all = candidates.get(role) ?? []; const exact = all.filter(i => h[i] === fixed[role]);
    return exact.length ? exact : all;
  };
  for (const role of keys) {
    const columns = choices(role); const i = columns[0]; if (i === undefined) continue;
    if (role === 'total' && candidates.has('price')) continue;
    // Status fields complement one another. A cancellation in any of them counts.
    const row = rows.findIndex(r => columns.some(j => (r[j] ?? '').trim() !== (r[i] ?? '').trim()));
    if (row >= 0 && role !== 'canceled') { questions.push({ role, columns, row: row + 1 }); continue; }
    // An informal reference is also used for other things. Ask before splitting repeated codes.
    if (role === 'order' && !fixed.order && !/^(order ?(id|no\.?|number|#|name)|(?:receipt|sale|transaction) ?(?:id|no\.?|number|#)|order)$/i.test(head[i]!.trim()) && columns.length === 1) continue;
    cols[role] = i;
  }
  const shipping = (i: number) => /ship|postage|delivery|freight/.test(h[i]!);
  const ambiguousAmount = (i: number) => fixed.total !== h[i] && roles.total.test(h[i]!) && !/^(?:line|item)/.test(h[i]!);
  return { cols, questions, hidden, answers, allowed, shopify, fixed, flags, shipping, ambiguousAmount,
    statuses: candidates.get('canceled') ?? [], numbers: candidates.get('order') ?? [], joins: choices('order') };
}
export const guessColumns = (head: string[]) => resolveColumns([head]).cols;
export function safeColumns(grid: Grid, chosen: SaleColumns, reading = resolveColumns(grid)): SaleColumns {
  const cols: SaleColumns = {};
  for (const role of keys) {
    const i = chosen[role];
    if (i !== undefined && reading.allowed(i, role) && !(role === 'order' && reading.answers.has(i))) cols[role] = i;
  }
  return cols;
}
export function nameAsOrder(head: string[], cols: SaleColumns) {
  const i = head.findIndex(s => plain(s) === 'name');
  return i >= 0 && !layout(head.map(plain)).shopify && cols.order === undefined && cols.product !== i ? i : null;
}
export function splitRisk(grid: Grid, cols: SaleColumns, reading = resolveColumns(grid)): string | undefined {
  const head = grid[0] ?? []; const name = nameAsOrder(head, cols);
  const unused = reading.joins.filter(i => !Object.values(cols).includes(i));
  if (name !== null) unused.push(name);
  for (const i of unused) {
    const seen = new Map<string, string>();
    for (const row of grid.slice(1)) {
      const value = row[i]?.trim(); if (!value) continue;
      const selected = row[cols.order ?? -1]?.trim() ?? '';
      if (seen.has(value) && (!selected || selected !== seen.get(value))) return head[i];
      seen.set(value, selected);
    }
  }
  return undefined;
}
