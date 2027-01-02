import { belowZero, itemsAtEnd, replay, touches, yearOf, type Entry, type EntryCost, type ItemInfo, type Result, type Settings } from '../shared/engine.ts';
import { longDay } from '../shared/edit.ts';
import { cents, M, money, type Currency } from '../shared/money.ts';
import { hash } from '../shared/import/sales.ts';
import { recipeMark, usedOnly } from '../shared/recipe.ts';
import { heldIn, storedYear } from '../shared/schema.ts';
import { amountText, toBase } from '../shared/units.ts';
import { checklist, declaredStarts, yearStatus, yearSum, type CheckInput, type Declared, type Lump } from '../shared/yearend.ts';
import type { CountCheck, Effect, HistoryRow, Item, MonthSum, RecordsOut, Recipe, SaleOut, Shop, State, TraceOut } from '../shared/types.ts';
import type { Db, Row, Value } from './db.ts';

export interface Loaded { entries: Entry[]; infos: ItemInfo[]; settings: Settings; declared: Map<number, Declared>; result: Result }

const caches = new WeakMap<Db, Map<number, { version: number; loaded: Loaded }>>();
const cacheOf = (db: Db) => {
  let m = caches.get(db);
  if (!m) { m = new Map(); caches.set(db, m); }
  return m;
};
const KEEP = 40;

export const forget = (db: Db, shopId: number): void => { cacheOf(db).delete(shopId); };

export function lockedThrough(db: Db, shopId: number): number | null {
  return (db.get('SELECT MAX(year) AS y FROM year_locks WHERE shop_id = ?', shopId)?.y as number | null) ?? null;
}

/** The entries of one day, those recorded after a given one, or every entry. */
export function entriesOf(db: Db, shopId: number, only?: { date: string } | { after: number }): Entry[] {
  const entries: Entry[] = [];
  const on = (t = '') => (!only ? '' : 'date' in only ? ` AND ${t}date = ?` : ` AND ${t}seq > ?`);
  const args = !only ? [shopId] : [shopId, 'date' in only ? only.date : only.after];
  for (const [id, item, date, seq, cost, qty] of db.bulk('id, item_id, date, seq, cost, qty', `price_notes WHERE shop_id = ?${on()}`, args)) {
    entries.push({ key: `n${id}`, date, seq, type: 'price', item, rate: { cost, qty } });
  }
  for (const [id, item, qty, value, pos, date, seq, place] of db.bulk('l.id, l.item_id, l.qty, l.delivered, l.pos, p.date, p.seq, p.place', `purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.shop_id = ? AND p.deleted = 0${on('p.')}`, args)) {
    entries.push({ key: `p${id}`, date, seq: seq + pos / 1000, place: place ?? seq, type: 'purchase', item, qty, value });
  }
  for (const [id, date, seq, place, item, made, uses, incomplete] of db.bulk('id, date, seq, place, product_id, made, uses, incomplete', `batches WHERE shop_id = ? AND deleted = 0${on()}`, args)) {
    entries.push({ key: `b${id}`, date, seq, place: place ?? seq, type: 'batch', item, qty: made * M, uses: usedOnly(JSON.parse(uses)), incomplete: incomplete === 1 });
  }
  // Most sales of a product were sold with the same recipe.
  const recipes = new Map<string, ReturnType<typeof soldWith>>();
  const recipe = (snap: string) => { let r = recipes.get(snap); if (!r) { r = soldWith(snap); recipes.set(snap, r); } return r; };
  for (const [id, item, qty, mode, snap, pos, date, seq, place] of db.bulk('l.id, l.item_id, l.qty, l.mode, l.snap, l.pos, s.date, s.seq, s.place', `sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0${on('s.')}`, args)) {
    entries.push({ key: `s${id}`, date, seq: seq + pos / 1000, place: place ?? seq, type: 'sale', item, qty: qty * M, mode, recipe: snap ? recipe(snap) : null });
  }
  for (const [id, date, seq, place, type, item, qty, value] of db.bulk('id, date, seq, place, type, item_id, qty, value', `moves WHERE shop_id = ? AND deleted = 0${on()}`, args)) {
    const base = { key: `m${id}`, date, seq, item, qty };
    entries.push(type === 'opening' ? { ...base, type: 'opening', value } : { ...base, type, ...(type === 'count' && place === null ? {} : { place: place ?? seq }) });
  }
  return entries;
}

/** How many entries of that day move any of these items, counts left out. */
export function sameDay(db: Db, shopId: number, date: string, items: Set<number>): number {
  return new Set(entriesOf(db, shopId, { date }).filter((e) => e.type !== 'count' && touches(e).some((i) => items.has(i))).map((e) => Math.floor(e.seq))).size;
}

/** Turns the saved records into the plain list of entries the engine reads. */
export function derive(db: Db, shopId: number): Omit<Loaded, 'result'> {
  const entries = entriesOf(db, shopId);
  const infos = db.all('SELECT id, kind FROM items WHERE shop_id = ?', shopId) as unknown as ItemInfo[];
  const shop = db.get('SELECT records_start FROM shops WHERE id = ?', shopId)!;
  const locked = lockedThrough(db, shopId);
  const declared = declaredStarts(lumpsOf(db, shopId));
  const settings: Settings = {
    recordsStart: shop.records_start, declaredYears: new Set(declared.keys()), ...(locked ? { openingFloor: `${locked + 1}-01-01` } : {}),
  };
  // The latest lock holds everything up to its own end. A lock from an earlier version holds nothing.
  const kept = locked ? db.get('SELECT held FROM year_locks WHERE shop_id = ? AND year = ?', shopId, locked)?.held as string | null : null;
  if (kept) { const held = heldIn.safeParse(JSON.parse(kept)); if (held.success) settings.held = held.data; }
  return { entries, infos, settings, declared };
}

