import { afterAll, expect, vi } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { Db } from '../../backend/db.ts';
import { M } from '../../shared/money.ts';
import type { SaleOut, State } from '../../shared/types.ts';
import { tab } from './tab.ts';

export const c = (n: number) => Math.round(n * M);

afterAll(() => { vi.useRealTimers(); });

/** One maker's browser on a day the test picks, with a database of its own. The app checks the day it is told against the clock, so the clock is set too. */
export class Maker {
  db: Db;
  app: ReturnType<typeof tab>;
  today: string;
  private n = 0;
  constructor(today: string, db = new Db()) { this.today = today; this.db = db; this.app = tab(createApp(db)); }
  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${this.today}T12:00:00Z`) });
    return this.app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': this.today, ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  async do(method: string, path: string, body?: unknown, status = 200): Promise<any> {
    const res = await this.raw(method, path, body, { 'idempotency-key': `m${++this.n}` });
    const text = await res.text();
    expect(res.status, `${method} ${path} ${text.slice(0, 200)}`).toBe(status);
    return text ? JSON.parse(text) : null;
  }
  get = (path: string, status = 200) => this.do('GET', path, undefined, status);
  post = (path: string, body: unknown = {}, status = 200) => this.do('POST', path, body, status);
  patch = (path: string, body: unknown, status = 200) => this.do('PATCH', path, body, status);
  del = (path: string, status = 200) => this.do('DELETE', path, undefined, status);
  state = () => this.get('/state') as Promise<State>;
  sale = (id: number) => this.get(`/sales/${id}`) as Promise<SaleOut>;

  material = async (name: string, unit: string, price?: { cost: number; qty: number }, date?: string): Promise<number> =>
    (await this.post('/materials', { name, unit, ...(price ? { price, date } : {}) })).id;
  recipe = async (name: string, makes: number, price: number | null, lines: [number, number, string][], more: object = {}): Promise<{ id: number; product: number }> => {
    const { id } = await this.post('/recipes', { name, makes, waste: 0, minutes: null, price: price === null ? null : c(price), postage: 0, feeId: null, note: '', lines: lines.map(([itemId, amount, unit]) => ({ itemId, amount: c(amount), unit })), ...more });
    return { id, product: (await this.state()).recipes.find((r) => r.id === id)!.productId };
  };
  sell = async (date: string, itemId: number | null, qty: number, price: number, more: object = {}): Promise<number> =>
    (await this.post('/sales', { date, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId, label: itemId ? '' : 'Something', qty, price: c(price) }], ...more })).id;
}
export const maker = async (today: string): Promise<Maker> => { const x = new Maker(today); await x.post('/shop'); return x; };
