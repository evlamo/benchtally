import { CENT, cents, plain } from '../shared/money.ts';
import { fromBase, unitName } from '../shared/units.ts';
import type { Db } from './db.ts';
import { itemsOut, linesBySale, load, recipesOut, recordsOut, saleOut } from './ledger.ts';

type CellOut = string | number | null;

/** Text that a spreadsheet would run as a formula gets a leading apostrophe. Our own numbers do not need it. */
export function csvCell(v: CellOut): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const safe = /^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
export const toCsv = (rows: CellOut[][]): string => `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** Whole cents, as on the screen. Only the price of one thing has more places. */
const cash = (micros: number): number => Number(plain(cents(micros), 2));
const fine = (micros: number): number => Number(plain(micros, 4));
const count = (qty: number, unit: string): number => Number(plain(fromBase(qty, unit), 4));

const NOTE = (currency: string): CellOut[][] => [
  ['Cost method: average cost of what was on hand'], ['Your own time is left out'], ['Records, not tax advice'], [`Currency: ${currency}`], [],
];

export const FILES = ['materials', 'recipes', 'purchases', 'batches', 'sales', 'stock'] as const;
export type FileName = (typeof FILES)[number];

export function exportFile(db: Db, shopId: number, file: FileName, today: string, year?: number): string {
  const shop = db.get('SELECT currency FROM shops WHERE id = ?', shopId)!;
  const loaded = load(db, shopId);
  const items = itemsOut(db, shopId, loaded.result);
  const byId = new Map(items.map((i) => [i.id, i]));
  const inYear = (date: string) => year === undefined || date.startsWith(`${year}-`);
  const head = year === undefined ? [] : [[`Benchtally ${file} for ${year}`], ...NOTE(shop.currency)];
  switch (file) {
    case 'materials':
      return toCsv([['Material', 'Unit', 'On hand', 'Value', 'Latest price', 'Price is for', 'Price date', 'Low mark', 'Last counted'],
        ...items.filter((i) => i.kind === 'material' && !i.archived).map((i) => [i.name, unitName(i.unit), i.tracked ? count(i.onHand, i.unit) : 'Not counted yet', i.tracked ? cash(i.value) : '',
          i.price ? fine(i.price.cost) : '', i.price ? `${count(i.price.qty, i.unit)} ${unitName(i.unit)}` : '', i.priceDate ?? '', i.lowAt === null ? '' : count(i.lowAt, i.unit), i.lastCount ?? ''])]);
    case 'recipes':
      return toCsv([['Product', 'Makes', 'Minutes a batch', 'Waste percent', 'Price', 'Postage you pay', 'Material', 'Amount', 'Unit', 'Note'],
        ...recipesOut(db, shopId).flatMap((r) => (r.lines.length ? r.lines : [null]).map((l) => [r.name, r.makes, r.minutes === null ? '' : Number(plain(r.minutes, 2)), Number(plain(r.waste * 100, 2)), r.price === null ? '' : cash(r.price), cash(r.postage),
          l ? byId.get(l.itemId)?.name ?? '' : '', l ? Number(plain(l.amount, 6)) : '', l ? unitName(l.unit) : '', r.note]))]);
    case 'purchases': {
      const lines = Map.groupBy(db.all('SELECT * FROM purchase_lines WHERE shop_id = ? ORDER BY pos', shopId), (l) => l.purchase_id as number);
      const rows = db.all('SELECT * FROM purchases WHERE shop_id = ? AND deleted = 0 ORDER BY date, seq', shopId).filter((p) => inYear(p.date)).flatMap((p) => {
        // Each share is what the running total grew by, so the shares come to exactly what the delivery cost.
        let run = 0;
        return (lines.get(p.id) ?? []).map((l): CellOut[] => {
          const before = cents(run); run += l.delivered - l.cost; const share = cents(run) - before;
          return [p.date, p.supplier, byId.get(l.item_id)?.name ?? '', Number(plain(l.packs, 4)), Number(plain(l.size, 4)), unitName(l.unit), cash(l.cost), cash(share), cash(l.cost + share), p.note];
        });
      });
      return toCsv([...head, ['Date', 'Bought from', 'Material', 'Packs', 'Pack size', 'Unit', 'Cost', 'Share of delivery', 'Delivered cost', 'Note'], ...rows]);
    }
    case 'batches':
      return toCsv([...head, ['Date', 'Product', 'Planned', 'Made', 'Batch cost', 'Cost each', 'Note'],
        ...db.all('SELECT * FROM batches WHERE shop_id = ? AND deleted = 0 ORDER BY date, seq', shopId).filter((b) => inYear(b.date)).map((b): CellOut[] => {
          const { cost: c, missing } = loaded.result.costs.get(`b${b.id}`) ?? { cost: 0, missing: true };
          return [b.date, byId.get(b.product_id)?.name ?? '', b.planned, b.made, missing ? 'missing' : cash(c), !b.made ? '' : missing ? 'missing' : fine(c / b.made), b.note];
        })]);
    case 'sales': {
      const lines = linesBySale(db, shopId);
      const rows = db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0 ORDER BY date, seq', shopId).filter((s) => inYear(s.date)).flatMap((s) => {
        const o = saleOut(s, lines.get(s.id) ?? [], loaded, byId);
        return o.lines.map((l, i): CellOut[] => [o.date, o.orderNo, o.channel, l.itemId ? byId.get(l.itemId)?.name ?? '' : l.label, l.qty, Number(plain(l.price)), l.missing ? 'missing' : cash(l.cost), l.made,
          ...(i === 0 ? [cash(o.postageCharged), cash(o.postagePaid), cash(o.discount), cash(o.refund), cash(o.fee), o.missing ? 'missing' : cash(o.kept)] : ['', '', '', '', '', '']), i === 0 ? o.note : '']);
      });
      return toCsv([...head, ['Date', 'Order', 'Sold on', 'Product', 'Quantity', 'Price each', 'Cost of goods', 'Made for this sale', 'Postage charged', 'Postage paid', 'Discount', 'Refund', 'Selling fees', 'Kept before your time', 'Note'], ...rows]);
    }
    case 'stock': {
      const y = year ?? Number(today.slice(0, 4));
      const r = recordsOut(db, shopId, y, today);
      // As on the year-end page: what is below zero is no stock, and a typed total is on top of what was counted.
      const lines: [string, string, string, number][] = r.stock.map((s) => [s.name, s.kind, s.amount, cents(Math.max(0, s.value))]);
      if (r.sum.lumps.closing) lines.push(['From the total you typed', '', '', cents(r.sum.lumps.closing)]);
      const added = lines.reduce((a, l) => a + l[3], 0); const off = cents(r.sum.end) - added;
      // Each line can hide half a cent. Anything more is not rounding, and is not called that.
      if (off && Math.abs(off) <= (lines.length * CENT) / 2) lines.push(['Rounding each line to the cent', '', '', off]);
      return toCsv([[`Benchtally stock at the end of ${y}`], ...NOTE(shop.currency), ['Item', 'Kind', 'Amount', 'Value'], ...lines.map(([name, kind, amount, value]): CellOut[] => [name, kind, amount, cash(value)]), ['Total', '', '', cash(lines.reduce((a, l) => a + l[3], 0))]]);
    }
  }
}

export function yearCsv(db: Db, shopId: number, year: number, today: string): string {
  const shop = db.get('SELECT name, currency FROM shops WHERE id = ?', shopId)!;
  const r = recordsOut(db, shopId, year, today);
  const s = r.sum;
  return toCsv([
    [`${shop.name}: cost of goods for ${year}`], ...NOTE(shop.currency),
    ...(r.inconsistent ? [['Locked figures do not add up. Totals recalculated from entries.']] : []),
    ['First way', 'Amount'],
    ['Stock at the start', cash(s.start)], ['Purchases', cash(s.purchases)],
    ...(s.unrecorded ? [['Stock used with no purchase recorded', cash(s.unrecorded)]] : []),
    ['Less: taken for personal use', cash(-s.personal)], ['Less: stock at the end', cash(-s.end)], ['Cost of goods', cash(s.cost)], [],
    ['Second way', 'Amount'],
    ['Used in goods sold', cash(s.other.sold)], ['Thrown away', cash(s.other.waste)], ['Given away', cash(s.other.gift)], ['Count differences', cash(s.other.countDiff)],
    ['Late-price corrections', cash(s.other.late)], ['Typed totals', cash(s.other.lumps)], ...(s.other.rounding ? [['Rounding each line to the cent', cash(s.other.rounding)]] : []), ['Cost of goods', cash(s.other.cost)], [],
    ['Item sales before fees, postage, refunds and discounts', cash(r.salesTotal)], [],
    [r.status === 'missing' ? 'Not finished. Still missing:' : r.status === 'sofar' ? 'The year is still open.' : r.status === 'ready' ? 'Nothing is missing.' : 'Nothing recorded.'],
    ...r.checks.filter((c) => c.blocking).map((c) => [c.text]),
  ]);
}

// In dependency order. Locked years have their own readable representation below.
export const SHOP_TABLES = ['items', 'price_notes', 'fee_sets', 'recipes', 'recipe_lines', 'purchases', 'purchase_lines', 'batches', 'imports', 'sales', 'sale_lines', 'moves', 'lumps', 'listing_names', 'column_maps'];

/** Everything held for the shop, as plain readable JSON. */
export function exportAll(db: Db, shopId: number) {
  const { currency, name, units, hourly, auto_make, records_start, seq, created, version } = db.get('SELECT * FROM shops WHERE id = ?', shopId)!;
  const loaded = load(db, shopId);
  const items = itemsOut(db, shopId, loaded.result);
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = linesBySale(db, shopId);
  // What a sale was made with, for the ones that were recorded before their recipe was finished.
  const unfinished = new Map(db.all(`SELECT id, snap FROM sale_lines WHERE shop_id = ? AND snap LIKE '%"incomplete":true%'`, shopId).map((l) => [l.id as number, JSON.parse(l.snap)]));
  const table = (t: string) => db.all(`SELECT * FROM ${t} WHERE shop_id = ?`, shopId).map(({ shop_id: _, ...r }) => r);
  const records = Object.fromEntries(SHOP_TABLES.map(t => [t, table(t)]));
  // Keep the recipe links that old batches need, but not a deleted recipe's note.
  for (const r of records.recipes!) if (r.deleted) r.note = '';
  for (const t of ['purchases', 'batches', 'sales', 'moves']) records[t] = records[t]!.filter(r => !r.deleted);
  const bought = new Set(records.purchases!.map(r => r.id)); const sold = new Set(records.sales!.map(r => r.id));
  records.purchase_lines = records.purchase_lines!.filter(l => bought.has(l.purchase_id));
  records.sale_lines = records.sale_lines!.filter(l => sold.has(l.sale_id));
  // Undo must not mistake a new count after restore for a deleted one with the same id.
  const moves = new Set(records.moves!.map(r => r.id));
  for (const imp of records.imports!) if (imp.kind === 'sales') {
    const detail = JSON.parse(imp.detail);
    if (detail.aliases) {
      detail.aliases = Object.fromEntries(Object.entries(detail.aliases).filter(([id]) => sold.has(Number(id))));
      imp.detail = JSON.stringify(detail);
    }
  } else if (imp.kind === 'recipes') {
    const detail = JSON.parse(imp.detail);
    if (detail.moves) imp.detail = JSON.stringify({ ...detail, moves: detail.moves.filter((id: number) => moves.has(id)) });
  }
  return {
    about: 'Shop records without deleted history entries. Money is in millionths of the currency unit. Quantities are in millionths of a gram, millilitre, metre or piece.',
    // No top-level shop key: versions that cannot replay the saved rows must refuse the file.
    exported: new Date().toISOString(), format: 2, settings: { name, currency, units, hourly, auto_make, records_start, seq, created, version },
    records,
    items, recipes: recipesOut(db, shopId),
    sales: db.all('SELECT * FROM sales WHERE shop_id = ? AND deleted = 0 ORDER BY date, seq', shopId).map((s) => saleOut(s, lines.get(s.id) ?? [], loaded, byId))
      .map((s) => ({ ...s, lines: s.lines.map((l) => (unfinished.has(l.id) ? { ...l, unfinished: unfinished.get(l.id) } : l)) })),
    purchases: records.purchases!, purchaseLines: records.purchase_lines, batches: records.batches!.map((b) => ({ ...b, uses: JSON.parse(b.uses) })),
    shelfEntries: records.moves!, prices: records.price_notes!, fees: records.fee_sets!, yearTotals: records.lumps!, listingNames: records.listing_names!, lockedYears: table('year_locks').map((l) => ({ year: l.year, locked: l.locked, figures: JSON.parse(l.snapshot), ...(l.held ? { held: JSON.parse(l.held) } : {}) })),
  };
}