const soldWith = (snap: string) => { const r = JSON.parse(snap); return { ...r, uses: usedOnly(r.uses) }; };

export function load(db: Db, shopId: number, fresh = false): Loaded {
  const version = db.get('SELECT version FROM shops WHERE id = ?', shopId)?.version as number;
  const cache = cacheOf(db);
  const hit = cache.get(shopId);
  if (!fresh && hit && hit.version === version) return hit.loaded;
  const d = derive(db, shopId);
  const loaded = { ...d, result: replay(d.infos, d.entries, d.settings) };
  if (!fresh) {
    cache.delete(shopId);
    cache.set(shopId, { version, loaded });
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
  }
  return loaded;
}

/** The ledger with one new sale or batch added by `add`, without reading the rest again. The caller throws the change away afterward. */
export function withOne<T>(db: Db, shopId: number, add: () => T): { out: T; loaded: Loaded } {
  const was = load(db, shopId);
  const after = db.get('SELECT seq FROM shops WHERE id = ?', shopId)!.seq as number;
  const out = add();
  // Starting the records earlier moves the starting stock, so then everything is read again.
  if (db.get('SELECT records_start FROM shops WHERE id = ?', shopId)!.records_start !== was.settings.recordsStart) return { out, loaded: load(db, shopId, true) };
  const entries = [...was.entries, ...entriesOf(db, shopId, { after })];
  return { out, loaded: { ...was, entries, result: replay(was.infos, entries, was.settings) } };
}

export function lumpsOf(db: Db, shopId: number): Lump[] {
  return db.all('SELECT year, kind, value, extra_ok FROM lumps WHERE shop_id = ?', shopId).map((r) => ({ year: r.year, kind: r.kind, value: r.value, extraOk: r.extra_ok === 1 }));
}

export function shopOut(db: Db, shop: Row): Shop {
  return {
    id: shop.id, mark: shop.mark, name: shop.name, currency: shop.currency, units: shop.units, hourly: shop.hourly, autoMake: shop.auto_make === 1,
    sample: shop.sample === 1, recordsStart: shop.records_start, lockedThrough: lockedThrough(db, shop.id),
  };
}

export function itemsOut(db: Db, shopId: number, result: Result): Item[] {
  const priceDates = new Map<number, string>();
  for (const r of db.all(`SELECT item_id, MAX(date) AS d FROM (
      SELECT item_id, date FROM price_notes WHERE shop_id = ?1 UNION ALL
      SELECT l.item_id, p.date FROM purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.shop_id = ?1 AND p.deleted = 0) GROUP BY item_id`, shopId)) priceDates.set(r.item_id, r.d);
  const packs = new Map(db.bulk('l.item_id, l.size, l.unit', 'purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.shop_id = ? AND p.deleted = 0', [shopId], 'p.date, p.seq, l.pos').map(([item, size, unit]) => [item as number, toBase(size, unit)]));
  const buyOf = new Map(db.bulk('id, purchase_id', 'purchase_lines WHERE shop_id = ?', [shopId]).map(([id, buy]) => [`p${id}`, buy as number]));
  const cameFrom = (key = ''): Item['priceFrom'] => (key[0] === 'p' ? { kind: 'purchase', id: buyOf.get(key)! } : key[0] === 'm' ? { kind: 'move', id: Number(key.slice(1)) } : null);
  return db.all('SELECT * FROM items WHERE shop_id = ? ORDER BY name COLLATE NOCASE', shopId).map((r) => {
    const s = result.items.get(r.id);
    return {
      id: r.id, kind: r.kind, name: r.name, dim: r.dim, unit: r.unit, lowAt: r.low_at,
      density: r.dens_w ? { weight: r.dens_w, volume: r.dens_v } : null, price: s?.last ?? null, priceDate: priceDates.get(r.id) ?? null, priceFrom: cameFrom(s?.from), pack: packs.get(r.id) ?? null,
      onHand: s?.q ?? 0, value: s?.v ?? 0, tracked: s?.tracked ?? false, lastCount: s?.lastCount ?? null, known: s?.known ?? false, archived: r.archived === 1,
    };
  });
}

