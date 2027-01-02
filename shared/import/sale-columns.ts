import type { Grid } from './grid.ts';
import type { SaleColumns, SaleRole } from './sales.ts';

const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}]/gu, '')
  .replace(/(?:usd|gbp|cad|eur|aud|nzd)$/, '').replace(/amt$/, 'amount');
// Keep number marks in the role key, but never let one break a privacy word.
const roleKey = (s: string) => plain(s.normalize('NFKC').replace(/#/g, 'number').replace(/p\s*&\s*p/i, 'pnp')).replace(/^(?:txn|trans)(?=id|no|number|code|ref|date|fee|status|$)/, 'transaction');
const amountCell = (v: string) => /^[(+\-\s$£€]*\d[\d.,\s]*[)$£€]?$/.test(v);
// A policy or a fee is not evidence that an order was canceled.
// Charge, cost or price in the heading does not by itself turn a cancel flag into an amount.
const flag = (heading: string, values: string[] = []) => {
  const h = plain(heading);
  if (!(/cancel|(?<!a)void/.test(h) || /\bvoid/i.test(heading))) return false;
  if (/fees?|amount|policy|penalty|rate$|percent|total/.test(h) || /%|\brate\b/i.test(heading)) return false;
  const filled = values.map(v => v.trim()).filter(Boolean);
  if (/cost|price|charge/.test(h) && filled.length > 0 && filled.every(amountCell)) return false;
  return true;
};
const status = /status(?:code|text|description)?$|(?:order|sale|payment|financial|transaction|fulfil+ment|refund|invoice|purchase)state$/;
const aboutSomeone = /(?:purchased|bought|placed|ordered|paid|requested|created)by|sendto|sentto|mailto|giftfor|collectedby|instagram|guest|shippinglabel|attention|attn|shopper|payer|accountholder|consignee|addressee|contact|member|employee|cashier/;
const person = /(?<!in)person|buyer|customer|client|purchaser|recipient|contact|staff|employee|user|vendor|seller|company|soldto|billing|billto|ship(?:ping)?to(?!tal)|deliver(?:y)?to(?!tal)|addr|street|city|town|county|zip|postcode|postal|province|country|phone|mobile|email|telephone|^tel|fax|card|giftmessage|note|token/;
const sellingFee = /^(?:(?:credit|debit)?card(?:processing|transaction)?|cc|contactless|seller|vendor)fees?(?:amount|total)?$/;
const named = /^(?:(?:line)?item|product|listing|order)name$/;
export function isPrivate(heading: string): boolean {
  const h = plain(heading);
  if (flag(heading) && !/name|address|email|phone|card|contact|street|zip|postcode|note|message/.test(h)) return false;
  if (sellingFee.test(h) || /^(?:purchaseref(?:erence)?|(?:shipping|postage|delivery)paidbybuyer)$/.test(h)) return false;
  return person.test(h) || aboutSomeone.test(h) || (h.includes('name') && h !== 'name' && !named.test(h)) ||
    (h.includes('state') && !status.test(h)) || /^(?:ship(?:ping)?method|ip|ipaddress|first|last|surname|postcode)$/.test(h);
}

const order = /(?:dockets?|orders?|invoices?|receipts?|tickets?|cart|basket|checkout|booking|confirmation|^po)(?:id|no|nr|num|numbers?|code|key|ref|reference|name)*$|(?:ref|reference)(?:id|no|nr|num|number|code)?$|^(?:job|sales?|purchase|transaction|web|shop|store|external|online|pos|payment|marketplace|original)?(?:no|nr|num|number|id)$|^(?:sale|purchase|transaction)code$|^transaction$/;
const answer = /^(?:yes|no|y|n|true|false|ok|none|null|n\/?a|-+|paid|unpaid|part(?:ly|ially)? paid|sent|not sent|unsent|requested|not requested|received|delivered|open|closed|new|done|draft|due|overdue|pending|complete|completed|issued|printed|e[- ]?mail(?:ed)?|paper|digital|shipped|fulfilled|unfulfilled|refunded|cancell?ed|void|voided)$/i;
const roles: Record<SaleRole, RegExp> = {
  canceled: status,
  date: /^(?:(?:sale|sales|order|payment|transaction|created|purchase|invoice|paid|sold|receipt|shipping|delivery|market|show|fair|event|completed)?date|createdat|date(?:sold|paid|ordered|created|completed|time|ofsale|oforder|ddmmyyyy|mmddyyyy|yyyymmdd)|soldon|orderedat|paidat|day|datum)$/,
  order,
  product: /^(?:(?:lineitem|item|product|listing)(?:name|title|description)?|title|description|whatsold)$/,
  qty: /^(?:(?:lineitem|item|product|order)?(?:qty|quantity|units|count|pieces)(?:sold)?|(?:no|number)ofitems|pcs|numbersold|items|howmany)$/,
  price: /^(?:(?:lineitem|item|unit|sale|selling|product|list)?price(?:each|peritem|perunit)?|each|rate|unitamount)$/,
  total: /^(?:(?:line|lineitem|itemitem|item|sale|sales|gross|net)?(?:total|subtotal|amount)|(?:gross|net)(?:sales?)?|revenue|sales?)$/,
  postage: /^(?:(?:shipping|postage|delivery)paidbybuyer|shipping(?:and)?handling|postage(?:and)?pack(?:ag)?ing|pnp|(?:order|total|paid|buyer)?(?:ship|shipping|postage|delivery|freight)(?:method)?(?:costs?|charged?|charges|income|paid|price|amount|total|fees?|rate)?|(?:fees?|cost)(?:for)?(?:shipping|postage|delivery))$/,
  discount: /^(?:coupon|moneyoff|discountgiven)$|^(?:lineitem|order|sale|total|coupon)?discounts?(?:amount|total)?$/,
  refund: /^amountrefunded$|^(?:order|sale|total)?refund(?:s|ed)?(?:amount|total)?$/,
  fee: /^(?!.*(?:checkout|ship|postage|delivery|freight))(?:(?:ebay|amazon|depop|folksy|faire|consignment|bank|sumup|zettle|afterpay|booth|stall|(?:offsite)?ads?|regulatory|selling|sales?|transaction|service|processing|payment|platform|marketplace|commission|order|total|listing|etsy|square|shopify|paypal|stripe|merchant|seller|online|site|item|finalvalue|other)*fees?(?:amount|total|paid|charged)?|commission)$/,
};
// These amounts can instead be taxes, counts, payment methods or codes.
const possibleAmounts = new Map<string, SaleRole>([['promo','discount'], ['voucher','discount'], ['returns','refund'], ['feestaxes','fee']]);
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
  const head = grid[0] ?? []; const h = head.map(roleKey); const rows = grid.slice(1);
  const { shopify, fixed } = layout(h);
  const candidates = new Map<SaleRole, number[]>(); const hidden = new Set<number>(); const answers = new Set<number>();
  const flags = new Set<number>(); const statusOnly = new Set<number>();
  const amounts = new Set<number>(); const rates = new Set<number>();
  const isMoney = (role: SaleRole) => ['price','total','postage','discount','refund','fee'].includes(role);
  const orderTotal = (i: number) => /^order(?:total|subtotal|amount)$/.test(h[i]!);
  const allowed = (i: number, role: SaleRole) => h[i] !== undefined && !hidden.has(i) && (h[i] !== 'name' || role === 'order')
    && (role === 'canceled' || !statusOnly.has(i))
    && !(role === 'price' && orderTotal(i))
    && !(isMoney(role) && (rates.has(i) || order.test(h[i]!)));
  head.forEach((heading, i) => {
    const word = h[i]!;
    const values = rows.map(r => r[i]?.trim() ?? '').filter(Boolean);
    const percent = /[%％٪﹪]|percent|pct/i;
    if (percent.test(heading) || values.some(v => /[%％٪﹪]/.test(v))) rates.add(i);
    if (values.some(v => /^[(+\-\s$£€]*\d[\d.,\s]*[)$£€]?$/.test(v))) amounts.add(i);
    if (flag(heading, values)) flags.add(i);
    if (isPrivate(heading) || (plain(heading) === 'name' && (!shopify || word !== 'name'))) { hidden.add(i); return; }
    const role = flags.has(i) ? 'canceled' : word === 'name' ? 'order' : sellingFee.test(word) ? 'fee' : keys.find(k => roles[k].test(word));
    if (role === 'canceled') {
      // A person may be named in a 'Canceled by' field. Never offer their text.
      if (/(?:cancel(?:l?ed)?|void(?:ed)?)by$/.test(word) && !values.every(v => answer.test(v) || plainValue(v))) { hidden.add(i); return; }
      statusOnly.add(i);
    }
    if (role && isMoney(role) && rates.has(i)) { amounts.add(i); return; }
    if (!role) {
      if (!values.length || !values.every(plainValue)) {
        if (values.length && values.every(v => plainValue(v) || answer.test(v) || /^[a-z?]$/i.test(v)
          || /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z| ?[+-]\d\d:?\d\d)?$/.test(v))) statusOnly.add(i);
        else hidden.add(i);
      }
      return;
    }
    if (role === 'order' && word !== 'name' && values.length && values.every(v => answer.test(v))) { answers.add(i); return; }
    if (isMoney(role)) amounts.add(i);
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
    if (role === 'order' && !fixed.order && !/^(?:order(?: ?(?:id|no\.?|number|#|name))?|(?:receipt|sale|transaction|txn|trans) ?(?:id|no\.?|number|#)|txn|trans)$/i.test(head[i]!.normalize('NFKC').trim()) && columns.length === 1) continue;
    cols[role] = role === 'total' ? columns.find(j => /^(line|item)/.test(h[j]!)) ?? i : i;
  }
  for (const [i, word] of h.entries()) {
    const role = possibleAmounts.get(word);
    if (!role || candidates.has(role) || !amounts.has(i) || !allowed(i, role)) continue;
    const row = rows.findIndex(r => /[1-9]/.test(r[i] ?? ''));
    if (row < 0) continue;
    const question = questions.find(q => q.role === role);
    if (question) question.columns.push(i);
    else questions.push({ role, columns: [i], row: row + 1 });
  }
  const shipping = (i: number) => /ship|postage|delivery|freight/.test(h[i]!);
  const ambiguousAmount = (i: number) => fixed.total !== h[i] && !roles.price.test(h[i]!) && !/^(?:line|item)/.test(h[i]!);
  // Check a cancellation even if its text is too private for a picker.
  const statuses = [...new Set([...(candidates.get('canceled') ?? []), ...flags])];
  const unused = (selected: SaleColumns) => {
    const used = new Set([...Object.values(selected), ...statuses]);
    return head.map((_, i) => i).filter(i => !used.has(i)).sort((a,b) => Number(amounts.has(b)) - Number(amounts.has(a)));
  };
  return { cols, questions, amounts, hidden, answers, allowed, shopify, fixed, flags, statusOnly, shipping, orderTotal, unused, rates, ambiguousAmount,
    statuses, numbers: candidates.get('order') ?? [], joins: choices('order') };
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
