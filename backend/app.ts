import { Hono, type Context } from 'hono';
import { z, type ZodType } from 'zod';
import { hash } from '../shared/import/sales.ts';
import * as S from '../shared/schema.ts';
import { newMark, type Db, type Row } from './db.ts';
import { countCheck, forget, historyOut, itemTrace, leftAfter, oneSale, previewOf, recordsOut, salesPage, stateOut, withOne, type Loaded } from './ledger.ts';
import { exportAll, exportFile, FILES, yearCsv, type FileName } from './export.ts';
import { fillSample } from './sample.ts';
import { Oops, Service } from './service.ts';
import { NONE, SAMPLE } from './tab.ts';

const DAY = 86_400_000;
/** Changes that never rewrite a sale already saved. */
const ONLY_ADDS = new Set(['post /sales', 'post /batches', 'post /purchases', 'post /moves', 'post /counts', 'post /imports/sales', 'patch /purchases/:id', 'patch /batches/:id', 'patch /moves/:id']);

function read<T extends ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const issue = r.error.issues[0]!;
  const plainMessage = /^(Invalid|Expected|Unrecognized|Too )/.test(issue.message) ? 'Something in that form is missing or not in the right shape.' : issue.message;
  throw new Oops(400, 'input', plainMessage, issue.path.join('.'));
}

/**
 * Everything a page can ask for or save, as addresses under /api. It runs inside the page itself, on the database in memory,
 * so none of these requests leave the computer. See client/desk.ts for how it is opened and saved.
 */