/** `late` is how many records of each product can be worked out now, see Service.unfinished. */
export function recipesOut(db: Db, shopId: number, late = new Map<number, number>()): Recipe[] {
  const lines = new Map<number, Recipe['lines']>();
  for (const l of db.all('SELECT id, recipe_id, item_id, amount, unit FROM recipe_lines WHERE shop_id = ? ORDER BY pos', shopId)) {
    const list = lines.get(l.recipe_id) ?? [];
    list.push({ id: l.id, itemId: l.item_id, amount: l.amount, unit: l.unit });
    lines.set(l.recipe_id, list);
  }
  const waiting = new Map(db.all("SELECT l.item_id, COUNT(*) AS n FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0 AND l.mode = 'none' AND l.item_id IS NOT NULL GROUP BY l.item_id", shopId).map((r) => [r.item_id as number, r.n as number]));
  return db.all('SELECT r.*, i.name FROM recipes r JOIN items i ON i.id = r.product_id WHERE r.shop_id = ? AND r.deleted = 0 ORDER BY i.name COLLATE NOCASE', shopId).map((r) => ({
    id: r.id, productId: r.product_id, name: r.name, makes: r.makes, waste: r.waste, minutes: r.minutes, price: r.price, postage: r.postage,
    feeId: r.fee_id, note: r.note, lines: lines.get(r.id) ?? [], waiting: waiting.get(r.product_id) ?? 0, unfinished: late.get(r.product_id) ?? 0,
  }));
}

/** What one sale comes to. Every place that adds up sales uses this. */
interface Charged { postage_charged: number; postage_paid: number; discount: number; refund: number; fee: number }
function saleSums(sale: Charged, goods: number, cost: number): { total: number; net: number; kept: number } {
  const total = goods + sale.postage_charged - sale.discount; const net = total - sale.refund;
  return { total, net, kept: net - sale.fee - sale.postage_paid - cost };
}
/** The lines of a sale are shown in whole cents, so its cost is the sum of those. */
const lineCost = (c: EntryCost | undefined): number => cents(c?.cost ?? 0);

/** Adds up what each sale cost and kept. Costs come from the replay, everything else from the saved sale. */
export function saleOut(sale: Row, lines: Row[], loaded: Loaded, items: Map<number, Item>): SaleOut {
  const outLines = lines.map((l) => {
    const c = loaded.result.costs.get(`s${l.id}`);
    return {
      id: l.id, itemId: l.item_id, label: l.label || (l.item_id ? items.get(l.item_id)?.name ?? '' : ''), qty: l.qty, price: l.price,
      cost: c?.cost ?? 0, missing: c?.missing ?? true, made: (c?.made ?? 0) / M, waiting: l.mode === 'none' && l.item_id !== null,
      uses: (c?.uses ?? []).map((u) => ({ name: items.get(u.item)?.name ?? '', qty: u.qty, unit: items.get(u.item)?.unit ?? 'each', cost: u.cost })),
    };
  });
  const goods = outLines.reduce((a, l) => a + l.price * l.qty, 0);
  const cost = outLines.reduce((a, l) => a + cents(l.cost), 0);
  const { total, kept } = saleSums(sale as Charged, goods, cost);
  return {
    id: sale.id, date: sale.date, orderNo: sale.order_no, channel: sale.channel, note: sale.note,
    postageCharged: sale.postage_charged, postagePaid: sale.postage_paid, discount: sale.discount, refund: sale.refund,
    fee: sale.fee, feeId: sale.fee_id, feeManual: sale.fee_manual === 1, lines: outLines, total, cost,
    kept, missing: outLines.some((l) => l.missing),
  };
}

export function linesBySale(db: Db, shopId: number, saleIds?: number[]): Map<number, Row[]> {
  const out = new Map<number, Row[]>();
  const rows = saleIds
    ? db.all('SELECT * FROM sale_lines WHERE shop_id = ? AND sale_id IN (SELECT value FROM json_each(?)) ORDER BY pos', shopId, JSON.stringify(saleIds))
    : db.bulk('id, sale_id, item_id, label, qty, price, mode, pos', 'sale_lines WHERE shop_id = ?', [shopId], 'pos').map(([id, sale_id, item_id, label, qty, price, mode, pos]) => ({ id, sale_id, item_id, label, qty, price, mode, pos }));
  for (const l of rows) { const list = out.get(l.sale_id); if (list) list.push(l); else out.set(l.sale_id, [l]); }
  return out;
}

/** Every saved sale in brief, read once for each ledger. */
interface Brief { id: number; date: string; orderNo: string; goods: number; cost: number; net: number; kept: number; missing: boolean; lines: { key: string; item: number | null; qty: number; missing: boolean }[]; charged: Charged }
interface Book { sales: Map<number, Brief>; months?: ReturnType<typeof monthSums> }
const books = new WeakMap<Loaded, Book>();

function briefOf([id, date, orderNo, postage_charged, postage_paid, discount, refund, fee]: any[]): Brief {
  return { id, date, orderNo, goods: 0, cost: 0, net: 0, kept: 0, missing: false, lines: [], charged: { postage_charged, postage_paid, discount, refund, fee } };
}
const BRIEF = 'id, date, order_no, postage_charged, postage_paid, discount, refund, fee';
function settleBrief(b: Brief): Brief { const { net, kept } = saleSums(b.charged, b.goods, b.cost); b.net = net; b.kept = kept; return b; }
function addLine(b: Brief, costs: Map<string, EntryCost>, id: number, item: number | null, qty: number, price: number): void {
  const key = `s${id}`; const c = costs.get(key);
  const missing = c?.missing ?? true;
  b.goods += price * qty; b.cost += lineCost(c); b.missing ||= missing; b.lines.push({ key, item, qty, missing });
}
function bookOf(db: Db, shopId: number, loaded: Loaded): Book {
  let book = books.get(loaded);
  if (book) return book;
  const sales = new Map<number, Brief>();
  for (const r of db.bulk(BRIEF, 'sales WHERE shop_id = ? AND deleted = 0', [shopId], 'id')) sales.set(r[0], briefOf(r));
  for (const [id, sale, item, qty, price] of db.bulk('id, sale_id, item_id, qty, price', 'sale_lines WHERE shop_id = ?', [shopId], 'pos')) {
    const b = sales.get(sale); if (b) addLine(b, loaded.result.costs, id, item, qty, price);
  }
  for (const b of sales.values()) settleBrief(b);
  book = { sales }; books.set(loaded, book);
  return book;
}

