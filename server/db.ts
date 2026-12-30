import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';

const MIGRATIONS: string[] = [
  `
  CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, hash TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE shops (
    id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, currency TEXT NOT NULL DEFAULT 'USD', units TEXT NOT NULL DEFAULT 'us', hourly INTEGER NOT NULL DEFAULT 20000000,
    auto_make INTEGER NOT NULL DEFAULT 1, sample INTEGER NOT NULL DEFAULT 0, records_start TEXT NOT NULL,
    seq INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
    interval TEXT, paid_until INTEGER, first_paid INTEGER, cancel_at_end INTEGER NOT NULL DEFAULT 0,
    trial_ends INTEGER, trial_used INTEGER NOT NULL DEFAULT 0, ended TEXT,
    last_used INTEGER NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, home_id INTEGER REFERENCES shops(id) ON DELETE SET NULL, expires INTEGER NOT NULL);
  CREATE TABLE items (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, name TEXT NOT NULL, name_key TEXT NOT NULL, dim TEXT NOT NULL, unit TEXT NOT NULL, low_at INTEGER,
    dens_w INTEGER, dens_v INTEGER, archived INTEGER NOT NULL DEFAULT 0, UNIQUE (shop_id, kind, name_key));
  CREATE TABLE price_notes (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, date TEXT NOT NULL, seq INTEGER NOT NULL, cost INTEGER NOT NULL, qty INTEGER NOT NULL);
  CREATE TABLE fee_sets (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    name TEXT NOT NULL, pct INTEGER NOT NULL, per_order INTEGER NOT NULL, per_item INTEGER NOT NULL, is_default INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recipes (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, makes INTEGER NOT NULL, waste INTEGER NOT NULL DEFAULT 0,
    minutes INTEGER, price INTEGER, postage INTEGER NOT NULL DEFAULT 0, fee_id INTEGER REFERENCES fee_sets(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'working', note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recipe_lines (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    recipe_id INTEGER NOT NULL REFERENCES recipes(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id),
    amount INTEGER NOT NULL, unit TEXT NOT NULL, pos INTEGER NOT NULL);
  CREATE TABLE purchases (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, supplier TEXT NOT NULL DEFAULT '', delivery INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE purchase_lines (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE, item_id INTEGER NOT NULL REFERENCES items(id),
    packs INTEGER NOT NULL, size INTEGER NOT NULL, unit TEXT NOT NULL, cost INTEGER NOT NULL, qty INTEGER NOT NULL, delivered INTEGER NOT NULL, pos INTEGER NOT NULL);
  CREATE TABLE batches (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, product_id INTEGER NOT NULL REFERENCES items(id), planned INTEGER NOT NULL, made INTEGER NOT NULL,
    uses TEXT NOT NULL, incomplete INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE imports (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, date TEXT NOT NULL, detail TEXT NOT NULL, undone INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE sales (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, order_no TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL DEFAULT '',
    postage_charged INTEGER NOT NULL DEFAULT 0, postage_paid INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0, refund INTEGER NOT NULL DEFAULT 0,
    fee INTEGER NOT NULL DEFAULT 0, fee_id INTEGER REFERENCES fee_sets(id) ON DELETE SET NULL, fee_manual INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '', ext_key TEXT, import_id INTEGER REFERENCES imports(id), deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE sale_lines (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE, item_id INTEGER REFERENCES items(id), label TEXT NOT NULL DEFAULT '',
    qty INTEGER NOT NULL, price INTEGER NOT NULL, mode TEXT NOT NULL, snap TEXT, pos INTEGER NOT NULL);
  CREATE TABLE moves (id INTEGER PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    date TEXT NOT NULL, seq INTEGER NOT NULL, type TEXT NOT NULL, item_id INTEGER NOT NULL REFERENCES items(id), qty INTEGER NOT NULL,
    value INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE lumps (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, year INTEGER NOT NULL, kind TEXT NOT NULL,
    value INTEGER NOT NULL, extra_ok INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (shop_id, year, kind));
  CREATE TABLE listing_names (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, label_key TEXT NOT NULL,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, PRIMARY KEY (shop_id, label_key));
  CREATE TABLE column_maps (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL, columns TEXT NOT NULL, PRIMARY KEY (shop_id, fingerprint));
  CREATE TABLE year_locks (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, year INTEGER NOT NULL, locked TEXT NOT NULL, snapshot TEXT NOT NULL, PRIMARY KEY (shop_id, year));
  CREATE TABLE checkouts (id TEXT PRIMARY KEY, shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, interval TEXT NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE idem_keys (shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE, key TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (shop_id, key));
  CREATE TABLE resets (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE mail_outbox (id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, address TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL, created INTEGER NOT NULL);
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
  CREATE INDEX sessions_shop ON sessions(shop_id);
  CREATE INDEX shops_user ON shops(user_id);
  `,
];

export type Row = Record<string, any>;

/** A thin wrapper so every query is prepared once and every value is bound, never pasted into SQL. */
export class Db {
  readonly raw: DatabaseSync;
  private cache = new Map<string, StatementSync>();

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.raw = new DatabaseSync(path);
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000; PRAGMA synchronous = NORMAL;');
    const at = (this.raw.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    MIGRATIONS.slice(at).forEach((sql, i) => {
      this.raw.exec('BEGIN');
      try {
        this.raw.exec(sql);
        this.raw.exec(`PRAGMA user_version = ${at + i + 1}`);
        this.raw.exec('COMMIT');
      } catch (e) { this.raw.exec('ROLLBACK'); throw e; }
    });
  }
  private prep(sql: string): StatementSync {
    let s = this.cache.get(sql);
    if (!s) { s = this.raw.prepare(sql); this.cache.set(sql, s); }
    return s;
  }
  all(sql: string, ...args: SQLInputValue[]): Row[] { return this.prep(sql).all(...args) as Row[]; }
  get(sql: string, ...args: SQLInputValue[]): Row | undefined { return this.prep(sql).get(...args) as Row | undefined; }
  run(sql: string, ...args: SQLInputValue[]): number { return Number(this.prep(sql).run(...args).changes); }
  insert(table: string, row: Record<string, SQLInputValue>): number {
    const keys = Object.keys(row);
    const r = this.prep(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`).run(...Object.values(row));
    return Number(r.lastInsertRowid);
  }
  /** Runs fn in one transaction. `keep` decides at the end whether to save or roll back. */
  tx<T>(fn: () => T, keep = true): T {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.raw.exec(keep ? 'COMMIT' : 'ROLLBACK');
      return out;
    } catch (e) { this.raw.exec('ROLLBACK'); throw e; }
  }
  close() { this.raw.close(); }
}
