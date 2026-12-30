// The rounding rule in docs/reference.md: each line is a whole cent, and a total is the sum of the lines above it.
import { describe, expect, it } from 'vitest';
import { createApp } from '../../backend/app.ts';
import { Db } from '../../backend/db.ts';
import { cents, M } from '../../shared/money.ts';
import type { RecordsOut, SaleOut, State } from '../../shared/types.ts';
import { tab } from './tab.ts';

const c = (n: number) => Math.round(n * M);
const TODAY = new Date().toISOString().slice(0, 10); const YEAR = Number(TODAY.slice(0, 4));

/** Three pieces for ten dollars, twice, and one of each thrown away. What is left is worth 6.666667 each. */
async function thirds() {
  const app = tab(createApp(new Db())); let n = 0;
  const raw = (method: string, path: string, body?: unknown) => app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json', 'x-today': TODAY, 'idempotency-key': `c${++n}` }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const ask = async (method: string, path: string, body?: unknown) => { const r = await raw(method, path, body); const text = await r.text(); expect(r.status, `${path} ${text.slice(0, 200)}`).toBe(200); return JSON.parse(text); };
  const file = async (path: string) => (await (await raw('GET', path)).text()).replace(/^\uFEFF/, '').trim().split('\r\n').map((l) => l.split(','));
  await ask('POST', '/shop');
  const ids: number[] = [];
  for (const name of ['Clasp', 'Hook']) ids.push((await ask('POST', '/materials', { name, unit: 'each' })).id);
  await ask('POST', '/purchases', { date: TODAY, supplier: '', delivery: 0, note: '', lines: ids.map((itemId) => ({ itemId, packs: c(1), size: c(3), unit: 'each', cost: c(10) })) });
  for (const itemId of ids) await ask('POST', '/moves', { date: TODAY, type: 'waste', itemId, qty: c(1), note: '' });
  return { ids, ask, file };
}
const under = (rows: string[][], head: string) => { const at = rows.findIndex((r) => r[0] === head); return rows.slice(at + 1).filter((r) => r.length > 1); };
const sum = (values: (string | undefined)[]) => Math.round(values.reduce((a, v) => a + Number(v), 0) * 100) / 100;
const whole = (v: string | undefined) => expect(v, 'a whole cent').toMatch(/^-?\d+(\.\d{1,2})?$/);

describe('files, sums and screens agree to the cent', () => {
  it('the stock file has whole cents, adds up by hand, and ends on the stock of the year-end page', async () => {
    const x = await thirds();
    const lines = under(await x.file(`/export/year/${YEAR}/stock.csv`), 'Item');
    for (const l of lines) whole(l[3]);
    expect(lines.filter((l) => ['Clasp', 'Hook'].includes(l[0]!)).map((l) => l[3])).toEqual(['6.67', '6.67']);
    const total = lines.at(-1)!; expect(total[0]).toBe('Total');
    expect(sum(lines.slice(0, -1).map((l) => l[3]))).toBe(Number(total[3]));
    const page = await x.ask('GET', `/records/${YEAR}`) as RecordsOut; expect(Number(total[3])).toBe(page.sum.end / M);
    expect(lines.at(-2)).toEqual(['Rounding each line to the cent', '', '', '-0.01']);
  });

  it('an item below zero is no stock at the end, in the file or on the page, and a typed total is in both', async () => {
    const x = await thirds();
    await x.ask('POST', '/moves', { date: TODAY, type: 'waste', itemId: x.ids[0], qty: c(5), note: '' });
    await x.ask('POST', `/records/${YEAR}/lump`, { kind: 'closing', value: c(40), extraOk: false });
    const lines = under(await x.file(`/export/year/${YEAR}/stock.csv`), 'Item'); const page = await x.ask('GET', `/records/${YEAR}`) as RecordsOut;
    expect(lines.map((l) => [l[0], l[3]])).toEqual([['Hook', '6.67'], ['Clasp', '0'], ['From the total you typed', '40'], ['Total', '46.67']]);
    expect(page.sum.end).toBe(c(46.67));
  });

  it('delivery shared over a purchase comes to what was paid, in whole cents', async () => {
    const x = await thirds(); const names = [...x.ids]; for (const name of ['Ring', 'Bead']) names.push((await x.ask('POST', '/materials', { name, unit: 'each' })).id);
    await x.ask('POST', '/purchases', { date: TODAY, supplier: 'Post', delivery: c(5), note: '', lines: names.map((itemId, i) => ({ itemId, packs: c(1), size: c(3), unit: 'each', cost: c(i < 3 ? 1 : 4) })) });
    const lines = under(await x.file('/export/purchases.csv'), 'Date').filter((l) => l[1] === 'Post');
    for (const l of lines) { whole(l[6]); whole(l[7]); whole(l[8]); expect(sum([l[6], l[7]])).toBe(Number(l[8])); }
    expect(sum(lines.map((l) => l[7]))).toBe(5); expect(sum(lines.map((l) => l[8]))).toBe(12);
  });

  it('the cost of a sale is the sum of its lines, on the page, in the month and in the file', async () => {
    const x = await thirds();
    const products: number[] = [];
    for (const [i, name] of ['Earring', 'Charm'].entries()) {
      const recipe = (await x.ask('POST', '/recipes', { name, makes: 1, minutes: null, price: c(9), waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId: x.ids[i], amount: c(1), unit: 'each' }] })).id;
      products.push((await x.ask('GET', '/state') as State).recipes.find((r) => r.id === recipe)!.productId);
    }
    const id = (await x.ask('POST', '/sales', { date: TODAY, orderNo: 'T-1', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: products.map((itemId) => ({ itemId, label: '', qty: 2, price: c(9) })) })).id;
    const sale = await x.ask('GET', `/sales/${id}`) as SaleOut;
    // Two at 3.333333 each is 6.666667 a line, so 6.67 twice.
    expect(sale.cost).toBe(sale.lines.reduce((a, l) => a + cents(l.cost), 0)); expect(sale.cost).toBe(c(13.34)); expect(sale.kept).toBe(c(36 - 13.34));
    expect((await x.ask('GET', '/state') as State).months[0]!.kept).toBe(sale.kept);
    const lines = under(await x.file('/export/sales.csv'), 'Date'); expect(lines.map((l) => l[6])).toEqual(['6.67', '6.67']);
    expect(Number(lines[0]![13])).toBe(sum([...lines.map((l) => String(Number(l[4]) * Number(l[5]))), ...lines.map((l) => `-${l[6]}`)]));
  });
});