function monthSums({ sales }: Book): { months: MonthSum[]; unmatched: number; missing: number; sold: Record<number, number> } {
  const by = new Map<string, MonthSum>();
  const sold: Record<number, number> = {};
  let unmatched = 0; let missing = 0;
  for (const s of sales.values()) {
    const month = s.date.slice(0, 7);
    let m = by.get(month);
    if (!m) { m = { month, orders: 0, items: 0, sales: 0, kept: 0, missing: 0 }; by.set(month, m); }
    for (const l of s.lines) {
      m.items += l.qty;
      if (l.item === null) unmatched++; else sold[l.item] = (sold[l.item] ?? 0) + l.qty;
      if (l.missing) { missing++; m.missing += l.qty; }
    }
    m.orders++; m.sales += s.net; m.kept += s.kept;
  }
  return { months: [...by.values()].sort((a, b) => (a.month < b.month ? 1 : -1)), unmatched, missing, sold };
}

/**
 * Entries from before the first day of records, saved by an earlier version, that do not count the starting stock.
 * Nothing is moved by itself, because that changes figures. A locked year keeps what it has.
 */
export function earlyOut(db: Db, shopId: number, from = '0000', to = '9999'): State['early'] {
  const start = db.get('SELECT records_start FROM shops WHERE id = ?', shopId)!.records_start as string;
  const open = `${(lockedThrough(db, shopId) ?? 0) + 1}`.padStart(4, '0');
  const r = db.get(`SELECT COUNT(*) AS n, MIN(date) AS first FROM (
      SELECT date FROM purchases WHERE shop_id = ?1 AND deleted = 0 UNION ALL SELECT date FROM batches WHERE shop_id = ?1 AND deleted = 0
      UNION ALL SELECT date FROM sales WHERE shop_id = ?1 AND deleted = 0 UNION ALL SELECT date FROM moves WHERE shop_id = ?1 AND deleted = 0 AND type <> 'opening')
    WHERE date < ?2 AND date >= ?3 AND date >= ?4 AND date <= ?5`, shopId, start, open, from, to)!;
  if (!r.n || !db.get("SELECT 1 AS x FROM moves WHERE shop_id = ? AND type = 'opening' AND deleted = 0 AND date > ? LIMIT 1", shopId, r.first)) return null;
  return { entries: r.n, first: r.first };
}

export function stateOut(db: Db, shop: Row, late?: Map<number, number>): State {
  const loaded = load(db, shop.id);
  const book = bookOf(db, shop.id, loaded); const m = (book.months ??= monthSums(book));
  const count = (sql: string) => db.get(sql, shop.id)!.n as number;
  const lastOf = (kind: string) => db.get('SELECT * FROM imports WHERE shop_id = ? AND kind = ? AND undone = 0 ORDER BY id DESC LIMIT 1', shop.id, kind);
  const last = lastOf('recipes'); const sheet = lastOf('sales');
  const detail = last ? (JSON.parse(last.detail) as { recipes: number[]; items: number[]; marks?: string[] }) : null;
  const recipes = recipesOut(db, shop.id, late); const marks = new Map(detail?.marks?.map((m, i) => [detail.recipes[i]!, m]));
  const added = recipes.filter((r) => detail?.recipes.includes(r.id));
  const sold = sheet ? db.get('SELECT COUNT(*) AS n FROM sales WHERE shop_id = ? AND import_id = ? AND deleted = 0', shop.id, sheet.id)!.n as number : 0;
  return {
    shop: shopOut(db, shop), mine: !!db.get('SELECT 1 AS x FROM shops WHERE sample = 0'), items: itemsOut(db, shop.id, loaded.result), recipes,
    fees: db.all('SELECT * FROM fee_sets WHERE shop_id = ? ORDER BY is_default DESC, id', shop.id).map((f) => ({ id: f.id, name: f.name, pct: f.pct, perOrder: f.per_order, perItem: f.per_item, isDefault: f.is_default === 1 })),
    months: m.months, unmatched: m.unmatched, missingCost: m.missing, sold: m.sold,
    counts: {
      sales: count('SELECT COUNT(*) AS n FROM sales WHERE shop_id = ? AND deleted = 0'), purchases: count('SELECT COUNT(*) AS n FROM purchases WHERE shop_id = ? AND deleted = 0'),
      batches: count('SELECT COUNT(*) AS n FROM batches WHERE shop_id = ? AND deleted = 0'), moves: count('SELECT COUNT(*) AS n FROM moves WHERE shop_id = ? AND deleted = 0'),
    },
    lastImport: last && detail ? { id: last.id, recipes: added.length, changed: detail.marks ? added.filter((r) => hash(recipeMark(r)) !== marks.get(r.id)).length : null, materials: detail.items.length, date: last.date } : null,
    early: earlyOut(db, shop.id),
    lastSales: sheet && sold ? { id: sheet.id, sales: sold, date: sheet.date } : null,
  };
}

