import type { Effect, SaleOut } from '../shared/types.ts';
import { ask, backup } from './desk.ts';

export class ApiFail extends Error {
  readonly code: string;
  readonly field: string | undefined;
  constructor(code: string, message: string, field?: string) { super(message); this.code = code; this.field = field; }
}

const pad = (n: number): string => String(n).padStart(2, '0');
/** The day it is where the user is. */
export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const newKey = (): string => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

async function call<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  let res: Response;
  try {
    res = await ask(path, {
      method,
      headers: { 'x-today': today(), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(key ? { 'idempotency-key': key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFail('storage', method === 'GET' ? "Your records can't be read from this browser right now. Reload the page. In a private window, storage may be off." : "That didn't save. This browser may be out of space, or storage is off. Your numbers are still here. Try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw failure(data?.error, method === 'GET' ? '' : ` Nothing was saved.${typed(body) ? ' What you typed is still here.' : ''}`);
  return data as T;
}
const typed = (body: unknown): boolean => typeof body === 'object' && body !== null && Object.keys(body).length > 0;

let tell: (e: ApiFail) => void = () => {};
/** The one that hears when a request was for a shop that is no longer here. */
export const onGone = (fn: typeof tell): void => { tell = fn; };
/** The shop this tab shows was replaced, deleted or closed in another one. */
export const isGone = (e: ApiFail): boolean => e.code === 'other_shop' || e.code === 'no_shop';

function failure(e: { code: string; message: string; field?: string } | undefined, after = ''): ApiFail {
  const fail = new ApiFail(e?.code ?? 'fault', e?.message ?? "That didn't save. Your numbers are still here. Try again.", e?.field);
  if (!isGone(fail)) return fail;
  tell(fail);
  return new ApiFail(fail.code, fail.message + after);
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  send: <T = { ok: true }>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}, key = newKey()) => call<T>(method, path, body, key),
  preview: (method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}) => call<{ effect: Effect }>(method, `${path}${path.includes('?') ? '&' : '?'}preview=1`, body).then((r) => r.effect),
  /** The same, with the version of the records it was worked out from. */
  look: (method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}) => call<{ effect: Effect; version: number }>(method, `${path}${path.includes('?') ? '&' : '?'}preview=1`, body),
  /** What a sale would cost and keep, worked out by saving it and throwing it away again. For an old one, as it will be once the records start earlier. */
  trySale: (body: unknown, side = '') => call<{ sale: SaleOut }>('POST', `/sales?early=1&preview=1&only=1${side}`, body).then((r) => r.sale),
  /** What a batch would leave on the shelf of each material it uses. */
  tryBatch: (body: unknown, side = '') => call<{ left: Record<number, number> }>('POST', `/batches?early=1&preview=1&only=1${side}`, body).then((r) => r.left),
};

/** Saves only if nothing changed since the preview with this version. */
export const seenAt = (path: string, version: number | undefined): string => (version === undefined ? path : `${path}${path.includes('?') ? '&' : '?'}seen=${version}`);

export type Side = 'before' | 'after';
/** The answers a save carries in its address: to start the records earlier, and on which side of a count on the same day it goes. */
export const answers = (early: boolean, side: Side | 'ask' | null): string => {
  const q = [early ? 'early=1' : '', side ? `side=${side}` : ''].filter(Boolean).join('&');
  return q ? `?${q}` : '';
};

/** Hands a file to the browser to save. */
export function giveFile(name: string, parts: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([parts], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
/** Works out one of the files under /export and saves it. */
export async function download(path: string): Promise<void> {
  const res = await ask(`/export/${path}${path.includes('?') ? '&' : '?'}today=${today()}`);
  if (!res.ok) { const e = (await res.json().catch(() => null))?.error; throw res.status === 409 ? failure(e) : new ApiFail('file', "That file couldn't be made. Try again."); }
  giveFile(/filename="(.+?)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'benchtally.csv', await res.blob(), res.headers.get('content-type') ?? 'text/csv');
}
/** Saves everything as one file. */
export async function downloadBackup(): Promise<void> {
  const out = await backup();
  if (out instanceof Response) throw failure((await out.json()).error);
  giveFile(`benchtally-backup-${today()}.db`, out, 'application/vnd.sqlite3');
}

// The same way in that the pages use, for the browser tests and for anyone who wants to script their own shop.
Object.assign(window, { benchtally: { ask } });
