import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z, type ZodType } from 'zod';
import { PAGES } from '../shared/pages.ts';
import * as S from '../shared/schema.ts';
import type { Db, Row } from './db.ts';
import { countCheck, effectOf, forget, historyOut, itemTrace, load, oneSale, recordsOut, salesPage, snapshot, stateOut } from './ledger.ts';
import { exportAll, exportFile, FILES, yearCsv, type FileName } from './export.ts';
import { LocalPayments, settlePlan, TRIAL_DAYS } from './payments.ts';
import { fillSample } from './sample.ts';
import { Oops, Service } from './service.ts';

export interface Options {
  db: Db;
  /** Local mode turns on the test checkout and the test mail page. Anything else refuses them. */
  local: boolean;
  dist?: string;
  /** Turns off request limits for automated browser tests. */
  noLimits?: boolean;
}

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha = (t: string): string => createHash('sha256').update(t).digest('hex');
const DAY = 86_400_000;
const COOKIE = 'benchtally';
const GUEST_DAYS = 14;

async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [salt = '', hash = ''] = stored.split(':');
  const got = await scrypt(pw, Buffer.from(salt, 'hex'), 64);
  const want = Buffer.from(hash, 'hex');
  return want.length === got.length && timingSafeEqual(got, want);
}

class Limiter {
  private hits = new Map<string, number[]>();
  private readonly off: boolean;
  constructor(off: boolean) { this.off = off; }
  take(key: string, max: number, ms: number): void {
    if (this.off) return;
    const now = Date.now();
    const list = (this.hits.get(key) ?? []).filter((t) => t > now - ms);
    if (list.length >= max) throw new Oops(429, 'slow_down', 'Too many tries. Wait a few minutes, then try again.');
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => t > now - ms)) this.hits.delete(k);
  }
}

interface Session { token: string; user: Row | null; shop: Row; homeId: number | null }

function read<T extends ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (r.success) return r.data;
  const issue = r.error.issues[0]!;
  const plainMessage = /^(Invalid|Expected|Unrecognized|Too )/.test(issue.message) ? 'Something in that form is missing or not in the right shape.' : issue.message;
  throw new Oops(400, 'input', plainMessage, issue.path.join('.'));
}

export function purgeGuests(db: Db): number {
  const old = Date.now() - GUEST_DAYS * DAY;
  db.run('DELETE FROM sessions WHERE expires < ?', Date.now());
  db.run('DELETE FROM idem_keys WHERE created < ?', Date.now() - 3 * DAY);
  return db.run('DELETE FROM shops WHERE user_id IS NULL AND last_used < ?', old);
}