export function salesPage(db: Db, shopId: number, opts: { offset: number; limit: number; show: string; q: string }): { sales: SaleOut[]; more: boolean; total: number } {
  const loaded = load(db, shopId);
  const items = new Map(itemsOut(db, shopId, loaded.result).map((i) => [i.id, i]));
  const live = 'sales WHERE shop_id = ? AND deleted = 0';
  let where = live; const args: Value[] = [shopId];
  if (opts.show === 'unmatched' || opts.show === 'missing' || opts.q) {
    let ids = [...bookOf(db, shopId, loaded).sales.values()].filter((s) => (opts.show === 'unmatched' ? s.lines.some((l) => l.item === null)
      : opts.show === 'missing' ? s.lines.some((l) => loaded.result.costs.get(l.key)?.missing) : true)).map((s) => s.id);
    if (opts.q) {
      const q = opts.q.toLowerCase(); const hit = (t: unknown) => String(t).toLowerCase().includes(q); const found = new Set<number>();
      for (const [id, no, channel, date, note] of db.bulk('id, order_no, channel, date, note', live, [shopId])) if (hit(no) || hit(channel) || hit(date) || hit(note)) found.add(id);
      for (const [sale, item, label] of db.bulk('sale_id, item_id, label', 'sale_lines WHERE shop_id = ?', [shopId])) if (!found.has(sale) && (hit(label) || (item && hit(items.get(item)?.name ?? '')))) found.add(sale);
      ids = ids.filter((id) => found.has(id));
    }
    where += ' AND id IN (SELECT value FROM json_each(?))'; args.push(JSON.stringify(ids));
  }
  const total = db.get(`SELECT COUNT(*) AS n FROM ${where}`, ...args)!.n as number;
  const page = db.all(`SELECT * FROM ${where} ORDER BY date DESC, seq DESC LIMIT ? OFFSET ?`, ...args, opts.limit, opts.offset);
  const lines = linesBySale(db, shopId, page.map((s) => s.id));
  return { sales: page.map((s) => saleOut(s, lines.get(s.id) ?? [], loaded, items)), more: total > opts.offset + opts.limit, total };
}

export function oneSale(db: Db, shopId: number, id: number, loaded = load(db, shopId)): SaleOut | null {
  const sale = db.get('SELECT * FROM sales WHERE shop_id = ? AND id = ? AND deleted = 0', shopId, id);
  if (!sale) return null;
  return saleOut(sale, linesBySale(db, shopId, [id]).get(id) ?? [], loaded, new Map(itemsOut(db, shopId, loaded.result).map((i) => [i.id, i])));
}

