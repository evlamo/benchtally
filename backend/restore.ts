import { M } from '../shared/money.ts';
import { heldIn } from '../shared/schema.ts';
import { nameKey } from '../shared/import/names.ts';
import { Db, isDatabase, LATER_COLUMNS, newMark, NotOurs, PIN_COUNTS, type Row, type Value } from './db.ts';
import { load } from './ledger.ts';
import { SHOP_TABLES } from './export.ts';
import { orderKey, Service } from './service.ts';

export interface Found { id: number; name: string; recipes: number; sales: number; /** The day of the last entry, or null when nothing is recorded. */ newest: string | null }
export interface Opened { db: Db; shops: Found[]; /** Sales whose cost could not be brought back exactly. */ changed: number; /** Locked years whose figures the file did not hold. */ reworked: number[]; inconsistent: number[]; legacy?: boolean }

function checkLocks(db: Db) {
  const reworked: number[] = []; const inconsistent: number[] = [];
  const today = new Date().toISOString().slice(0, 10);
  db.tx(() => {
    for (const l of db.all('SELECT * FROM year_locks')) {
      const figures = l.snapshot === 'null' ? undefined : JSON.parse(l.snapshot);
      if (!new Service(db, l.shop_id).relock(l.year, figures, today)) (figures === undefined ? reworked : inconsistent).push(l.year);
    }
  });
  return { reworked, inconsistent };
}

/** The shop a backup would take the place of. */
export interface Own { mark: string; version: number; name: string; recipes: number; sales: number; newest: string | null }

const HELD = `s.name, (SELECT COUNT(*) FROM recipes r WHERE r.shop_id = s.id AND r.deleted = 0) AS recipes,
  (SELECT COUNT(*) FROM sales x WHERE x.shop_id = s.id AND x.deleted = 0) AS sales,
  (SELECT MAX(d) FROM (${['sales', 'purchases', 'batches', 'moves'].map((t) => `SELECT MAX(date) AS d FROM ${t} WHERE shop_id = s.id AND deleted = 0`).join(' UNION ALL ')})) AS newest`;
const COUNTS = `SELECT s.id, ${HELD}, (SELECT COUNT(*) FROM items i WHERE i.shop_id = s.id) + (SELECT COUNT(*) FROM lumps l WHERE l.shop_id = s.id) AS held
  FROM shops s WHERE s.sample = 0 ORDER BY sales DESC, recipes DESC, s.id`;

const BAD = "That file isn't a Benchtally backup, or it is damaged. Nothing was changed.";

/** Reads a backup into a database of its own. Nothing the maker has now is touched. */
export function openBackup(bytes: Uint8Array): Opened {
  return isDatabase(bytes) ? openDatabase(bytes) : openJson(bytes);
}

function openDatabase(bytes: Uint8Array): Opened {
  let db: Db;
  try { db = new Db(bytes); } catch (e) { throw e instanceof NotOurs ? e : new NotOurs(BAD); }
  try {
    if (db.get('PRAGMA integrity_check')?.integrity_check !== 'ok') throw new NotOurs(BAD);
    const all = db.all(COUNTS);
    const held = all.filter((s) => s.held > 0);
    const shops = (held.length ? held : all.slice(0, 1)).map(({ held: _, ...s }) => s as Found);
    if (!shops.length) throw new NotOurs('That backup only holds the sample shop. Nothing was changed.');
    return { db, shops, changed: 0, ...checkLocks(db) };
  } catch (e) { db.close(); throw e instanceof NotOurs ? e : new NotOurs(BAD); }
}

/** The maker's own shop as it is saved now, or null. `version` goes up with every change, so two of these are only equal when nothing happened between them. */
export function ownNow(db: Db): Own | null {
  return (db.get(`SELECT s.mark, s.version, ${HELD} FROM shops s WHERE s.sample = 0 ORDER BY s.id LIMIT 1`) as Own | undefined) ?? null;
}

/** Leaves only the shop that was picked, as a shop of its own. A file from the old server can hold several. */
export function keepShop(db: Db, id: number): void {
  if (!db.get('SELECT 1 AS x FROM shops WHERE id = ? AND sample = 0', id)) throw new NotOurs(BAD);
  db.tx(() => { db.run('DELETE FROM shops WHERE id <> ?', id); db.run('DELETE FROM idem_keys'); db.run('UPDATE shops SET mark = ?', newMark()); });
  db.raw.exec('VACUUM');
}

