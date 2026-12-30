import { M } from '../shared/money.ts';
import { toBase } from '../shared/units.ts';
import type { Db } from './db.ts';
import { Service } from './service.ts';

const c = (n: number) => Math.round(n * M);

/** Fills an empty shop with one believable small maker. Dates run up to today, so it never looks stale. */
export function fillSample(db: Db, shopId: number, today: string): void {
  const s = new Service(db, shopId);
  const base = new Date(`${today}T00:00:00Z`).getTime();
  const day = (ago: number) => new Date(base - ago * 86_400_000).toISOString().slice(0, 10);
  const first = day(95);
  db.run('UPDATE shops SET records_start = ? WHERE id = ?', first, shopId);
  const fee = s.addFee({ name: 'Online shop', pct: 95_000, perOrder: c(0.25), perItem: c(0.2), isDefault: true });
  const market = s.addFee({ name: 'Craft market card reader', pct: 26_000, perOrder: c(0.1), perItem: 0 });

  const mat = (name: string, unit: string, cost: number, size: number, low?: number) =>
    s.addMaterial({ name, unit, price: { cost: c(cost), qty: toBase(c(size), unit) }, date: first, ...(low ? { lowAt: toBase(c(low), unit) } : {}) }, today);
  const wax = mat('Soy wax flakes', 'lb', 31, 10, 5);
  const fig = mat('Black fig fragrance', 'oz', 23, 16, 4);
  const cedar = mat('Cedar fragrance', 'oz', 21, 16, 4);
  const wick = mat('Cotton wicks', 'each', 11.5, 100);
  const jar = mat('9 oz glass jars', 'each', 19.2, 12, 6);
  const tin = mat('4 oz tins', 'each', 17.4, 24);
  const label = mat('Printed labels', 'each', 14, 250);
  const olive = mat('Olive oil', 'oz', 27, 128, 24);
  const coconut = mat('Coconut oil', 'oz', 16.5, 80);
  const lye = mat('Lye', 'oz', 9.8, 32);
  const lavender = mat('Lavender oil', 'oz', 18, 4);
  const beeswax = mat('Beeswax pellets', 'oz', 13.5, 16);
  const mint = mat('Peppermint oil', 'oz', 9, 2);
  const tube = mat('Lip balm tubes', 'each', 12, 60);
  s.editMaterial(mint, { density: { weight: toBase(c(4.5), 'g'), volume: toBase(c(1), 'tsp') } }, today);

  const recipe = (name: string, makes: number, minutes: number, price: number, lines: [number, number, string][]) =>
    s.addRecipe({ name, makes, minutes: c(minutes), price: c(price), waste: 20_000, postage: 0, feeId: fee, note: '', lines: lines.map(([itemId, amount, unit]) => ({ itemId, amount: c(amount), unit })) }, today);
  const candle = recipe('Black Fig Candle', 8, 60, 22, [[wax, 4, 'lb'], [fig, 5, 'oz'], [wick, 8, 'each'], [jar, 8, 'each'], [label, 8, 'each']]);
  const tinCandle = recipe('Cedar Travel Tin', 12, 65, 11, [[wax, 2.6, 'lb'], [cedar, 3.2, 'oz'], [wick, 12, 'each'], [tin, 12, 'each'], [label, 12, 'each']]);
  const bar = recipe('Lavender Oat Soap', 12, 90, 8, [[olive, 20, 'oz'], [coconut, 12, 'oz'], [lye, 4.6, 'oz'], [lavender, 1.2, 'oz'], [label, 12, 'each']]);
  const balm = recipe('Peppermint Lip Balm', 20, 55, 4.5, [[beeswax, 2, 'oz'], [coconut, 3, 'oz'], [mint, 1, 'tsp'], [tube, 20, 'each'], [label, 20, 'each']]);
  const melts = recipe('Cedar Wax Melts', 10, 40, 6, [[wax, 1.5, 'lb'], [cedar, 2, 'oz'], [label, 10, 'each']]);

  const buy = (ago: number, supplier: string, delivery: number, lines: [number, number, number, string, number][]) =>
    s.addPurchase({ date: day(ago), supplier, delivery: c(delivery), note: '', lines: lines.map(([itemId, packs, size, unit, cost]) => ({ itemId, packs: c(packs), size: c(size), unit, cost: c(cost) })) });
  s.setOpening({ itemId: wax, qty: toBase(c(8), 'lb'), value: c(24) });
  s.setOpening({ itemId: label, qty: c(120), value: c(6.6) });
  s.setOpening({ itemId: olive, qty: toBase(c(40), 'oz'), value: c(8.2) });
  buy(93, 'Candle supply', 14, [[wax, 3, 10, 'lb', 93], [fig, 2, 16, 'oz', 46], [cedar, 1, 16, 'oz', 21], [wick, 1, 100, 'each', 11.5], [jar, 4, 12, 'each', 76.8], [tin, 2, 24, 'each', 34.8]]);
  buy(90, 'Soap supply', 9.5, [[olive, 1, 128, 'oz', 27], [coconut, 1, 80, 'oz', 16.5], [lye, 1, 32, 'oz', 9.8], [lavender, 2, 4, 'oz', 36], [beeswax, 1, 16, 'oz', 13.5], [mint, 1, 2, 'oz', 9], [tube, 2, 60, 'each', 24]]);
  buy(70, 'Print shop', 0, [[label, 2, 250, 'each', 28]]);
  buy(48, 'Candle supply', 16, [[wax, 4, 10, 'lb', 132], [fig, 1, 16, 'oz', 24.5], [cedar, 1, 16, 'oz', 22], [wick, 1, 100, 'each', 11.5], [jar, 5, 12, 'each', 99], [tin, 2, 24, 'each', 35.6]]);
  buy(30, 'Soap supply', 9.5, [[olive, 1, 128, 'oz', 29.5], [coconut, 1, 80, 'oz', 17], [lavender, 2, 4, 'oz', 39]]);

  const batch = (ago: number, recipeId: number, planned: number, made: number, note = '') => s.addBatch({ date: day(ago), recipeId, planned, made, note });
  batch(88, candle, 16, 16); batch(86, bar, 24, 23, 'One cracked coming out of the mould'); batch(84, balm, 40, 40); batch(80, tinCandle, 24, 24);
  batch(60, candle, 24, 24); batch(56, melts, 20, 20); batch(45, tinCandle, 24, 23); batch(40, bar, 24, 24); batch(33, candle, 24, 24); batch(20, balm, 40, 39);

  const product = (id: number) => db.get('SELECT product_id FROM recipes WHERE id = ?', id)!.product_id as number;
  const goods = [[candle, 22], [bar, 8], [balm, 4.5], [tinCandle, 11], [melts, 6]].map(([id, price]) => ({ itemId: product(id!), price: c(price!) }));
  // A fixed pattern, not a random one, so the sample is the same every time.
  let n = 1000;
  for (let ago = 82; ago >= 0; ago--) {
    const busy = ago < 28 ? 1 : ago % 2 === 0 ? 1 : 0;
    if (!busy) continue;
    const a = goods[(ago * 7 + 3) % 5]!; const b = goods[(ago * 3) % 5]!;
    const pair = ago % 3 === 0 && a !== b;
    const lines = [{ ...a, label: '', qty: 1 + (ago % 4 === 0 ? 1 : 0) }, ...(pair ? [{ ...b, label: '', qty: 1 }] : [])];
    s.addSale({
      date: day(ago), orderNo: String(++n), channel: 'Online shop', note: '', postageCharged: c(5.5), postagePaid: c(ago % 5 === 0 ? 6.1 : 4.85),
      discount: ago % 11 === 0 ? c(2) : 0, refund: 0, feeId: fee, fee: null, lines,
    });
  }
  s.addSale({ date: day(15), orderNo: '', channel: 'Winter market', note: 'Saturday stall', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: market, fee: null, lines: [{ ...goods[0]!, label: '', qty: 7 }, { ...goods[1]!, label: '', qty: 9 }, { ...goods[2]!, label: '', qty: 6 }] });
  s.addMove({ type: 'gift', date: day(24), itemId: product(bar), qty: 2 * M, note: 'Samples for a shop owner' });
  s.addMove({ type: 'personal', date: day(12), itemId: product(candle), qty: M, note: 'Birthday present' });
  s.addMove({ type: 'waste', date: day(58), itemId: jar, qty: 2 * M, note: 'Dropped a box' });
}
