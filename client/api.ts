import type { Effect } from '../shared/types.ts';

export class ApiFail extends Error {
  readonly code: string;
  readonly field: string | undefined;
  constructor(code: string, message: string, field?: string) { super(message); this.code = code; this.field = field; }
}

const pad = (n: number): string => String(n).padStart(2, '0');
/** The day it is where the user is, not on the server. */
export const today = (): string => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const newKey = (): string => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

async function call<T>(method: string, path: string, body?: unknown, key?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, credentials: 'same-origin',
      headers: { 'x-today': today(), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(key ? { 'idempotency-key': key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiFail('offline', method === 'GET' ? "Benchtally can't be reached right now. Check your connection, then try again." : "That didn't save. Your numbers are still here. Try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) {
    const e = data?.error;
    throw new ApiFail(e?.code ?? 'server', e?.message ?? "That didn't save. Your numbers are still here. Try again.", e?.field);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => call<T>('GET', path),
  send: <T = { ok: true }>(method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}, key = newKey()) => call<T>(method, path, body, key),
  preview: (method: 'POST' | 'PATCH' | 'DELETE', path: string, body: unknown = {}) => call<{ effect: Effect }>(method, `${path}?preview=1`, body).then((r) => r.effect),
};