/** `anew` works a locked year out again, instead of giving the figures it was locked with. */
export function recordsOut(db: Db, shopId: number, year: number, today: string, anew = false): RecordsOut {
  const lock = !anew && db.get('SELECT locked, snapshot FROM year_locks WHERE shop_id = ? AND year = ?', shopId, year);
  const locks = db.all('SELECT year FROM year_locks WHERE shop_id = ? ORDER BY year', shopId).map((r) => r.year as number);
  if (lock) {
    const saved = storedYear.safeParse(JSON.parse(lock.snapshot));
    const figures: RecordsOut = saved.success && saved.data.year === year ? saved.data as RecordsOut
      : { ...recordsOut(db, shopId, year, today, true), reworked: true, inconsistent: true };
    return { ...figures, locked: lock.locked, locks, years: yearList(db, shopId, year, today) };
  }
  const loaded = load(db, shopId);
  const lumps = lumpsOf(db, shopId);
  const sum = yearSum(year, loaded.result.years, lumps, loaded.declared);
  const end = `${year}-12-31`;
  const d = loaded;
  // The shelf as it stood on the last day, from the same replay as the totals.
  const shelf = itemsAtEnd(loaded.result, year);
  const items = db.all('SELECT * FROM items WHERE shop_id = ?', shopId);
  const flow = loaded.result.years.get(year);
  const inYear = d.entries.filter((e) => e.type !== 'price' && yearOf(e.date) === year);
  const typed = lumps.filter((l) => l.year === year);
  const empty = inYear.length === 0 && typed.length === 0 && sum.start === 0 && sum.end === 0 && sum.cost === 0;
  const names = (test: (r: Row, q: number, v: number, tracked: boolean, lastCount: string | null) => boolean): string[] =>
    items.filter((r) => { const s = shelf.get(r.id); return s ? test(r, s.q, s.v, s.tracked, s.lastCount) : false; }).map((r) => r.name as string);
  const usedNoPrice = new Set<number>();
  for (const e of inYear) {
    const c = loaded.result.costs.get(e.key);
    if (c?.missing) for (const u of c.uses ?? []) if (!loaded.result.items.get(u.item)?.last) usedNoPrice.add(u.item);
  }
  const month12 = today >= `${year}-12-01`;
  const unfinished = new Set(inYear.flatMap((e) => (e.type === 'batch' && e.incomplete ? [e.item] : [])));
  // Stock on the shelf at the end of the year that counts for less than it cost, or for nothing.
  const unpriced = new Set<number>();
  const kindOf = new Map(items.map((r) => [r.id as number, r.kind as string]));
  for (const [id, s] of shelf) {
    if (!s.unpriced) continue;
    if (kindOf.get(id) === 'material') { unpriced.add(id); continue; }
    // Finished goods get their value from what went into them.
    let made = false;
    for (const e of d.entries) {
      if (e.type !== 'batch' || e.item !== id || e.date > end || !loaded.result.costs.get(e.key)?.missing) continue;
      made = true;
      if (e.incomplete) unfinished.add(id);
      for (const u of e.uses) if (!loaded.result.items.get(u.item)?.last) unpriced.add(u.item);
    }
    if (!made) unpriced.add(id);
  }
  for (const id of unpriced) usedNoPrice.add(id);
  let unmatchedSales = 0; let missingCostSales = 0;
  const soldBy = new Map<string, { name: string; qty: number; sales: number; cost: number; missing: number }>();
  const nameOf = new Map(items.map((r) => [r.id as number, r.name as string]));
  let salesTotal = 0;
  for (const [id, item_id, label, qty, price] of db.bulk('l.id, l.item_id, l.label, l.qty, l.price', 'sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0 AND s.date >= ? AND s.date <= ?', [shopId, `${year}-01-01`, end])) {
    const l = { id, item_id, label, qty, price };
    const c = loaded.result.costs.get(`s${l.id}`);
    if (l.item_id === null) unmatchedSales++;
    if (c?.missing) missingCostSales++;
    const name = l.item_id ? nameOf.get(l.item_id)! : `${l.label} (not matched)`;
    const row = soldBy.get(name) ?? { name, qty: 0, sales: 0, cost: 0, missing: 0 };
    row.qty += l.qty; row.sales += l.qty * l.price; row.cost += c?.cost ?? 0; if (c?.missing) row.missing += l.qty;
    soldBy.set(name, row);
    salesTotal += l.qty * l.price;
  }
  const detailedPurchases = db.get('SELECT COUNT(*) AS n FROM purchases WHERE shop_id = ? AND deleted = 0 AND date >= ? AND date <= ?', shopId, `${year}-01-01`, end)!.n as number;
  const shopStart = db.get('SELECT records_start FROM shops WHERE id = ?', shopId)!.records_start as string;
  const extraOk = typed.some((l) => l.kind === 'purchases' && l.extraOk);
  const input: CheckInput = {
    year, today, sum, empty,
    declared: { start: loaded.declared.get(year)?.value ?? 0, purchases: typed.find((l) => l.kind === 'purchases')?.value, end: typed.find((l) => l.kind === 'closing')?.value },
    hasStart: loaded.declared.has(year) || (flow?.opening ?? 0) !== 0 || (flow?.startValue ?? 0) !== 0 || sum.start !== 0,
    uncounted: month12 ? names((_, q, __, tracked, last) => tracked && q > 0 && (last ?? '') < `${year}-12-01`) : [],
    neverRecorded: names((r, q, _, tracked) => r.kind === 'material' && !tracked && q < 0),
    belowZero: names((r, q, _, tracked) => belowZero(r.kind, { q, tracked })),
    noPrice: [...usedNoPrice].map((id) => nameOf.get(id)!).filter(Boolean), unpricedStock: unpriced.size > 0,
    early: earlyOut(db, shopId, `${year}-01-01`, end)?.entries ?? 0, start: longDay(shopStart),
    unfinished: [...unfinished].map((id) => nameOf.get(id)!).filter(Boolean),
    missingCostSales, unmatchedSales, detailedPurchases, extraOk, itemsEndValue: flow?.endValue ?? sum.end - (sum.lumps.closing ?? 0),
  };
  const checks = checklist(input);
  return {
    year, sum, checks, status: yearStatus(input, checks), lumps: typed, extraOk, locked: null, locks,
    soldBy: [...soldBy.values()].sort((a, b) => b.sales - a.sales),
    stock: items.flatMap((r) => {
      const s = shelf.get(r.id);
      return s && s.q !== 0 && (s.tracked || belowZero(r.kind, s)) ? [{ name: r.name, kind: r.kind, amount: amountText(s.q, r.unit), value: s.v }] : [];
    }).sort((a, b) => b.value - a.value),
    detailedPurchases, years: yearList(db, shopId, year, today), salesTotal,
  };
}

function yearList(db: Db, shopId: number, year: number, today: string): number[] {
  const years = new Set([year, Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1]);
  for (const t of ['sales', 'purchases', 'batches', 'moves']) {
    for (const r of db.all(`SELECT DISTINCT substr(date, 1, 4) AS y FROM ${t} WHERE shop_id = ? AND deleted = 0`, shopId)) years.add(Number(r.y));
  }
  for (const r of db.all('SELECT DISTINCT year FROM lumps WHERE shop_id = ?', shopId)) years.add(r.year);
  return [...years].sort((a, b) => b - a);
}

/** One plain list of everything recorded, newest first. */
const HISTORY: Record<string, [table: string, order: number]> = { purchase: ['purchases', 0], batch: ['batches', 1], sale: ['sales', 2], move: ['moves', 3], price: ['price_notes', 4] };

