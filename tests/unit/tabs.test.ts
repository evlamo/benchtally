// Two tabs on one database. A change goes into the shop its tab shows, or it changes nothing at all.
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { Db } from '../../backend/db.ts';
import { keepShop, openBackup, ownNow } from '../../backend/restore.ts';
import { M } from '../../shared/money.ts';
import type { State } from '../../shared/types.ts';
import { tab } from './tab.ts';

const c = (n: number) => Math.round(n * M);
const TODAY = new Date().toISOString().slice(0, 10); const YEAR = Number(TODAY.slice(0, 4));

/** One browser: a database that tabs share, and that a backup can take the place of. */
class Browser {
  db = new Db();
  app = createApp(this.db);
  put(db: Db) { this.db = db; this.app = createApp(db); }
  tab() {
    let me = tab(this.app); let of = this.app; let n = 0;
    const raw = (method: string, path: string, body?: unknown) => {
      if (of !== this.app) { const { shown } = me; me = tab(this.app); me.shown = shown; of = this.app; }
      return me.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': TODAY, 'idempotency-key': `t${++n}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    };
    const ask = async (method: string, path: string, body?: unknown) => { const r = await raw(method, path, body); const text = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${text}`); return JSON.parse(text); };
    return { raw, ask, state: () => ask('GET', '/state') as Promise<State>, get shown() { return me.shown; }, showing: (mark: string) => { me.shown = mark; } };
  }
  /** Every row of every table, so nothing can change without being seen. */
  rows() { return JSON.stringify(this.db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((t) => [t.name, this.db.all(`SELECT * FROM ${t.name}`)])); }
}
type Tab = ReturnType<Browser['tab']>;

/** A shop with one of everything, so each address below has something with that number to change. */
async function fill(t: Tab) {
  await t.ask('POST', '/shop');
  const wax = (await t.ask('POST', '/materials', { name: 'Wax', unit: 'g' })).id;
  const recipe = (await t.ask('POST', '/recipes', { name: 'Candle', makes: 2, minutes: c(30), price: c(18), waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId: wax, amount: c(100), unit: 'g' }] })).id;
  const product = (await t.state()).recipes[0]!.productId; const fee = (await t.state()).fees[0]!.id;
  const buy = { date: TODAY, supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: c(1), size: c(1000), unit: 'g', cost: c(10) }] };
  const purchase = (await t.ask('POST', '/purchases', buy)).id;
  const made = { date: TODAY, recipeId: recipe, planned: 2, made: 2, note: '' }; const batch = (await t.ask('POST', '/batches', made)).id;
  const sold = { date: TODAY, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: product, label: '', qty: 1, price: c(18) }] };
  const sale = (await t.ask('POST', '/sales', sold)).id;
  const move = (await t.ask('POST', '/moves', { type: 'waste', date: TODAY, itemId: wax, qty: c(1), note: '' })).id;
  const sheet = { date: TODAY, materials: [{ key: 'j', name: 'Jar', unit: 'each', price: { cost: c(36), qty: c(24) }, density: null }], recipes: [{ name: 'Second', makes: 1, minutes: null, price: null, lines: [{ key: 'j', amount: c(1), unit: 'each' }] }] };
  await t.ask('POST', '/imports/recipes', sheet);
  const lastImport = (await t.state()).lastImport!.id;
  return { wax, recipe, product, fee, purchase, batch, sale, move, lastImport, buy, made, sold, sheet };
}
type Made = Awaited<ReturnType<typeof fill>>;

/** Every address that changes something, with a request that would work if the shop were still there. */
const CHANGES: Record<string, (x: Made) => [path: string, body?: unknown]> = {
  'PATCH /shop': () => ['/shop', { name: 'Renamed' }],
  'POST /materials': () => ['/materials', { name: 'Lost wax', unit: 'g' }],
  'PATCH /materials/:id': (x) => [`/materials/${x.wax}`, { name: 'Renamed' }],
  'DELETE /materials/:id': (x) => [`/materials/${x.wax}`],
  'POST /openings': (x) => ['/openings', { itemId: x.wax, qty: c(5), value: c(1) }],
  'POST /recipes': () => ['/recipes', { name: 'Third', makes: 1, minutes: null, price: null, waste: 0, postage: 0, feeId: null, note: '', lines: [] }],
  'PATCH /recipes/:id': (x) => [`/recipes/${x.recipe}`, { name: 'Renamed', makes: 1, minutes: null, price: null, waste: 0, postage: 0, feeId: null, note: '', lines: [] }],
  'DELETE /recipes/:id': (x) => [`/recipes/${x.recipe}`],
  'POST /recipes/:id/restore': (x) => [`/recipes/${x.recipe}/restore`],
  'POST /recipes/:id/price': (x) => [`/recipes/${x.recipe}/price`, { price: c(1) }],
  'POST /prices': (x) => ['/prices', { prices: [{ id: x.recipe, price: c(1) }] }],
  'POST /recipes/:id/deduct': (x) => [`/recipes/${x.recipe}/deduct`],
  'POST /fees': () => ['/fees', { name: 'New', pct: 0, perOrder: 0, perItem: 0 }],
  'PATCH /fees/:id': (x) => [`/fees/${x.fee}`, { name: 'Renamed', pct: 0, perOrder: 0, perItem: 0 }],
  'DELETE /fees/:id': (x) => [`/fees/${x.fee}`],
  'POST /purchases': (x) => ['/purchases', x.buy],
  'PATCH /purchases/:id': (x) => [`/purchases/${x.purchase}`, x.buy],
  'POST /batches': (x) => ['/batches', x.made],
  'PATCH /batches/:id': (x) => [`/batches/${x.batch}`, x.made],
  'POST /sales': (x) => ['/sales', x.sold],
  'PATCH /sales/:id': (x) => [`/sales/${x.sale}`, x.sold],
  'POST /listings': (x) => ['/listings', { label: 'x', itemId: x.product }],
  'POST /counts': (x) => ['/counts', { date: TODAY, lines: [{ itemId: x.wax, qty: c(3) }] }],
  'POST /counts/check': (x) => ['/counts/check', { date: TODAY, lines: [{ itemId: x.wax, qty: c(3) }] }],
  'POST /moves': (x) => ['/moves', { type: 'waste', date: TODAY, itemId: x.wax, qty: c(1), note: '' }],
  'PATCH /moves/:id': (x) => [`/moves/${x.move}`, { qty: c(2) }],
  'DELETE /entries/:kind/:id': (x) => [`/entries/sale/${x.sale}`],
  'POST /entries/:kind/:id/restore': (x) => [`/entries/sale/${x.sale}/restore`],
  'POST /records/:year/lump': () => [`/records/${YEAR}/lump`, { kind: 'purchases', value: c(5) }],
  'POST /records/:year/lumps': () => [`/records/${YEAR}/lumps`, { purchases: c(5), was: { purchases: null } }],
  'POST /records/:year/lock': () => [`/records/${YEAR - 1}/lock`],
  'POST /records/:year/unlock': () => [`/records/${YEAR}/unlock`],
  'POST /imports/recipes': (x) => ['/imports/recipes', x.sheet],
  'POST /imports/sales': () => ['/imports/sales', { orders: [] }],
  'POST /imports/sales/check': () => ['/imports/sales/check', { keys: ['a'] }],
  'POST /imports/:id/undo': (x) => [`/imports/${x.lastImport}/undo`],
  'POST /shop/delete': () => ['/shop/delete', { name: 'My shop', version: 1 }],
};
/** These choose a shop instead of changing one, and are tested by name further down. */
const DOORS = ['POST /shop', 'POST /sample', 'POST /sample/clear'];

const remove = (b: Browser, t: Tab) => t.ask('POST', '/shop/delete', { name: 'My shop', version: ownNow(b.db)!.version });
/** What the other tab can do to the shop this tab shows. */
const GONE: Record<string, { does: (b: Browser, other: Tab) => Promise<unknown>; code: string; says: string }> = {
  'replaced it from a backup of the same shop': { does: async (b) => { const { db } = openBackup(b.db.image()); keepShop(db, 1); b.put(db); }, code: 'other_shop', says: 'This shop was replaced in another tab.' },
  'deleted it': { does: remove, code: 'no_shop', says: 'This shop was deleted in another tab.' },
  'deleted it and filled a new one': { does: async (b, o) => { await remove(b, o); await fill(o); }, code: 'other_shop', says: 'This shop was replaced in another tab.' },
  'deleted it and opened the sample': { does: async (b, o) => { await remove(b, o); await o.ask('POST', '/sample'); }, code: 'no_shop', says: 'This shop was deleted in another tab.' },
};

describe('every address that changes something', () => {
  it('is in the table here, so a new one cannot be forgotten', () => {
    const there = createApp(new Db()).routes.filter((r) => !['GET', 'ALL'].includes(r.method)).map((r) => `${r.method} ${r.path.replace('/api', '')}`);
    expect([...new Set(there)].sort()).toEqual([...Object.keys(CHANGES), ...DOORS].sort());
  });
  it('refuses a request that does not say which shop it is for', async () => {
    const b = new Browser(); const x = await fill(b.tab()); const before = b.rows();
    for (const [name, of] of Object.entries(CHANGES)) {
      const [path, body] = of(x);
      const r = await b.app.request(`/api${path}`, { method: name.split(' ')[0]!, headers: { 'x-today': TODAY }, ...(body ? { body: JSON.stringify(body) } : {}) });
      expect([r.status, (await r.json()).error.code], name).toEqual([400, 'which_shop']);
    }
    expect(b.rows()).toBe(before);
  });
  for (const [what, { does, code, says }] of Object.entries(GONE)) {
    it(`changes nothing once another tab ${what}`, async () => {
      const b = new Browser(); const mine = b.tab(); const x = await fill(mine);
      const other = b.tab(); await other.state(); await does(b, other);
      const before = b.rows();
      for (const [name, of] of Object.entries(CHANGES)) {
        const [path, body] = of(x);
        for (const p of [path, `${path}?preview=1`]) {
          const r = await mine.raw(name.split(' ')[0]!, p, body);
          expect([r.status, (await r.json()).error], `${name} ${p}`).toEqual([409, { code, message: says }]);
        }
      }
      for (const path of ['/state', '/sales', '/history', `/records/${YEAR}`, '/listings', `/items/${x.wax}/trace`, '/export/everything.json', '/export/sales.csv', `/export/year/${YEAR}/summary.csv`]) expect((await mine.raw('GET', path)).status, path).toBe(409);
      expect(b.rows()).toBe(before);
    });
  }
  it('goes into the own shop while another tab has the sample open, and leaves the sample as it was', async () => {
    const b = new Browser(); const mine = b.tab(); await fill(mine); const other = b.tab(); await other.ask('POST', '/sample');
    const sample = JSON.stringify(await other.state()); expect((await other.state()).shop.sample).toBe(true);
    for (const [name, of] of Object.entries(CHANGES)) {
      if (name === 'POST /shop/delete') continue;
      const fresh = new Browser(); const t = fresh.tab(); const y = await fill(t); const s = fresh.tab(); await s.ask('POST', '/sample'); const was = JSON.stringify(await s.state());
      const [path, body] = of(y); await t.raw(name.split(' ')[0]!, path, body);
      expect(JSON.stringify(await s.state()), name).toBe(was); expect((await t.state()).shop.sample, name).toBe(false);
    }
    await mine.ask('POST', '/materials', { name: 'Lost wax', unit: 'g' });
    expect(JSON.stringify(await other.state())).toBe(sample); await other.ask('POST', '/sample/clear');
    expect((await other.state()).items.map((i) => i.name)).toContain('Lost wax');
  });
  it('goes into the sample, never the own shop, from a tab that shows the sample', async () => {
    const b = new Browser(); const mine = b.tab(); await fill(mine); const own = JSON.stringify(await mine.state());
    const other = b.tab(); await other.ask('POST', '/sample'); const { recipes, items } = await other.state();
    await other.ask('POST', '/materials', { name: 'Trying things', unit: 'g' }); await other.ask('POST', `/recipes/${recipes[0]!.id}/price`, { price: c(99) }); await other.ask('PATCH', `/materials/${items.find((i) => i.kind === 'material')!.id}`, { name: 'Changed' });
    expect(JSON.stringify(await mine.state())).toBe(own);
    // Deleting the own shop does not touch the sample either.
    const sample = (await other.state()).items; await remove(b, mine); expect((await other.state()).items).toEqual(sample);
    expect(await mine.ask('GET', '/state')).toEqual({ none: true });
  });
});

describe('deleting a shop', () => {
  it('needs the shop to be as it was when the question was asked', async () => {
    const b = new Browser(); const mine = b.tab(); await fill(mine); const asked = ownNow(b.db)!;
    await b.tab().ask('POST', '/materials', { name: 'Added since', unit: 'g' }); const before = b.rows();
    const no = async (body: unknown, status: number, code: string) => { const r = await mine.raw('POST', '/shop/delete', body); expect([r.status, (await r.json()).error.code]).toEqual([status, code]); expect(b.rows()).toBe(before); };
    await no({ name: 'My shop', version: asked.version }, 409, 'asked'); await no({ name: 'My shop' }, 400, 'input'); await no({ name: 'Other', version: ownNow(b.db)!.version }, 400, 'name');
    await mine.ask('POST', '/shop/delete', { name: 'My shop', version: ownNow(b.db)!.version }); expect(ownNow(b.db)).toBeNull();
  });
});

describe('choosing a shop', () => {
  it('starts one only where there is none, and says so where there is', async () => {
    const b = new Browser(); const first = b.tab(); expect(await first.ask('GET', '/state')).toEqual({ none: true });
    const other = b.tab(); await fill(other); const before = b.rows();
    const r = await first.raw('POST', '/shop'); expect([r.status, (await r.json()).error]).toEqual([409, { code: 'other_shop', message: 'There is a shop in this browser now.' }]);
    expect((await first.raw('POST', '/materials', { name: 'Lost wax', unit: 'g' })).status).toBe(409); expect(b.rows()).toBe(before);
    expect((await first.state()).recipes).toHaveLength(2); await first.ask('POST', '/shop'); expect(b.rows()).toBe(before);
  });
  it('a new tab opens the own shop, never the sample another tab is in', async () => {
    const b = new Browser(); await b.tab().ask('POST', '/sample'); const late = b.tab(); expect(await late.ask('GET', '/state')).toEqual({ none: true });
    await fill(late); expect((await b.tab().state()).shop.sample).toBe(false);
  });
  it('two tabs share one sample, and the one left behind is told when it is closed', async () => {
    const b = new Browser(); const a = b.tab(); const z = b.tab(); await a.ask('POST', '/sample'); await z.ask('POST', '/sample'); expect(z.shown).toBe(a.shown);
    await a.ask('POST', '/sample/clear'); const r = await z.raw('POST', '/materials', { name: 'x', unit: 'g' });
    expect([r.status, (await r.json()).error]).toEqual([409, { code: 'no_shop', message: 'The sample shop was closed in another tab.' }]);
    await z.ask('POST', '/sample/clear'); expect(await z.ask('GET', '/state')).toEqual({ none: true });
  });
  it('a sample opened again is another sample: what was typed for the last one does not reach it', async () => {
    const b = new Browser(); const a = b.tab(); const z = b.tab(); await a.ask('POST', '/sample'); await z.ask('POST', '/sample');
    await a.ask('POST', '/sample/clear'); await a.ask('POST', '/sample'); expect((await z.raw('POST', '/materials', { name: 'x', unit: 'g' })).status).toBe(409);
    // Leaving the one that is gone does not close the new one.
    const before = b.rows(); await z.ask('POST', '/sample/clear'); expect(b.rows()).toBe(before);
  });
  it('leaving the sample from a tab that shows the own shop does nothing', async () => {
    const b = new Browser(); const a = b.tab(); await fill(a); await b.tab().ask('POST', '/sample'); const before = b.rows();
    await a.ask('POST', '/sample/clear'); expect(b.rows()).toBe(before);
  });
});

describe('a shop brought back from a backup', () => {
  it('is a different one each time, though every number in it is the same', async () => {
    const b = new Browser(); const t = b.tab(); await fill(t); const { shop } = await t.state(); const image = b.db.image();
    const marks = [shop.mark, ...[0, 1].map(() => { const { db } = openBackup(image); keepShop(db, 1); return db.get('SELECT mark FROM shops')!.mark as string; })];
    expect(new Set(marks).size).toBe(3);
  });
  it('is asked about with what is saved at that moment', async () => {
    const b = new Browser(); expect(ownNow(b.db)).toBeNull(); const s = b.tab(); await s.ask('POST', '/sample'); expect(ownNow(b.db)).toBeNull();
    const t = b.tab(); await fill(t); const was = ownNow(b.db)!; expect(was).toMatchObject({ name: 'My shop', recipes: 2, sales: 1, mark: (await t.state()).shop.mark });
    await t.ask('POST', '/materials', { name: 'More', unit: 'g' }); expect(ownNow(b.db)).not.toEqual(was);
  });
  it('never gives a number that was used before to something else', async () => {
    const b = new Browser(); const t = b.tab(); const x = await fill(t);
    const top = Math.max(...(await t.state()).items.map((i) => i.id)); await t.ask('POST', `/imports/${x.lastImport}/undo`);
    expect((await t.ask('POST', '/materials', { name: 'After', unit: 'g' })).id).toBeGreaterThan(top);
  });
});

describe('a file saved before shops had a mark', () => {
  const file = () => new Uint8Array(gunzipSync(Buffer.from(readFileSync(new URL('../fixtures/before-marks.txt', import.meta.url), 'utf8'), 'base64')));
  const want = JSON.parse(readFileSync(new URL('../fixtures/before-marks-expected.json', import.meta.url), 'utf8'));
  it('opens in the browser it was made in, with both shops and the same mark in every tab', async () => {
    const [b, z] = [new Browser(), new Browser()]; b.put(new Db(file())); z.put(new Db(file()));
    const own = await b.tab().state(); expect(own.shop.name).toBe(want.shop); expect((await z.tab().state()).shop.mark).toBe(own.shop.mark);
    const s = b.tab(); await s.ask('POST', '/sample'); expect((await s.state()).recipes).toHaveLength(5); expect((await s.state()).shop.mark).not.toBe(own.shop.mark);
  });
  it('opens as a backup with the same numbers', async () => {
    const { db, shops } = openBackup(file()); expect(shops).toHaveLength(1); keepShop(db, shops[0]!.id); const b = new Browser(); b.put(db); const t = b.tab(); const s = await t.state();
    expect({ recipes: s.recipes.map((r) => r.name), items: s.items.map((i) => ({ name: i.name, onHand: i.onHand })), counts: s.counts }).toEqual({ recipes: want.recipes, items: want.items, counts: want.counts });
    expect((await t.ask('GET', '/sales')).sales.map((o: { orderNo: string; cost: number; kept: number }) => ({ order: o.orderNo, cost: o.cost, kept: o.kept }))).toEqual(want.sales);
  });
});
