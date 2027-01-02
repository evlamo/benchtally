import sqlite3InitModule, { type Database, type PreparedStatement, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { SAMPLE } from './tab.ts';

/**
 * Goes up when the tables change. An older file is never altered in place: its rows are copied into tables made from here,
 * so nothing an earlier version kept beside them stays in the file.
 */
const SHAPE = 4;

/**
 * `mark` is which shop this is. A shop brought back from a backup gets a new one, because its rows have the same numbers as before.
 * AUTOINCREMENT, so that no number inside a shop is ever given to something else either.
 */
const SCHEMA = `
  CREATE TABLE shops (id INTEGER PRIMARY KEY AUTOINCREMENT, mark TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'USD', units TEXT NOT NULL DEFAULT 'us', hourly INTEGER NOT NULL DEFAULT 20000000,
    auto_make INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, records_start TEXT NOT NULL,
    seq INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
  CREATE TABLE items (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, dim TEXT NOT NULL, unit TEXT NOT NULL, low_at INTEGER,
    dens_w INTEGER, dens_v INTEGER, archived INTEGER NOT NULL DEFAULT 0, UNIQUE (shop_id, kind, name_key));
  CREATE TABLE price_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, date TEXT NOT NULL, seq INTEGER NOT NULL, cost INTEGER NOT NULL, qty INTEGER NOT NULL);
  CREATE TABLE fee_sets (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    name TEXT NOT NULL, pct INTEGER NOT NULL, per_order INTEGER NOT NULL, per_item INTEGER NOT NULL, is_default INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recipes (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, makes INTEGER NOT NULL, waste INTEGER NOT NULL DEFAULT 0,
    minutes INTEGER, price INTEGER, postage INTEGER NOT NULL DEFAULT 0, fee_id INTEGER REFERENCES fee_sets(id) ON DELETE SET NULL,
    note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recipe_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id),
    amount INTEGER NOT NULL, unit TEXT NOT NULL, pos INTEGER NOT NULL);
  CREATE TABLE purchases (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, supplier TEXT NOT NULL DEFAULT '', delivery INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, place INTEGER);
  CREATE TABLE purchase_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id),
    packs INTEGER NOT NULL, size INTEGER NOT NULL, unit TEXT NOT NULL, cost INTEGER NOT NULL, qty INTEGER NOT NULL, delivered INTEGER NOT NULL, pos INTEGER NOT NULL);
  CREATE TABLE batches (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, product_id INTEGER NOT NULL REFERENCES items(id), planned INTEGER NOT NULL, made INTEGER NOT NULL,
    uses TEXT NOT NULL, incomplete INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, place INTEGER);
  CREATE TABLE imports (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, date TEXT NOT NULL, detail TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE sales (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, order_no TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL DEFAULT '',
    postage_charged INTEGER NOT NULL DEFAULT 0, postage_paid INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, refund INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0, fee_id INTEGER REFERENCES fee_sets(id) ON DELETE SET NULL, fee_manual INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '', ext_key TEXT, import_id INTEGER REFERENCES imports(id), deleted INTEGER NOT NULL DEFAULT 0, place INTEGER);
  CREATE TABLE sale_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE, item_id INTEGER REFERENCES items(id), label TEXT NOT NULL DEFAULT '',
    qty INTEGER NOT NULL, price INTEGER NOT NULL, mode TEXT NOT NULL, snap TEXT, pos INTEGER NOT NULL);
  CREATE TABLE moves (id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, item_id INTEGER NOT NULL REFERENCES items(id), qty INTEGER NOT NULL,
    value INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, place INTEGER);
  CREATE TABLE lumps (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, year INTEGER NOT NULL, kind TEXT NOT NULL,
    value INTEGER NOT NULL, extra_ok INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (shop_id, year, kind));
  CREATE TABLE listing_names (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, label_key TEXT NOT NULL,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (shop_id, label_key));
  CREATE TABLE column_maps (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL, columns TEXT NOT NULL, PRIMARY KEY (shop_id, fingerprint));
  CREATE TABLE year_locks (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, year INTEGER NOT NULL, locked TEXT NOT NULL, snapshot TEXT NOT NULL, held TEXT, PRIMARY KEY (shop_id, year));
  CREATE TABLE idem_keys (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, key TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (shop_id, key));
  CREATE INDEX items_shop ON items(shop_id);
  CREATE INDEX notes_shop ON price_notes(shop_id);
  CREATE INDEX recipes_shop ON recipes(shop_id);
  CREATE INDEX lines_recipe ON recipe_lines(recipe_id);
  CREATE INDEX lines_item ON recipe_lines(item_id);
  CREATE INDEX purchases_shop ON purchases(shop_id, date);
  CREATE INDEX plines_shop ON purchase_lines(shop_id);
  CREATE INDEX plines_purchase ON purchase_lines(purchase_id);
  CREATE INDEX batches_shop ON batches(shop_id, date);
  CREATE INDEX sales_shop ON sales(shop_id, date);
  CREATE UNIQUE INDEX sales_ext ON sales(shop_id, ext_key) WHERE ext_key IS NOT NULL AND deleted = 0;
  CREATE INDEX slines_shop ON sale_lines(shop_id);
  CREATE INDEX slines_sale ON sale_lines(sale_id);
  CREATE INDEX moves_shop ON moves(shop_id, date);
`;

/** Columns that files from earlier versions do not have. Left out, they are empty. */
export const LATER_COLUMNS = new Set(['place']);

/** Earlier versions put every count at the end of its day. Theirs stay after everything recorded up to now. */
export const PIN_COUNTS = `UPDATE moves SET place = MAX((SELECT seq FROM shops WHERE id = moves.shop_id),
  ${['purchases', 'batches', 'sales', 'moves'].map((t) => `COALESCE((SELECT MAX(seq) FROM ${t} o WHERE o.shop_id = moves.shop_id), 0)`).join(', ')})
  WHERE type = 'count' AND place IS NULL`;

export type Row = Record<string, any>;
export type Value = string | number | null;

const sqlite: Sqlite3Static = await sqlite3InitModule();

/** A saved file that is not a database this version can read. */
export class NotOurs extends Error {}

const MAGIC = 'SQLite format 3\0';
export const isDatabase = (bytes: Uint8Array): boolean => bytes.length >= 512 && [...MAGIC].every((ch, i) => bytes[i] === ch.charCodeAt(0));
/** The number a file carries in its header for the version of its tables. */
const shapeOf = (bytes: Uint8Array): number => new DataView(bytes.buffer, bytes.byteOffset).getUint32(60);

export const newMark = (sample = false): string => `${sample ? SAMPLE : ''}${crypto.randomUUID()}`;

/**
 * SQLite running in memory, the same in the browser and in the tests. Whoever holds it saves the image.
 * Every query is prepared once and every value is bound, never pasted into SQL.
 */
export class Db {
  readonly raw: Database;
  /** Goes up with every change that was kept, so the holder knows when to save. */
  changes = 0;
  private cache = new Map<string, PreparedStatement>();

  constructor(image?: Uint8Array) {
    const at = image ? shapeOf(image) : 0;
    if (at > SHAPE) throw new NotOurs('That backup was made by a newer Benchtally. Update this one first.');
    this.raw = new sqlite.oo1.DB(':memory:');
    try {
      if (image && at === SHAPE) this.fill('main', image);
      else {
        this.raw.exec(`PRAGMA foreign_keys = OFF; BEGIN; ${SCHEMA} PRAGMA user_version = ${SHAPE}; COMMIT`);
        if (image) this.pour(image);
      }
      this.raw.exec('PRAGMA foreign_keys = ON');
    } catch (e) { this.close(); throw e; }
  }
  /** Copies every row of an older file that these tables have a place for. */
  private pour(image: Uint8Array): void {
    this.raw.exec("ATTACH ':memory:' AS old");
    this.fill('old', image);
    if (this.raw.selectValue('PRAGMA old.integrity_check') !== 'ok') throw new NotOurs('The file is damaged.');
    this.raw.exec('BEGIN');
    for (const table of this.raw.selectValues("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'") as string[]) {
      const had = new Set(this.raw.selectValues('SELECT name FROM pragma_table_info(?, ?)', [table, 'old']));
      const cols = (this.raw.selectValues('SELECT name FROM pragma_table_info(?, ?)', [table, 'main']) as string[]).filter((c) => had.has(c)).join(', ');
      // An older shop has no mark. This one comes out the same in every tab, before anything is saved.
      const mark = table === 'shops' && !had.has('mark') ? [', mark', `, CASE sample WHEN 1 THEN '${SAMPLE}' ELSE '' END || 'old-' || id || '-' || created`] : ['', ''];
      this.raw.exec(`INSERT INTO main.${table} (${cols}${mark[0]}) SELECT ${cols}${mark[1]} FROM old.${table}`);
    }
    this.raw.exec(`${PIN_COUNTS}; COMMIT; DETACH old`);
  }
  private fill(name: 'main' | 'old', image: Uint8Array): void {
    const { capi, wasm } = sqlite;
    const copy = image.slice();
    // A file from the old server says it has a log beside it. In memory there is none.
    if (copy[18] === 2) copy[18] = 1;
    if (copy[19] === 2) copy[19] = 1;
    const p = wasm.allocFromTypedArray(copy);
    this.raw.checkRc(capi.sqlite3_deserialize(this.raw.pointer!, name, p, copy.length, copy.length, capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE));
  }
  private prep(sql: string): PreparedStatement {
    let s = this.cache.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  private ask<T>(sql: string, args: Value[], read: (s: PreparedStatement) => T): T {
    const s = this.prep(sql);
    try {
      if (args.length) s.bind(args);
      return read(s);
    } finally { s.reset(true); }
  }
  all(sql: string, ...args: Value[]): Row[] { return this.ask(sql, args, (s) => { const out: Row[] = []; while (s.step()) out.push(s.get({}) as Row); return out; }); }
  /**
   * Many rows at once, each a list in the order of `columns`. SQLite hands them over in one piece, many times faster than row by row.
   * For whole numbers and text only. `from` is everything after the columns, and `order` the order of the rows.
   */
  bulk(columns: string, from: string, args: Value[], order = ''): any[][] {
    return JSON.parse(this.get(`SELECT json_group_array(json_array(${columns})${order ? ` ORDER BY ${order}` : ''}) AS j FROM ${from}`, ...args)!.j);
  }
  get(sql: string, ...args: Value[]): Row | undefined { return this.ask(sql, args, (s) => (s.step() ? s.get({}) as Row : undefined)); }
  run(sql: string, ...args: Value[]): number {
    this.ask(sql, args, (s) => { s.step(); });
    this.changes++;
    return Number(this.raw.changes());
  }
  insert(table: string, row: Record<string, Value>): number {
    const keys = Object.keys(row);
    this.run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...Object.values(row));
    return Number(sqlite.capi.sqlite3_last_insert_rowid(this.raw.pointer!));
  }
  /** Runs fn in one transaction. `keep` decides at the end whether to save or roll back. */
  tx<T>(fn: () => T, keep = true): T {
    const before = this.changes;
    this.raw.exec('BEGIN');
    try {
      const out = fn();
      this.raw.exec(keep ? 'COMMIT' : 'ROLLBACK');
      if (!keep) this.changes = before;
      return out;
    } catch (e) { this.raw.exec('ROLLBACK'); this.changes = before; throw e; }
  }
  /** The whole database as the bytes of an ordinary SQLite file. */
  image(): Uint8Array<ArrayBuffer> { return new Uint8Array(sqlite.capi.sqlite3_js_db_export(this.raw)); }
  close(): void {
    for (const s of this.cache.values()) s.finalize();
    this.cache.clear();
    this.raw.close();
  }
}
