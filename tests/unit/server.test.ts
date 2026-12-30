import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hono } from 'hono';
import { createApp, purgeGuests } from '../../server/app.ts';
import { csvCell } from '../../server/export.ts';
import { Db } from '../../server/db.ts';
import { M, money, mulDiv } from '../../shared/money.ts';
import { nameKey } from '../../shared/import/names.ts';
import { recipeMark } from '../../shared/recipe.ts';
import { toBase } from '../../shared/units.ts';
import { dateOrder, guessColumns, isPrivate, readDate, readSales, unclearPrice } from '../../shared/import/sales.ts';
import { splitText } from '../../shared/import/grid.ts';
import type { CountCheck, RecordsOut, SaleOut, State } from '../../shared/types.ts';

const c = (n: number) => Math.round(n * M);
const TODAY = new Date().toISOString().slice(0, 10);
const YEAR = Number(TODAY.slice(0, 4));
const ago = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

let db: Db;
let app: Hono;
beforeEach(() => { db = new Db(':memory:'); app = createApp({ db, local: true, noLimits: true }); });

class Client {
  cookie = '';
  private n = 0;
  async raw(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`/api${path}`, {
      method, headers: { ...(this.cookie ? { cookie: this.cookie } : {}), 'content-type': 'application/json', 'x-today': TODAY, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = /Max-Age=0/i.test(set) ? '' : set.split(';')[0]!;
    return res;
  }
  async do(method: string, path: string, body?: unknown, status = 200): Promise<any> {
    const res = await this.raw(method, path, body, { 'idempotency-key': `k${++this.n}` });
    const text = await res.text();
    expect(res.status, `${method} ${path} ${text.slice(0, 200)}`).toBe(status);
    return JSON.parse(text);
  }
  get = (path: string, status = 200) => this.do('GET', path, undefined, status);
  post = (path: string, body: unknown = {}, status = 200) => this.do('POST', path, body, status);
  state = () => this.get('/state') as Promise<State>;
}
const guest = async () => { const x = new Client(); await x.post('/guest'); return x; };
const member = async (email = 'maker@example.com') => { const x = await guest(); await x.post('/signup', { email, password: 'longenough1' }); return x; };

const blankRecipe = { waste: 0, minutes: null as number | null, price: null as number | null, postage: 0, feeId: null as number | null, note: '', lines: [] as unknown[] };
const blankSale = { date: ago(1), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null as number | null, fee: null as number | null };

/** The worked example from the spec, typed in the way a person would. */
async function candleShop(x: Client) {
  const wax = (await x.post('/materials', { name: 'Wax', unit: 'lb' })).id;
  const jar = (await x.post('/materials', { name: 'Jar', unit: 'each' })).id;
  const wick = (await x.post('/materials', { name: 'Wick', unit: 'each' })).id;
  const frag = (await x.post('/materials', { name: 'Fragrance', unit: 'oz' })).id;
  await x.post('/openings', { itemId: wax, qty: toBase(c(5), 'lb'), value: c(15) });
  await x.post('/purchases', { date: ago(9), supplier: 'Shop', delivery: 0, note: '', lines: [
    { itemId: jar, packs: c(1), size: c(24), unit: 'each', cost: c(36) }, { itemId: wick, packs: c(1), size: c(100), unit: 'each', cost: c(12) }, { itemId: frag, packs: c(1), size: c(16), unit: 'oz', cost: c(24) }] });
  const waxBuy = (await x.post('/purchases', { date: ago(9), supplier: '', delivery: c(4), note: '', lines: [{ itemId: wax, packs: c(1), size: c(10), unit: 'lb', cost: c(28) }] })).id;
  const recipe = (await x.post('/recipes', { ...blankRecipe, name: 'Candle', makes: 6, minutes: c(45), price: c(18), lines: [
    { itemId: wax, amount: c(3), unit: 'lb' }, { itemId: jar, amount: c(6), unit: 'each' }, { itemId: wick, amount: c(6), unit: 'each' }, { itemId: frag, amount: c(3), unit: 'oz' }] })).id;
  const fee = (await x.post('/fees', { name: 'Shop', pct: 95_000, perOrder: c(0.25), perItem: c(0.2) })).id;
  const product = (await x.state()).recipes[0]!.productId;
  return { wax, jar, wick, frag, recipe, product, fee, waxBuy };
}

async function candleShopOn(x: Client, date: string) {
  const jar = (await x.post('/materials', { name: 'Jar', unit: 'each' })).id;
  await x.post('/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: c(1), size: c(24), unit: 'each', cost: c(36) }] });
  await x.post('/counts', { date, lines: [{ itemId: jar, qty: c(24) }] });
}

describe('worked example through the server', () => {
  it('matches every number in the spec', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const b = await x.post('/batches', { date: ago(8), recipeId: s.recipe, planned: 6, made: 6, note: '' });
    const four = await x.post('/sales', { ...blankSale, date: ago(7), feeId: s.fee, lines: [{ itemId: s.product, label: '', qty: 4, price: c(18) }] });
    const five = await x.post('/sales', { ...blankSale, date: ago(6), feeId: s.fee, lines: [{ itemId: s.product, label: '', qty: 5, price: c(18) }] });
    const first = await x.get(`/sales/${four.id}`) as SaleOut;
    expect([money(first.cost), money(first.fee), money(first.kept)]).toEqual(['$15.75', '$7.89', '$48.36']);
    const second = await x.get(`/sales/${five.id}`) as SaleOut;
    expect(money(second.cost)).toBe('$19.68');
    expect(second.lines[0]!.made).toBe(3);
    await x.post('/counts', { date: ago(5), lines: [{ itemId: s.wax, qty: toBase(c(10), 'lb') }] });
    const year = Number(ago(9).slice(0, 4));
    const r = await x.get(`/records/${year}`) as RecordsOut;
    expect(money(r.sum.cost)).toBe('$37.00');
    expect(money(r.sum.other.countDiff)).toBe('$1.57');
    expect(r.sum.matches).toBe(true);
    const batch = await x.get(`/batches/${b.id}`);
    expect(batch).toMatchObject({ planned: 6, made: 6 });
    const csv = await (await x.raw('GET', `/export/year/${year}/summary.csv`)).text();
    expect(csv).toContain('Cost of goods,37');
    expect(csv).toContain('Records, not tax advice');
    expect(csv).toContain('Cost method: average cost');
  });

  describe('on New Year\'s Eve, when it is already January at the server', () => {
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-01T03:00:00Z') }); });
    afterEach(() => { vi.useRealTimers(); });
    it('downloads use the day where the person is', async () => {
      const x = await guest();
      await candleShopOn(x, '2026-12-20');
      await x.post('/records/2026/lump', { kind: 'opening', value: 0 });
      const link = async (path: string) => (await app.request(`/api${path}`, { headers: { cookie: x.cookie } })).text();
      expect(await link('/export/stock.csv?today=2026-12-31')).toContain('stock at the end of 2026');
      expect(await link('/export/year/2026/summary.csv?today=2026-12-31')).toContain('The year is still open.');
      expect(await link('/export/year/2026/summary.csv?today=2027-01-01')).toContain('Nothing is missing.');
      expect(await link('/export/stock.csv?today=1999-01-01')).toContain('stock at the end of 2027');
    });
  });

  it('gives the same answer when a purchase is entered late, and previews before saving', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const sale = await x.post('/sales', { ...blankSale, date: ago(3), lines: [{ itemId: s.product, label: '', qty: 6, price: c(18) }] });
    const before = (await x.get(`/sales/${sale.id}`)).cost;
    const buy = { date: ago(5), supplier: 'Late', delivery: 0, note: '', lines: [{ itemId: s.wax, packs: c(1), size: c(10), unit: 'lb', cost: c(60) }] };
    const { effect } = await x.post('/purchases?preview=1', buy);
    expect(effect.salesChanged).toBe(1);
    expect((await x.get(`/sales/${sale.id}`)).cost).toBe(before);
    const { id } = await x.post('/purchases', buy);
    const after = (await x.get(`/sales/${sale.id}`)).cost;
    expect(after - before).toBe(effect.costAfter - effect.costBefore);
    await x.do('DELETE', `/entries/purchase/${id}`);
    expect((await x.get(`/sales/${sale.id}`)).cost).toBe(before);
    await x.post(`/entries/purchase/${id}/restore`);
    expect((await x.get(`/sales/${sale.id}`)).cost).toBe(after);
  });

  describe('the count review', () => {
    // Ten pounds for $30, counted for the first time with less, the same and more on the shelf.
    it.each([[8, 0, -2, 6], [10, 0, 0, 0], [13, 3, 0, 0]])('says what saving a first count of %i lb will do', async (found, start, gap, cost) => {
      const x = await guest(); const day = ago(1); const year = Number(day.slice(0, 4));
      const wax = (await x.post('/materials', { name: 'Wax', unit: 'lb' })).id;
      await x.post('/purchases', { date: day, supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: c(1), size: c(10), unit: 'lb', cost: c(30) }] });
      const before = (await x.get(`/records/${year}`) as RecordsOut).sum;
      const body = { date: day, lines: [{ itemId: wax, qty: toBase(c(found), 'lb') }] };
      const check = await x.post('/counts/check', body) as CountCheck;
      expect(check.lines).toHaveLength(1);
      expect(Object.fromEntries(Object.entries(check.lines[0]!).map(([k, v]) => [k, ['expected', 'start', 'gap'].includes(k) ? Math.round(Number(v) / toBase(M, 'lb')) : v]))).toEqual({ itemId: wax, expected: 10, start, gap, cost: c(cost), missing: false });
      expect(check.total).toBe(c(cost));
      // Looking changes nothing. Saving does exactly what was shown.
      expect((await x.state()).counts.moves).toBe(0); expect((await x.get(`/records/${year}`) as RecordsOut).sum).toEqual(before);
      await x.post('/counts', body);
      const after = (await x.get(`/records/${year}`) as RecordsOut).sum;
      expect(after.other.countDiff).toBe(c(cost)); expect(after.cost - before.cost).toBe(check.total);
    });
    it('agrees with the records after sales, waste and a price typed in the review', async () => {
      const x = await guest(); const s = await candleShop(x); const year = Number(ago(1).slice(0, 4));
      await x.post('/sales', { ...blankSale, date: ago(4), lines: [{ itemId: s.product, label: '', qty: 9, price: c(18) }] });
      await x.post('/moves', { type: 'waste', date: ago(3), itemId: s.wax, qty: toBase(c(1), 'lb'), note: '' });
      const dye = (await x.post('/materials', { name: 'Dye', unit: 'g' })).id;
      const body = { date: ago(1), lines: [{ itemId: s.wax, qty: toBase(c(7), 'lb') }, { itemId: s.jar, qty: c(17) }, { itemId: dye, qty: c(40), rate: { cost: c(0.5), qty: c(1) } }] };
      const before = (await x.get(`/records/${year}`) as RecordsOut).sum.cost;
      const check = await x.post('/counts/check', body) as CountCheck;
      await x.post('/counts', body);
      expect((await x.get(`/records/${year}`) as RecordsOut).sum.cost - before).toBe(check.total);
      expect(check.lines.map((l) => l.cost > 0)).toEqual([true, false, false]);
      expect(check.lines[2]).toMatchObject({ start: c(40), cost: 0 });
    });
    it('refuses a locked year before anything is typed twice', async () => {
      const x = await guest(); const last = YEAR - 1;
      await candleShopOn(x, `${last}-06-01`); const jar = (await x.state()).items[0]!.id;
      await x.post(`/records/${last}/lock`);
      expect((await x.post('/counts/check', { date: `${last}-12-31`, lines: [{ itemId: jar, qty: c(3) }] }, 409)).error.code).toBe('locked');
    });
  });