export function createApp({ db, local, dist, noLimits = false }: Options): Hono {
  const app = new Hono();
  const limit = new Limiter(noLimits);
  const payments = new LocalPayments(db);

  app.use('*', secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:'], styleSrc: ["'self'"], scriptSrc: ["'self'"], connectSrc: ["'self'"], fontSrc: ["'self'"], objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'none'"] },
    referrerPolicy: 'same-origin', xFrameOptions: 'DENY', strictTransportSecurity: false,
  }));

  app.onError((e, c) => {
    if (e instanceof Oops) return c.json({ error: { code: e.code, message: e.message, ...(e.field ? { field: e.field } : {}) } }, e.status as 400);
    console.error(e);
    return c.json({ error: { code: 'server', message: "That didn't work, and it's our fault. Your saved records are safe. Try again." } }, 500);
  });

  const api = new Hono();
  api.use('*', bodyLimit({ maxSize: 6_000_000, onError: (c) => c.json({ error: { code: 'too_big', message: 'That is too much to save at once. Import a smaller part.' } }, 413) }));
  api.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const origin = c.req.header('origin');
      const site = c.req.header('sec-fetch-site');
      if ((origin && new URL(origin).host !== c.req.header('host') && origin !== 'null') || origin === 'null' || (site && site !== 'same-origin' && site !== 'none')) {
        throw new Oops(403, 'origin', 'That request came from another site, so it was refused.');
      }
    }
    await next();
  });

  const who = (c: Context): string => {
    const env = c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined;
    return env?.incoming?.socket?.remoteAddress ?? 'local';
  };
  const today = (c: Context): string => {
    // The browser says what day it is for the user. It may be at most a day away from the server's day.
    // Downloads are plain links, which cannot send a header, so they carry the day in the address.
    const t = c.req.header('x-today') ?? c.req.query('today') ?? '';
    const now = Date.now();
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(t) && Math.abs(new Date(`${t}T12:00:00Z`).getTime() - now) < 1.6 * DAY;
    return ok ? t : new Date(now).toISOString().slice(0, 10);
  };

  // Sessions and shops

  const newShop = (userId: number | null, day: string, sample = false): number => {
    const now = Date.now();
    const id = db.insert('shops', { user_id: userId, name: sample ? 'Sample shop' : 'My shop', records_start: `${day.slice(0, 4)}-01-01`, sample: sample ? 1 : 0, last_used: now, created: now });
    if (!sample) db.insert('fee_sets', { shop_id: id, name: 'Online shop (example, check your own)', pct: 95_000, per_order: 250_000, per_item: 200_000, is_default: 0 });
    return id;
  };
  const openSession = (c: Context, userId: number | null, shopId: number, homeId: number | null = null): void => {
    const token = randomBytes(32).toString('base64url');
    const days = userId ? 60 : GUEST_DAYS;
    db.insert('sessions', { token: sha(token), user_id: userId, shop_id: shopId, home_id: homeId, expires: Date.now() + days * DAY });
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: !local, path: '/', maxAge: days * 86_400 });
  };
  const session = (c: Context): Session | null => {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const s = db.get('SELECT * FROM sessions WHERE token = ? AND expires > ?', sha(token), Date.now());
    if (!s) return null;
    let shop = db.get('SELECT * FROM shops WHERE id = ?', s.shop_id);
    if (!shop) return null;
    if (settlePlan(db, shop)) shop = db.get('SELECT * FROM shops WHERE id = ?', s.shop_id)!;
    if (Date.now() - shop.last_used > 3_600_000) {
      db.run('UPDATE shops SET last_used = ? WHERE id = ?', Date.now(), shop.id);
      if (s.home_id) db.run('UPDATE shops SET last_used = ? WHERE id = ?', Date.now(), s.home_id);
      const days = s.user_id ? 60 : GUEST_DAYS;
      db.run('UPDATE sessions SET expires = ? WHERE token = ?', Date.now() + days * DAY, s.token);
      setCookie(c, COOKIE, token, { httpOnly: true, sameSite: 'Lax', secure: !local, path: '/', maxAge: days * 86_400 });
    }
    return { token: s.token, user: s.user_id ? db.get('SELECT * FROM users WHERE id = ?', s.user_id) ?? null : null, shop, homeId: s.home_id };
  };
  const need = (c: Context): Session => {
    const s = session(c);
    if (!s) throw new Oops(401, 'no_session', 'Your session has ended. Log in again to carry on. What you typed is still here.');
    return s;
  };
  const body = async (c: Context): Promise<unknown> => {
    const text = await c.req.text();
    if (!text) return {};
    try { return JSON.parse(text); } catch { throw new Oops(400, 'input', 'That request could not be read.'); }
  };
  const state = (c: Context) => { const s = need(c); return stateOut(db, s.shop, s.user?.email ?? null, local); };

  /**
   * Every change goes through here. It runs in one transaction, a repeated key returns the first answer,
   * and ?preview=1 works out the effect and then throws the change away.
   */
  const write = (path: string, method: 'post' | 'patch' | 'delete', fn: (s: Service, input: unknown, c: Context) => unknown) => {
    api[method](path, async (c) => {
      const input = await body(c);
      const { shop } = need(c);
      const key = c.req.header('idempotency-key')?.slice(0, 100);
      const preview = c.req.query('preview') === '1';
      if (key && !preview) {
        const seen = db.get('SELECT body FROM idem_keys WHERE shop_id = ? AND key = ?', shop.id, key);
        if (seen) return c.json(JSON.parse(seen.body));
      }
      const service = new Service(db, shop.id);
      if (preview) {
        const before = snapshot(db, shop.id, load(db, shop.id));
        const effect = db.tx(() => {
          fn(service, input, c);
          return effectOf(before, snapshot(db, shop.id, load(db, shop.id, true)));
        }, false);
        return c.json({ effect });
      }
      const out = db.tx(() => {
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

  api.get('/health', (c) => c.json({ ok: true }));
  api.get('/state', (c) => (session(c) ? c.json(state(c)) : c.json({ none: true, local })));

  api.post('/guest', (c) => {
    if (session(c)) return c.json({ ok: true });
    limit.take(`guest:${who(c)}`, 30, 3_600_000);
    db.tx(() => openSession(c, null, newShop(null, today(c))));
    return c.json({ ok: true });
  });
  api.post('/sample', (c) => {
    const s = session(c);
    if (s?.shop.sample) return c.json({ ok: true });
    limit.take(`guest:${who(c)}`, 30, 3_600_000);
    db.tx(() => {
      const id = newShop(s?.user?.id ?? null, today(c), true);
      fillSample(db, id, today(c));
      if (s) db.run('UPDATE sessions SET shop_id = ?, home_id = ? WHERE token = ?', id, s.shop.id, s.token);
      else openSession(c, null, id);
    });
    return c.json({ ok: true });
  });
  api.post('/sample/clear', (c) => {
    const s = need(c);
    if (!s.shop.sample) return c.json({ ok: true });
    db.tx(() => {
      const home = s.homeId ?? newShop(s.user?.id ?? null, today(c));
      db.run('UPDATE sessions SET shop_id = ?, home_id = NULL WHERE token = ?', home, s.token);
      db.run('DELETE FROM shops WHERE id = ? AND sample = 1', s.shop.id);
    });
    forget(db, s.shop.id);
    return c.json({ ok: true });
  });

  /** Ends the current session, along with any sample shop it was looking at. */
  const endSession = (s: Session): void => {
    db.run('DELETE FROM sessions WHERE token = ?', s.token);
    if (s.shop.sample) { db.run('DELETE FROM shops WHERE id = ? AND sample = 1', s.shop.id); forget(db, s.shop.id); }
  };
  const realShopOf = (s: Session): number | null => (s.shop.sample ? s.homeId : s.shop.id);

  api.post('/signup', async (c) => {
    limit.take(`signup:${who(c)}`, 20, 3_600_000);
    const input = read(S.credentials, await body(c));
    const s = session(c);
    if (s?.user) throw new Oops(409, 'signed_in', 'You are already logged in.');
    const hash = await hashPassword(input.password);
    if (db.get('SELECT 1 AS x FROM users WHERE email = ?', input.email)) {
      throw new Oops(409, 'email', "That email can't be used for a new account. If it's yours, log in or reset the password.", 'email');
    }
    db.tx(() => {
      const user = db.insert('users', { email: input.email, hash, created: Date.now() });
      const kept = s ? realShopOf(s) : null;
      if (s) endSession(s);
      if (kept) db.run('UPDATE shops SET user_id = ? WHERE id = ?', user, kept);
      openSession(c, user, kept ?? newShop(user, today(c)));
    });
    return c.json({ ok: true });
  });
  const decoy = hashPassword(randomBytes(9).toString('hex'));
  api.post('/login', async (c) => {
    const input = read(S.loginIn, await body(c));
    limit.take(`login:${who(c)}:${input.email}`, 10, 900_000);
    limit.take(`login:${who(c)}`, 60, 900_000);
    const user = db.get('SELECT * FROM users WHERE email = ?', input.email);
    const good = await checkPassword(input.password, user?.hash ?? (await decoy));
    if (!user || !good) throw new Oops(401, 'login', "That email and password don't match. Check both, or reset your password.");
    const s = session(c);
    db.tx(() => {
      let shopId = db.get('SELECT id FROM shops WHERE user_id = ? AND sample = 0 ORDER BY id LIMIT 1', user.id)?.id as number | undefined;
      const guest = s && !s.user ? realShopOf(s) : null;
      if (s) endSession(s);
      const filled = (id: number) => !!db.get('SELECT 1 AS x FROM items WHERE shop_id = ? LIMIT 1', id) || !!db.get('SELECT 1 AS x FROM lumps WHERE shop_id = ? LIMIT 1', id);
      if (guest && filled(guest) && shopId && !filled(shopId)) {
        // An account with nothing in it takes over the work done before logging in, and keeps its plan.
        db.run(`UPDATE shops SET user_id = ?, (interval, paid_until, first_paid, cancel_at_end, trial_ends, trial_used) = (SELECT interval, paid_until, first_paid, cancel_at_end, trial_ends, trial_used FROM shops WHERE id = ?) WHERE id = ?`, user.id, shopId, guest);
        db.run('UPDATE sessions SET shop_id = ? WHERE shop_id = ?', guest, shopId);
        db.run('DELETE FROM shops WHERE id = ?', shopId);
        shopId = guest;
      }
      openSession(c, user.id, shopId ?? newShop(user.id, today(c)));
    });
    return c.json({ ok: true });
  });
  api.post('/logout', (c) => {
    const s = session(c);
    if (s) db.tx(() => endSession(s));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
  api.post('/reset', async (c) => {
    const { email } = read(z.object({ email: z.string().trim().toLowerCase().pipe(z.email('Enter a full email address, like sam@example.com.')) }), await body(c));
    limit.take(`reset:${who(c)}`, 10, 900_000);
    const user = db.get('SELECT id FROM users WHERE email = ?', email);
    if (user && local) {
      const token = randomBytes(24).toString('base64url');
      db.run('DELETE FROM resets WHERE user_id = ?', user.id);
      db.insert('resets', { token: sha(token), user_id: user.id, expires: Date.now() + 3_600_000 });
      db.insert('mail_outbox', { user_id: user.id, address: email, subject: 'Reset your Benchtally password', body: 'Use this link within one hour to choose a new password. If you did not ask for it, do nothing.', link: `/reset?token=${token}`, created: Date.now() });
    }
    return c.json({ ok: true });
  });
  api.post('/reset/confirm', async (c) => {
    limit.take(`reset:${who(c)}`, 20, 900_000);
    const { token, password } = read(z.object({ token: z.string().max(200), password: S.credentials.shape.password }), await body(c));
    const r = db.get('SELECT * FROM resets WHERE token = ? AND expires > ?', sha(token), Date.now());
    if (!r) throw new Oops(400, 'token', 'That link has expired or was already used. Ask for a new one.');
    const hash = await hashPassword(password);
    db.tx(() => {
      db.run('UPDATE users SET hash = ? WHERE id = ?', hash, r.user_id);
      db.run('DELETE FROM resets WHERE user_id = ?', r.user_id);
      db.run('DELETE FROM sessions WHERE user_id = ?', r.user_id);
    });
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });
  const localOnly = (): void => { if (!local) throw new Oops(404, 'missing', "That page isn't here."); };
  api.get('/local/mail', (c) => {
    localOnly();
    return c.json({ mail: db.all('SELECT id, address, subject, body, link, created FROM mail_outbox ORDER BY id DESC LIMIT 20') });
  });
  api.post('/local/end-plan', (c) => {
    localOnly();
    const { shop } = need(c);
    db.run('UPDATE shops SET trial_ends = CASE WHEN trial_ends IS NULL THEN NULL ELSE ? END, paid_until = CASE WHEN paid_until IS NULL THEN NULL ELSE ? END, cancel_at_end = 1 WHERE id = ?', Date.now() - 1, Date.now() - 1, shop.id);
    return c.json({ ok: true });
  });

  api.post('/account/delete', async (c) => {
    const s = need(c);
    const { name } = read(z.object({ name: z.string().max(200) }), await body(c));
    const real = s.shop.sample && s.homeId ? db.get('SELECT * FROM shops WHERE id = ?', s.homeId)! : s.shop;
    if (name.trim() !== real.name) throw new Oops(400, 'name', `Type ${real.name} exactly as shown to delete it.`, 'name');
    db.tx(() => {
      if (s.user) db.run('DELETE FROM users WHERE id = ?', s.user.id);
      db.run('DELETE FROM shops WHERE id IN (?, ?)', s.shop.id, real.id);
    });
    forget(db, real.id); forget(db, s.shop.id);
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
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

  // Changing

  write('/shop', 'patch', (s, b) => {
    const i = read(S.shopIn, b);
    if (i.recordsStart) {
      s.openYear(i.recordsStart, s.shop.records_start);
      db.run("UPDATE moves SET date = ? WHERE shop_id = ? AND type = 'opening'", i.recordsStart, s.shopId);
    }
    const set: Record<string, string | number> = {};
    if (i.name !== undefined) set.name = i.name;
    if (i.currency !== undefined) set.currency = i.currency;
    if (i.units !== undefined) set.units = i.units;
    if (i.hourly !== undefined) set.hourly = i.hourly;
    if (i.autoMake !== undefined) set.auto_make = i.autoMake ? 1 : 0;
    if (i.recordsStart !== undefined) set.records_start = i.recordsStart;
    for (const [k, v] of Object.entries(set)) db.run(`UPDATE shops SET ${k} = ? WHERE id = ?`, v, s.shopId);
  });
  write('/materials', 'post', (s, b, c) => ({ id: s.addMaterial(read(S.materialIn, b), today(c)) }));
  write('/materials/:id', 'patch', (s, b, c) => s.editMaterial(num(c), read(S.materialEdit, b), today(c)));
  write('/materials/:id', 'delete', (s, _, c) => s.removeMaterial(num(c)));
  write('/openings', 'post', (s, b) => ({ id: s.setOpening(read(S.openingIn, b)) }));
  write('/recipes', 'post', (s, b) => ({ id: s.addRecipe(read(S.recipeIn, b)) }));
  write('/recipes/wake-all', 'post', (s, b) => s.wakeAll(read(z.object({ deductPast: z.boolean() }), b).deductPast));
  write('/recipes/choose', 'post', (s, b) => s.choose(read(z.object({ ids: z.array(z.number().int()).max(1000) }), b).ids));
  write('/recipes/:id', 'patch', (s, b, c) => s.editRecipe(num(c), read(S.recipeIn, b)));
  write('/recipes/:id', 'delete', (s, _, c) => s.removeRecipe(num(c)));
  write('/recipes/:id/restore', 'post', (s, _, c) => s.restoreRecipe(num(c)));
  write('/recipes/:id/price', 'post', (s, b, c) => s.setPrice(num(c), read(z.object({ price: S.moneyIn('The price') }), b).price));
  write('/prices', 'post', (s, b) => { for (const p of read(S.pricesIn, b).prices) s.setPrice(p.id, p.price); });
  write('/recipes/:id/pause', 'post', (s, _, c) => s.pause(num(c)));
  write('/recipes/:id/wake', 'post', (s, b, c) => s.wake(num(c), read(z.object({ deductPast: z.boolean() }), b).deductPast));
  write('/fees', 'post', (s, b) => ({ id: s.addFee(read(S.feeIn, b)) }));
  write('/fees/:id', 'patch', (s, b, c) => s.editFee(num(c), read(S.feeIn, b)));
  write('/fees/:id', 'delete', (s, _, c) => s.removeFee(num(c)));
  write('/purchases', 'post', (s, b) => ({ id: s.addPurchase(read(S.purchaseIn, b)) }));
  write('/purchases/:id', 'patch', (s, b, c) => s.editPurchase(num(c), read(S.purchaseEdit, b)));
  write('/batches', 'post', (s, b) => ({ id: s.addBatch(read(S.batchIn, b)) }));
  write('/batches/:id', 'patch', (s, b, c) => s.editBatch(num(c), read(S.batchEdit, b)));
  write('/sales', 'post', (s, b) => ({ id: s.addSale(read(S.saleIn, b)) }));
  write('/sales/:id', 'patch', (s, b, c) => s.editSale(num(c), read(S.saleEdit, b)));
  write('/listings', 'post', (s, b) => { const i = read(z.object({ label: z.string().max(300), itemId: z.number().int() }), b); return { matched: s.matchListing(i.label, i.itemId) }; });
  write('/counts', 'post', (s, b) => ({ counted: s.addCounts(read(S.countIn, b)).length }));
  api.post('/counts/check', async (c) => {
    const input = read(S.countIn, await body(c)); const { shop } = need(c);
    return c.json(db.tx(() => countCheck(db, shop.id, () => new Service(db, shop.id).addCounts(input)), false));
  });
  write('/moves', 'post', (s, b) => ({ id: s.addMove(read(S.moveIn, b)) }));
  write('/moves/:id', 'patch', (s, b, c) => s.editMove(num(c), read(S.moveEdit, b)));
  const kindOf = (c: Context) => read(z.enum(['purchase', 'batch', 'sale', 'move']), c.req.param('kind'));
  write('/entries/:kind/:id', 'delete', (s, _, c) => s.setDeleted(kindOf(c), num(c), true));
  write('/entries/:kind/:id/restore', 'post', (s, _, c) => s.setDeleted(kindOf(c), num(c), false));
  write('/records/:year/lump', 'post', (s, b, c) => s.setLump(yearIn(c), read(S.lumpIn, b)));
  write('/records/:year/lock', 'post', (s, _, c) => s.lock(yearIn(c), today(c)));
  write('/records/:year/unlock', 'post', (s, _, c) => s.unlock(yearIn(c)));
  write('/imports/recipes', 'post', (s, b) => s.importRecipes(read(S.importIn, b)));
  write('/imports/sales', 'post', (s, b, c) => s.importSales(read(S.salesImportIn, b), today(c)));
  api.post('/imports/sales/check', async (c) => {
    const { keys } = read(z.object({ keys: z.array(z.string().max(120)).max(5000) }), await body(c)); const { shop } = need(c);
    return c.json({ known: new Service(db, shop.id).knownOrders(keys) });
  });
  write('/imports/:id/undo', 'post', (s, _, c) => s.undoImport(num(c)));

  // Plans. The server alone decides what a shop may do.

  const account = (c: Context): Session => {
    const s = need(c);
    if (s.shop.sample) throw new Oops(409, 'sample', 'This is the sample shop. Start your own shop first.');
    if (!s.user) throw new Oops(401, 'account', 'Create an account first, so your plan has somewhere to live.');
    return s;
  };
  api.post('/trial', (c) => {
    const { shop } = account(c);
    if (shop.trial_used) throw new Oops(409, 'trial_used', 'This account has already had its free trial.');
    if (shop.paid_until) throw new Oops(409, 'paid', 'You are already on the paid plan.');
    db.tx(() => {
      db.run('UPDATE shops SET trial_ends = ?, trial_used = 1, ended = NULL, version = version + 1 WHERE id = ?', Date.now() + TRIAL_DAYS * DAY, shop.id);
      new Service(db, shop.id).wakeAll(false);
    });
    return c.json({ ok: true });
  });
  api.post('/checkout', async (c) => {
    localOnly();
    const { shop } = account(c);
    const { interval } = read(z.object({ interval: z.enum(['month', 'year']) }), await body(c));
    return c.json(payments.start(shop.id, interval));
  });
  api.get('/checkout/:id', (c) => {
    localOnly();
    const r = db.get('SELECT id, interval, state FROM checkouts WHERE id = ? AND shop_id = ?', c.req.param('id'), account(c).shop.id);
    if (!r) throw new Oops(404, 'missing', "That checkout isn't here. Start again from the plans page.");
    return c.json(r);
  });
  api.post('/checkout/:id/complete', async (c) => {
    localOnly();
    const { shop } = account(c);
    const { result } = read(z.object({ result: z.enum(['paid', 'declined']) }), await body(c));
    const out = db.tx(() => {
      const r = payments.complete(shop.id, c.req.param('id'), result);
      if (r === 'paid') { new Service(db, shop.id).wakeAll(false); db.run('UPDATE shops SET version = version + 1 WHERE id = ?', shop.id); }
      return r;
    });
    if (out === 'gone') throw new Oops(404, 'missing', "That checkout isn't here. Start again from the plans page.");
    return c.json({ state: out });
  });
  api.post('/cancel', (c) => { payments.cancel(account(c).shop.id); return c.json({ ok: true }); });
  api.post('/resume', (c) => { payments.resume(account(c).shop.id); return c.json({ ok: true }); });
  api.post('/refund', (c) => {
    localOnly();
    if (!payments.refund(account(c).shop.id)) throw new Oops(409, 'refund', 'The 30 days for a refund have passed.');
    return c.json({ ok: true });
  });

  // Taking data out

  const download = (c: Context, name: string, type: string, text: string) => {
    c.header('Content-Type', `${type}; charset=utf-8`);
    c.header('Content-Disposition', `attachment; filename="${name}"`);
    return c.body(text);
  };
  api.get('/export/everything.json', (c) => { const s = need(c); return download(c, 'benchtally-everything.json', 'application/json', JSON.stringify(exportAll(db, s.shop.id, s.user?.email ?? null), null, 1)); });
  api.get('/export/year/:year/:file', (c) => {
    const { shop } = need(c); const year = yearIn(c); const file = c.req.param('file').replace(/\.csv$/, '');
    if (file === 'summary') return download(c, `benchtally-${year}-summary.csv`, 'text/csv', yearCsv(db, shop.id, year, today(c)));
    return download(c, `benchtally-${year}-${read(z.enum(FILES), file)}.csv`, 'text/csv', exportFile(db, shop.id, file as FileName, today(c), year));
  });
  api.get('/export/:file', (c) => { const file = read(z.enum(FILES), c.req.param('file').replace(/\.csv$/, '')); return download(c, `benchtally-${file}.csv`, 'text/csv', exportFile(db, need(c).shop.id, file, today(c))); });

  api.all('*', () => { throw new Oops(404, 'missing', "That address isn't here."); });
  app.route('/api', api);

  // Pages

  if (dist) {
    const shell = readFileSync(join(dist, 'index.html'), 'utf8');
    app.use('/assets/*', async (c, next) => { await next(); if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable'); });
    app.use('/assets/*', serveStatic({ root: dist, rewriteRequestPath: (p) => p }));
    app.get('/favicon.svg', serveStatic({ root: dist, path: 'favicon.svg' }));
    app.get('/assets/*', (c) => c.text('Not found', 404));
    app.get('*', (c) => {
      const page = PAGES[c.req.path.replace(/(.)\/$/, '$1')];
      const html = page ? shell.replace(/<title>.*?<\/title>/, `<title>${page.title}</title>`).replace(/(<meta name="description" content=")[^"]*/, `$1${page.description}`) : shell;
      c.header('Cache-Control', 'no-cache');
      return c.html(html);
    });
  }
  return app;
}
