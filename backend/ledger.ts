import { belowZero, itemsAtEnd, replay, touches, yearOf, type Entry, type ItemInfo, type Result, type Settings } from '../shared/engine.ts';
import { longDay } from '../shared/edit.ts';
import { cents, M, money, type Currency } from '../shared/money.ts';
import { hash } from '../shared/import/sales.ts';
import { recipeMark, usedOnly } from '../shared/recipe.ts';
import { heldIn, storedYear } from '../shared/schema.ts';
import { amountText, toBase } from '../shared/units.ts';
import { checklist, declaredStarts, yearStatus, yearSum, type CheckInput, type Declared, type Lump } from '../shared/yearend.ts';
import type { CountCheck, Effect, HistoryRow, Item, MonthSum, RecordsOut, Recipe, SaleOut, Shop, State, TraceOut } from '../shared/types.ts';
import type { Db, Row } from './db.ts';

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

/** The entries of one day, or of every day. */
export function entriesOf(db: Db, shopId: number, date?: string): Entry[] {
  const entries: Entry[] = [];
  const on = (col: string) => (date === undefined ? '' : ` AND ${col} = ?`); const args = date === undefined ? [shopId] : [shopId, date];
  const at = (r: Row) => ({ place: (r.place ?? r.seq) as number });
  for (const r of db.all(`SELECT id, item_id, date, seq, cost, qty FROM price_notes WHERE shop_id = ?${on('date')}`, ...args)) {
    entries.push({ key: `n${r.id}`, date: r.date, seq: r.seq, type: 'price', item: r.item_id, rate: { cost: r.cost, qty: r.qty } });
  }
  for (const r of db.all(`SELECT l.id, l.item_id, l.qty, l.delivered, l.pos, p.date, p.seq, p.place FROM purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.shop_id = ? AND p.deleted = 0${on('p.date')}`, ...args)) {
    entries.push({ key: `p${r.id}`, date: r.date, seq: r.seq + r.pos / 1000, ...at(r), type: 'purchase', item: r.item_id, qty: r.qty, value: r.delivered });
  }
  for (const r of db.all(`SELECT id, date, seq, place, product_id, made, uses, incomplete FROM batches WHERE shop_id = ? AND deleted = 0${on('date')}`, ...args)) {
    entries.push({ key: `b${r.id}`, date: r.date, seq: r.seq, ...at(r), type: 'batch', item: r.product_id, qty: r.made * M, uses: usedOnly(JSON.parse(r.uses)), incomplete: r.incomplete === 1 });
  }
  for (const r of db.all(`SELECT l.id, l.item_id, l.qty, l.mode, l.snap, l.pos, s.date, s.seq, s.place FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0${on('s.date')}`, ...args)) {
    entries.push({ key: `s${r.id}`, date: r.date, seq: r.seq + r.pos / 1000, ...at(r), type: 'sale', item: r.item_id, qty: r.qty * M, mode: r.mode, recipe: r.snap ? soldWith(r.snap) : null });
  }
  for (const r of db.all(`SELECT id, date, seq, place, type, item_id, qty, value FROM moves WHERE shop_id = ? AND deleted = 0${on('date')}`, ...args)) {
    const base = { key: `m${r.id}`, date: r.date, seq: r.seq, item: r.item_id, qty: r.qty };
    entries.push(r.type === 'opening' ? { ...base, type: 'opening', value: r.value } : { ...base, type: r.type, ...(r.type === 'count' && r.place === null ? {} : at(r)) });
  }
  return entries;
}

/** How many entries of that day move any of these items, counts left out. */
export function sameDay(db: Db, shopId: number, date: string, items: Set<number>): number {
  return new Set(entriesOf(db, shopId, date).filter((e) => e.type !== 'count' && touches(e).some((i) => items.has(i))).map((e) => Math.floor(e.seq))).size;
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
  const packs = new Map(db.all('SELECT l.item_id, l.size, l.unit FROM purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.shop_id = ? AND p.deleted = 0 ORDER BY p.date, p.seq, l.pos', shopId).map((r) => [r.item_id as number, toBase(r.size, r.unit)]));
  const buyOf = new Map(db.all('SELECT id, purchase_id FROM purchase_lines WHERE shop_id = ?', shopId).map((r) => [`p${r.id}`, r.purchase_id as number]));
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
  const total = goods + sale.postage_charged - sale.discount;
  // The lines are shown in whole cents, so the total is the sum of those.
  const cost = outLines.reduce((a, l) => a + cents(l.cost), 0);
  return {
    id: sale.id, date: sale.date, orderNo: sale.order_no, channel: sale.channel, note: sale.note,
    postageCharged: sale.postage_charged, postagePaid: sale.postage_paid, discount: sale.discount, refund: sale.refund,
    fee: sale.fee, feeId: sale.fee_id, feeManual: sale.fee_manual === 1, lines: outLines, total, cost,
    kept: total - sale.refund - sale.fee - sale.postage_paid - cost, missing: outLines.some((l) => l.missing),
  };
}