/** Copy stored entries, not the calculated views. SQL names come only from our own schema. */
function openRecords(d: Row): Opened {
  const db = new Db();
  try {
    db.tx(() => {
      const copy = (table: string, rows: Row[], fixed: Row) => {
        if (!Array.isArray(rows)) throw new NotOurs(BAD);
        const columns = db.all('PRAGMA table_info(' + table + ')').map(c => String(c.name)).filter(k => !(k in fixed));
        for (const row of rows) {
          if (!columns.every(k => Object.hasOwn(row, k) || LATER_COLUMNS.has(k))) throw new NotOurs(BAD);
          db.insert(table, { ...fixed, ...Object.fromEntries(columns.map(k => [k, row[k] ?? null])) });
        }
      };
      copy('shops', [d.settings], { id: 1, mark: newMark(), sample: 0 });
      for (const table of SHOP_TABLES) copy(table, d.records[table], { shop_id: 1 });
      for (const l of d.lockedYears) db.insert('year_locks', { shop_id: 1, year: l.year, locked: l.locked, snapshot: JSON.stringify(l.figures ?? null), held: l.held === undefined ? null : JSON.stringify(heldIn.parse(l.held)) });
      db.run(PIN_COUNTS);
    });
    const { name, recipes, sales, newest } = ownNow(db)!;
    return { db, shops: [{ id: 1, name, recipes, sales, newest }], changed: 0, ...checkLocks(db) };
  } catch { db.close(); throw new NotOurs(BAD); }
}

/**
 * Reads older benchtally-everything.json. It was made for reading, so it leaves out the recipe each sale was made with.
 * What a sale really used is in there, and the same amounts come from that.
 */
