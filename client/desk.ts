import type { Hono } from 'hono';
import type { Db } from '../backend/db.ts';
import type { Found, Opened, Own } from '../backend/restore.ts';
import { NONE, talk } from '../backend/tab.ts';

/**
 * The shop is one SQLite file kept in this browser's own storage (IndexedDB). Nothing is sent anywhere.
 * Each request takes a lock shared by every tab, reads the file again if another tab saved it, and saves it after a change.
 * Inside that lock the app checks that the shop this tab shows is still there. If it is not, nothing is written.
 */
interface Kept { version: string; image: Uint8Array }
interface Open { version: string; db: Db; app: Hono }

const NAME = 'benchtally';
let open: Open | null = null;

const code = () => Promise.all([import('../backend/app.ts'), import('../backend/db.ts')]);

function store<T>(mode: IDBTransactionMode, ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    const opening = indexedDB.open(NAME, 1);
    opening.onupgradeneeded = () => { opening.result.createObjectStore('shop'); };
    opening.onerror = () => fail(opening.error);
    opening.onsuccess = () => {
      const base = opening.result;
      // Out here a thrown fault would reach nobody, and the page would wait for ever.
      try {
        const tx = base.transaction('shop', mode, { durability: 'strict' });
        tx.onerror = tx.onabort = () => { base.close(); fail(tx.error); };
        const r = ask(tx.objectStore('shop'));
        tx.oncomplete = () => { base.close(); done(r.result); };
      } catch (e) { base.close(); fail(e); }
    };
  });
}

// Which shop this tab shows

const SHOP = 'bt-shop';
/** Kept for this tab only, so a reload stays in the same shop and another tab can be in a different one. */
let shown: string | undefined;
try { shown = sessionStorage.getItem(SHOP) ?? undefined; } catch { /* storage is off */ }
/** The mark of the shop this tab shows. Nothing when it has not shown one yet. */
export const showing = (): string | undefined => shown;
/** Sets which shop this tab shows. Without one, the next question for the shop gets the maker's own. */
export function show(mark: string | undefined): void {
  shown = mark;
  try { if (mark) sessionStorage.setItem(SHOP, mark); else sessionStorage.removeItem(SHOP); } catch { /* storage is off, so a reload shows the maker's own shop */ }
}

// Word from other tabs. It only makes a page notice sooner: nothing that keeps records safe depends on it.

const word = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(NAME);
/** Calls back when another tab has saved something. */
export function onSaved(fn: () => void): () => void {
  word?.addEventListener('message', fn);
  return () => word?.removeEventListener('message', fn);
}

let line: Promise<unknown> = Promise.resolve();
/** One at a time, across tabs where the browser can do that. */
function alone<T>(fn: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(NAME, fn) as Promise<T>;
  const next = line.then(fn, fn);
  line = next.catch(() => {});
  return next;
}

async function save(o: Open): Promise<void> {
  const version = crypto.randomUUID();
  const image = o.db.image();
  await store('readwrite', (s) => { s.put(image, 'image'); return s.put(version, 'version'); });
  o.version = version;
  o.db.changes = 0;
  word?.postMessage(version);
}

/** The shop as it was last saved, or null when nothing has been saved in this browser. */
async function current(): Promise<Open | null> {
  const version = await store<string | undefined>('readonly', (s) => s.get('version'));
  if (!version) { open?.db.close(); open = null; return null; }
  if (open?.version === version) return open;
  const image = await store<Kept['image']>('readonly', (s) => s.get('image'));
  const [{ createApp }, { Db }] = await code();
  open?.db.close();
  const db = new Db(image);
  open = { version, db, app: createApp(db) };
  return open;
}

/** Leaving while a change is still being written would lose it, so the browser asks first. */
let writing = 0;
if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (writing > 0) e.preventDefault(); });

/** Runs one request on the shop this tab shows. It answers like a server would, and is only done once the change is saved. */
export function ask(path: string, init: RequestInit = {}): Promise<Response> {
  if (!init.method || init.method === 'GET' || path.includes('preview=1')) return run(path, init, shown);
  writing++;
  return run(path, init, shown).finally(() => { writing--; });
}
/** `mine` is what the tab showed when it asked, not what it shows when its turn comes. */
const run = (path: string, init: RequestInit, mine: string | undefined): Promise<Response> => alone(async () => {
  let o = await current();
  if (!o) {
    // The first page needs no database, so it does not wait for one.
    if (path === '/state' && (!mine || mine === NONE)) { show(NONE); return Response.json({ none: true }); }
    const [{ createApp }, { Db }] = await code();
    const db = new Db();
    o = open = { version: '', db, app: createApp(db) };
    void navigator.storage?.persist?.().catch(() => {});
  }
  const { res, shown: now } = await talk(o.app, mine, path, init);
  if (o.db.changes > 0) {
    try { await save(o); } catch (e) { o.db.close(); open = null; throw e; }
  }
  // A plain question asked before this tab went into another shop must not take it back.
  if (now !== mine && (init.method === 'POST' || shown === mine)) show(now);
  return res;
});

/** Everything as one file, or the refusal when the shop this tab shows is no longer in it. */
export function backup(): Promise<Uint8Array<ArrayBuffer> | Response> {
  const mine = shown;
  return alone(async () => {
    const o = await current();
    if (!o) return Response.json({ error: { code: 'no_shop', message: 'There is no shop here yet.' } }, { status: 409 });
    const { res } = await talk(o.app, mine, '/state');
    return res.ok ? o.db.image() : res;
  });
}

/** The maker's own shop as it is saved now, whatever this tab shows. A backup would take its place. */
export async function ownShop(): Promise<Own | null> {
  const { ownNow } = await import('../backend/restore.ts');
  return alone(async () => { const o = await current(); return o && ownNow(o.db); });
}

/** Reads a backup without touching what is here. Throws a sentence to show when it is not one. */
export async function readBackup(file: Blob): Promise<Opened> {
  const { openBackup } = await import('../backend/restore.ts');
  return openBackup(new Uint8Array(await file.arrayBuffer()));
}

/**
 * Puts one shop from a backup in place of what is here. `over` is the shop the maker was asked about, or null for none.
 * When something else is saved by now, nothing is replaced and the answer is false: the question has to be asked again.
 */
export const useBackup = async (from: Opened, shop: Found, over: Own | null): Promise<boolean> => {
  const [{ keepShop, ownNow }, [{ createApp }]] = await Promise.all([import('../backend/restore.ts'), code()]);
  return alone(async () => {
    const o = await current();
    const now = o && ownNow(o.db);
    if (now?.mark !== over?.mark || now?.version !== over?.version) return false;
    keepShop(from.db, shop.id);
    const next: Open = { version: '', db: from.db, app: createApp(from.db) };
    await save(next);
    open?.db.close();
    open = next;
    show(ownNow(from.db)!.mark);
    return true;
  });
};
