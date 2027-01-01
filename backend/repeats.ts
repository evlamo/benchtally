import { nameKey } from '../shared/import/names.ts';
import { hash, type SaleLine } from '../shared/import/sales.ts';
import type { SalesImportIn } from '../shared/schema.ts';
import type { Db } from './db.ts';
import { linesBySale } from './ledger.ts';

export const PLACE = '\u001f';
export type Aliases = Record<number, string[]>;
export const numberSign = (s: string) => hash(s.trim().toLowerCase());
const lineSign = (l: SaleLine) => JSON.stringify([nameKey(l.label), l.qty, l.price]);
const goods = (lines: SaleLine[]) => lines.reduce((a,l) => a + l.qty * l.price, 0);
interface Saved {
  order: string; date: string; paid: number; place: string; key: string; items: SaleLine[]; lines: string[]; labels: Set<string>;
}
export interface Review {
  version: number;
  known: string[];
  possible: { key: string; order: string; date: string; paid: number; items: SaleLine[]; sameNumber: boolean }[];
}

/** Look at actual sales, not just the import key. One line can be all that is left in a partial export. */
export function review(db: Db, shopId: number, version: number, file: Pick<SalesImportIn, 'orders' | 'channel'>): Review {
  const output: Review = { version, known: [], possible: [] };
  const byKey = new Map<string, Saved[]>(); const byNumber = new Map<string, Saved[]>(); const byLine = new Map<string, Saved>();
  const add = (map: Map<string, Saved[]>, key: string, sale: Saved) => {
    const list = map.get(key) ?? []; list.push(sale); map.set(key, list);
  };
  const aliases = new Map<number, Aliases>();
  for (const r of db.all("SELECT id, detail FROM imports WHERE shop_id = ? AND kind = 'sales' AND undone = 0", shopId)) {
    aliases.set(r.id, JSON.parse(r.detail).aliases ?? {});
  }
  const lines = linesBySale(db, shopId);
  for (const r of db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0', shopId)) {
    const [key = '', place] = String(r.ext_key ?? '').split(PLACE);
    const items = (lines.get(r.id) ?? []).map(l => ({ label: String(l.label), qty: Number(l.qty), price: Number(l.price) }));
    const sale: Saved = { key, place: place ?? nameKey(r.channel), order: r.order_no, date: r.date,
      items, lines: items.map(lineSign).sort(), labels: new Set(items.map(l => nameKey(l.label))), paid: goods(items) + r.postage_charged - r.discount - r.refund };
    if (key) add(byKey, key, sale);
    const numbers = new Set(aliases.get(r.import_id)?.[r.id]);
    if (sale.order) numbers.add(numberSign(sale.order));
    if (key.startsWith('o:')) numbers.add(numberSign(key.slice(2)));
    for (const sign of numbers) add(byNumber, sign, sale);
    for (const sign of sale.lines) byLine.set(sale.date + sign, sale);
  }
  const place = nameKey(file.channel);
  for (const o of file.orders) {
    const signs = o.lines.map(lineSign).sort(); const paid = goods(o.lines) + o.postage - o.discount - o.refund;
    const sameKey = byKey.get(o.key) ?? [];
    if (sameKey.some(s => s.place === place && s.date === o.date && s.paid === paid && s.lines.length === signs.length && signs.every((v,i) => v === s.lines[i]))) {
      output.known.push(o.key); continue;
    }
    // A number shared by unrelated items on different days is not enough. A refund need not match the old amount.
    const related = (s: Saved) => s.date === o.date || o.lines.some(l => s.labels.has(nameKey(l.label)));
    let old = sameKey.find(related);
    for (const n of [o.order, ...o.numbers ?? []]) {
      if (old) break;
      if (n) old = byNumber.get(numberSign(n))?.find(related);
    }
    const sameNumber = !!old;
    for (const sign of signs) old ??= byLine.get(o.date + sign);
    if (old) output.possible.push({ key: o.key, order: old.order, date: old.date, paid: old.paid, items: old.items, sameNumber });
  }
  return output;
}