  it('names a product that sold below zero, even if none was ever made', async () => {
    const x = await guest(); const s = await candleShop(x); await x.do('PATCH', '/shop', { autoMake: false });
    const sale = { ...blankSale, date: ago(2), lines: [{ itemId: s.product, label: '', qty: 2, price: c(18) }] }; const year = Number(ago(2).slice(0, 4));
    expect((await x.post('/sales?preview=1', sale)).effect.below).toEqual(['Candle']);
    await x.post('/sales', sale);
    const r = await x.get(`/records/${year}`) as RecordsOut;
    expect(r.status).not.toBe('ready'); expect(r.checks.find((k) => k.id === 'below')?.detail).toContain('Candle');
    expect(r.stock.find((i) => i.name === 'Candle')?.amount).toBe('-2 pieces');
    await x.post('/batches', { date: ago(3), recipeId: s.recipe, planned: 6, made: 6, note: '' });
    expect((await x.get(`/records/${year}`) as RecordsOut).checks.some((k) => k.id === 'below')).toBe(false);
  });

  it('takes the stock in a sheet as a first count only when asked, and undoes it with the import', async () => {
    const x = await guest(); const day = ago(1);
    const sheet = { date: day, materials: [{ key: 'wax', name: 'Wax', unit: 'lb', price: { cost: c(75), qty: toBase(c(50), 'lb') }, density: null }], recipes: [{ name: 'Rose candle', makes: 6, minutes: null, price: null, working: true, lines: [{ key: 'wax', amount: c(3), unit: 'lb' }] }] };
    const plain = await x.post('/imports/recipes', sheet);
    expect((await x.state()).items.find((i) => i.name === 'Wax')).toMatchObject({ tracked: false, onHand: 0 });
    await x.post(`/imports/${plain.importId}/undo`);
    const stock = [{ key: 'wax', qty: toBase(c(22), 'lb') }];
    const out = await x.post('/imports/recipes', { ...sheet, stock });
    expect(out.counted).toBe(1);
    const wax = (await x.state()).items.find((i) => i.name === 'Wax')!;
    expect(wax).toMatchObject({ tracked: true, onHand: toBase(c(22), 'lb') }); expect(money(wax.value)).toBe('$33.00');
    expect((await x.get(`/records/${Number(day.slice(0, 4))}`) as RecordsOut).sum.cost).toBe(0);
    // A second sheet never overwrites what is already tracked.
    const second = await x.post('/imports/recipes', { ...sheet, stock: [{ key: 'wax', qty: 1 }] });
    expect(second.counted).toBe(0); await x.post(`/imports/${second.importId}/undo`);
    await x.post(`/imports/${out.importId}/undo`);
    expect((await x.state()).items).toEqual([]);
  });

  it('raises the cost of each good one in an imperfect batch', async () => {
    const x = await guest();
    const s = await candleShop(x);
    await x.post('/batches', { date: ago(8), recipeId: s.recipe, planned: 6, made: 5, note: '' });
    const candle = (await x.state()).items.find((i) => i.id === s.product)!;
    expect(money(Math.round(candle.value / 5))).toBe('$4.72');
  });

  it('records a batch where nothing came out, and says so in history, records and the download', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const before = await x.state();
    await x.post('/batches', { date: ago(0), recipeId: s.recipe, planned: 6, made: 0, note: 'Cracked' });
    const after = await x.state();
    const of = (st: State, id: number) => st.items.find((i) => i.id === id)!;
    expect(of(before, s.wax).onHand - of(after, s.wax).onHand).toBe(toBase(c(3), 'lb'));
    expect(of(after, s.product)).toMatchObject({ onHand: 0, value: 0 });
    const lost = after.items.reduce((a, i) => a - i.value, before.items.reduce((a, i) => a + i.value, 0));
    const r = await x.get(`/records/${YEAR}`) as RecordsOut;
    expect(r.sum.other.waste).toBe(lost);
    expect(r.sum.matches).toBe(true);
    expect(JSON.stringify(await x.get('/history'))).toContain('None came out, counted as thrown away');
    expect((await x.raw('POST', '/batches', { date: ago(0), recipeId: s.recipe, planned: 6, made: -1, note: '' })).status).toBe(400);
  });

  it('leaves the fee on an old sale alone when a rate changes, until the sale itself does', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const line = { itemId: s.product, label: '', qty: 1, price: c(18) };
    const sale = await x.post('/sales', { ...blankSale, feeId: s.fee, lines: [line] });
    const was = await x.get(`/sales/${sale.id}`) as SaleOut;
    await x.do('PATCH', `/fees/${s.fee}`, { name: 'Shop', pct: 200_000, perOrder: 0, perItem: 0 });
    const edit = (over: object) => x.do('PATCH', `/sales/${sale.id}`, { ...blankSale, feeId: s.fee, lines: [{ ...line, id: was.lines[0]!.id }], ...over });
    await edit({ note: 'Gift wrapped', refund: c(2) });
    expect(await x.get(`/sales/${sale.id}`)).toMatchObject({ fee: was.fee, note: 'Gift wrapped', refund: c(2) });
    await edit({ discount: c(3) });
    expect((await x.get(`/sales/${sale.id}`)).fee).toBe(c(3));
  });

  it('keeps old sales as they were when a recipe changes', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const sale = await x.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] });
    const was = await x.get(`/sales/${sale.id}`);
    await x.do('PATCH', `/recipes/${s.recipe}`, { ...blankRecipe, name: 'Candle', makes: 3, lines: [{ itemId: s.wax, amount: c(3), unit: 'lb' }] });
    expect((await x.get(`/sales/${sale.id}`)).cost).toBe(was.cost);
  });
});

