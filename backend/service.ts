import type { z } from 'zod';
import { heldThrough, sameRate, touches, type Entry, type Use } from '../shared/engine.ts';
import { longDay, mergeEdit } from '../shared/edit.ts';
import { M, mulDiv } from '../shared/money.ts';
import { nameKey } from '../shared/import/names.ts';
import { hash } from '../shared/import/sales.ts';
import { canUse, finishUses, listed, losesFees, openUses, orderFees, recipeMark, recipeUses, usedOnly, type MaterialLike, type RecipeLike, type SavedUse } from '../shared/recipe.ts';
import { toBase, unit } from '../shared/units.ts';
import { storedYear } from '../shared/schema.ts';
import { LUMP_KINDS, yearSum, type Lumps } from '../shared/yearend.ts';
import type { batchEdit, BatchIn, countIn, FeeIn, ImportIn, lumpIn, lumpsEdit, MaterialIn, materialEdit, moveEdit, moveIn, openingIn, purchaseEdit, PurchaseIn, RecipeIn, saleEdit, SaleIn, SalesImportIn } from '../shared/schema.ts';
import type { Db, Row } from './db.ts';
import { entriesOf, load, lockedThrough, lumpsOf, recordsOut } from './ledger.ts';

export class Oops extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | undefined;
  constructor(status: number, code: string, message: string, field?: string) {
    super(message);
    this.status = status; this.code = code; this.field = field;
  }
}
const missing = (what: string) => new Oops(404, 'missing', `That ${what} isn't here. It may have been deleted.`);

/** Between an order's number and the place it sold, in the key an import leaves on a sale. */
import { numberSign, PLACE, review, type Aliases } from './repeats.ts';

export const orderKey = (key: string, place: string) => place ? `${key}${PLACE}${place}` : key;

/** A product name an import learnt, what it was matched to, and what it was matched to before. */
type LearntName = [label: string, item: number, was: number | null];

/** The same uses for another number of pieces. */
const resize = (uses: SavedUse[], to: number, from: number): SavedUse[] =>
  uses.map((u) => ('amount' in u ? { ...u, amount: mulDiv(u.amount, to, from) } : { item: u.item, qty: mulDiv(u.qty, to, from) })).filter((u) => 'amount' in u || u.qty > 0);

/** Works on one shop. An id from another shop, such as the sample, is simply not found. */
export class Service {
  readonly db: Db;
  readonly shopId: number;
  constructor(db: Db, shopId: number) { this.db = db; this.shopId = shopId; }

  get shop(): Row { return this.db.get('SELECT * FROM shops WHERE id = ?', this.shopId)!; }
  private one(table: string, id: number, what: string, live = false): Row {
    const r = this.db.get(`SELECT * FROM ${table} WHERE shop_id = ? AND id = ?${live ? ' AND deleted = 0' : ''}`, this.shopId, id);
    if (!r) throw missing(what);
    return r;
  }
  item(id: number, kind?: 'material' | 'product'): Row {
    const r = this.one('items', id, kind ?? 'item');
    if (kind && r.kind !== kind) throw missing(kind);
    return r;
  }
  seq(): number {
    this.db.run('UPDATE shops SET seq = seq + 1 WHERE id = ?', this.shopId);
    return this.shop.seq;
  }
  /** True once the maker said yes to starting the records earlier, for this one request. */
  startEarlier = false;
  /** Starting stock is dated on the first day of records, so an entry from before it would be costed as if that stock was not there. `was` is the day the entry already had. */
  private fromStart(date: string, was?: string): void {
    const start = this.shop.records_start as string;
    if (date >= start || date === was) return;
    this.openYear(date);
    if (!this.startEarlier) throw new Oops(409, 'early', `Your records start on ${longDay(start)}. Start them earlier?`, date);
    this.startOn(date);
  }
  /** Moves the first day of records, and the starting stock with it. */
  startOn(date: string): void {
    this.openYear(date, this.shop.records_start);
    this.db.run("UPDATE moves SET date = ? WHERE shop_id = ? AND type = 'opening'", date, this.shopId);
    this.db.run('UPDATE shops SET records_start = ? WHERE id = ?', date, this.shopId);
  }
  /** A locked year refuses anything dated in it or before it. */
  openYear(...dates: string[]): void {
    const locked = lockedThrough(this.db, this.shopId);
    if (!locked) return;
    if (dates.some((d) => Number(d.slice(0, 4)) <= locked)) {
      throw new Oops(409, 'locked', `Your ${locked} records are locked, so nothing dated ${locked} or earlier can change. Unlock the year on the Records page first.`, 'date');
    }
  }

  /** Which side of a count on the same day this request's entries go. `ask` refuses them until the maker has said. */
  side: 'ask' | 'before' | 'after' | undefined;

  /** Where in its day an entry just written belongs. Without an answer it comes after everything recorded before it. */
  private place(table: 'purchases' | 'batches' | 'sales' | 'moves', id: number, moved = false, file = false): void {
    const { date, seq } = this.one(table, id, 'entry');
    const counts = this.db.all("SELECT item_id, place FROM moves WHERE shop_id = ? AND date = ? AND type = 'count' AND deleted = 0 AND place IS NOT NULL", this.shopId, date);
    let place: number | null = null;
    if (counts.length) {
      const mine = new Set(entriesOf(this.db, this.shopId, { date }).filter((e) => Math.floor(e.seq) === seq).flatMap(touches));
      const met = [...new Set(counts.map((r) => r.item_id as number))].filter((i) => mine.has(i));
      const places = counts.map((r) => r.place as number);
      if (met.length && this.side === 'ask') {
        const names = met.map((i) => this.item(i).name as string);
        throw new Oops(409, 'side', `You counted ${listed(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)} on ${longDay(date)}. ${file ? 'Did the sales in this file from days you counted happen before or after the count?' : 'Did this happen before or after that count?'}`, date);
      }
      if (met.length && this.side === 'before') place = Math.min(...places);
      else if (moved || Math.max(...places) >= seq) place = Math.max(this.seq(), Math.max(...places) + 1);
    }
    if (place !== null || moved) this.db.run(`UPDATE ${table} SET place = ? WHERE id = ?`, place, id);
  }
  /** Where in its day a count belongs: after what is recorded for that day, or before all of it. */
  private countPlace(date: string, skip?: number): number {
    const places = entriesOf(this.db, this.shopId, { date }).filter((e: Entry) => e.place !== undefined && e.key !== `m${skip}`).map((e) => e.place!);
    return this.side === 'before' ? Math.min(this.shop.seq, ...places) - 1 : Math.max(this.seq(), ...places.map((p) => p + 1));
  }

  /** What to write for an edit, given what is saved now. It is refused when both changed the same thing, until the maker has chosen. */
  private settle<T extends object>(now: T, { was, ...mine }: Partial<T> & { was?: Partial<T> | undefined }, what: string): { entry: T; kept: string[] } {
    if (!was) return { entry: { ...now, ...mine }, kept: [] };
    const { entry, kept, clash } = mergeEdit(was, mine as unknown as Partial<T>, now);
    if (clash.length) throw new Oops(409, 'changed', `This ${what} was changed somewhere else after you opened it. Nothing was saved over it.`, clash.join(','));
    return { entry, kept };
  }

  // Materials