export function historyOut(db: Db, shopId: number, opts: { type: string; offset: number; limit: number }): { rows: HistoryRow[]; more: boolean } {
  const loaded = load(db, shopId);
  const kinds = Object.keys(HISTORY).filter((t) => !opts.type || opts.type === t);
  if (!kinds.length) return { rows: [], more: false };
  const all = kinds.map((k) => `SELECT '${k}' AS kind, ${HISTORY[k]![1]} AS k, id, date, seq FROM ${HISTORY[k]![0]} WHERE shop_id = ?1${k === 'price' ? '' : ' AND deleted = 0'}`).join(' UNION ALL ');
  const found = db.all(`SELECT kind, id FROM (${all}) ORDER BY date DESC, seq DESC, k, id LIMIT ?2 OFFSET ?3`, shopId, opts.limit + 1, opts.offset);
  const page = found.slice(0, opts.limit);
  const items = new Map(db.all('SELECT id, name, unit, dim FROM items WHERE shop_id = ?', shopId).map((r) => [r.id as number, r]));
  const rows = new Map<string, HistoryRow>();
  const ids = (k: string) => JSON.stringify(page.filter((r) => r.kind === k).map((r) => r.id));
  const of = (k: string) => (page.some((r) => r.kind === k) ? db.all(`SELECT * FROM ${HISTORY[k]![0]} WHERE id IN (SELECT value FROM json_each(?))`, ids(k)) : []);
  const put = (r: HistoryRow) => rows.set(`${r.kind}${r.id}`, r);
  const bought = of('purchase');
  if (bought.length) {
    const by = Map.groupBy(db.all('SELECT * FROM purchase_lines WHERE purchase_id IN (SELECT value FROM json_each(?)) ORDER BY pos', ids('purchase')), (l) => l.purchase_id as number);
    for (const p of bought) {
      const ls = by.get(p.id) ?? [];
      put({ kind: 'purchase', id: p.id, date: p.date, title: ls.map((l) => items.get(l.item_id)?.name).join(', '), detail: p.supplier || `${ls.length} line${ls.length === 1 ? '' : 's'}`, amount: ls.reduce((a, l) => a + l.delivered, 0) });
    }
  }
  for (const b of of('batch')) {
    put({ kind: 'batch', id: b.id, date: b.date, title: items.get(b.product_id)?.name ?? '', detail: b.made ? `${b.made} made` : 'None came out, counted as thrown away', amount: loaded.result.costs.get(`b${b.id}`)?.cost ?? null, missing: loaded.result.costs.get(`b${b.id}`)?.missing ?? false });
  }
  const sold = of('sale');
  if (sold.length) {
    const lines = linesBySale(db, shopId, sold.map((s) => s.id));
    for (const s of sold) {
      const ls = lines.get(s.id) ?? [];
      put({ kind: 'sale', id: s.id, date: s.date, title: ls.map((l) => (l.item_id ? items.get(l.item_id)?.name : l.label)).join(', '), detail: s.order_no ? `Order ${s.order_no}` : `${ls.reduce((a, l) => a + l.qty, 0)} sold`, amount: ls.reduce((a, l) => a + l.qty * l.price, 0) + s.postage_charged - s.discount });
    }
  }
  for (const m of of('move')) {
    const item = items.get(m.item_id);
    put({ kind: 'move', type: m.type, id: m.id, date: m.date, title: item?.name ?? '', detail: amountText(m.qty, item?.unit ?? 'each'), amount: loaded.result.costs.get(`m${m.id}`)?.cost ?? null });
  }
  for (const n of of('price')) {
    const item = items.get(n.item_id);
    put({ kind: 'price', id: n.id, date: n.date, title: item?.name ?? '', detail: `Price set for ${amountText(n.qty, item?.unit ?? 'each')}`, amount: n.cost });
  }
  return { rows: page.map((r) => rows.get(`${r.kind}${r.id}`)!), more: found.length > opts.limit };
}

export function itemTrace(db: Db, shopId: number, itemId: number): TraceOut[] {
  const l = load(db, shopId);
  const traced = replay(l.infos, l.entries, l.settings, itemId).trace;
  const names = new Map(db.all('SELECT id, name FROM items WHERE shop_id = ?', shopId).map((r) => [r.id as number, r.name as string]));
  const saleOf = new Map(db.bulk('id, sale_id, item_id', 'sale_lines WHERE shop_id = ?', [shopId]).map(([id, sale_id, item_id]) => [`s${id}`, { sale_id, item_id }]));
  const buyOf = new Map(db.bulk('id, purchase_id', 'purchase_lines WHERE shop_id = ?', [shopId]).map(([id, buy]) => [`p${id}`, buy as number]));
  const batchOf = new Map(db.all('SELECT id, product_id FROM batches WHERE shop_id = ?', shopId).map((r) => [`b${r.id}`, r]));
  const item = db.get('SELECT i.unit, s.currency FROM items i JOIN shops s ON s.id = i.shop_id WHERE i.id = ?', itemId)!;
  const priceOf = new Map(db.all('SELECT id, cost, qty FROM price_notes WHERE shop_id = ? AND item_id = ?', shopId, itemId).map((r) => [`n${r.id}`, `to ${money(r.cost, item.currency as Currency)} for ${amountText(r.qty, item.unit)}`]));
  return traced.map((t) => {
    const k = t.key[0];
    const ref = k === 's' && !t.key.startsWith('start') ? { kind: 'sale', id: saleOf.get(t.key)!.sale_id as number }
      : k === 'p' ? { kind: 'purchase', id: buyOf.get(t.key)! } : k === 'b' ? { kind: 'batch', id: Number(t.key.slice(1)) } : k === 'm' ? { kind: 'move', id: Number(t.key.slice(1)) } : null;
    const product = k === 'b' ? names.get(batchOf.get(t.key)!.product_id) : k === 's' && ref ? names.get(saleOf.get(t.key)!.item_id) : undefined;
    return { date: t.date, type: t.type, key: t.key, qty: t.qty, value: t.value, onHand: t.q, valueAfter: t.v, ref, label: t.type === 'used' && product ? product : priceOf.get(t.key) ?? '' };
  }).reverse();
}