describe('saving safely', () => {
  it('records a repeated save once', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const body = { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] };
    const [a, b] = await Promise.all([x.raw('POST', '/sales', body, { 'idempotency-key': 'same' }), x.raw('POST', '/sales', body, { 'idempotency-key': 'same' })]);
    expect(await a.json()).toEqual(await b.json());
    expect((await x.state()).counts.sales).toBe(1);
  });
  it('refuses writes from another site', async () => {
    const x = await guest();
    const r = await x.raw('POST', '/materials', { name: 'X', unit: 'g' }, { origin: 'https://evil.example', host: 'localhost' });
    expect(r.status).toBe(403);
  });
  it('explains bad input in plain words', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const bad: [string, unknown, RegExp][] = [
      ['/recipes', { ...blankRecipe, name: 'A', makes: 0 }, /at least 1/], ['/recipes', { ...blankRecipe, name: ' ', makes: 1 }, /needs a name/],
      ['/sales', { ...blankSale, date: '2062-01-01', lines: [{ itemId: s.product, label: '', qty: 1, price: 1 }] }, /in the future/],
      ['/sales', { ...blankSale, date: '2026-02-31', lines: [{ itemId: s.product, label: '', qty: 1, price: 1 }] }, /real date/],
      ['/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: -5 }] }, /negative/], ['/sales', { ...blankSale, lines: [] }, /at least one/],
      ['/materials', { name: 'Y', unit: 'furlong' }, /unit/], ['/materials', { name: 'wax ', unit: 'lb' }, /already have/],
      ['/purchases', { date: ago(1), supplier: '', delivery: 0, note: '', lines: [{ itemId: s.wax, packs: c(1), size: c(1), unit: 'each', cost: 1 }] }, /unit of weight/],
      ['/sales', { nonsense: true }, /missing or not/],
    ];
    for (const [path, body, want] of bad) {
      const r = await x.raw('POST', path, body);
      expect(r.status, path).toBeGreaterThanOrEqual(400);
      expect((await r.json()).error.message, JSON.stringify(body)).toMatch(want);
    }
    expect((await x.raw('POST', '/sales', undefined)).status).toBe(400);
  });
  it('keeps strange names as plain text and makes exports safe', async () => {
    const x = await guest();
    await x.post('/materials', { name: '=HYPERLINK("http://x")', unit: 'g' });
    await x.post('/materials', { name: '<img src=x onerror=alert(1)>', unit: 'g' });
    const csv = await (await x.raw('GET', '/export/materials.csv')).text();
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('+1')).toBe("'+1"); expect(csvCell('@a')).toBe("'@a"); expect(csvCell('-x')).toBe("'-x"); expect(csvCell(-5)).toBe('-5'); expect(csvCell('fine')).toBe('fine');
  });
});

describe('one shop can never reach another', () => {
  it('answers not found for every address that takes an id', async () => {
    const a = await member('a@example.com');
    const s = await candleShop(a);
    const sale = (await a.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] })).id;
    const batch = (await a.post('/batches', { date: ago(1), recipeId: s.recipe, planned: 6, made: 6, note: '' })).id;
    const move = (await a.post('/moves', { type: 'waste', date: ago(1), itemId: s.wax, qty: 5, note: '' })).id;
    const checkout = (await a.post('/checkout', { interval: 'month' })).id;
    const snap = JSON.stringify(await a.state());
    const b = await member('b@example.com');
    const mine = (await b.post('/materials', { name: 'Mine', unit: 'g' })).id;
    const recipe = { ...blankRecipe, name: 'R', makes: 1 };
    const buy = { date: ago(1), supplier: '', delivery: 0, note: '', lines: [{ itemId: s.wax, packs: c(1), size: c(1), unit: 'lb', cost: 1 }] };
    const saleBody = { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: 1 }] };
    const tries: [string, string, unknown?][] = [
      ['GET', `/sales/${sale}`], ['GET', `/purchases/${s.waxBuy}`], ['GET', `/batches/${batch}`], ['GET', `/moves/${move}`], ['GET', `/items/${s.wax}/trace`], ['GET', `/checkout/${checkout}`],
      ['PATCH', `/materials/${s.wax}`, { name: 'Stolen' }], ['DELETE', `/materials/${s.wax}`], ['POST', '/openings', { itemId: s.wax, qty: 1, value: 1 }],
      ['PATCH', `/recipes/${s.recipe}`, recipe], ['DELETE', `/recipes/${s.recipe}`], ['POST', `/recipes/${s.recipe}/restore`], ['POST', `/recipes/${s.recipe}/price`, { price: 1 }],
      ['POST', `/recipes/${s.recipe}/pause`], ['POST', `/recipes/${s.recipe}/wake`, { deductPast: true }], ['POST', '/recipes/choose', { ids: [s.recipe] }],
      ['POST', '/recipes', { ...recipe, lines: [{ itemId: s.wax, amount: 1, unit: 'g' }] }], ['POST', '/recipes', { ...recipe, feeId: s.fee }],
      ['PATCH', `/fees/${s.fee}`, { name: 'x', pct: 0, perOrder: 0, perItem: 0 }], ['DELETE', `/fees/${s.fee}`],
      ['POST', '/purchases', buy], ['PATCH', `/purchases/${s.waxBuy}`, { ...buy, lines: [{ ...buy.lines[0], itemId: mine, unit: 'g' }] }],
      ['POST', '/batches', { date: ago(1), recipeId: s.recipe, planned: 1, made: 1, note: '' }], ['PATCH', `/batches/${batch}`, { date: ago(1), recipeId: s.recipe, planned: 1, made: 1, note: '' }],
      ['POST', '/sales', saleBody], ['PATCH', `/sales/${sale}`, saleBody], ['POST', '/listings', { label: 'x', itemId: s.product }],
      ['POST', '/counts', { date: ago(1), lines: [{ itemId: s.wax, qty: 1 }] }], ['POST', '/moves', { type: 'waste', date: ago(1), itemId: s.wax, qty: 1, note: '' }], ['PATCH', `/moves/${move}`, { qty: 9 }],
      ['DELETE', `/entries/sale/${sale}`], ['DELETE', `/entries/purchase/${s.waxBuy}`], ['DELETE', `/entries/batch/${batch}`], ['DELETE', `/entries/move/${move}`], ['POST', `/entries/sale/${sale}/restore`],
      ['POST', '/imports/1/undo'], ['POST', `/checkout/${checkout}/complete`, { result: 'paid' }],
    ];
    for (const [method, path, body] of tries) expect((await b.raw(method, path, body)).status, `${method} ${path}`).toBe(404);
    expect(JSON.stringify(await a.state())).toBe(snap);
    expect((await b.state()).items.map((i) => i.name)).toEqual(['Mine']);
    const none = new Client();
    for (const path of ['/sales', '/history', `/records/${YEAR}`, '/export/everything.json', '/export/sales.csv', '/listings']) expect((await none.raw('GET', path)).status, path).toBe(401);
  });
});