  private newItem(kind: 'material' | 'product', name: string, unitId: string): number {
    const key = nameKey(name);
    const same = this.db.get('SELECT id, archived FROM items WHERE shop_id = ? AND kind = ? AND name_key = ?', this.shopId, kind, key);
    if (same && !same.archived) throw new Oops(409, 'same_name', `You already have a ${kind} called ${name}.`, 'name');
    if (same) this.db.run('UPDATE items SET name_key = name_key || ? WHERE id = ?', ` #${same.id}`, same.id);
    return this.db.insert('items', { shop_id: this.shopId, kind, name, name_key: key, dim: unit(unitId).dim, unit: unitId });
  }
  addPrice(itemId: number, date: string, cost: number, qty: number): void {
    this.db.insert('price_notes', { shop_id: this.shopId, item_id: itemId, date, seq: this.seq(), cost, qty });
  }
  addMaterial(m: MaterialIn, today: string): number {
    const id = this.newItem('material', m.name, m.unit);
    this.db.run('UPDATE items SET low_at = ?, dens_w = ?, dens_v = ? WHERE id = ?', m.lowAt ?? null, m.density?.weight ?? null, m.density?.volume ?? null, id);
    if (m.price) this.addPrice(id, m.date ?? today, m.price.cost, m.price.qty);
    return id;
  }
  editMaterial(id: number, m: z.infer<typeof materialEdit>, today: string): { filled: number } {
    const old = this.item(id, 'material');
    if (m.name !== undefined && nameKey(m.name) !== old.name_key) {
      const same = this.db.get("SELECT id FROM items WHERE shop_id = ? AND kind = 'material' AND name_key = ? AND id <> ?", this.shopId, nameKey(m.name), id);
      if (same) throw new Oops(409, 'same_name', `You already have a material called ${m.name}.`, 'name');
    }
    if (m.name !== undefined) this.db.run('UPDATE items SET name = ?, name_key = ? WHERE id = ?', m.name, nameKey(m.name), id);
    if (m.unit !== undefined && m.unit !== old.unit) {
      const dim = unit(m.unit).dim;
      if (dim !== old.dim && this.onRecord(id)) throw new Oops(409, 'unit_in_use', `${old.name} already has records by ${old.dim}. Pick another unit of ${old.dim}, or add it as a new material.`, 'unit');
      // A price for a pound says nothing about a piece, so it goes. A recipe that uses it says which unit to fix.
      if (dim !== old.dim) this.db.run('DELETE FROM price_notes WHERE shop_id = ? AND item_id = ?', this.shopId, id);
      this.db.run('UPDATE items SET unit = ?, dim = ? WHERE id = ?', m.unit, dim, id);
    }
    if (m.lowAt !== undefined) this.db.run('UPDATE items SET low_at = ? WHERE id = ?', m.lowAt, id);
    if (m.density !== undefined) this.db.run('UPDATE items SET dens_w = ?, dens_v = ? WHERE id = ?', m.density?.weight ?? null, m.density?.volume ?? null, id);
    if (m.price) {
      const last = this.db.get('SELECT * FROM price_notes WHERE shop_id = ? AND item_id = ? ORDER BY date DESC, seq DESC LIMIT 1', this.shopId, id);
      if (m.price.fix) {
        const from = load(this.db, this.shopId).result.items.get(id)?.from;
        if (from && from[0] !== 'n') throw new Oops(409, 'not_typed', `The latest price of ${old.name} came from ${from[0] === 'p' ? 'something you bought' : 'its starting stock'}, so correct it there.`, 'price');
      }
      if (m.price.fix && last) {
        this.openYear(last.date);
        this.db.run('UPDATE price_notes SET cost = ?, qty = ? WHERE id = ?', m.price.cost, m.price.qty, last.id);
      } else {
        this.openYear(m.date ?? today);
        this.addPrice(id, m.date ?? today, m.price.cost, m.price.qty);
      }
    }
    return { filled: m.density !== undefined || m.unit !== undefined ? this.finish() : 0 };
  }
  /** Bought, counted, thrown away, or used in a batch or a sale. */
  private onRecord(id: number): boolean {
    return ['purchase_lines', 'moves'].some((t) => this.db.get(`SELECT 1 AS x FROM ${t} WHERE shop_id = ? AND item_id = ? LIMIT 1`, this.shopId, id))
      || !!this.db.get("SELECT 1 AS x FROM batches WHERE shop_id = ? AND uses LIKE ? LIMIT 1", this.shopId, `%"item":${id},%`)
      || !!this.db.get("SELECT 1 AS x FROM sale_lines WHERE shop_id = ? AND snap LIKE ? LIMIT 1", this.shopId, `%"item":${id},%`);
  }
  removeMaterial(id: number): void {
    const m = this.item(id, 'material');
    const used = this.db.all('SELECT DISTINCT i.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id JOIN items i ON i.id = r.product_id WHERE l.shop_id = ? AND l.item_id = ? AND r.deleted = 0', this.shopId, id);
    if (used.length) throw new Oops(409, 'in_use', `${m.name} is used in ${used.map((r) => r.name).join(', ')}. Take it out of there first.`);
    const s = load(this.db, this.shopId).result.items.get(id);
    if (s && (s.q !== 0 || s.v !== 0)) throw new Oops(409, 'has_stock', `${m.name} still has stock on the shelf. Count it as 0 first.`);
    this.db.run('UPDATE items SET archived = 1 WHERE id = ?', id);
  }
  setOpening(o: z.infer<typeof openingIn>): number {
    this.item(o.itemId);
    const date = this.shop.records_start as string;
    this.openYear(date);
    this.db.run("UPDATE moves SET deleted = 1 WHERE shop_id = ? AND item_id = ? AND type = 'opening'", this.shopId, o.itemId);
    return this.db.insert('moves', { shop_id: this.shopId, date, seq: this.seq(), type: 'opening', item_id: o.itemId, qty: o.qty, value: o.value });
  }

  // Recipes