/** `years` are the ones to compare. `cost` also answers for a year without entries: stock typed for the year before can be used up in it. */
export interface Snapshot { years: Set<number>; cost: (year: number) => number; below: Set<string> }

export function snapshot(db: Db, shopId: number, loaded: Loaded): Snapshot {
  const lumps = lumpsOf(db, shopId);
  const items = db.all('SELECT id, name, kind FROM items WHERE shop_id = ?', shopId);
  const years = new Set([...loaded.result.years.keys(), ...lumps.map((l) => l.year)]);
  // Year end shows the saved figures for these years, even if a past sale now has a cost.
  for (const lock of db.all('SELECT year FROM year_locks WHERE shop_id = ?', shopId)) years.delete(lock.year);
  return {
    years, cost: (y) => yearSum(y, loaded.result.years, lumps, loaded.declared).cost,
    below: new Set(items.filter((r) => { const s = loaded.result.items.get(r.id); return s && belowZero(r.kind, s); }).map((r) => r.name as string)),
  };
}

/**
 * What a change does to costs already worked out. Only sales whose cost moved are looked at closely.
 * `rewritten`: the change may have rewritten saved sales themselves, so those are read again.
 */
export function previewOf(db: Db, shopId: number, change: () => unknown, rewritten: boolean): { out: unknown; after: Loaded; effect: Effect } {
  const was = load(db, shopId); const before = snapshot(db, shopId, was); const book = bookOf(db, shopId, was);
  const out = change();
  const after = load(db, shopId, true);
  const now = rewritten ? bookOf(db, shopId, after).sales : null;
  const changes: NonNullable<Effect['changes']> = []; let costBefore = 0; let costAfter = 0;
  for (const old of book.sales.values()) {
    let cost = 0; let kept: number; let missing = false;
    if (now) {
      const b = now.get(old.id);
      if (!b || b.cost === old.cost) continue;
      ({ cost, kept, missing } = b);
    } else {
      for (const l of old.lines) { const c = after.result.costs.get(l.key); cost += lineCost(c); missing ||= c?.missing ?? true; }
      if (cost === old.cost) continue;
      kept = saleSums(old.charged, old.goods, cost).kept;
    }
    costBefore += old.cost; costAfter += cost;
    changes.push({ id: old.id, date: old.date, order: old.orderNo, before: old.cost, after: cost, keptBefore: old.kept, keptAfter: kept, missing: old.missing || missing });
  }
  return { out, after, effect: { salesChanged: changes.length, changes, costBefore, costAfter, ...effectOf(before, snapshot(db, shopId, after)) } };
}

/**
 * What a count will do, read from the same replay that will keep it. `save` writes the count and gives
 * back its ids. The caller throws the change away afterward.
 */
export function countCheck(db: Db, shopId: number, save: () => number[]): CountCheck {
  const was = load(db, shopId); const before = snapshot(db, shopId, was);
  const ids = save();
  const now = load(db, shopId, true);
  const { years } = effectOf(before, snapshot(db, shopId, now));
  return {
    lines: ids.map((id) => {
      const itemId = db.get('SELECT item_id FROM moves WHERE id = ?', id)!.item_id as number; const c = now.result.costs.get(`m${id}`)!;
      const start = (now.result.inferred.get(itemId)?.qty ?? 0) - (was.result.inferred.get(itemId)?.qty ?? 0);
      return { itemId, expected: (c.expected ?? 0) - start, start, gap: c.gap ?? 0, cost: c.cost, missing: c.missing };
    }),
    total: years.reduce((a, y) => a + y.after - y.before, 0),
    sameDay: ids.length ? sameDay(db, shopId, db.get('SELECT date FROM moves WHERE id = ?', ids[0]!)!.date, new Set(ids.map((id) => db.get('SELECT item_id FROM moves WHERE id = ?', id)!.item_id as number))) : 0,
  };
}

/** What is left on the shelf of everything a batch uses, once it is saved. */
export function leftAfter(loaded: Loaded, batchId: number): Record<number, number> {
  return Object.fromEntries((loaded.result.costs.get(`b${batchId}`)?.uses ?? []).map((u) => [u.item, loaded.result.items.get(u.item)?.q ?? 0]));
}

export function effectOf(before: Snapshot, after: Snapshot): Pick<Effect, 'years' | 'below'> {
  const years = [...new Set([...before.years, ...after.years])].sort();
  return {
    years: years.flatMap((year) => {
      const b = before.cost(year); const a = after.cost(year);
      return a === b ? [] : [{ year, before: b, after: a }];
    }),
    below: [...after.below].filter((n) => !before.below.has(n)),
  };
}