describe('accounts', () => {
  it('keeps guest work after sign-up, and logs in and out', async () => {
    const x = await guest();
    await candleShop(x);
    await x.post('/signup', { email: 'Maker@Example.com ', password: 'longenough1' });
    expect((await x.state()).recipes).toHaveLength(1);
    await x.post('/logout');
    expect(await x.get('/state')).toMatchObject({ none: true });
    const wrong = await x.post('/login', { email: 'maker@example.com', password: 'nope' }, 401);
    const unknown = await x.post('/login', { email: 'nobody@example.com', password: 'nope' }, 401);
    expect(wrong).toEqual(unknown);
    await x.post('/login', { email: 'maker@example.com', password: 'longenough1' });
    expect((await x.state()).user!.email).toBe('maker@example.com');
  });
  it('resets a password once, and ends old sessions', async () => {
    const x = await member();
    const y = new Client();
    expect(await y.post('/reset', { email: 'maker@example.com' })).toEqual(await y.post('/reset', { email: 'nobody@example.com' }));
    const { mail } = await y.get('/local/mail');
    expect(mail).toHaveLength(1);
    const token = mail[0].link.split('token=')[1];
    await y.post('/reset/confirm', { token, password: 'brandnewpass' });
    await y.post('/reset/confirm', { token, password: 'brandnewpass' }, 400);
    expect(await x.get('/state')).toMatchObject({ none: true });
    await y.post('/login', { email: 'maker@example.com', password: 'longenough1' }, 401);
    await y.post('/login', { email: 'maker@example.com', password: 'brandnewpass' });
  });
  it('stores no readable password or session token', async () => {
    const x = await member();
    const dump = JSON.stringify([db.all('SELECT * FROM users'), db.all('SELECT * FROM sessions')]);
    expect(dump).not.toContain('longenough1');
    expect(dump).not.toContain(x.cookie.split('=')[1]);
  });
  it('limits repeated logins', async () => {
    app = createApp({ db, local: true });
    const x = new Client();
    for (let i = 0; i < 10; i++) await x.post('/login', { email: 'a@example.com', password: 'x' }, 401);
    await x.post('/login', { email: 'a@example.com', password: 'x' }, 429);
  });
  it('refuses test features outside local mode', async () => {
    const x = await member();
    app = createApp({ db, local: false, noLimits: true });
    await x.get('/local/mail', 404); await x.post('/local/end-plan', {}, 404); await x.post('/checkout', { interval: 'month' }, 404); await x.post('/refund', {}, 404);
  });
  it('clears out guests nobody came back to', async () => {
    const x = await guest();
    await candleShop(x);
    db.run('UPDATE shops SET last_used = ?', Date.now() - 15 * 86_400_000);
    expect(purgeGuests(db)).toBe(1);
    expect(db.get('SELECT COUNT(*) AS n FROM items')!.n).toBe(0);
  });
  it('deletes the account and every row that belonged to it', async () => {
    const x = await member();
    const s = await candleShop(x);
    await x.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] });
    await x.post('/reset', { email: 'maker@example.com' });
    await x.post('/account/delete', { name: 'wrong' }, 400);
    const everything = await (await x.raw('GET', '/export/everything.json')).json();
    expect(everything.sales).toHaveLength(1);
    await x.post('/account/delete', { name: 'My shop' });
    for (const { name } of db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")) expect(db.get(`SELECT COUNT(*) AS n FROM ${name}`)!.n, name).toBe(0);
    await new Client().post('/login', { email: 'maker@example.com', password: 'longenough1' }, 401);
  });
});

describe('plans', () => {
  const add = (x: Client, name: string, status?: string, code = 200) => x.post('/recipes', { ...blankRecipe, name, makes: 1, ...(status ? { status } : {}) }, code);
  it('stops a fourth working recipe on Free, and never stops sales', async () => {
    const x = await member();
    for (const n of ['A', 'B', 'C']) await add(x, n);
    expect((await add(x, 'D', undefined, 402)).error.code).toBe('limit');
    const { id } = await add(x, 'D', 'paused');
    await x.post(`/recipes/${id}/wake`, { deductPast: false }, 402);
    await x.do('PATCH', `/recipes/${id}`, { ...blankRecipe, name: 'D2', makes: 1 }, 402);
    await x.post('/trial');
    const s = await x.state();
    expect(s.plan).toMatchObject({ tier: 'trial', trialUsed: true });
    expect(s.recipes.every((r) => r.status === 'working')).toBe(true);
    await x.post('/trial', {}, 409);
  });
  it('goes back to Free when the trial ends, keeps everything, and lets the person choose', async () => {
    const x = await member();
    await x.post('/trial');
    for (const n of ['A', 'B', 'C', 'D', 'E']) await add(x, n);
    await x.post('/local/end-plan');
    let s = await x.state();
    expect(s.plan).toMatchObject({ tier: 'free', ended: 'trial' });
    expect(s.recipes).toHaveLength(5);
    expect(s.recipes.filter((r) => r.status === 'working')).toHaveLength(3);
    const ids = s.recipes.slice(2).map((r) => r.id);
    await x.post('/recipes/choose', { ids: s.recipes.map((r) => r.id) }, 402);
    await x.post('/recipes/choose', { ids });
    s = await x.state();
    expect(s.recipes.filter((r) => r.status === 'working').map((r) => r.id)).toEqual(ids);
    expect(s.plan.ended).toBeNull();
  });
  it('pays, declines, cancels and refunds in the local test checkout', async () => {
    const x = await member();
    for (const n of ['A', 'B', 'C']) await add(x, n);
    await add(x, 'D', 'paused');
    const { id } = await x.post('/checkout', { interval: 'year' });
    expect(await x.post(`/checkout/${id}/complete`, { result: 'declined' })).toEqual({ state: 'declined' });
    expect((await x.state()).plan.tier).toBe('free');
    expect(await x.post(`/checkout/${id}/complete`, { result: 'paid' })).toEqual({ state: 'paid' });
    let s = await x.state();
    expect(s.plan).toMatchObject({ tier: 'paid', interval: 'year', cancelAtEnd: false });
    expect(s.recipes.every((r) => r.status === 'working')).toBe(true);
    await x.post('/cancel');
    expect((await x.state()).plan).toMatchObject({ tier: 'paid', cancelAtEnd: true });
    await x.post('/resume');
    await x.post('/refund');
    s = await x.state();
    expect(s.plan).toMatchObject({ tier: 'free', ended: 'paid' });
    expect(s.recipes).toHaveLength(4);
  });
  it('asks a guest for an account before a trial or checkout', async () => {
    const x = await guest();
    expect((await x.post('/trial', {}, 401)).error.code).toBe('account');
    expect((await x.post('/checkout', { interval: 'month' }, 401)).error.code).toBe('account');
  });
  it('deducts for sales made while a recipe was paused, once asked', async () => {
    const x = await member();
    const s = await candleShop(x);
    await x.post(`/recipes/${s.recipe}/pause`);
    const sale = await x.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 2, price: c(18) }] });
    expect((await x.get(`/sales/${sale.id}`))).toMatchObject({ missing: true, cost: 0 });
    expect((await x.state()).recipes[0]!.waiting).toBe(1);
    await x.post(`/recipes/${s.recipe}/wake`, { deductPast: true });
    expect(money((await x.get(`/sales/${sale.id}`)).cost)).toBe('$7.87');
  });
});

describe('sample shop', () => {
  it('is separate from real work and leaves nothing behind', async () => {
    const x = await guest();
    await candleShop(x);
    await x.post('/sample');
    const s = await x.state();
    expect(s.shop.sample).toBe(true);
    expect(s.recipes).toHaveLength(5);
    expect(s.counts.sales).toBeGreaterThan(40);
    expect(s.missingCost).toBe(0);
    expect(s.items.filter((i) => i.tracked && i.onHand < 0).map((i) => i.name)).toEqual([]);
    const r = await x.get(`/records/${YEAR}`) as RecordsOut;
    expect(r.sum.matches).toBe(true);
    await x.post('/sample/clear');
    const back = await x.state();
    expect(back.shop.sample).toBe(false);
    expect(back.recipes.map((q) => q.name)).toEqual(['Candle']);
    expect(db.get('SELECT COUNT(*) AS n FROM shops')!.n).toBe(1);
  });
  it('starts a fresh shop when the sample came first, and sign-up does not keep the sample', async () => {
    const x = new Client();
    await x.post('/sample');
    await x.post('/signup', { email: 's@example.com', password: 'longenough1' });
    const s = await x.state();
    expect(s.shop.sample).toBe(false);
    expect(s.recipes).toEqual([]);
  });
});