  materials(): Map<number, MaterialLike> {
    // Prices play no part in what a recipe uses, so this needs no replay.
    return new Map(this.db.all('SELECT id, name, dim, dens_w, dens_v FROM items WHERE shop_id = ?', this.shopId).map((r) => [r.id as number, {
      id: r.id, name: r.name, dim: r.dim, price: null, density: r.dens_w ? { weight: r.dens_w, volume: r.dens_v } : null,
    }]));
  }
  private recipe(id: number): Row { return this.one('recipes', id, 'recipe', true); }
  /** Short for how a recipe reads, to see later whether it was changed. */
  private mark(r: Row): string { return hash(recipeMark({ ...this.like(r), name: this.item(r.product_id).name, feeId: r.fee_id, note: r.note })); }
  private like(r: Row): RecipeLike {
    return {
      makes: r.makes, waste: r.waste, minutes: r.minutes, price: r.price, postage: r.postage,
      lines: this.db.all('SELECT item_id, amount, unit FROM recipe_lines WHERE recipe_id = ? ORDER BY pos', r.id).map((l) => ({ itemId: l.item_id, amount: l.amount, unit: l.unit })),
    };
  }
  /** What a batch takes, written down with the record so later recipe edits never rewrite history. */
  snap(r: Row, materials = this.materials()): { makes: number; uses: SavedUse[]; incomplete?: boolean } {
    const like = this.like(r);
    return { makes: r.makes * M, uses: [...recipeUses(like, materials), ...openUses(like, materials)], ...(canUse(like, materials) ? {} : { incomplete: true }) };
  }
  /** Batches and sale lines, outside a locked year, whose recipe was not finished when they were recorded and can be worked out now. */
  private finishable(): { batches: { id: number; productId: number; uses: Use[] }[]; lines: { id: number; productId: number; snap: string }[] } {
    const since = `${(lockedThrough(this.db, this.shopId) ?? 0) + 1}`.padStart(4, '0');
    const batches = this.db.all('SELECT id, product_id, planned, uses FROM batches WHERE shop_id = ? AND deleted = 0 AND incomplete = 1 AND date >= ?', this.shopId, since);
    const lines = this.db.all("SELECT l.id, l.item_id, l.snap FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND s.deleted = 0 AND l.item_id IS NOT NULL AND l.snap LIKE '%\"incomplete\":true%' AND s.date >= ?", this.shopId, since);
    if (!batches.length && !lines.length) return { batches: [], lines: [] };
    const materials = this.materials();
    const recipes = new Map(this.db.all('SELECT * FROM recipes WHERE shop_id = ? AND deleted = 0', this.shopId).map((r) => [r.product_id as number, this.like(r)]));
    return {
      batches: batches.flatMap((b) => {
        const uses = finishUses(JSON.parse(b.uses), b.planned * M, materials, recipes.get(b.product_id) ?? null);
        return uses ? [{ id: b.id, productId: b.product_id, uses }] : [];
      }),
      lines: lines.flatMap((l) => {
        const was = JSON.parse(l.snap) as { makes: number; uses: SavedUse[] };
        const uses = finishUses(was.uses, was.makes, materials, recipes.get(l.item_id) ?? null);
        return uses ? [{ id: l.id, productId: l.item_id, snap: JSON.stringify({ makes: was.makes, uses }) }] : [];
      }),
    };
  }
  /** How many records of each product wait to be worked out. Only an earlier version leaves any. */
  unfinished(): Map<number, number> {
    const n = new Map<number, number>(); const { batches, lines } = this.finishable();
    for (const x of [...batches, ...lines]) n.set(x.productId, (n.get(x.productId) ?? 0) + 1);
    return n;
  }
  /** Gives every record that waited for a weight or a unit its cost. Says how many there were. */
  finish(): number {
    const { batches, lines } = this.finishable();
    for (const b of batches) this.db.run('UPDATE batches SET uses = ?, incomplete = 0 WHERE id = ?', JSON.stringify(b.uses), b.id);
    for (const l of lines) this.db.run('UPDATE sale_lines SET snap = ? WHERE id = ?', l.snap, l.id);
    return batches.length + lines.length;
  }
  private writeLines(recipeId: number, lines: RecipeIn['lines'], today: string): void {
    this.db.run('DELETE FROM recipe_lines WHERE recipe_id = ?', recipeId);
    lines.forEach((l, pos) => {
      const itemId = l.add && !l.itemId ? this.addMaterial(l.add, today) : l.itemId;
      this.item(itemId, 'material');
      this.db.insert('recipe_lines', { shop_id: this.shopId, recipe_id: recipeId, item_id: itemId, amount: l.amount, unit: l.unit, pos });
    });
  }
  private checkFee(id: number | null): void { if (id !== null) this.one('fee_sets', id, 'fee set'); }
  addRecipe(r: RecipeIn, today: string): number {
    this.checkFee(r.feeId);
    const product = this.newItem('product', r.name, 'each');
    const id = this.db.insert('recipes', { shop_id: this.shopId, product_id: product, makes: r.makes, waste: r.waste, minutes: r.minutes, price: r.price, postage: r.postage, fee_id: r.feeId, note: r.note });
    this.writeLines(id, r.lines, today);
    return id;
  }
  editRecipe(id: number, r: RecipeIn, today: string): { filled: number } {
    const old = this.recipe(id);
    const { name } = this.item(old.product_id);
    if (r.was !== undefined && r.was !== recipeMark({ ...this.like(old), name, feeId: old.fee_id, note: old.note })) {
      throw new Oops(409, 'changed', `${name} was changed somewhere else after you opened it. Nothing was saved over it. Save again to carry on with the newer one.`);
    }
    this.checkFee(r.feeId);
    const same = this.db.get("SELECT id FROM items WHERE shop_id = ? AND kind = 'product' AND name_key = ? AND id <> ?", this.shopId, nameKey(r.name), old.product_id);
    if (same) throw new Oops(409, 'same_name', `You already have a product called ${r.name}.`, 'name');
    this.db.run('UPDATE items SET name = ?, name_key = ? WHERE id = ?', r.name, nameKey(r.name), old.product_id);
    this.db.run('UPDATE recipes SET makes = ?, waste = ?, minutes = ?, price = ?, postage = ?, fee_id = ?, note = ? WHERE id = ?', r.makes, r.waste, r.minutes, r.price, r.postage, r.feeId, r.note, id);
    this.writeLines(id, r.lines, today);
    return { filled: this.finish() };
  }
  setPrice(id: number, price: number | null): void { this.recipe(id); this.db.run('UPDATE recipes SET price = ? WHERE id = ?', price, id); }
  removeRecipe(id: number): void {
    const r = this.recipe(id);
    this.db.run('UPDATE recipes SET deleted = 1 WHERE id = ?', id);
    this.db.run('UPDATE items SET archived = 1 WHERE id = ?', r.product_id);
  }
  restoreRecipe(id: number): void {
    const r = this.one('recipes', id, 'recipe');
    this.db.run('UPDATE recipes SET deleted = 0 WHERE id = ?', id);
    this.db.run('UPDATE items SET archived = 0 WHERE id = ?', r.product_id);
    this.finish();
  }
  /** Takes the materials for sales that were recorded while an old version had this recipe paused or unfinished. */
  deductWaiting(id: number): void {
    const r = this.recipe(id);
    this.finish();
    const rows = this.db.all("SELECT l.id, s.date FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND l.item_id = ? AND l.mode = 'none'", this.shopId, r.product_id);
    if (!rows.length) return;
    const locked = lockedThrough(this.db, this.shopId);
    const snap = JSON.stringify(this.snap(r));
    for (const l of rows) if (!locked || Number(l.date.slice(0, 4)) > locked) this.db.run('UPDATE sale_lines SET mode = ?, snap = ? WHERE id = ?', this.shop.auto_make ? 'auto' : 'stock', snap, l.id);
  }

  // Fees