export function createApp(db: Db): Hono {
  const app = new Hono();
  app.onError((e, c) => {
    if (e instanceof Oops) return c.json({ error: { code: e.code, message: e.message, ...(e.field ? { field: e.field } : {}) } }, e.status as 400);
    console.error(e);
    return c.json({ error: { code: 'fault', message: "That didn't work, and it's a fault in Benchtally. Your saved records are safe. Try again." } }, 500);
  });
  const api = new Hono();

  const today = (c: Context): string => {
    // The page says what day it is. Tests and downloads can carry it in the address instead.
    const t = c.req.header('x-today') ?? c.req.query('today') ?? '';
    const now = Date.now();
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(t) && Math.abs(new Date(`${t}T12:00:00Z`).getTime() - now) < 1.6 * DAY;
    return ok ? t : new Date(now).toISOString().slice(0, 10);
  };

  // The shop

  const newShop = (day: string, sample = false): number => {
    const id = db.insert('shops', { mark: newMark(sample), name: sample ? 'Sample shop' : 'My shop', records_start: `${day.slice(0, 4)}-01-01`, sample: sample ? 1 : 0, created: Date.now() });
    if (!sample) db.insert('fee_sets', { shop_id: id, name: 'Online shop (example, check your own)', pct: 95_000, per_order: 250_000, per_item: 200_000, is_default: 0 });
    return id;
  };
  const own = (): Row | undefined => db.get('SELECT * FROM shops WHERE sample = 0 ORDER BY id LIMIT 1');
  const sample = (): Row | undefined => db.get('SELECT * FROM shops WHERE sample = 1 ORDER BY id LIMIT 1');
  /** The mark of the shop the tab shows. The page sends it with every request, see tab.ts. */
  const said = (c: Context): string | undefined => c.req.header('x-shop');
  const marked = (mark: string): Row | undefined => db.get('SELECT * FROM shops WHERE mark = ?', mark);
  const gone = (mark: string): Oops => {
    const now = own();
    const what = mark.startsWith(SAMPLE) ? 'The sample shop was closed in another tab.'
      : mark === NONE ? (now ? 'There is a shop in this browser now.' : 'There is no shop here yet.')
        : `This shop was ${now ? 'replaced' : 'deleted'} in another tab.`;
    return new Oops(409, now ? 'other_shop' : 'no_shop', what);
  };
  /** The one shop a request is for. When it is no longer here, no other shop is read or changed in its place. */
  const need = (c: Context): { shop: Row } => {
    const mark = said(c);
    if (!mark) throw new Oops(400, 'which_shop', 'That request did not say which shop it is for.');
    const shop = marked(mark);
    if (!shop) throw gone(mark);
    return { shop };
  };
  const body = async (c: Context): Promise<unknown> => {
    const text = await c.req.text();
    if (!text) return {};
    try { return JSON.parse(text); } catch { throw new Oops(400, 'input', 'That request could not be read.'); }
  };

  /** ?early=1 says yes to starting the records earlier, see Service.fromStart. ?side= says where an entry goes against a count on its day. */
  const asked = (c: Context, shop: Row): Service => {
    const s = new Service(db, shop.id); s.startEarlier = c.req.query('early') === '1';
    const side = c.req.query('side'); if (side === 'ask' || side === 'before' || side === 'after') s.side = side;
    return s;
  };

  /**
   * Every change goes through here. It runs in one transaction, a repeated key returns the first answer,
   * and ?preview=1 works out the effect and then throws the change away.
   */
  const write = (path: string, method: 'post' | 'patch' | 'delete', fn: (s: Service, input: unknown, c: Context) => unknown) => {
    api[method](path, async (c) => {
      const { shop } = need(c);
      const input = await body(c);
      // The same press sent twice is one entry. The same form with another number in it is a new request, and never gets the old answer.
      const press = c.req.header('idempotency-key')?.slice(0, 100); const key = press && `${press} ${hash(JSON.stringify(input ?? null))}`;
      const preview = c.req.query('preview') === '1';
      if (key && !preview) {
        const seen = db.get('SELECT body FROM idem_keys WHERE shop_id = ? AND key = ?', shop.id, key);
        if (seen) return c.json(JSON.parse(seen.body));
      }
      const service = asked(c, shop);
      if (preview) {
        const one = (out: unknown, after: Loaded) => {
          const id = (out as { id?: number } | undefined)?.id;
          return !id ? {} : path === '/sales' ? { sale: oneSale(db, shop.id, id, after) } : path === '/batches' ? { left: leftAfter(after, id) } : {};
        };
        // &only=1 asks for the new entry alone, as a form does while it is filled in.
        if (c.req.query('only') === '1' && (path === '/sales' || path === '/batches')) {
          return c.json(db.tx(() => { const { out, loaded } = withOne(db, shop.id, () => fn(service, input, c)); return one(out, loaded); }, false));
        }
        return c.json(db.tx(() => {
          const { out, after, effect } = previewOf(db, shop.id, () => fn(service, input, c), !ONLY_ADDS.has(`${method} ${path}`));
          return { effect, version: shop.version, ...one(out, after) };
        }, false));
      }
      const out = db.tx(() => {
        // ?seen= is the version a preview was worked out from. What was agreed to has to be what happens.
        const seen = c.req.query('seen');
        if (seen !== undefined && Number(seen) !== db.get('SELECT version FROM shops WHERE id = ?', shop.id)!.version) throw new Oops(409, 'stale', 'Your records changed after this was worked out. Nothing was saved. Check the new figures.');
        const result = fn(service, input, c) ?? {};
        db.run('UPDATE shops SET version = version + 1 WHERE id = ?', shop.id);
        const saved = { ok: true, ...(result as object) };
        if (key) db.insert('idem_keys', { shop_id: shop.id, key, body: JSON.stringify(saved), created: Date.now() });
        return saved;
      });
      return c.json(out);
    });
  };
  const num = (c: Context, name = 'id'): number => {
    const n = Number(c.req.param(name));
    if (!Number.isInteger(n) || n <= 0) throw new Oops(404, 'missing', "That page isn't here.");
    return n;
  };
  const yearIn = (c: Context): number => {
    const y = Number(c.req.param('year'));
    if (!Number.isInteger(y) || y < 2000 || y > new Date().getUTCFullYear() + 1) throw new Oops(404, 'missing', 'Pick a year from 2000 to now.');
    return y;
  };

  // A tab that shows no shop yet gets the maker's own, never a sample another tab is looking around in.
  api.get('/state', (c) => {
    const mark = said(c);
    const shop = mark && mark !== NONE ? need(c).shop : own();
    return c.json(shop ? stateOut(db, shop, new Service(db, shop.id).unfinished()) : { none: true });
  });
  // These four are how a tab gets into a shop and out of it. Each answers with the mark of the shop the tab is in now.
  const inside = (c: Context, shop = own()) => c.json({ ok: true, shop: shop?.mark ?? null });
  api.post('/shop', (c) => {
    const mark = said(c);
    if (mark && !mark.startsWith(SAMPLE) && !marked(mark) && (mark !== NONE || own())) throw gone(mark);
    if (!own()) db.tx(() => newShop(today(c)));
    return inside(c);
  });
  api.post('/sample', (c) => {
    if (!sample()) db.tx(() => fillSample(db, newShop(today(c), true), today(c)));
    return inside(c, sample());
  });
  api.post('/sample/clear', (c) => {
    const shop = marked(said(c) ?? '');
    if (shop?.sample) { db.tx(() => db.run('DELETE FROM shops WHERE id = ?', shop.id)); forget(db, shop.id); }
    return inside(c);
  });
  api.post('/shop/delete', async (c) => {
    const { shop } = need(c);
    const { name, version } = read(z.object({ name: z.string().max(200), version: z.number().int() }), await body(c));
    // The maker said yes to deleting what was in it when they were asked.
    if (version !== shop.version) throw new Oops(409, 'asked', 'Your shop changed just now, so nothing was deleted. Look again.');
    if (name.trim() !== shop.name) throw new Oops(400, 'name', `Type ${shop.name} exactly as shown to delete it.`, 'name');
    db.tx(() => db.run('DELETE FROM shops WHERE id = ?', shop.id));
    db.raw.exec('VACUUM');
    forget(db, shop.id);
    return inside(c);
  });

  // Reading

  const q = (c: Context, name: string) => (c.req.query(name) ?? '').slice(0, 100);
  const paging = (c: Context) => ({ offset: Math.max(0, Number(c.req.query('offset')) || 0), limit: Math.min(200, Math.max(1, Number(c.req.query('limit')) || 50)) });
  api.get('/sales', (c) => c.json(salesPage(db, need(c).shop.id, { ...paging(c), show: q(c, 'show'), q: q(c, 'q') })));
  api.get('/sales/:id', (c) => {
    const sale = oneSale(db, need(c).shop.id, num(c));
    if (!sale) throw new Oops(404, 'missing', "That sale isn't here. It may have been deleted.");
    return c.json(sale);
  });
  api.get('/listings', (c) => {
    const { shop } = need(c);
    const labels = db.all('SELECT l.label, COUNT(*) AS n, SUM(l.qty) AS qty FROM sale_lines l JOIN sales s ON s.id = l.sale_id WHERE l.shop_id = ? AND l.item_id IS NULL AND s.deleted = 0 GROUP BY l.label ORDER BY n DESC', shop.id);
    const known = db.all('SELECT label_key, item_id FROM listing_names WHERE shop_id = ?', shop.id);
    return c.json({ unmatched: labels, known });
  });
  api.get('/column-map/:print', (c) => {
    const r = db.get('SELECT columns FROM column_maps WHERE shop_id = ? AND fingerprint = ?', need(c).shop.id, c.req.param('print'));
    return c.json({ columns: r ? JSON.parse(r.columns) : null });
  });
  api.get('/purchases/:id', (c) => c.json(new Service(db, need(c).shop.id).purchase(num(c))));
  api.get('/batches/:id', (c) => c.json(new Service(db, need(c).shop.id).batch(num(c))));
  api.get('/moves/:id', (c) => c.json(new Service(db, need(c).shop.id).move(num(c))));
  api.get('/history', (c) => c.json(historyOut(db, need(c).shop.id, { ...paging(c), type: q(c, 'type') })));
  api.get('/items/:id/trace', (c) => {
    const { shop } = need(c);
    new Service(db, shop.id).item(num(c));
    return c.json({ rows: itemTrace(db, shop.id, num(c)) });
  });
  api.get('/records/:year', (c) => c.json(recordsOut(db, need(c).shop.id, yearIn(c), today(c))));
  api.get('/records/:year/unlock', (c) => c.json(db.tx(() => new Service(db, need(c).shop.id).unlockCosts(yearIn(c)), false)));

  // Changing

  write('/shop', 'patch', (s, b) => {
    const i = read(S.shopIn, b);
    if (i.recordsStart) s.startOn(i.recordsStart);
    const set: Record<string, string | number> = {};
    if (i.name !== undefined) set.name = i.name;
    if (i.currency !== undefined) set.currency = i.currency;
    if (i.units !== undefined) set.units = i.units;
    if (i.hourly !== undefined) set.hourly = i.hourly;
    if (i.autoMake !== undefined) set.auto_make = i.autoMake ? 1 : 0;
    for (const [k, v] of Object.entries(set)) db.run(`UPDATE shops SET ${k} = ? WHERE id = ?`, v, s.shopId);
  });
  write('/materials', 'post', (s, b, c) => ({ id: s.addMaterial(read(S.materialIn, b), today(c)) }));
  write('/materials/:id', 'patch', (s, b, c) => s.editMaterial(num(c), read(S.materialEdit, b), today(c)));
  write('/materials/:id', 'delete', (s, _, c) => s.removeMaterial(num(c)));
  write('/openings', 'post', (s, b) => ({ id: s.setOpening(read(S.openingIn, b)) }));
  write('/recipes', 'post', (s, b, c) => ({ id: s.addRecipe(read(S.recipeIn, b), today(c)) }));
  write('/recipes/:id', 'patch', (s, b, c) => s.editRecipe(num(c), read(S.recipeIn, b), today(c)));
  write('/recipes/:id', 'delete', (s, _, c) => s.removeRecipe(num(c)));
  write('/recipes/:id/restore', 'post', (s, _, c) => s.restoreRecipe(num(c)));
  write('/recipes/:id/price', 'post', (s, b, c) => s.setPrice(num(c), read(z.object({ price: S.moneyIn('The price') }), b).price));
  write('/prices', 'post', (s, b) => { for (const p of read(S.pricesIn, b).prices) s.setPrice(p.id, p.price); });
  write('/recipes/:id/deduct', 'post', (s, _, c) => s.deductWaiting(num(c)));
  write('/fees', 'post', (s, b) => ({ id: s.addFee(read(S.feeIn, b)) }));
  write('/fees/:id', 'patch', (s, b, c) => s.editFee(num(c), read(S.feeIn, b)));
  write('/fees/:id', 'delete', (s, b, c) => s.removeFee(num(c), read(S.feeGone, b).recipes));
  write('/purchases', 'post', (s, b) => ({ id: s.addPurchase(read(S.purchaseIn, b)) }));
  write('/purchases/:id', 'patch', (s, b, c) => s.editPurchase(num(c), read(S.purchaseEdit, b)));
  write('/batches', 'post', (s, b) => ({ id: s.addBatch(read(S.batchIn, b)) }));
  write('/batches/:id', 'patch', (s, b, c) => s.editBatch(num(c), read(S.batchEdit, b)));
  write('/sales', 'post', (s, b) => ({ id: s.addSale(read(S.saleIn, b)) }));
  write('/sales/:id', 'patch', (s, b, c) => s.editSale(num(c), read(S.saleEdit, b)));
  write('/listings', 'post', (s, b) => { const i = read(z.object({ label: z.string().max(300), itemId: z.number().int() }), b); return { matched: s.matchListing(i.label, i.itemId) }; });
  write('/counts', 'post', (s, b) => ({ counted: s.addCounts(read(S.countIn, b)).length }));
  api.post('/counts/check', async (c) => {
    const { shop } = need(c); const input = read(S.countIn, await body(c));
    return c.json({ ...db.tx(() => countCheck(db, shop.id, () => asked(c, shop).addCounts(input)), false), version: shop.version });
  });
  write('/moves', 'post', (s, b) => ({ id: s.addMove(read(S.moveIn, b)) }));
  write('/moves/:id', 'patch', (s, b, c) => s.editMove(num(c), read(S.moveEdit, b)));
  const kindOf = (c: Context) => read(z.enum(['purchase', 'batch', 'sale', 'move']), c.req.param('kind'));
  write('/entries/:kind/:id', 'delete', (s, _, c) => s.setDeleted(kindOf(c), num(c), true));
  write('/entries/:kind/:id/restore', 'post', (s, _, c) => s.setDeleted(kindOf(c), num(c), false));
  write('/records/:year/lump', 'post', (s, b, c) => s.setLump(yearIn(c), read(S.lumpIn, b)));
  write('/records/:year/lumps', 'post', (s, b, c) => s.editLumps(yearIn(c), read(S.lumpsEdit, b)));
  write('/records/:year/lock', 'post', (s, _, c) => s.lock(yearIn(c), today(c)));
  write('/records/:year/unlock', 'post', (s, shown, c) => s.confirmUnlock(yearIn(c), shown));
  write('/imports/recipes', 'post', (s, b) => s.importRecipes(read(S.importIn, b)));
  write('/imports/sales', 'post', (s, b, c) => s.importSales(read(S.salesImportIn, b), today(c)));
  api.post('/imports/sales/check', async (c) => {
    const { shop } = need(c); const input = await body(c);
    if (input && typeof input === 'object' && 'orders' in input) {
      const file = read(S.salesImportIn.pick({ channel: true, orders: true }), input);
      return c.json(new Service(db, shop.id).reviewSales(file));
    }
    const q = read(z.object({ keys: z.array(z.string().max(120)).max(5000), channel: z.string().max(80).optional(), paid: z.array(z.number()).max(5000).optional(), dates: z.array(z.string().max(10)).max(5000).optional() }), input);
    return c.json(new Service(db, shop.id).knownOrders(q.keys, q.channel, q.paid, q.dates));
  });
  write('/imports/:id/undo', 'post', (s, _, c) => s.undoImport(num(c)));

  // Taking data out

  const download = (c: Context, name: string, type: string, text: string) => {
    c.header('Content-Type', `${type}; charset=utf-8`);
    c.header('Content-Disposition', `attachment; filename="${name}"`);
    return c.body(text);
  };
  api.get('/export/everything.json', (c) => { return download(c, 'benchtally-everything.json', 'application/json', JSON.stringify(exportAll(db, need(c).shop.id), null, 1)); });
  api.get('/export/year/:year/:file', (c) => {
    const { shop } = need(c); const year = yearIn(c); const file = c.req.param('file').replace(/\.csv$/, '');
    if (file === 'summary') return download(c, `benchtally-${year}-summary.csv`, 'text/csv', yearCsv(db, shop.id, year, today(c)));
    return download(c, `benchtally-${year}-${read(z.enum(FILES), file)}.csv`, 'text/csv', exportFile(db, shop.id, file as FileName, today(c), year));
  });
  api.get('/export/:file', (c) => { const file = read(z.enum(FILES), c.req.param('file').replace(/\.csv$/, '')); return download(c, `benchtally-${file}.csv`, 'text/csv', exportFile(db, need(c).shop.id, file, today(c))); });

  api.all('*', () => { throw new Oops(404, 'missing', "That address isn't here."); });

  app.route('/api', api);
  return app;
}