describe('spreadsheet import', () => {
  const input = (n: number) => ({
    date: TODAY, materials: [{ key: 'wax', name: 'Wax', unit: 'lb', price: { cost: c(28), qty: toBase(c(10), 'lb') }, density: null }],
    recipes: Array.from({ length: n }, (_, i) => ({ name: `Recipe ${i + 1}`, makes: 6, minutes: null, price: null, working: true, lines: [{ key: 'wax', amount: c(1), unit: 'lb' }] })),
  });
  it('saves all seven, three working and four paused, on Free', async () => {
    const x = await guest();
    const r = await x.post('/imports/recipes', input(7));
    expect(r).toMatchObject({ paused: 4 });
    expect((await x.state()).recipes.filter((q) => q.status === 'paused')).toHaveLength(4);
  });
  it('undoes exactly what it added, unless something uses it', async () => {
    const x = await guest();
    await x.post('/materials', { name: 'wax', unit: 'oz', price: { cost: c(1), qty: toBase(c(1), 'lb') } });
    const before = await x.state();
    // Without being asked, an import leaves the shop's own price alone and says so.
    const quiet = await x.post('/imports/recipes', input(1)); const kept = await x.state();
    expect(quiet.kept).toEqual(['wax']); expect(kept.items.find((i) => i.kind === 'material')!.price!.cost).toBe(c(1));
    await x.post(`/imports/${quiet.importId}/undo`);
    const sheet = input(2); const { importId } = await x.post('/imports/recipes', { ...sheet, materials: sheet.materials.map((m) => ({ ...m, replace: true })) });
    const mid = await x.state();
    expect(mid.items.filter((i) => i.kind === 'material')).toHaveLength(1);
    expect(mid.items.find((i) => i.kind === 'material')!.price!.cost).toBe(c(28));
    const sale = await x.post('/sales', { ...blankSale, lines: [{ itemId: mid.recipes[0]!.productId, label: '', qty: 1, price: 1 }] });
    const no = await x.post(`/imports/${importId}/undo`, {}, 409);
    expect(no.error.message).toContain('1 sale already uses');
    expect((await x.state()).recipes).toHaveLength(2);
    await x.do('DELETE', `/entries/sale/${sale.id}`);
    await x.post(`/imports/${importId}/undo`);
    const after = await x.state();
    expect(after.items).toEqual(before.items);
    expect(after.recipes).toEqual([]);
  });
  it('keeps what the columns meant for this shop only, until the import is undone', async () => {
    const x = await guest(); const print = 'r-abc123'; const columns = { [print]: { kind: 'recipes', roles: ['material', 'amount'], units: [null, 'oz'], out: [] } };
    const { importId } = await x.post('/imports/recipes', { ...input(1), columns });
    expect((await x.get(`/column-map/${print}`)).columns).toEqual(columns[print]); expect((await (await guest()).get(`/column-map/${print}`)).columns).toBeNull();
    await x.post(`/imports/${importId}/undo`); expect((await x.get(`/column-map/${print}`)).columns).toBeNull();
    for (const bad of [{ abc: columns[print] }, { [print]: { ...columns[print], kind: 'other' } }]) expect((await x.raw('POST', '/imports/recipes', { ...input(1), columns: bad })).status).toBe(400);
  });
});