  addFee(f: FeeIn): number {
    if (f.isDefault) this.db.run('UPDATE fee_sets SET is_default = 0 WHERE shop_id = ?', this.shopId);
    return this.db.insert('fee_sets', { shop_id: this.shopId, name: f.name, pct: f.pct, per_order: f.perOrder, per_item: f.perItem, is_default: f.isDefault ? 1 : 0 });
  }
  editFee(id: number, f: FeeIn): void {
    this.one('fee_sets', id, 'fee set');
    if (f.isDefault) this.db.run('UPDATE fee_sets SET is_default = 0 WHERE shop_id = ?', this.shopId);
    this.db.run('UPDATE fee_sets SET name = ?, pct = ?, per_order = ?, per_item = ?, is_default = ? WHERE id = ?', f.name, f.pct, f.perOrder, f.perItem, f.isDefault ? 1 : 0, id);
  }
  /** `told` is how many recipes the maker was shown that use this set. They lose their fees, so it is refused when there are more or fewer. */
  removeFee(id: number, told = 0): void {
    this.one('fee_sets', id, 'fee set');
    const names = this.db.all('SELECT i.name FROM recipes r JOIN items i ON i.id = r.product_id WHERE r.shop_id = ? AND r.fee_id = ? AND r.deleted = 0 ORDER BY i.name COLLATE NOCASE', this.shopId, id).map((r) => r.name as string);
    if (names.length !== told) throw new Oops(409, 'in_use', losesFees(names));
    this.db.run('DELETE FROM fee_sets WHERE id = ?', id);
  }

  // Purchases

  private writePurchaseLines(id: number, p: PurchaseIn): void {
    this.db.run('DELETE FROM purchase_lines WHERE purchase_id = ?', id);
    const total = p.lines.reduce((a, l) => a + l.cost, 0);
    let left = p.delivery;
    p.lines.forEach((l, pos) => {
      const itemId = l.newName ? this.newItem('material', l.newName, l.unit) : l.itemId;
      const item = this.item(itemId, 'material');
      if (unit(l.unit).dim !== item.dim) throw new Oops(400, 'units', `${item.name} is kept by ${item.dim}. Enter the pack in a unit of ${item.dim}.`, `lines.${pos}.unit`);
      const share = pos === p.lines.length - 1 ? left : total > 0 ? mulDiv(p.delivery, l.cost, total) : mulDiv(p.delivery, 1, p.lines.length);
      left -= share;
      const qty = toBase(mulDiv(l.packs, l.size, M), l.unit);
      if (qty <= 0) throw new Oops(400, 'amount', `The amount of ${item.name} is too small to record.`, `lines.${pos}.size`);
      this.db.insert('purchase_lines', { shop_id: this.shopId, purchase_id: id, item_id: itemId, packs: l.packs, size: l.size, unit: l.unit, cost: l.cost, qty, delivered: l.cost + share, pos });
    });
  }
  addPurchase(p: PurchaseIn): number {
    this.openYear(p.date); this.fromStart(p.date);
    const id = this.db.insert('purchases', { shop_id: this.shopId, date: p.date, seq: this.seq(), supplier: p.supplier, delivery: p.delivery, note: p.note });
    this.writePurchaseLines(id, p);
    this.place('purchases', id);
    return id;
  }
  editPurchase(id: number, edit: z.infer<typeof purchaseEdit>) {
    const old = this.purchase(id);
    const { entry: p, kept } = this.settle<PurchaseIn>({ date: old.date, supplier: old.supplier, delivery: old.delivery, note: old.note, lines: old.lines.map(({ delivered: _, ...l }) => l) }, edit, 'purchase');
    this.openYear(old.date, p.date); this.fromStart(p.date, old.date);
    this.db.run('UPDATE purchases SET date = ?, supplier = ?, delivery = ?, note = ? WHERE id = ?', p.date, p.supplier, p.delivery, p.note, id);
    this.writePurchaseLines(id, p);
    if (p.date !== old.date) this.place('purchases', id, true);
    return { kept };
  }
  purchase(id: number) {
    const p = this.one('purchases', id, 'purchase', true);
    return { id: p.id, date: p.date, supplier: p.supplier, delivery: p.delivery, note: p.note, lines: this.db.all('SELECT item_id, packs, size, unit, cost, delivered FROM purchase_lines WHERE purchase_id = ? ORDER BY pos', id).map((l) => ({ itemId: l.item_id, packs: l.packs, size: l.size, unit: l.unit, cost: l.cost, delivered: l.delivered })) };
  }

  // Batches

  private batchUses(r: Row, planned: number): { uses: SavedUse[]; incomplete: boolean } {
    const s = this.snap(r);
    return { uses: resize(s.uses, planned, r.makes), incomplete: s.incomplete === true };
  }
  addBatch(b: BatchIn): number {
    this.openYear(b.date); this.fromStart(b.date);
    const r = this.recipe(b.recipeId);
    const { uses, incomplete } = this.batchUses(r, b.planned);
    const id = this.db.insert('batches', { shop_id: this.shopId, date: b.date, seq: this.seq(), product_id: r.product_id, planned: b.planned, made: b.made, uses: JSON.stringify(uses), incomplete: incomplete ? 1 : 0, note: b.note });
    this.place('batches', id);
    return id;
  }
  editBatch(id: number, edit: z.infer<typeof batchEdit>) {
    const old = this.one('batches', id, 'batch', true); const now = this.batch(id);
    const { entry: b, kept } = this.settle<BatchIn>({ date: now.date, recipeId: now.recipeId, planned: now.planned, made: now.made, note: now.note }, edit, 'batch');
    this.openYear(old.date, b.date); this.fromStart(b.date, old.date);
    // A batch keeps the recipe it was made with, also after that one is deleted. Only a change needs one that is still here.
    const r = b.recipeId === now.recipeId ? this.one('recipes', b.recipeId, 'recipe') : this.recipe(b.recipeId);
    const sameRecipe = r.product_id === old.product_id;
    let uses = JSON.parse(old.uses) as SavedUse[];
    let incomplete = old.incomplete as number;
    if (!sameRecipe) { const s = this.batchUses(r, b.planned); uses = s.uses; incomplete = s.incomplete ? 1 : 0; }
    else if (b.planned !== old.planned) uses = resize(uses, b.planned, old.planned);
    this.db.run('UPDATE batches SET date = ?, product_id = ?, planned = ?, made = ?, uses = ?, incomplete = ?, note = ? WHERE id = ?', b.date, r.product_id, b.planned, b.made, JSON.stringify(uses), incomplete, b.note, id);
    if (b.date !== old.date) this.place('batches', id, true);
    return { kept };
  }
  batch(id: number) {
    const b = this.one('batches', id, 'batch', true);
    const r = this.db.get('SELECT id FROM recipes WHERE shop_id = ? AND product_id = ?', this.shopId, b.product_id);
    return { id: b.id, date: b.date, recipeId: r?.id ?? null, productId: b.product_id, planned: b.planned, made: b.made, note: b.note, uses: usedOnly(JSON.parse(b.uses)) };
  }

  // Sales

