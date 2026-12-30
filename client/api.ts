import type { Effect, SaleOut } from '../shared/types.ts';
import { ask } from './desk.ts';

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
  if (!res.ok || data === null) {
    const e = data?.error;
    throw new ApiFail(e?.code ?? 'fault', e?.message ?? "That didn't save. Your numbers are still here. Try again.", e?.field);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  send: <T = { ok: true }>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}, key = newKey()) => call<T>(method, path, body, key),
  preview: (method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}) => call<{ effect: Effect }>(method, `${path}?preview=1`, body).then((r) => r.effect),
  /** What a sale would cost and keep, worked out by saving it and throwing it away again. */
  trySale: (body: unknown) => call<{ sale: SaleOut }>('POST', '/sales?preview=1', body).then((r) => r.sale),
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
  if (!res.ok) throw new ApiFail('file', "That file couldn't be made. Try again.");
  giveFile(/filename="(.+?)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'benchtally.csv', await res.blob(), res.headers.get('content-type') ?? 'text/csv');
}

// The same way in that the pages use, for the browser tests and for anyone who wants to script their own shop.
Object.assign(window, { benchtally: { ask } });