describe('sales files', () => {
  const shopify = [
    'Name,Email,Financial Status,Paid at,Currency,Subtotal,Shipping,Taxes,Total,Discount Amount,Created at,Lineitem quantity,Lineitem name,Lineitem price,Billing Name,Billing Street,Shipping Name,Cancelled at,Refunded Amount',
    '#1001,buyer@example.com,paid,2026-03-04 10:00:00 -0500,USD,30.00,5.00,2.00,37.00,1.00,2026-03-04 09:59:00 -0500,2,"Lavender Oat Bar, handmade soap gift",10.00,Pat Buyer,1 Road,Pat Buyer,,0.00',
    '#1001,buyer@example.com,,,,,,,,,2026-03-04 09:59:00 -0500,1,Mint Balm,10.00,,,,,',
    '#1002,b@example.com,voided,,USD,10.00,0,0,10.00,0,2026-03-05 09:59:00 -0500,1,Mint Balm,10.00,Sam B,2 Road,Sam B,2026-03-05 11:00:00 -0500,0',
  ].join('\n');
  it('joins blank-filled lines, skips canceled orders and hides buyer columns', () => {
    const s = splitText(shopify); if (!s.ok) throw new Error();
    const cols = guessColumns(s.grid[0]!);
    expect(cols).toMatchObject({ order: 0, date: 10, product: 12, qty: 11, price: 13, postage: 6, discount: 9, refund: 18, canceled: 17 });
    const r = readSales(s.grid, cols, 'mdy', s.mark);
    expect(r.canceled).toEqual(['#1002']);
    expect(r.orders).toEqual([expect.objectContaining({ order: '#1001', date: '2026-03-04', postage: c(5), discount: c(1), refund: 0, lines: [{ label: 'Lavender Oat Bar, handmade soap gift', qty: 2, price: c(10) }, { label: 'Mint Balm', qty: 1, price: c(10) }] })]);
    expect(JSON.stringify(r)).not.toMatch(/Pat|buyer@|Road/);
    for (const h of ['Email', 'Billing Name', 'Shipping Address1', 'Buyer', 'Ship Name', 'Ship Zipcode', 'Phone', 'Full Name']) expect(isPrivate(h), h).toBe(true);
  });
  it('reads a file with other headings, and repeated order totals once', () => {
    const s = splitText('Sold on;Listing;Pieces;Each;Shipping;Order\n14/03/2026;Bar;2;4,50;3,20;77\n14/03/2026;Balm;1;5,00;3,20;77\n15/03/2026;Bar;1;4,50;;78'); if (!s.ok) throw new Error();
    const cols = guessColumns(s.grid[0]!);
    expect(dateOrder(s.grid.slice(1).map((r) => r[0]!))).toBe('dmy');
    const r = readSales(s.grid, cols, 'dmy', s.mark);
    expect(r.orders.map((o) => [o.date, o.postage, o.lines.length])).toEqual([['2026-03-14', c(3.2), 2], ['2026-03-15', 0, 1]]);
  });
  it('reads line totals, shares them to the cent, and asks when a heading could mean either', () => {
    const load = (t: string) => { const s = splitText(t); if (!s.ok) throw new Error(s.reason); return s; };
    const sum = (r: ReturnType<typeof readSales>) => r.orders.map((o) => o.lines.reduce((a, l) => a + l.price * l.qty, 0));
    const s = load('Date,Order,Item,Qty,Amount\n2026-03-04,1,Fig Candle,2,36.00\n2026-03-05,2,Pine Candle,3,54.00\n2026-03-06,3,Odd one,3,10.00');
    const cols = guessColumns(s.grid[0]!);
    expect(cols).toMatchObject({ total: 4, qty: 3 }); expect(cols.price).toBeUndefined();
    expect(unclearPrice(s.grid, cols, s.mark)).toEqual({ row: 1, qty: 2, amount: c(36) });
    const r = readSales(s.grid, cols, 'mdy', s.mark);
    expect(sum(r)).toEqual([c(36), c(54), c(10)]);
    expect(r.orders[2]!.lines).toEqual([{ label: 'Odd one', qty: 2, price: c(3.33) }, { label: 'Odd one', qty: 1, price: c(3.34) }]);
    expect(sum(readSales(s.grid, { ...cols, price: 4, total: undefined } as never, 'mdy', s.mark))).toEqual([c(72), c(162), c(30)]);
    for (const h of ['Total', 'Subtotal', 'Sales', 'Gross sales']) { const x = load(`Date,Item,Qty,${h}\n2026-03-04,Fig,2,36.00`); expect(unclearPrice(x.grid, guessColumns(x.grid[0]!), x.mark), h).not.toBeNull(); }
    for (const h of ['Price', 'Item price', 'Line total', 'Item total']) { const x = load(`Date,Item,Qty,${h}\n2026-03-04,Fig,2,36.00`); expect(unclearPrice(x.grid, guessColumns(x.grid[0]!), x.mark), h).toBeNull(); }
    // Nothing to ask when every line is for one, or the file has a price as well.
    const one = load('Date,Item,Qty,Amount\n2026-03-04,Fig,1,36.00'); expect(unclearPrice(one.grid, guessColumns(one.grid[0]!), one.mark)).toBeNull();
    expect(guessColumns(['Date', 'Item', 'Qty', 'Price', 'Total'])).toMatchObject({ price: 3 }); expect(guessColumns(['Date', 'Item', 'Qty', 'Price', 'Total']).total).toBeUndefined();
  });
  it('says how repeated and different order amounts were counted, and can add them up', () => {
    const s = splitText('Date,Order,Item,Qty,Price,Discount,Shipping\n2026-03-04,1,Fig,1,18.00,2.00,5.00\n2026-03-04,1,Pine,1,17.00,2.00,3.00\n2026-03-05,2,Fig,1,18.00,2.00,0\n2026-03-05,2,Pine,1,18.00,0,0'); if (!s.ok) throw new Error();
    const cols = guessColumns(s.grid[0]!); const r = readSales(s.grid, cols, 'mdy', s.mark);
    expect(r.orders.map((o) => [o.discount, o.postage])).toEqual([[c(2), c(8)], [c(2), 0]]);
    expect(r.repeated).toEqual({ discount: { orders: 1, example: { order: '1', amounts: [c(2), c(2)] } } });
    expect(r.added).toEqual({ postage: { orders: 1, example: { order: '1', amounts: [c(5), c(3)] } } });
    expect(readSales(s.grid, cols, 'mdy', s.mark, ['discount']).orders.map((o) => o.discount)).toEqual([c(4), c(2)]);
  });
  it('reads dates people really use', () => {
    expect(['2026-3-4', '3/4/2026', 'Mar 4, 2026', '4 March 2026', '3/4/26', 'Wednesday, March 4, 2026'].map((d) => readDate(d, 'mdy'))).toEqual(Array(6).fill('2026-03-04'));
    expect(readDate('4/3/2026', 'dmy')).toBe('2026-03-04');
    expect(readDate('04.03.2026', 'mdy')).toBe('2026-03-04');
    expect(['31/31/2026', 'soon', '2026-02-30', ''].map((d) => readDate(d, 'mdy'))).toEqual([null, null, null, null]);
    expect(dateOrder(['3/4/2026', '5/6/2026'])).toBeNull();
  });
  it('takes fees and postage for each order, and refuses a fee set from another shop', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const order = (key: string, over: object) => ({ key, order: key, date: ago(2), lines: [{ label: 'Candle', qty: 1, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null, ...over });
    const body = (...orders: unknown[]) => ({ fingerprint: 'f', columns: { date: 0, product: 1 }, channel: '', feeId: null, match: [{ label: 'Candle', itemId: s.product }], orders });
    await x.post('/imports/sales', body(order('1', { feeId: s.fee, postagePaid: c(4) }), order('2', { feeId: null }), order('3', { feeId: s.fee, fee: c(1) })));
    const sales = (await x.get('/sales')).sales as SaleOut[];
    const by = (n: string) => sales.find((o) => o.orderNo === n)!;
    expect(by('1')).toMatchObject({ fee: c(2.16), postagePaid: c(4), feeManual: false });
    expect(by('2')).toMatchObject({ fee: 0, postagePaid: 0 });
    expect(by('3')).toMatchObject({ fee: c(1), feeManual: true });
    const other = await guest(); const theirs = (await other.post('/fees', { name: 'Theirs', pct: 1, perOrder: 0, perItem: 0 })).id;
    expect((await x.raw('POST', '/imports/sales', body(order('9', { feeId: theirs })))).status).toBe(404);
    expect((await x.get('/sales')).sales).toHaveLength(3);
  });
  it('imports once, remembers names, and reports unmatched sales as missing cost', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const order = (key: string, label: string) => ({ key, order: key, date: ago(2), lines: [{ label, qty: 1, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null });
    const body = (match: unknown[], ...orders: unknown[]) => ({ fingerprint: 'abc', columns: { date: 0, product: 1 }, channel: 'File', feeId: null, match, orders });
    const first = await x.post('/imports/sales', body([{ label: 'Lovely candle, gift', itemId: s.product }], order('1', 'Lovely candle, gift'), order('2', 'Mystery')));
    expect(first).toMatchObject({ added: 2, repeats: 0 });
    expect(await x.post('/imports/sales', body([], order('1', 'Lovely candle, gift'), order('2', 'Mystery')))).toMatchObject({ added: 0, repeats: 2 });
    expect((await x.state())).toMatchObject({ unmatched: 1, missingCost: 1, counts: { sales: 2 } });
    expect((await x.get('/column-map/abc')).columns).toEqual({ date: 0, product: 1 });
    expect((await x.get('/listings')).known).toHaveLength(1);
    expect((await x.post('/listings', { label: 'mystery', itemId: s.product })).matched).toBe(1);
    expect((await x.state()).missingCost).toBe(0);
    await x.post(`/imports/${first.importId}/undo`);
    expect((await x.state()).counts.sales).toBe(0);
  });
});

describe('year-end', () => {
  it('catches up from four numbers, then warns about counting twice', async () => {
    const x = await guest();
    for (const [kind, v] of [['opening', 210], ['purchases', 1846.3], ['personal', 35], ['closing', 388.75]] as const) await x.post(`/records/${YEAR - 1}/lump`, { kind, value: c(v) });
    const r = await x.get(`/records/${YEAR - 1}`) as RecordsOut;
    expect(money(r.sum.cost)).toBe('$1,632.55');
    expect(r.status).toBe('ready');
    const wax = (await x.post('/materials', { name: 'Wax', unit: 'lb' })).id;
    await x.post('/purchases', { date: `${YEAR - 1}-06-01`, supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: c(1), size: c(1), unit: 'lb', cost: c(5) }] });
    const again = await x.get(`/records/${YEAR - 1}`) as RecordsOut;
    expect(again.status).toBe('missing');
    expect(again.checks.map((k) => k.id)).toContain('twice');
  });
  it('catches up with three numbers and a full shelf count', async () => {
    const x = await guest();
    const y = YEAR - 1;
    for (const [kind, v] of [['opening', 210], ['purchases', 1846.3], ['personal', 35]] as const) await x.post(`/records/${y}/lump`, { kind, value: c(v) });
    const wax = (await x.post('/materials', { name: 'Wax', unit: 'lb' })).id;
    await x.post('/counts', { date: `${y}-12-31`, lines: [{ itemId: wax, qty: toBase(c(100), 'lb'), rate: { cost: c(388.75), qty: toBase(c(100), 'lb') } }] });
    const r = await x.get(`/records/${y}`) as RecordsOut;
    expect(money(r.sum.cost)).toBe('$1,632.55');
    expect(r.status).toBe('ready');
    expect(r.sum.matches).toBe(true);
  });
  it('locks a year until it is unlocked', async () => {
    const x = await guest();
    const s = await candleShop(x);
    await x.do('PATCH', '/shop', { recordsStart: `${YEAR - 1}-01-01` });
    const buy = { date: `${YEAR - 1}-06-01`, supplier: '', delivery: 0, note: '', lines: [{ itemId: s.wax, packs: c(1), size: c(1), unit: 'lb', cost: c(5) }] };
    const { id } = await x.post('/purchases', buy);
    await x.post(`/records/${YEAR - 1}/lock`);
    const locked = await x.get(`/records/${YEAR - 1}`) as RecordsOut;
    expect(locked.locked).toBeTruthy();
    expect((await x.post('/purchases', buy, 409)).error.code).toBe('locked');
    await x.do('PATCH', `/purchases/${id}`, buy, 409);
    await x.do('DELETE', `/entries/purchase/${id}`, undefined, 409);
    await x.post(`/records/${YEAR - 1}/lump`, { kind: 'purchases', value: 5 }, 409);
    await x.post(`/records/${YEAR - 1}/unlock`);
    await x.post('/purchases', buy);
    expect((await x.get(`/records/${YEAR - 1}`)).sum.cost).not.toBeUndefined();
  });
});