  private lineMode(itemId: number | null, materials: Map<number, MaterialLike>): { mode: string; snap: string | null } {
    if (itemId === null) return { mode: 'none', snap: null };
    this.item(itemId, 'product');
    const r = this.db.get('SELECT * FROM recipes WHERE shop_id = ? AND product_id = ? AND deleted = 0', this.shopId, itemId);
    if (!r) return { mode: 'stock', snap: null };
    return { mode: this.shop.auto_make ? 'auto' : 'stock', snap: JSON.stringify(this.snap(r, materials)) };
  }
  /** What selling fees are worked out from. */
  private charged(s: { lines: { price: number; qty: number }[]; postageCharged: number; discount: number }) {
    return { total: s.lines.reduce((a, l) => a + l.price * l.qty, 0) + s.postageCharged - s.discount, items: s.lines.reduce((a, l) => a + l.qty, 0) };
  }
  private feeFor(s: Pick<SaleIn, 'fee' | 'feeId' | 'lines' | 'postageCharged' | 'discount'>): number {
    if (s.fee !== null) return s.fee;
    if (s.feeId === null) return 0;
    const f = this.one('fee_sets', s.feeId, 'fee set');
    const { total, items } = this.charged(s);
    return orderFees(total, items, { pct: f.pct, perOrder: f.per_order, perItem: f.per_item });
  }
  private saleRow(s: SaleIn) {
    const goods = s.lines.reduce((a, l) => a + l.price * l.qty, 0);
    if (s.discount > goods + s.postageCharged) throw new Oops(400, 'discount', 'The discount is more than the sale.', 'discount');
    if (s.refund > goods + s.postageCharged - s.discount) throw new Oops(400, 'refund', 'The refund is more than the buyer paid.', 'refund');
    return { date: s.date, order_no: s.orderNo, channel: s.channel, note: s.note, postage_charged: s.postageCharged, postage_paid: s.postagePaid, discount: s.discount, refund: s.refund, fee: this.feeFor(s), fee_id: s.fee === null ? s.feeId : null, fee_manual: s.fee === null ? 0 : 1 };
  }
  addSale(s: SaleIn, extra: { ext_key?: string; import_id?: number } = {}, materials = this.materials()): number {
    this.openYear(s.date); this.fromStart(s.date);
    const id = this.db.insert('sales', { shop_id: this.shopId, seq: this.seq(), ...this.saleRow(s), ...extra });
    s.lines.forEach((l, pos) => this.db.insert('sale_lines', { shop_id: this.shopId, sale_id: id, item_id: l.itemId, label: l.label, qty: l.qty, price: l.price, ...this.lineMode(l.itemId, materials), pos }));
    this.place('sales', id, false, extra.import_id !== undefined);
    return id;
  }
  editSale(id: number, edit: z.infer<typeof saleEdit>) {
    const old = this.one('sales', id, 'sale', true);
    const lines = this.db.all('SELECT l.*, i.name FROM sale_lines l LEFT JOIN items i ON i.id = l.item_id WHERE l.sale_id = ? ORDER BY l.pos', id);
    const { entry: s, kept } = this.settle<SaleIn>({
      date: old.date, orderNo: old.order_no, channel: old.channel, note: old.note, postageCharged: old.postage_charged, postagePaid: old.postage_paid, discount: old.discount, refund: old.refund,
      feeId: old.fee_manual ? null : old.fee_id, fee: old.fee_manual ? old.fee : null, lines: lines.map((l) => ({ id: l.id, itemId: l.item_id, label: l.label || (l.name ?? ''), qty: l.qty, price: l.price })),
    }, edit, 'sale');
    this.openYear(old.date, s.date); this.fromStart(s.date, old.date);
    const row = this.saleRow(s);
    // A new rate is for new sales. A note or a refund added to an old one leaves its fee alone.
    const then = this.charged({ lines: lines.map((l) => ({ price: l.price, qty: l.qty })), postageCharged: old.postage_charged, discount: old.discount }); const now = this.charged(s);
    if (s.fee === null && !old.fee_manual && s.feeId === old.fee_id && then.total === now.total && then.items === now.items) row.fee = old.fee;
    this.db.run(`UPDATE sales SET ${Object.keys(row).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(row), id);
    const before = new Map(lines.map((l) => [l.id as number, l]));
    const materials = this.materials();
    s.lines.forEach((l, pos) => {
      const was = l.id ? before.get(l.id) : undefined;
      // A line keeps the recipe it was sold with unless its product changed.
      const mode = was && was.item_id === l.itemId ? { mode: was.mode, snap: was.snap } : this.lineMode(l.itemId, materials);
      if (was) {
        before.delete(was.id);
        this.db.run('UPDATE sale_lines SET item_id = ?, label = ?, qty = ?, price = ?, mode = ?, snap = ?, pos = ? WHERE id = ?', l.itemId, l.label, l.qty, l.price, mode.mode, mode.snap, pos, was.id);
      } else this.db.insert('sale_lines', { shop_id: this.shopId, sale_id: id, item_id: l.itemId, label: l.label, qty: l.qty, price: l.price, ...mode, pos });
    });
    for (const gone of before.keys()) this.db.run('DELETE FROM sale_lines WHERE id = ?', gone);
    if (s.date !== old.date) this.place('sales', id, true);
    return { kept };
  }
  matchListing(label: string, itemId: number): number {
    this.item(itemId, 'product');
    this.db.run('INSERT INTO listing_names (shop_id, label_key, item_id) VALUES (?, ?, ?) ON CONFLICT (shop_id, label_key) DO UPDATE SET item_id = excluded.item_id', this.shopId, nameKey(label), itemId);
    const locked = lockedThrough(this.db, this.shopId);
    const mode = this.lineMode(itemId, this.materials());
    let n = 0;
    for (const l of this.db.all('SELECT l.id, l.label, s.date FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND l.item_id IS NULL', this.shopId)) {
      if (nameKey(l.label) !== nameKey(label) || (locked && Number(l.date.slice(0, 4)) <= locked)) continue;
      this.db.run('UPDATE sale_lines SET item_id = ?, mode = ?, snap = ? WHERE id = ?', itemId, mode.mode, mode.snap, l.id);
      n++;
    }
    return n;
  }
  /** Every order an import brought in, by its number. Two shops can both have a 1001, so the place is part of which order it is. */
  private ordersIn(): Map<string, { id: number; place: string }[]> {
    const by = new Map<string, { id: number; place: string }[]>();
    for (const r of this.db.all('SELECT id, ext_key, channel FROM sales WHERE shop_id = ? AND ext_key IS NOT NULL AND deleted = 0', this.shopId)) {
      const [key = '', place] = (r.ext_key as string).split(PLACE); const list = by.get(key);
      // A key without a place is from an earlier version, or from a file without one. The sale itself may name it.
      const x = { id: r.id as number, place: place ?? nameKey(r.channel) }; if (list) list.push(x); else by.set(key, [x]);
    }
    return by;
  }
  /** The recorded order with this number, unless both name their place and the places differ. */
  private sameOrder(by: ReturnType<Service['ordersIn']>, key: string, place: string) {
    const list = by.get(key) ?? [];
    return list.find((x) => x.place === place) ?? list.find((x) => !x.place || !place);
  }
  private buyerPaid(id: number): number {
    const s = this.one('sales', id, 'sale');
    return this.db.all('SELECT qty, price FROM sale_lines WHERE sale_id = ?', id).reduce((a, l) => a + l.qty * l.price, 0) + s.postage_charged - s.discount - s.refund;
  }
  /**
   * Which of these orders are already recorded, so a file can say so before it is saved. `differ` are the ones recorded with another
   * amount. `twins` counts the new ones that look exactly like an order from another place, whose name may only be spelled differently.
   */
  knownOrders(keys: string[], channel = '', paid: number[] = [], dates: string[] = []) {
    const by = this.ordersIn(); const place = nameKey(channel);
    const known: string[] = []; const differ: { key: string; paid: number }[] = []; let twins = 0;
    keys.forEach((key, i) => {
      const same = this.sameOrder(by, key, place);
      if (!same) { if ((by.get(key) ?? []).some((x) => this.buyerPaid(x.id) === paid[i] && this.one('sales', x.id, 'sale').date === dates[i])) twins++; return; }
      known.push(key);
      if (paid[i] !== undefined) { const was = this.buyerPaid(same.id); if (was !== paid[i]) differ.push({ key, paid: was }); }
    });
    return { known, differ, twins };
  }
  reviewSales(s: Pick<SalesImportIn, 'orders' | 'channel'>) {
    return review(this.db, this.shopId, this.shop.version, s);
  }
  importSales(s: SalesImportIn, today: string) {
    // Both preview and write run this inside the transaction, before learning a single choice.
    this.checkFee(s.feeId);
    for (const id of new Set(s.orders.map(o => o.feeId ?? null))) this.checkFee(id);
    const check = this.reviewSales(s); const known = new Set(check.known);
    if (known.size && s.orders.every(o => known.has(o.key))) return { importId: 0, added: 0, repeats: s.orders.length };
    if ((s.version !== undefined && s.version !== check.version) || (check.possible.length && !(s.different && s.version === check.version))) {
      throw new Oops(409, 'recheck', 'Check these sales again. Your records may have changed.');
    }
    const aliases: Aliases = {};
    const before = this.db.get('SELECT columns FROM column_maps WHERE shop_id = ? AND fingerprint = ?', this.shopId, s.fingerprint)?.columns ?? null;
    this.keepColumns(s.fingerprint, s.columns);
    const names: LearntName[] = [];
    const to = new Map<string, number>();
    for (const m of s.match) {
      if (m.itemId === null) continue;
      this.item(m.itemId, 'product');
      to.set(nameKey(m.label), m.itemId);
      const was = this.db.get('SELECT item_id FROM listing_names WHERE shop_id = ? AND label_key = ?', this.shopId, nameKey(m.label))?.item_id ?? null;
      if (was !== m.itemId) names.push([nameKey(m.label), m.itemId, was]);
      this.db.run('INSERT INTO listing_names (shop_id, label_key, item_id) VALUES (?, ?, ?) ON CONFLICT (shop_id, label_key) DO UPDATE SET item_id = excluded.item_id', this.shopId, nameKey(m.label), m.itemId);
    }
    const importId = this.db.insert('imports', { shop_id: this.shopId, kind: 'sales', date: today, detail: '{}' });
    const materials = this.materials(); const here = this.ordersIn(); const place = nameKey(s.channel);
    let added = 0; let repeats = 0;
    // One question for the whole file, about its earliest new order.
    const first = s.orders.filter(o => !known.has(o.key)).map(o => o.date).sort()[0];
    if (first) { this.openYear(first); this.fromStart(first); }
    for (const o of s.orders) {
      const key = o.key.replaceAll(PLACE, ' ');
      if (known.has(o.key)) { repeats++; continue; }
      const ext_key = this.sameOrder(here, key, place) ? [key, place, importId].join(PLACE) : orderKey(key, place);
      const id = this.addSale({
        date: o.date, orderNo: o.order, channel: s.channel, note: '', postageCharged: o.postage, postagePaid: o.postagePaid ?? 0,
        discount: o.discount, refund: o.refund,
        feeId: o.feeId === undefined ? s.feeId : o.feeId, fee: o.fee, lines: o.lines.map((l) => ({ itemId: to.get(nameKey(l.label)) ?? null, label: l.label, qty: l.qty, price: l.price })),
      }, { ext_key, import_id: importId }, materials);
      if (o.numbers?.length) aliases[id] = o.numbers.map(numberSign);
      known.add(o.key); added++;
    }
    this.db.run('UPDATE imports SET detail = ? WHERE id = ?', JSON.stringify({ added, repeats, columns: [s.fingerprint, JSON.stringify(s.columns), before], names, aliases }), importId);
    if (!added) this.db.run('UPDATE imports SET undone = 1 WHERE id = ?', importId);
    return { importId, added, repeats };
  }

  // Counts, waste, gifts and personal use

  addCounts(c: z.infer<typeof countIn>): number[] {
    this.openYear(c.date); this.fromStart(c.date);
    const place = this.countPlace(c.date);
    return c.lines.map((l) => {
      this.item(l.itemId);
      if (l.rate) this.addPrice(l.itemId, c.date, l.rate.cost, l.rate.qty);
      return this.db.insert('moves', { shop_id: this.shopId, date: c.date, seq: this.seq(), place, type: 'count', item_id: l.itemId, qty: l.qty });
    });
  }
  addMove(m: z.infer<typeof moveIn>): number {
    this.openYear(m.date); this.fromStart(m.date);
    this.item(m.itemId);
    const id = this.db.insert('moves', { shop_id: this.shopId, date: m.date, seq: this.seq(), type: m.type, item_id: m.itemId, qty: m.qty, note: m.note });
    this.place('moves', id);
    return id;
  }
  move(id: number) {
    const m = this.one('moves', id, 'entry', true);
    return { id: m.id, date: m.date, type: m.type, itemId: m.item_id, qty: m.qty, value: m.value, note: m.note };
  }
  editMove(id: number, edit: z.infer<typeof moveEdit>) {
    const old = this.move(id);
    const { entry: e, kept } = this.settle<{ date: string; qty: number; note: string; value: number }>({ date: old.date, qty: old.qty, note: old.note, value: old.value }, edit, 'entry');
    this.openYear(old.date, e.date); if (old.type !== 'opening') this.fromStart(e.date, old.date);
    if (old.type !== 'count' && e.qty === 0) throw new Oops(400, 'amount', 'The amount needs to be more than 0.', 'qty');
    this.db.run('UPDATE moves SET date = ?, qty = ?, note = ?, value = ? WHERE id = ?', e.date, e.qty, e.note, e.value, id);
    if (e.date !== old.date && old.type === 'count') this.db.run('UPDATE moves SET place = ? WHERE id = ?', this.countPlace(e.date, id), id);
    else if (e.date !== old.date && old.type !== 'opening') this.place('moves', id, true);
    return { kept };
  }

  setDeleted(kind: 'purchase' | 'batch' | 'sale' | 'move', id: number, deleted: boolean): void {
    const table = { purchase: 'purchases', batch: 'batches', sale: 'sales', move: 'moves' }[kind];
    const row = this.one(table, id, 'entry');
    this.openYear(row.date);
    const [key = '', place] = String(row.ext_key ?? '').split(PLACE);
    if (!deleted && row.deleted && kind === 'sale' && row.ext_key && this.sameOrder(this.ordersIn(), key, place ?? nameKey(row.channel))) {
      throw new Oops(409, 'exists', 'That order has been imported again since, so there is nothing to bring back.');
    }
    this.db.run(`UPDATE ${table} SET deleted = ? WHERE id = ?`, deleted ? 1 : 0, id);
    if (!deleted) this.finish();
  }

  // Year-end

  setLump(year: number, l: z.infer<typeof lumpIn>): void {
    this.openYear(`${year}-12-31`);
    if (l.value === null) this.db.run('DELETE FROM lumps WHERE shop_id = ? AND year = ? AND kind = ?', this.shopId, year, l.kind);
    else this.db.run('INSERT INTO lumps (shop_id, year, kind, value, extra_ok) VALUES (?, ?, ?, ?, ?) ON CONFLICT (shop_id, year, kind) DO UPDATE SET value = excluded.value, extra_ok = excluded.extra_ok', this.shopId, year, l.kind, l.value, l.extraOk ? 1 : 0);
  }
  editLumps(year: number, edit: z.infer<typeof lumpsEdit>) {
    this.openYear(`${year}-12-31`);
    const now: Lumps = { opening: null, purchases: null, personal: null, closing: null, extraOk: false };
    for (const l of lumpsOf(this.db, this.shopId)) if (l.year === year) { now[l.kind] = l.value; if (l.kind === 'purchases') now.extraOk = !!l.extraOk; }
    const { entry, kept } = this.settle<Lumps>(now, edit as Partial<Lumps> & { was: Partial<Lumps> }, 'set of totals');
    for (const kind of LUMP_KINDS) {
      const extraOk = kind === 'purchases' && entry.extraOk;
      if (entry[kind] !== now[kind] || (kind === 'purchases' && entry[kind] !== null && extraOk !== now.extraOk)) this.setLump(year, { kind, value: entry[kind], extraOk });
    }
    return { kept };
  }
  lock(year: number, today: string): void {
    const r = recordsOut(this.db, this.shopId, year, today);
    if (r.status === 'empty') throw new Oops(409, 'empty', `There is nothing recorded for ${year} yet.`);
    const { entries, result } = load(this.db, this.shopId);
    this.db.run('INSERT OR REPLACE INTO year_locks (shop_id, year, locked, snapshot, held) VALUES (?, ?, ?, ?, ?)', this.shopId, year, today, JSON.stringify(r), JSON.stringify(heldThrough(year, entries, result)));
  }
  /**
   * Gives a lock from a file the figures it was locked with. Older files do not carry those, so they are worked out again and marked as such.
   * Every lock of the file has to be there already, as they say where starting stock can be. Such a year can be empty. False means worked out again.
   */
  relock(year: number, figures: unknown, today: string): boolean {
    const own = storedYear.safeParse(figures); const held = own.success && own.data.year === year;
    if (held) return true;
    const r = { ...recordsOut(this.db, this.shopId, year, today, true), reworked: true, inconsistent: figures === undefined ? undefined : true };
    this.db.run('UPDATE year_locks SET snapshot = ? WHERE shop_id = ? AND year = ?', JSON.stringify(r), this.shopId, year);
    return held;
  }
  /** The locked cost of goods of every year that `unlock` opens, and what it becomes. The caller either rolls back the preview or checks it before committing. */
  unlockCosts(year: number): { costs: { year: number; was: number; now: number }[] } {
    const locks = this.db.all('SELECT year, locked FROM year_locks WHERE shop_id = ? AND year >= ? ORDER BY year', this.shopId, year)
      .map(l => ({ year: l.year, was: recordsOut(this.db, this.shopId, l.year, l.locked).sum.cost }));
    this.unlock(year);
    const { result: { years }, declared } = load(this.db, this.shopId, true); const lumps = lumpsOf(this.db, this.shopId);
    return { costs: locks.map(l => ({ ...l, now: yearSum(l.year, years, lumps, declared).cost })) };
  }
  confirmUnlock(year: number, shown: unknown) {
    // This is the write transaction itself. A changed amount or set of years rolls back the entire unlock.
    const { costs } = this.unlockCosts(year);
    const prior = (shown as { costs?: typeof costs } | null)?.costs;
    if (!costs.length || !Array.isArray(prior) || prior.length !== costs.length || costs.some(({ year, was, now }, i) =>
      prior[i]?.year !== year || prior[i]?.was !== was || prior[i]?.now !== now)) {
      throw new Oops(409, 'changed_lock', 'The years or amounts changed. Nothing was unlocked. Check the new figures before you decide.');
    }
    return { opened: costs.map(c => c.year) };
  }
  /** A lock covers every year before it, so the locks after this year have to go too. */
  unlock(year: number): { opened: number[] } {
    const opened = this.db.all('SELECT year FROM year_locks WHERE shop_id = ? AND year >= ? ORDER BY year', this.shopId, year).map((r) => r.year as number);
    this.db.run('DELETE FROM year_locks WHERE shop_id = ? AND year >= ?', this.shopId, year); this.finish();
    return { opened };
  }

  // Spreadsheet import

  /** What the columns of a file meant, for the next one with the same headings. */
  private keepColumns(print: string, columns: unknown): void {
    this.db.run('INSERT INTO column_maps (shop_id, fingerprint, columns) VALUES (?, ?, ?) ON CONFLICT (shop_id, fingerprint) DO UPDATE SET columns = excluded.columns', this.shopId, print, JSON.stringify(columns));
  }

  importRecipes(input: ImportIn) {
    const items: number[] = []; const recipes: number[] = []; const notes: number[] = []; const fees: number[] = []; const kept: string[] = [];
    const ids = new Map<string, number>();
    const { result } = load(this.db, this.shopId);
    const existing = this.db.all("SELECT * FROM items WHERE shop_id = ? AND kind = 'material' AND archived = 0", this.shopId);
    for (const m of input.materials) {
      const same = existing.find((r) => r.name_key === nameKey(m.name));
      if (same && same.dim === unit(m.unit).dim) {
        ids.set(m.key, same.id);
        if (m.density && !same.dens_w) this.db.run('UPDATE items SET dens_w = ?, dens_v = ? WHERE id = ?', m.density.weight, m.density.volume, same.id);
        const last = result.items.get(same.id)?.last;
        if (!m.price || (last && sameRate(last, m.price))) continue;
        // Other recipes use this price too, so an old sheet never replaces it by itself.
        if (last && !m.replace) kept.push(same.name); else notes.push(this.note(same.id, input.date, m.price));
        continue;
      }
      const id = this.newItem('material', same ? this.freeName('material', m.name) : m.name, m.unit);
      if (m.density) this.db.run('UPDATE items SET dens_w = ?, dens_v = ? WHERE id = ?', m.density.weight, m.density.volume, id);
      if (m.price) this.note(id, input.date, m.price);
      items.push(id);
      ids.set(m.key, id);
    }
    const defaultFee = this.db.get('SELECT id FROM fee_sets WHERE shop_id = ? AND is_default = 1', this.shopId)?.id ?? null;
    for (const r of input.recipes) {
      let feeId = defaultFee as number | null;
      if (r.fee) { feeId = this.addFee({ ...r.fee, isDefault: false }); fees.push(feeId); }
      const product = this.newItem('product', this.freeName('product', r.name), 'each');
      items.push(product);
      const id = this.db.insert('recipes', { shop_id: this.shopId, product_id: product, makes: r.makes, waste: r.waste ?? 0, minutes: r.minutes, price: r.price, postage: r.postage ?? 0, fee_id: feeId });
      this.writeLines(id, r.lines.map((l) => {
        const itemId = ids.get(l.key);
        if (!itemId) throw new Oops(400, 'import', `A material in ${r.name} was missing from the import. Nothing was saved.`);
        return { itemId, amount: l.amount, unit: l.unit };
      }), input.date);
      recipes.push(id);
    }
    // Only for materials this import added. One that is already tracked has better figures than an old sheet.
    const fresh = new Set(items);
    const lines = (input.stock ?? []).flatMap((x) => { const itemId = ids.get(x.key); return itemId && fresh.delete(itemId) ? [{ itemId, qty: x.qty }] : []; });
    const moves = lines.length ? this.addCounts({ date: input.date, lines }) : [];
    const marks = recipes.map((id) => this.mark(this.recipe(id)));
    const importId = this.db.insert('imports', { shop_id: this.shopId, kind: 'recipes', date: input.date, detail: JSON.stringify({ items, recipes, marks, notes, fees, moves, columns: Object.keys(input.columns ?? {}) }) });
    for (const [print, columns] of Object.entries(input.columns ?? {})) this.keepColumns(print, columns);
    this.finish();
    return { importId, recipes, counted: moves.length, kept };
  }
  private note(itemId: number, date: string, price: { cost: number; qty: number }): number {
    return this.db.insert('price_notes', { shop_id: this.shopId, item_id: itemId, date, seq: this.seq(), cost: price.cost, qty: price.qty });
  }
  private freeName(kind: string, name: string): string {
    let n = 1; let out = name;
    while (this.db.get('SELECT 1 AS x FROM items WHERE shop_id = ? AND kind = ? AND name_key = ? AND archived = 0', this.shopId, kind, nameKey(out))) out = `${name} (${++n})`;
    return out;
  }
  undoImport(id: number): void {
    const imp = this.one('imports', id, 'import');
    if (imp.undone) throw new Oops(409, 'undone', 'That import has already been undone.');
    if (imp.kind === 'sales') {
      for (const s of this.db.all('SELECT date FROM sales WHERE shop_id = ? AND import_id = ? AND deleted = 0', this.shopId, id)) this.openYear(s.date);
      this.db.run('DELETE FROM sales WHERE shop_id = ? AND import_id = ?', this.shopId, id);
      // What this file taught is forgotten with it. What was changed again since then stays.
      const learnt = JSON.parse(imp.detail) as { columns?: [print: string, now: string, was: string | null]; names?: LearntName[] };
      if (learnt.columns) {
        const [print, now, was] = learnt.columns;
        if (was === null) this.db.run('DELETE FROM column_maps WHERE shop_id = ? AND fingerprint = ? AND columns = ?', this.shopId, print, now);
        else this.db.run('UPDATE column_maps SET columns = ? WHERE shop_id = ? AND fingerprint = ? AND columns = ?', was, this.shopId, print, now);
      }
      for (const [label, now, was] of learnt.names ?? []) {
        if (was === null || !this.db.get('SELECT 1 AS x FROM items WHERE id = ?', was)) this.db.run('DELETE FROM listing_names WHERE shop_id = ? AND label_key = ? AND item_id = ?', this.shopId, label, now);
        else this.db.run('UPDATE listing_names SET item_id = ? WHERE shop_id = ? AND label_key = ? AND item_id = ?', was, this.shopId, label, now);
      }
      this.db.run('UPDATE imports SET undone = 1 WHERE id = ?', id);
      return;
    }
    const d = JSON.parse(imp.detail) as { items: number[]; recipes: number[]; notes: number[]; fees: number[]; moves?: number[]; columns?: string[] };
    // A count, or a new price for a material that was here before, is part of the records of its year.
    for (const m of d.moves ?? []) for (const r of this.db.all('SELECT date FROM moves WHERE shop_id = ? AND id = ? AND deleted = 0', this.shopId, m)) this.openYear(r.date);
    for (const n of d.notes) for (const r of this.db.all('SELECT date FROM price_notes WHERE shop_id = ? AND id = ?', this.shopId, n)) this.openYear(r.date);
    const mine = new Set(d.recipes);
    const blocks: string[] = [];
    const say = (n: number, one: string, many: string) => { if (n) blocks.push(`${n} ${n === 1 ? one : many}`); };
    const tally = { sales: new Set<number>(), buys: new Set<number>(), batches: new Set<number>(), moves: new Set<number>(), recipes: new Set<number>() };
    const items = new Set(d.items);
    for (const item of d.items) {
      for (const r of this.db.all('SELECT l.sale_id FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.item_id = ? AND s.deleted = 0', item)) tally.sales.add(r.sale_id);
      for (const r of this.db.all('SELECT l.purchase_id FROM purchase_lines l JOIN purchases p ON p.id = l.purchase_id WHERE l.item_id = ? AND p.deleted = 0', item)) tally.buys.add(r.purchase_id);
      for (const r of this.db.all('SELECT id FROM moves WHERE item_id = ? AND deleted = 0', item)) if (!d.moves?.includes(r.id)) tally.moves.add(r.id);
      for (const r of this.db.all('SELECT l.recipe_id FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id WHERE l.item_id = ? AND r.deleted = 0', item)) if (!mine.has(r.recipe_id)) tally.recipes.add(r.recipe_id);
    }
    for (const b of this.db.all('SELECT id, product_id, uses FROM batches WHERE shop_id = ? AND deleted = 0', this.shopId)) {
      if (items.has(b.product_id) || (JSON.parse(b.uses) as Use[]).some((u) => items.has(u.item))) tally.batches.add(b.id);
    }
    say(tally.sales.size, 'sale', 'sales'); say(tally.batches.size, 'batch', 'batches'); say(tally.buys.size, 'purchase', 'purchases');
    say(tally.moves.size, 'shelf entry', 'shelf entries'); say(tally.recipes.size, 'other recipe', 'other recipes');
    if (blocks.length) throw new Oops(409, 'blocked', `This import can't be undone because ${blocks.join(', ')} already use${tally.sales.size + tally.batches.size + tally.buys.size + tally.moves.size + tally.recipes.size === 1 ? 's' : ''} what it added. Delete ${blocks.length === 1 && blocks[0]!.startsWith('1 ') ? 'it' : 'them'} first. Nothing was changed.`);
    // An import is mostly undone because it was read wrongly, so its columns are not remembered either.
    for (const print of d.columns ?? []) this.db.run('DELETE FROM column_maps WHERE shop_id = ? AND fingerprint = ?', this.shopId, print);
    for (const r of d.recipes) this.db.run('DELETE FROM recipes WHERE shop_id = ? AND id = ?', this.shopId, r);
    for (const n of d.notes) this.db.run('DELETE FROM price_notes WHERE shop_id = ? AND id = ?', this.shopId, n);
    for (const i of d.items) {
      for (const t of ['sale_lines', 'purchase_lines', 'moves']) this.db.run(`DELETE FROM ${t} WHERE shop_id = ? AND item_id = ?`, this.shopId, i);
      this.db.run('DELETE FROM recipe_lines WHERE shop_id = ? AND item_id = ?', this.shopId, i);
      this.db.run('DELETE FROM batches WHERE shop_id = ? AND product_id = ?', this.shopId, i);
      this.db.run('DELETE FROM items WHERE shop_id = ? AND id = ?', this.shopId, i);
    }
    // A set of fees that something else uses by now stays.
    for (const f of d.fees ?? []) this.db.run('DELETE FROM fee_sets WHERE shop_id = ?1 AND id = ?2 AND NOT EXISTS (SELECT 1 FROM recipes WHERE fee_id = ?2) AND NOT EXISTS (SELECT 1 FROM sales WHERE fee_id = ?2)', this.shopId, f);
    this.db.run('UPDATE imports SET undone = 1 WHERE id = ?', id);
  }
}