export function linesBySale(db: Db, shopId: number, saleIds?: number[]): Map<number, Row[]> {
  const out = new Map<number, Row[]>();
  const rows = saleIds
    ? saleIds.flatMap((id) => db.all('SELECT * FROM sale_lines WHERE shop_id = ? AND sale_id = ? ORDER BY pos', shopId, id))
    : db.all('SELECT id, sale_id, item_id, label, qty, price, mode, pos FROM sale_lines WHERE shop_id = ? ORDER BY pos', shopId);
  for (const l of rows) { const list = out.get(l.sale_id); if (list) list.push(l); else out.set(l.sale_id, [l]); }
  return out;
}

function monthSums(db: Db, shopId: number, loaded: Loaded): { months: MonthSum[]; unmatched: number; missing: number; sold: Record<number, number> } {
  const by = new Map<string, MonthSum>();
  const lines = linesBySale(db, shopId);
  const sold: Record<number, number> = {};
  let unmatched = 0; let missing = 0;
  for (const s of db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0', shopId)) {
    const month = s.date.slice(0, 7) as string;
    let m = by.get(month);
    if (!m) { m = { month, orders: 0, items: 0, sales: 0, kept: 0, missing: 0 }; by.set(month, m); }
    let goods = 0; let cost = 0;
    for (const l of lines.get(s.id) ?? []) {
      goods += l.price * l.qty; m.items += l.qty;
      const c = loaded.result.costs.get(`s${l.id}`);
      cost += cents(c?.cost ?? 0);
      if (l.item_id === null) unmatched++; else sold[l.item_id] = (sold[l.item_id] ?? 0) + l.qty;
      if (c?.missing ?? true) { missing++; m.missing += l.qty; }
    }
    const total = goods + s.postage_charged - s.discount;
    m.orders++;
    m.sales += total - s.refund;
    m.kept += total - s.refund - s.fee - s.postage_paid - cost;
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
  const m = monthSums(db, shop.id, loaded);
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
  let rows = db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0 ORDER BY date DESC, seq DESC', shopId);
  if (opts.show === 'unmatched' || opts.show === 'missing' || opts.q) {
    const lines = linesBySale(db, shopId);
    const q = opts.q.toLowerCase();
    rows = rows.filter((s) => {
      const ls = lines.get(s.id) ?? [];
      if (opts.show === 'unmatched' && !ls.some((l) => l.item_id === null)) return false;
      if (opts.show === 'missing' && !ls.some((l) => loaded.result.costs.get(`s${l.id}`)?.missing)) return false;
      if (q && ![s.order_no, s.channel, s.date, s.note, ...ls.flatMap((l) => [l.label, l.item_id ? items.get(l.item_id)?.name ?? '' : ''])].some((t) => String(t).toLowerCase().includes(q))) return false;
      return true;
    });
  }
  const page = rows.slice(opts.offset, opts.offset + opts.limit);
  const lines = linesBySale(db, shopId, page.map((s) => s.id));
  return { sales: page.map((s) => saleOut(s, lines.get(s.id) ?? [], loaded, items)), more: rows.length > opts.offset + opts.limit, total: rows.length };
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
  for (const l of db.all('SELECT l.id, l.item_id, l.label, l.qty, l.price FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0 AND s.date >= ? AND s.date <= ?', shopId, `${year}-01-01`, end)) {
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
export function historyOut(db: Db, shopId: number, opts: { type: string; offset: number; limit: number }): { rows: HistoryRow[]; more: boolean } {
  const loaded = load(db, shopId);
  const items = new Map(db.all('SELECT id, name, unit, dim FROM items WHERE shop_id = ?', shopId).map((r) => [r.id as number, r]));
  const rows: (HistoryRow & { seq: number })[] = [];
  const want = (t: string) => !opts.type || opts.type === t;
  if (want('purchase')) {
    const lines = db.all('SELECT * FROM purchase_lines WHERE shop_id = ? ORDER BY pos', shopId);
    const by = Map.groupBy(lines, (l) => l.purchase_id as number);
    for (const p of db.all('SELECT * FROM purchases WHERE shop_id = ? AND deleted = 0', shopId)) {
      const ls = by.get(p.id) ?? [];
      rows.push({ kind: 'purchase', id: p.id, date: p.date, seq: p.seq, title: ls.map((l) => items.get(l.item_id)?.name).join(', '), detail: p.supplier || `${ls.length} line${ls.length === 1 ? '' : 's'}`, amount: ls.reduce((a, l) => a + l.delivered, 0) });
    }
  }
  if (want('batch')) for (const b of db.all('SELECT * FROM batches WHERE shop_id = ? AND deleted = 0', shopId)) {
    rows.push({ kind: 'batch', id: b.id, date: b.date, seq: b.seq, title: items.get(b.product_id)?.name ?? '', detail: b.made ? `${b.made} made` : 'None came out, counted as thrown away', amount: loaded.result.costs.get(`b${b.id}`)?.cost ?? null, missing: loaded.result.costs.get(`b${b.id}`)?.missing ?? false });
  }
  if (want('sale')) {
    const lines = linesBySale(db, shopId);
    for (const s of db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0', shopId)) {
      const ls = lines.get(s.id) ?? [];
      rows.push({ kind: 'sale', id: s.id, date: s.date, seq: s.seq, title: ls.map((l) => (l.item_id ? items.get(l.item_id)?.name : l.label)).join(', '), detail: s.order_no ? `Order ${s.order_no}` : `${ls.reduce((a, l) => a + l.qty, 0)} sold`, amount: ls.reduce((a, l) => a + l.qty * l.price, 0) + s.postage_charged - s.discount });
    }
  }
  if (want('move')) for (const m of db.all('SELECT * FROM moves WHERE shop_id = ? AND deleted = 0', shopId)) {
    const item = items.get(m.item_id);
    rows.push({ kind: 'move', type: m.type, id: m.id, date: m.date, seq: m.seq, title: item?.name ?? '', detail: amountText(m.qty, item?.unit ?? 'each'), amount: loaded.result.costs.get(`m${m.id}`)?.cost ?? null });
  }
  if (want('price')) for (const n of db.all('SELECT * FROM price_notes WHERE shop_id = ?', shopId)) {
    const item = items.get(n.item_id);
    rows.push({ kind: 'price', id: n.id, date: n.date, seq: n.seq, title: item?.name ?? '', detail: `Price set for ${amountText(n.qty, item?.unit ?? 'each')}`, amount: n.cost });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.seq - a.seq));
  return { rows: rows.slice(opts.offset, opts.offset + opts.limit).map(({ seq: _, ...r }) => r), more: rows.length > opts.offset + opts.limit };
}

export function itemTrace(db: Db, shopId: number, itemId: number): TraceOut[] {
  const l = load(db, shopId);
  const traced = replay(l.infos, l.entries, l.settings, itemId).trace;
  const names = new Map(db.all('SELECT id, name FROM items WHERE shop_id = ?', shopId).map((r) => [r.id as number, r.name as string]));
  const saleOf = new Map(db.all('SELECT id, sale_id, item_id FROM sale_lines WHERE shop_id = ?', shopId).map((r) => [`s${r.id}`, r]));
  const buyOf = new Map(db.all('SELECT id, purchase_id FROM purchase_lines WHERE shop_id = ?', shopId).map((r) => [`p${r.id}`, r.purchase_id as number]));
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
type SaleFigures = Pick<SaleOut, 'id' | 'date' | 'orderNo' | 'cost' | 'kept' | 'missing'>;
export interface Snapshot { sales: Map<number, SaleFigures>; years: Set<number>; cost: (year: number) => number; below: Set<string> }

export function snapshot(db: Db, shopId: number, loaded: Loaded): Snapshot {
  const lumps = lumpsOf(db, shopId);
  const sales = new Map<number, SaleFigures>(); const lines = linesBySale(db, shopId);
  const labels = new Map<number, Item>(); // Names of materials are not used in this comparison.
  for (const row of db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0', shopId)) {
    const { id, date, orderNo, cost, kept, missing } = saleOut(row, lines.get(row.id) ?? [], loaded, labels);
    sales.set(id, { id, date, orderNo, cost, kept, missing });
  }
  const items = db.all('SELECT id, name, kind FROM items WHERE shop_id = ?', shopId);
  const years = new Set([...loaded.result.years.keys(), ...lumps.map((l) => l.year)]);
  // Year end shows the saved figures for these years, even if a past sale now has a cost.
  for (const lock of db.all('SELECT year FROM year_locks WHERE shop_id = ?', shopId)) years.delete(lock.year);
  return {
    sales, years, cost: (y) => yearSum(y, loaded.result.years, lumps, loaded.declared).cost,
    below: new Set(items.filter((r) => { const s = loaded.result.items.get(r.id); return s && belowZero(r.kind, s); }).map((r) => r.name as string)),
  };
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

export function effectOf(before: Snapshot, after: Snapshot): Effect {
  const changes = []; let costBefore = 0; let costAfter = 0;
  for (const [id, old] of before.sales) {
    const now = after.sales.get(id);
    if (!now || now.cost === old.cost) continue;
    costBefore += old.cost; costAfter += now.cost;
    changes.push({ id, date: old.date, order: old.orderNo, before: old.cost, after: now.cost, keptBefore: old.kept, keptAfter: now.kept, missing: old.missing || now.missing });
  }
  const years = [...new Set([...before.years, ...after.years])].sort();
  return {
    salesChanged: changes.length, changes, costBefore, costAfter,
    years: years.flatMap((year) => {
      const b = before.cost(year); const a = after.cost(year);
      return a === b ? [] : [{ year, before: b, after: a }];
    }),
    below: [...after.below].filter((n) => !before.below.has(n)),
  };
}