describe('size', () => {
  it('takes 1,001 sales in a month on Free without a word, and stays quick at 5,000', async () => {
    const x = await guest();
    const s = await candleShop(x);
    const orders = (from: number, n: number, day: (i: number) => string) => Array.from({ length: n }, (_, i) => ({ key: `o${from + i}`, order: String(from + i), date: day(i), lines: [{ label: 'Candle', qty: 1, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null }));
    const body = (list: unknown[]) => ({ fingerprint: 'f', columns: {}, channel: '', feeId: null, match: [{ label: 'Candle', itemId: s.product }], orders: list });
    expect(await x.post('/imports/sales', body(orders(1, 1001, () => ago(2))))).toMatchObject({ added: 1001 });
    expect((await x.state()).plan.tier).toBe('free');
    await x.post('/imports/sales', body(orders(2000, 3999, (i) => ago(i % 300))));
    for (const path of ['/state', '/sales?limit=50', `/records/${YEAR}`]) {
      await x.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] });
      const t = performance.now();
      await x.get(path);
      expect(performance.now() - t, path).toBeLessThan(1000);
    }
    expect((await x.state()).counts.sales).toBe(5003);
  });
});

it('has no em dashes anywhere people can read', async () => {
  const { execFileSync } = await import('node:child_process');
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n').filter((f) => /\.(ts|tsx|css|html|md|json|mjs|svg)$/.test(f) && f !== 'package-lock.json');
  for (const f of files) expect(readFileSync(f, 'utf8').includes('\u2014'), f).toBe(false);
});

describe('Several prices at once', () => {
  it('changes all of them or none, and can take a first price away again', async () => {
    const x = await guest(); const s = await candleShop(x); const other = (await x.post('/recipes', { ...blankRecipe, name: 'Bare', makes: 1 })).id;
    const prices = async () => { const { recipes } = await x.state(); return [s.recipe, other].map((id) => recipes.find((r) => r.id === id)!.price); };
    await x.post('/prices', { prices: [{ id: s.recipe, price: c(21) }, { id: other, price: c(5) }] }); expect(await prices()).toEqual([c(21), c(5)]);
    await x.post('/prices', { prices: [{ id: s.recipe, price: c(30) }, { id: 99_999, price: c(5) }] }, 404); expect(await prices()).toEqual([c(21), c(5)]);
    await x.post('/prices', { prices: [{ id: s.recipe, price: -1 }] }, 400);
    await x.post('/prices', { prices: [{ id: s.recipe, price: c(18) }, { id: other, price: null }] }); expect(await prices()).toEqual([c(18), null]);
  });
  it('never touches another shop', async () => {
    const x = await guest(); const s = await candleShop(x); const y = await guest();
    await y.post('/prices', { prices: [{ id: s.recipe, price: c(1) }] }, 404); expect((await x.state()).recipes[0]!.price).toBe(c(18));
  });
});

describe('Round 3: nothing is lost to an old tab or a repeated file', () => {
  it('refuses a recipe saved over a newer one, and takes it once the newer one has been seen', async () => {
    const x = await guest(); const s = await candleShop(x);
    const seen = (await x.state()).recipes[0]!; const was = recipeMark(seen);
    const { name, makes, waste, minutes, price, postage, feeId, note } = seen; const body = { name, makes, waste, minutes, price, postage, feeId, note, lines: seen.lines.map((l) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) };
    await x.post(`/recipes/${s.recipe}/price`, { price: c(25) });
    const no = await x.do('PATCH', `/recipes/${s.recipe}`, { ...body, minutes: c(60), was }, 409);
    expect(no.error).toMatchObject({ code: 'changed' }); expect(no.error.message).toContain('Candle was changed somewhere else');
    const now = (await x.state()).recipes[0]!; expect([now.price, now.minutes]).toEqual([c(25), c(45)]);
    await x.do('PATCH', `/recipes/${s.recipe}`, { ...body, price: c(25), minutes: c(60), was: recipeMark(now) });
    expect((await x.state()).recipes[0]).toMatchObject({ price: c(25), minutes: c(60) });
  });
  it('notices a newer name, list of materials, note or fee, and nothing else', async () => {
    const x = await guest(); const s = await candleShop(x); const r = (await x.state()).recipes[0]!;
    const body = { name: r.name, makes: r.makes, waste: r.waste, minutes: r.minutes, price: r.price, postage: r.postage, feeId: r.feeId, note: r.note, lines: r.lines.map((l) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) };
    for (const change of [{ name: 'Candle two' }, { note: 'Pour at 60' }, { lines: body.lines.slice(1) }, { feeId: (await x.state()).fees[0]!.id }]) {
      const was = recipeMark((await x.state()).recipes[0]!);
      await x.do('PATCH', `/recipes/${s.recipe}`, { ...body, ...change, was }); await x.do('PATCH', `/recipes/${s.recipe}`, { ...body, was }, 409);
      await x.do('PATCH', `/recipes/${s.recipe}`, body);
    }
    // A sale or a new price for a material is no change to the recipe.
    const was = recipeMark((await x.state()).recipes[0]!);
    await x.post('/sales', { ...blankSale, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] });
    await x.do('PATCH', `/recipes/${s.recipe}`, { ...body, was });
  });
  it('says which orders are already here, only for this shop and never the deleted ones', async () => {
    const x = await guest(); const s = await candleShop(x);
    const order = (n: number) => ({ key: `o:${n}`, order: String(n), date: ago(1), lines: [{ label: 'Candle', qty: 1, price: c(18) }], postage: 0, discount: 0, refund: 0, fee: null });
    await x.post('/imports/sales', { fingerprint: 'f', columns: {}, channel: '', feeId: null, match: [{ label: 'Candle', itemId: s.product }], orders: [order(1), order(2)] });
    const ask = async (who: Client) => (await who.post('/imports/sales/check', { keys: ['o:1', 'o:2', 'o:3'] })).known;
    expect(await ask(x)).toEqual(['o:1', 'o:2']); expect(await ask(await guest())).toEqual([]);
    const { sales } = await x.get('/sales'); await x.do('DELETE', `/entries/sale/${sales.find((o: SaleOut) => o.orderNo === '1').id}`);
    expect(await ask(x)).toEqual(['o:2']);
    await new Client().post('/imports/sales/check', { keys: [] }, 401);
  });
});

