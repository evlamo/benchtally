import type { Hono } from 'hono';
import type { Db } from '../backend/db.ts';
import type { Found, Opened } from '../backend/restore.ts';

/**
 * The shop is one SQLite file kept in this browser's own storage (IndexedDB). Nothing is sent anywhere.
 * Each request takes a lock shared by every tab, reads the file again if another tab saved it, and saves it after a change.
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

/** Runs one request on the shop in this browser. It answers like a server would, and is only done once the change is saved. */
export function ask(path: string, init: RequestInit = {}): Promise<Response> {
  if (!init.method || init.method === 'GET' || path.includes('preview=1')) return run(path, init);
  writing++;
  return run(path, init).finally(() => { writing--; });
}
const run = (path: string, init: RequestInit): Promise<Response> => alone(async () => {
  let o = await current();
  if (!o) {
    // The first page needs no database, so it does not wait for one.
    if (path === '/state') return Response.json({ none: true });
    const [{ createApp }, { Db }] = await code();
    const db = new Db();
    o = open = { version: '', db, app: createApp(db) };
    void navigator.storage?.persist?.().catch(() => {});
  }
  const res = await o.app.request(`/api${path}`, init);
  if (o.db.changes > 0) {
    try { await save(o); } catch (e) { o.db.close(); open = null; throw e; }
  }
  return res;
});

/** The whole shop as one file. */
export const backup = (): Promise<Uint8Array<ArrayBuffer> | null> => alone(async () => (await current())?.db.image() ?? null);

/** Reads a backup without touching what is here. Throws a sentence to show when it is not one. */
export async function readBackup(file: Blob): Promise<Opened> {
  const { openBackup } = await import('../backend/restore.ts');
  return openBackup(new Uint8Array(await file.arrayBuffer()));
}

/** Puts one shop from a backup in place of what is here. */
export const useBackup = async (from: Opened, shop: Found): Promise<void> => {
  const [{ keepShop }, [{ createApp }]] = await Promise.all([import('../backend/restore.ts'), code()]);
  await alone(async () => {
    keepShop(from.db, shop.id);
    const next: Open = { version: '', db: from.db, app: createApp(from.db) };
    await save(next);
    open?.db.close();
    open = next;
  });
};