function openJson(bytes: Uint8Array): Opened {
  let d: Record<string, any>;
  try { d = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')); } catch { throw new NotOurs(BAD); }
  if (d?.format === 2) return openRecords(d);
  if (d?.format !== undefined) throw new NotOurs(BAD);
  if (!d || typeof d !== 'object' || !d.shop || !Array.isArray(d.items) || !Array.isArray(d.recipes) || !Array.isArray(d.sales)) throw new NotOurs(BAD);
  const db = new Db();
  const list = (name: string): Row[] => (Array.isArray(d[name]) ? d[name] : []);
  const put = (table: string, row: Record<string, Value | undefined>) => db.insert(table, { shop_id: 1, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined)) as Record<string, Value> });
  try {
    db.tx(() => {
      const s = d.shop;
      db.insert('shops', { id: 1, mark: newMark(), name: String(s.name), currency: s.currency, units: s.units, hourly: s.hourly, auto_make: s.autoMake === false ? 0 : 1, records_start: s.recordsStart, created: Date.now() });
      for (const i of list('items')) put('items', { id: i.id, kind: i.kind, name: i.name, name_key: i.archived ? `${nameKey(i.name)} #${i.id}` : nameKey(i.name), dim: i.dim, unit: i.unit, low_at: i.lowAt, dens_w: i.density?.weight ?? null, dens_v: i.density?.volume ?? null, archived: i.archived ? 1 : 0 });
      for (const f of list('fees')) put('fee_sets', { id: f.id, name: f.name, pct: f.pct, per_order: f.per_order, per_item: f.per_item, is_default: f.is_default });
      for (const r of list('recipes')) {
        put('recipes', { id: r.id, product_id: r.productId, makes: r.makes, waste: r.waste, minutes: r.minutes, price: r.price, postage: r.postage, fee_id: r.feeId, note: r.note });
        (r.lines as Row[]).forEach((l, pos) => put('recipe_lines', { recipe_id: r.id, item_id: l.itemId, amount: l.amount, unit: l.unit, pos }));
      }
      const bought = new Set(list('purchases').map((p) => { put('purchases', { id: p.id, date: p.date, seq: p.seq, supplier: p.supplier, delivery: p.delivery, note: p.note }); return p.id; }));
      for (const l of list('purchaseLines')) if (bought.has(l.purchase_id)) put('purchase_lines', { purchase_id: l.purchase_id, item_id: l.item_id, packs: l.packs, size: l.size, unit: l.unit, cost: l.cost, qty: l.qty, delivered: l.delivered, pos: l.pos });
      for (const b of list('batches')) put('batches', { id: b.id, date: b.date, seq: b.seq, product_id: b.product_id, planned: b.planned, made: b.made, uses: JSON.stringify(b.uses), incomplete: b.incomplete, note: b.note });
      for (const m of list('shelfEntries')) put('moves', { id: m.id, date: m.date, seq: m.seq, type: m.type, item_id: m.item_id, qty: m.qty, value: m.value, note: m.note });
      for (const p of list('prices')) put('price_notes', { id: p.id, item_id: p.item_id, date: p.date, seq: p.seq, cost: p.cost, qty: p.qty });
      for (const l of list('yearTotals')) put('lumps', { year: l.year, kind: l.kind, value: l.value, extra_ok: l.extra_ok });
      for (const l of list('listingNames')) put('listing_names', { label_key: l.label_key, item_id: l.item_id });
      for (const y of list('lockedYears')) put('year_locks', { year: y.year, locked: y.locked, snapshot: JSON.stringify(y.figures ?? null) });

      const service = new Service(db, 1);
      const recipeOf = new Map(db.all('SELECT * FROM recipes').map((r) => [r.product_id as number, r]));
      const materials = new Map(list('items').filter((i) => i.kind === 'material').sort((a, b) => Number(b.archived) - Number(a.archived)).map((i) => [i.name as string, i.id as number]));
      const usual = (item: number) => { const r = recipeOf.get(item); return r ? JSON.stringify(service.snap(r)) : null; };
      const taken = new Set([...list('purchases'), ...list('batches'), ...list('shelfEntries'), ...list('prices')].map((r) => r.seq as number));
      // Sales come out in the order they were recorded, without their place among the other entries, so they go last on their day.
      let seq = Math.max(0, ...taken);
      // Old JSON kept order numbers but not import keys. Keep even duplicate sales, indexing the first per shop.
      const indexed = new Set<string>();
      for (const x of list('sales')) {
        const key = x.orderNo ? orderKey(`o:${x.orderNo}`, nameKey(x.channel)) : null;
        const ext_key = key && !indexed.has(key) ? key : null;
        if (ext_key) indexed.add(ext_key);
        put('sales', { id: x.id, date: x.date, seq: ++seq, order_no: x.orderNo, ext_key, channel: x.channel, postage_charged: x.postageCharged, postage_paid: x.postagePaid, discount: x.discount, refund: x.refund, fee: x.fee, fee_id: x.feeId, fee_manual: x.feeManual ? 1 : 0, note: x.note });
        (x.lines as Row[]).forEach((l, pos) => {
          const uses = (l.uses as Row[] ?? []).map((u) => ({ item: materials.get(u.name), qty: u.qty }));
          const known = l.made > 0 && uses.length > 0 && uses.every((u) => u.item !== undefined);
          const snap = l.itemId === null ? null : l.unfinished ? JSON.stringify(l.unfinished) : known ? JSON.stringify({ makes: l.made * M, uses }) : usual(l.itemId);
          const waits = l.waiting === true || l.paused === true;
          put('sale_lines', { sale_id: x.id, item_id: l.itemId, label: l.label, qty: l.qty, price: l.price, pos, mode: l.itemId === null || waits ? 'none' : snap && s.autoMake !== false ? 'auto' : 'stock', snap: waits ? null : snap });
        });
      }
      db.run('UPDATE shops SET seq = ?', seq);
      db.run(PIN_COUNTS);
    });
    let changed = 0;
    const lines = db.all('SELECT id, sale_id, pos, snap FROM sale_lines ORDER BY sale_id, pos');
    const byPlace = new Map(lines.map((l) => [`${l.sale_id}:${l.pos}`, l.id as number]));
    // A file from before 1.1 says that a cost was missing, not why. One that would look known here gets its mark back.
    const first = load(db, 1, true).result.costs; const saved = new Map(lines.map((l) => [l.id as number, l.snap as string | null]));
    for (const x of list('sales')) (x.lines as Row[]).forEach((l, pos) => {
      const id = byPlace.get(`${x.id}:${pos}`)!; const snap = saved.get(id);
      if (l.missing === true && snap && !first.get(`s${id}`)?.missing) db.run('UPDATE sale_lines SET snap = ? WHERE id = ?', JSON.stringify({ ...JSON.parse(snap), incomplete: true }), id);
    });
    const { costs } = load(db, 1, true).result;
    for (const x of list('sales')) {
      const now = (x.lines as Row[]).reduce((a, _, pos) => a + (costs.get(`s${byPlace.get(`${x.id}:${pos}`)}`)?.cost ?? 0), 0);
      if (Math.abs(now - x.cost) >= 10_000) changed++;
    }
    return { db, shops: [{ id: 1, name: String(d.shop.name), recipes: d.recipes.length, sales: d.sales.length, newest: ownNow(db)!.newest }], changed, legacy: true, ...checkLocks(db) };
  } catch { db.close(); throw new NotOurs(BAD); }
}