describe('Round 4: an entry left open in another tab', () => {
  /** An edit the way the forms send it: the whole entry as typed, with the entry as it was opened. */
  const body = (o: SaleOut) => ({ date: o.date, orderNo: o.orderNo, channel: o.channel, note: o.note, postageCharged: o.postageCharged, postagePaid: o.postagePaid, discount: o.discount, refund: o.refund, feeId: o.feeManual ? null : o.feeId, fee: o.feeManual ? o.fee : null, lines: o.lines.map((l) => ({ id: l.id, itemId: l.itemId, label: l.label, qty: l.qty, price: l.price })) });
  const sold = async () => {
    const x = await guest(); const s = await candleShop(x);
    const { id } = await x.post('/sales', { ...blankSale, feeId: s.fee, lines: [{ itemId: s.product, label: '', qty: 1, price: c(18) }] });
    return { x, s, path: `/sales/${id}`, was: body(await x.get(`/sales/${id}`)) };
  };

  it('keeps a refund saved in one tab when another only types where it sold', async () => {
    const { x, path, was } = await sold();
    expect(await x.do('PATCH', path, { ...was, refund: c(18), was })).toMatchObject({ kept: [] });
    expect(await x.do('PATCH', path, { ...was, channel: 'Market', was })).toMatchObject({ kept: ['refund'] });
    expect(await x.get(path)).toMatchObject({ refund: c(18), channel: 'Market' });
  });
  it('refuses when both changed the same thing, writes nothing, and works out no effect either', async () => {
    const { x, path, was } = await sold();
    await x.do('PATCH', path, { ...was, refund: c(18), note: 'Broken', was });
    const no = await x.do('PATCH', path, { ...was, refund: c(5), note: 'Late', channel: 'Market', was }, 409);
    expect(no.error).toMatchObject({ code: 'changed', field: 'note,refund' });
    await x.do('PATCH', `${path}?preview=1`, { ...was, refund: c(5), was }, 409);
    const now = await x.get(path); expect(now).toMatchObject({ refund: c(18), note: 'Broken', channel: '' });
    // Once the newer one has been seen, either answer can be saved.
    await x.do('PATCH', path, { ...body(now), refund: c(5), was: body(now) }); expect((await x.get(path)).refund).toBe(c(5));
  });
  it('is no clash when both made the same change, and a fee set and a typed fee are one choice', async () => {
    const { x, path, was } = await sold();
    await x.do('PATCH', path, { ...was, refund: c(18), feeId: null, fee: c(1), was });
    expect(await x.do('PATCH', path, { ...was, refund: c(18), was })).toMatchObject({ kept: ['fee'] });
    expect(await x.get(path)).toMatchObject({ fee: c(1), feeManual: true, feeId: null });
    expect((await x.do('PATCH', path, { ...was, feeId: null, was }, 409)).error.field).toBe('fee');
  });
  it('keeps lines added elsewhere, and asks when both changed them', async () => {
    const { x, s, path, was } = await sold();
    await x.do('PATCH', path, { ...was, lines: [...was.lines, { itemId: s.product, label: '', qty: 2, price: c(17) }], was });
    expect(await x.do('PATCH', path, { ...was, note: 'Gift', was })).toMatchObject({ kept: ['lines'] });
    expect((await x.get(path)).lines).toHaveLength(2);
    expect((await x.do('PATCH', path, { ...was, lines: [{ ...was.lines[0]!, qty: 3 }], was }, 409)).error.field).toBe('lines');
  });
  it('does the same for purchases, batches and things thrown away', async () => {
    const x = await guest(); const s = await candleShop(x);
    const buy = await x.get(`/purchases/${s.waxBuy}`); const p = { date: buy.date, supplier: buy.supplier, delivery: buy.delivery, note: buy.note, lines: buy.lines };
    await x.do('PATCH', `/purchases/${s.waxBuy}`, { ...p, delivery: c(6), was: p });
    expect(await x.do('PATCH', `/purchases/${s.waxBuy}`, { ...p, supplier: 'Wax shop', was: p })).toMatchObject({ kept: ['delivery'] });
    expect(await x.get(`/purchases/${s.waxBuy}`)).toMatchObject({ delivery: c(6), supplier: 'Wax shop' });
    expect((await x.do('PATCH', `/purchases/${s.waxBuy}`, { ...p, delivery: c(1), was: p }, 409)).error).toMatchObject({ field: 'delivery', message: expect.stringContaining('This purchase was changed somewhere else') });

    const made = { date: ago(3), recipeId: s.recipe, planned: 6, made: 6, note: '' }; const { id } = await x.post('/batches', made);
    await x.do('PATCH', `/batches/${id}`, { ...made, made: 4, was: made });
    expect(await x.do('PATCH', `/batches/${id}`, { ...made, note: 'Two cracked', was: made })).toMatchObject({ kept: ['made'] });
    expect(await x.get(`/batches/${id}`)).toMatchObject({ made: 4, note: 'Two cracked' });
    expect((await x.do('PATCH', `/batches/${id}`, { ...made, made: 5, was: made }, 409)).error.field).toBe('made');

    const waste = { date: ago(2), qty: c(2), note: '' }; const move = await x.post('/moves', { ...waste, type: 'waste', itemId: s.jar });
    await x.do('PATCH', `/moves/${move.id}`, { ...waste, qty: c(3), was: waste });
    expect(await x.do('PATCH', `/moves/${move.id}`, { ...waste, note: 'Dropped', was: waste })).toMatchObject({ kept: ['qty'] });
    expect(await x.get(`/moves/${move.id}`)).toMatchObject({ qty: c(3), note: 'Dropped' });
    expect((await x.do('PATCH', `/moves/${move.id}`, { ...waste, qty: c(1), was: waste }, 409)).error.field).toBe('qty');
  });
  it('writes an edit that says nothing about how it was opened as it is', async () => {
    const { x, path, was } = await sold();
    await x.do('PATCH', path, { ...was, refund: c(18) }); await x.do('PATCH', path, was);
    expect((await x.get(path)).refund).toBe(0);
  });
});

describe('Round 5: nothing changes without a word', () => {
  const sheet = (more: object = {}) => ({
    date: TODAY, materials: [{ key: 'wax', name: 'wax', unit: 'lb', price: { cost: c(5), qty: toBase(c(1), 'lb') }, density: null, ...more }],
    recipes: [{ name: 'Pine candle', makes: 4, minutes: null, price: null, working: true, lines: [{ key: 'wax', amount: c(2), unit: 'lb' }] }],
  });
  const waxPrice = async (x: Client) => { const { price } = (await x.state()).items.find((i) => nameKey(i.name) === 'wax')!; return money(mulDiv(price!.cost, toBase(c(1), 'lb'), price!.qty)); };
  it('keeps the price on a receipt when a sheet says another one, even on the same day', async () => {
    const x = await guest(); const s = await candleShop(x);
    await x.post('/purchases', { date: TODAY, supplier: '', delivery: 0, note: '', lines: [{ itemId: s.wax, packs: c(1), size: c(10), unit: 'lb', cost: c(30) }] });
    expect(await waxPrice(x)).toBe('$3.00');
    expect((await x.post('/imports/recipes', sheet())).kept).toHaveLength(1); expect(await waxPrice(x)).toBe('$3.00');
    // Only when the maker picks it, and undoing the import brings the old one back.
    const out = await x.post('/imports/recipes', sheet({ replace: true })); expect(out.kept).toEqual([]); expect(await waxPrice(x)).toBe('$5.00');
    await x.post(`/imports/${out.importId}/undo`); expect(await waxPrice(x)).toBe('$3.00');
  });
  it('adds a new material together with its purchase, or not at all', async () => {
    const x = await guest(); const s = await candleShop(x); const names = async () => (await x.state()).items.filter((i) => i.kind === 'material').map((i) => i.name);
    const before = await names();
    const buy = { date: ago(5), supplier: '', delivery: 0, note: '', lines: [{ itemId: 0, newName: 'Gold leaf', packs: c(2), size: c(25), unit: 'each', cost: c(12) }, { itemId: s.wax, packs: c(1), size: c(10), unit: 'lb', cost: c(40) }] };
    await x.post('/purchases?preview=1', buy); expect(await names()).toEqual(before);
    // A second line that can't be saved takes the first one back with it.
    await x.post('/purchases', { ...buy, lines: [buy.lines[0], { ...buy.lines[1], unit: 'each' }] }, 400); expect(await names()).toEqual(before);
    await x.post('/purchases', { ...buy, lines: [{ ...buy.lines[0], newName: undefined }] }, 404);
    const { id } = await x.post('/purchases', buy); expect((await names()).sort()).toEqual([...before, 'Gold leaf'].sort());
    const leaf = (await x.state()).items.find((i) => i.name === 'Gold leaf')!; expect(leaf).toMatchObject({ onHand: c(50), value: c(12) });
    // An edit can add one too, and a name that is taken is refused.
    const p = await x.get(`/purchases/${id}`); const was = { date: p.date, supplier: p.supplier, delivery: p.delivery, note: p.note, lines: p.lines };
    await x.do('PATCH', `/purchases/${id}`, { ...was, lines: [...was.lines, { itemId: 0, newName: 'Ribbon', packs: c(1), size: c(10), unit: 'yd', cost: c(3) }], was });
    expect(await names()).toContain('Ribbon');
    expect((await x.post('/purchases', buy, 409)).error.code).toBe('same_name');
  });
});
