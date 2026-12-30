// Makes recipe sheets from a known answer: the same three or four lines under many headings, column orders, ways to write units and extra columns.
// Hand-written shapes only ever show the faults somebody thought of. These are drawn at random, from a fixed seed, so a run can be repeated.

import { NO_FIXES, readSheet, type Draft } from '../../shared/import/read.ts';
import { nameKey } from '../../shared/import/names.ts';
import { splitText } from '../../shared/import/grid.ts';

interface Line { name: string; size: number; sizeUnit: string; price: number; used: number; usedUnit: string; cost: number }
const line = (name: string, size: number, sizeUnit: string, price: number, used: number, usedUnit: string, cost: number): Line => ({ name, size, sizeUnit, price, used, usedUnit, cost });
/** Costs worked out by hand. */
export const TRUTHS: Record<string, { lines: Line[]; batch: number; same: boolean }> = {
  'pounds and ounces': { same: false, batch: 6.5, lines: [line('Olive oil', 7, 'lb', 28, 1, 'lb', 4), line('Oats', 32, 'oz', 8, 4, 'oz', 1), line('Lye', 2, 'lb', 12, 4, 'oz', 1.5)] },
  'bought by the pound, used by the ounce': { same: false, batch: 11.5, lines: [line('Shea butter', 5, 'lb', 40, 16, 'oz', 8), line('Beeswax', 3, 'lb', 24, 6, 'oz', 3), line('Vitamin E', 1, 'lb', 16, 0.5, 'oz', 0.5)] },
  'kilos and grams': { same: false, batch: 7.1, lines: [line('Sugar', 5, 'kg', 10, 1000, 'g', 2), line('Coconut oil', 1, 'kg', 12, 300, 'g', 3.6), line('Clay', 500, 'g', 15, 50, 'g', 1.5)] },
  'ounces only': { same: true, batch: 8.55, lines: [line('Olive oil', 128, 'oz', 24, 16, 'oz', 3), line('Coconut oil', 54, 'oz', 18, 12, 'oz', 4), line('Lye', 32, 'oz', 8, 6.2, 'oz', 1.55)] },
  'grams only': { same: true, batch: 6, lines: [line('Soy wax', 5000, 'g', 25, 600, 'g', 3), line('Rose oil', 100, 'g', 20, 10, 'g', 2), line('Dye', 50, 'g', 5, 10, 'g', 1)] },
};

const WORDS = {
  name: ['Ingredient', 'Material', 'Item', 'Supply', 'Component', 'Raw material', 'Supplies', 'Materials'],
  size: ['Pack size', 'Purchase size', 'Size', 'Package qty', 'Qty bought', 'Amount purchased', 'Bought', 'Bulk size', 'Purchased', 'Qty in pack', 'Container size', 'Purchase qty', 'Package amount', 'Amount bought', 'Bulk qty', 'Order qty', 'Qty', 'Amount', 'Weight', 'Net wt', 'Bottle size', 'Pack'],
  price: ['Pack price', 'Purchase price', 'Price', 'Price paid', 'Cost', 'Paid', 'Package cost', 'Bulk price', 'Total cost', 'Total paid', 'Store price', 'Amount paid', 'I paid', 'Purchase cost', 'Bulk cost', 'Pack cost', 'Total price', 'Cost of pack'],
  used: ['Amount used', 'Used', 'Qty used', 'Recipe qty', 'Amount needed', 'Needed', 'Qty per batch', 'Usage', 'Amount in recipe', 'Recipe amount', 'I use', 'Batch qty', 'Amount per batch', 'Qty needed', 'Qty', 'Amount', 'Batch amount', 'Used in batch'],
  cost: ['Cost', 'Batch cost', 'Cost per batch', 'Line cost', 'Total', 'Cost used', 'Recipe cost', 'Cost in recipe', 'Ext cost', 'Subtotal', 'My cost', 'Line total', 'Cost in batch', 'Total cost', 'Material cost'],
  unit: ['Unit', 'UOM', 'Units', 'Measure', 'Unit of measure'],
  buyUnit: ['Pack unit', 'Purchase unit', 'Buy unit', 'Package unit', 'Unit bought', 'Bulk unit'],
  useUnit: ['Recipe unit', 'Unit used', 'Use unit', 'Batch unit', 'Used unit', 'Recipe UOM'],
  each: ['Price per unit', 'Unit cost', 'Cost per unit', 'Unit price', 'Cost/unit'],
  ship: ['Shipping', 'Delivery', 'Postage', 'Freight', 'Shipping cost'],
  paid: ['Total paid', 'Total', 'Total cost', 'Total with shipping', 'Amount paid'],
};
/** A second set of words, materials and figures. What the reader made of each new set the first time it saw it is written down in reviews/fix-6.md. */
const FRESH: typeof WORDS = {
  name: ['Stuff', 'What goes in', 'Part', 'Raw goods', 'Ingredients', 'Description', 'Materials needed'],
  size: ['Pkg size', 'Qty purchased', 'Size bought', 'Comes in', 'Total weight', 'Jug size', 'How much I bought', 'Pack contains', 'Buy amount', 'Net weight', 'Package holds', 'Bag size'],
  price: ['Pkg price', 'What I paid', '$ paid', 'Price per pack', 'Invoice price', 'Spent', 'Cost to buy', 'Buy price', 'Paid for it', 'Retail cost', 'Supplier price'],
  used: ['How much I use', 'For batch', 'Recipe needs', 'Uses', 'Weight used', 'Batch needs', 'Goes in', 'Amt used', 'Amount for batch', 'Used per batch', 'Needed per batch', 'Recipe'],
  cost: ['$ per batch', 'Cost this batch', 'Material total', 'Amount cost', 'Ingredient cost', 'Batch total', 'Cost of amount used', 'Cost for batch', 'Comes to', 'Used cost', 'Total for batch'],
  unit: ['u/m', 'Unit type', 'In', 'Unit', 'UoM'],
  buyUnit: ['Bought in', 'Purchased unit', 'Pkg unit', 'Buying unit'],
  useUnit: ['Used in', 'Unit for recipe', 'Recipe units', 'Unit needed'],
  each: ['Per unit cost', 'Price each unit', '$ per unit', 'Cost per measure'],
  ship: ['Shipping paid', 'Freight cost', 'Delivery fee', 'Postage paid'],
  paid: ['Paid in total', 'Total incl shipping', 'Grand total', 'Landed cost'],
};
const FRESH_TRUTHS: typeof TRUTHS = {
  'gallons and ounces by weight': { same: false, batch: 16.5, lines: [line('Tallow', 50, 'lb', 100, 4, 'lb', 8), line('Castor oil', 8, 'lb', 32, 24, 'oz', 6), line('Honey', 2, 'lb', 20, 4, 'oz', 2.5)] },
  'yards and inches': { same: false, batch: 9.75, lines: [line('Canvas', 6, 'yd', 48, 36, 'in', 8), line('Webbing', 10, 'yd', 15, 18, 'in', 0.75), line('Lining', 4, 'yd', 24, 6, 'in', 1)] },
  'grams, two lines': { same: true, batch: 5.4, lines: [line('Coconut wax', 2000, 'g', 24, 400, 'g', 4.8), line('Cedar oil', 250, 'g', 30, 5, 'g', 0.6)] },
};
/** A third set, written after the reader was changed for the second. */
const LATER: typeof WORDS = {
  name: ['Ingredient name', 'Raw material used', 'Supply item', 'Oil or butter', 'Component name', 'Things I use'],
  size: ['Full size', 'Container holds', 'Bought qty', 'Purchase amount', 'Pack wt', 'Tub size', 'Bulk amount', 'I bought', 'Order size', 'Pkg contents', 'Total purchased', 'Quantity ordered'],
  price: ['Package price', 'Total spent', 'Cost paid', 'Bulk price paid', 'Price for pack', 'Purchase total', 'Cost of package', 'Shelf price', 'Bought for', 'My price', 'Order total'],
  used: ['Batch usage', 'Qty in batch', 'Amount going in', 'Usage per batch', 'What I use', 'Qty for recipe', 'Used this batch', 'Recipe calls for', 'Amount I use', 'Batch weight', 'Per batch', 'Required'],
  cost: ['Cost for this batch', 'Cost of what I used', 'Batch price', 'Per batch cost', 'Extended', 'Line $', 'Total used', 'Material $', 'Cost of ingredient', 'Batch materials cost', 'Sum'],
  unit: ['Units of measure', 'Measured in', 'Unit', 'Oz/lb/g'],
  buyUnit: ['Pack measure', 'Order unit', 'Unit purchased', 'Unit (bought)'],
  useUnit: ['Recipe measure', 'Unit in recipe', 'Unit (used)', 'Batch UOM'],
  each: ['Price by unit', 'Unit cost ($)', '$/unit', 'Each unit costs'],
  ship: ['Shipping charge', 'Delivery cost', 'Postage fee', 'Ship cost'],
  paid: ['All in', 'Total with delivery', 'Price incl shipping', 'Total outlay'],
};
const LATER_TRUTHS: typeof TRUTHS = {
  'four lines, pounds and ounces': { same: false, batch: 18.65, lines: [line('Lard', 25, 'lb', 45, 5, 'lb', 9), line('Avocado oil', 7, 'lb', 42, 20, 'oz', 7.5), line('Lye', 4, 'lb', 16, 5, 'oz', 1.25), line('Charcoal', 1, 'lb', 14.4, 1, 'oz', 0.9)] },
  'liters and milliliters': { same: false, batch: 9.4, lines: [line('Witch hazel', 4, 'l', 36, 800, 'ml', 7.2), line('Glycerin', 1, 'l', 12, 100, 'ml', 1.2), line('Rose water', 500, 'ml', 10, 50, 'ml', 1)] },
  'ounces, two lines': { same: true, batch: 7.2, lines: [line('Paraffin', 160, 'oz', 30, 32, 'oz', 6), line('Vanilla', 16, 'oz', 19.2, 1, 'oz', 1.2)] },
};
/** A fourth set, written after the third. */
const LAST: typeof WORDS = {
  name: ['Ingredient list', 'Material name', 'Contents', 'Fabric or notion', 'Item description', 'Supplies used', 'What I need'],
  size: ['Pack quantity', 'Unit size', 'Amt bought', 'Weight purchased', 'Bulk weight', 'Bag weight', 'Jar size', 'Purchased amt', 'Vendor size', 'Case size', 'Qty per pack', 'Amount in container'],
  price: ['Vendor price', 'Container cost', 'Cost each pack', 'Amount spent', 'Price of pack', 'Paid (total)', 'Case price', 'Bag price', 'Current price', 'Full price', 'Purchase $'],
  used: ['Amount per recipe', 'Batch amt', 'Weight in batch', 'Used in recipe', 'Qty going in', 'Weight needed', 'Recipe weight', 'Uses per batch', 'Per recipe', 'Quantity in batch', 'Amt per batch', 'I need'],
  cost: ['Recipe total', 'Cost in this batch', 'Price for batch', 'Cost to make', 'Amount in $', 'Used $', 'Net cost', 'Batch $', 'Cost per recipe', 'Value used', 'Item cost'],
  unit: ['Measurement unit', 'UM', 'Units', 'Unit:'],
  buyUnit: ['Vendor unit', 'Bulk UOM', 'Unit of purchase', 'Pack units'],
  useUnit: ['Unit per recipe', 'Batch units', 'Usage unit', 'Unit needed'],
  each: ['Price/oz or g', 'Cost ea unit', 'Price per measure', 'Unit $'],
  ship: ['S&H', 'Shipping & handling', 'Freight in', 'Shipping price'],
  paid: ['Price with shipping', 'Total after shipping', 'Full cost', 'Paid incl. shipping'],
};
const LAST_TRUTHS: typeof TRUTHS = {
  'pounds to grams': { same: false, batch: 17, lines: [line('Mango butter', 2, 'kg', 50, 400, 'g', 10), line('Jojoba', 1, 'kg', 40, 150, 'g', 6), line('Rosemary', 100, 'g', 20, 5, 'g', 1)] },
  'feet and inches': { same: false, batch: 8.1, lines: [line('Leather strip', 25, 'ft', 50, 36, 'in', 6), line('Chain', 10, 'ft', 24, 9, 'in', 1.8), line('Cord', 100, 'ft', 10, 36, 'in', 0.3)] },
  'grams, four lines': { same: true, batch: 7.3, lines: [line('Epsom salt', 2270, 'g', 9.08, 1000, 'g', 4), line('Baking soda', 1000, 'g', 5, 400, 'g', 2), line('Citric acid', 500, 'g', 8, 50, 'g', 0.8), line('Eucalyptus', 60, 'g', 15, 2, 'g', 0.5)] },
};
/** A fifth set, written after the fourth. */
const FIFTH: typeof WORDS = {
  name: ['Goods', 'Raw stock item', 'My ingredients', 'Line item', 'Wax, oils, etc', 'Bits and pieces', 'Oils', 'Ingredient (INCI)'],
  size: ['How much comes in it', 'Qty/pack', 'Pack contents', 'Purchased weight', 'Bottle holds', 'Roll length', 'Bought amount', 'Full amount', 'Ordered', 'Supply size', 'Tub weight', 'Units in pack'],
  price: ['Costs', 'Purchase price (total)', 'Money paid', 'Pack $', 'Bulk $', 'Was charged', 'Cost of purchase', 'Supply cost', 'Price at store', 'Receipt price', 'What it costs'],
  used: ['Goes into batch', 'In recipe', 'Consumed', 'Used up', 'Amount in batch', 'Qty/batch', 'How much goes in', 'Recipe use', 'Needed for batch', 'Put in', 'Formula amount', 'Weight for batch'],
  cost: ['Cost/batch', 'Material cost per batch', 'What it adds', 'Cost of this', 'Batch share', 'Total $', 'Cost for recipe', 'Batch spend', 'Line amount', 'Ingredient total', 'Cost to me'],
  unit: ['Unit used here', 'Meas.', 'Unit (oz, lb)', 'In what'],
  buyUnit: ['Sold in', 'Sold by', 'Unit on pack', 'Bought by'],
  useUnit: ['Measured by', 'Used by', 'Formula unit', 'Units in recipe'],
  each: ['Price of 1', 'Cost for one unit', 'Rate', '$ each unit'],
  ship: ['Shipping I paid', 'Ship fee', 'Post', 'Shipping share'],
  paid: ['Paid with shipping', 'Everything', 'Total to door', 'Cost with shipping'],
};
const FIFTH_TRUTHS: typeof TRUTHS = {
  'pounds, ounces and grams': { same: false, batch: 13.6, lines: [line('Cocoa butter', 10, 'lb', 90, 1, 'lb', 9), line('Stearic acid', 5, 'lb', 20, 12, 'oz', 3), line('Mica', 50, 'g', 16, 5, 'g', 1.6)] },
  'milliliters and liters': { same: false, batch: 6.6, lines: [line('Aloe', 5, 'l', 40, 500, 'ml', 4), line('Almond oil', 2, 'l', 24, 200, 'ml', 2.4), line('Neroli', 50, 'ml', 10, 1, 'ml', 0.2)] },
  'ounces, five lines': { same: true, batch: 12.35, lines: [line('Pomace', 160, 'oz', 40, 20, 'oz', 5), line('Palm', 80, 'oz', 16, 15, 'oz', 3), line('Castor', 32, 'oz', 12, 4, 'oz', 1.5), line('Lye', 40, 'oz', 10, 5, 'oz', 1.25), line('Peppermint', 16, 'oz', 25.6, 1, 'oz', 1.6)] },
};
/** A sixth set, written after the fifth. */
const SIXTH: typeof WORDS = {
  name: ['Raw materials', 'Product used', 'Ingredients list', 'Supply name', 'Yarn, buttons, etc', 'Material description', 'Items needed'],
  size: ['Package weight', 'Amount per pack', 'Stock size', 'Bulk pack', 'Spool size', 'Weight bought', 'Holds', 'Total bought', 'Pail size', 'Quantity purchased', 'Size of package', 'Lot size'],
  price: ['Pack total', 'Package total', 'Price for all', 'Bill', 'Price I paid', 'Cost when bought', 'Original cost', 'Regular price', 'List price', 'Wholesale price', 'Cost of bulk'],
  used: ['Amount for recipe', 'Weight per batch', 'Portion used', 'Qty consumed', 'Used (batch)', 'Batch quantity', 'Quantity needed', 'To use', 'Recipe quantity', 'Amount called for', 'Usage amount', 'Actual used'],
  cost: ['Cost used in batch', 'Cost of portion', 'Total per batch', 'Usage cost', 'Prorated cost', 'Materials', 'Actual cost', 'Calculated cost', 'Cost of use', 'Line item total', 'Batch cost ($)'],
  unit: ['Unit of msr', 'Msr', 'Unit', 'Units (oz/lb)'],
  buyUnit: ['Package UOM', 'Stock unit', 'Unit of pack', 'Purchase measure'],
  useUnit: ['Batch measure', 'Usage UOM', 'Unit for batch', 'Portion unit'],
  each: ['Single unit cost', 'Cost by unit', 'Price/unit', 'Unit rate'],
  ship: ['Shipping fees', 'Courier', 'Inbound shipping', 'Delivery charge'],
  paid: ['Total delivered', 'Price plus shipping', 'Delivered cost', 'Total after delivery'],
};
const SIXTH_TRUTHS: typeof TRUTHS = {
  'pounds and ounces, two lines': { same: false, batch: 7.5, lines: [line('Sunflower oil', 35, 'lb', 70, 3, 'lb', 6), line('Kaolin', 4, 'lb', 16, 6, 'oz', 1.5)] },
  'meters and centimeters': { same: false, batch: 10.2, lines: [line('Linen', 8, 'm', 96, 75, 'cm', 9), line('Ribbon', 20, 'm', 10, 40, 'cm', 0.2), line('Elastic', 5, 'm', 10, 50, 'cm', 1)] },
  'grams, three lines': { same: true, batch: 8.7, lines: [line('Resin', 900, 'g', 45, 120, 'g', 6), line('Hardener', 400, 'g', 24, 40, 'g', 2.4), line('Glitter', 60, 'g', 6, 3, 'g', 0.3)] },
};
const SETS = { sixth: [SIXTH, SIXTH_TRUTHS], fifth: [FIFTH, FIFTH_TRUTHS], last: [LAST, LAST_TRUTHS], first: [WORDS, TRUTHS], fresh: [FRESH, FRESH_TRUTHS], later: [LATER, LATER_TRUTHS] } as const;
export type Words = keyof typeof SETS;
const NOTES: [string, string[]][] = [['Supplier', ['Bramble', 'Costco', 'WSP', 'Amazon']], ['Notes', ['', 'organic', '', '']], ['Where bought', ['Online', 'Costco', 'Online', 'Shop']], ['Date bought', ['1/3/2026', '2/9/2026', '2/9/2026', '3/1/2026']], ['SKU', ['OO-1', 'CO-2', 'LY-3', 'BX-4']]];
type Style = 'columns' | 'named' | 'cell' | 'heading' | 'shared';

/** Numbers that look random and never change from run to run. */
export function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { chance: (p: number) => next() < p, pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!, mix: <T>(list: T[]): T[] => list.map((x) => [next(), x] as const).sort((x, y) => x[0] - y[0]).map((x) => x[1]) };
}

export interface Made { text: string; batch: number; about: string; names: string[] }

/** What people add around the lines. Each list given is used in every sheet, and draws its own numbers, so the sheets themselves stay as they were. */
export interface Extras {
  /** Names for a row that adds up the costs. */ foot?: readonly string[];
  /** Headings for the cost in one of the ten. */ piece?: readonly string[];
  /** Headings and values left of the material. */ before?: readonly (readonly [string, readonly string[]])[];
}

export function makeSheet(seed: number, words: Words = 'first', extras: Extras = {}): Made {
  const [say, truths] = SETS[words]; const d = dice(seed); const [about, truth] = d.pick(Object.entries(truths));
  const style = d.pick<Style>(truth.same ? ['columns', 'named', 'cell', 'heading', 'shared'] : ['columns', 'columns', 'named', 'cell']);
  const signs = d.chance(0.8); const money = (n: number) => `${signs ? '$' : ''}${n.toFixed(2)}`;
  const { lines } = truth; const sent = d.chance(0.12); const summed = sent && d.chance(0.5); const share = 0.25;
  const word = (list: readonly string[]) => d.pick(list);
  type Col = [string, (l: Line, i: number) => string];
  const unitWord = word(say.unit); const head = (h: string) => (style === 'heading' ? `${h} (${lines[0]!.usedUnit})` : h);
  const amount = (h: string, n: (l: Line) => number, u: (l: Line) => string, unitHead: string, own: boolean): Col[] => (style === 'cell'
    ? [[h, (l) => `${n(l)} ${u(l)}`]] : [[head(h), (l) => String(n(l))], ...(own ? [[unitHead, u] as Col] : [])]);
  const sharedAt = d.chance(0.5); const columns = style === 'columns' || style === 'named';
  const buys = amount(word(say.size), (l) => l.size, (l) => l.sizeUnit, style === 'named' ? word(say.buyUnit) : unitWord, columns || (style === 'shared' && sharedAt));
  const uses = amount(word(say.used), (l) => l.used, (l) => l.usedUnit, style === 'named' ? word(say.useUnit) : unitWord, columns || (style === 'shared' && !sharedAt));
  // With delivery the costs are a quarter higher, so that leaving it out shows.
  const pays: Col[] = [[word(say.price), (l) => money(l.price)], ...(sent ? [[word(say.ship), (l) => money(l.price * share)] as Col] : []), ...(summed ? [[word(say.paid), (l) => money(l.price * (1 + share))] as Col] : [])];
  const up = sent ? 1 + share : 1; const withCost = d.chance(0.6) || !!extras.foot || !!extras.piece; const costs: Col[] = withCost ? [[word(say.cost), (l) => money(l.cost * up)]] : [];
  // What one ounce costs, or one of whatever the recipe uses.
  const each: Col[] = !sent && d.chance(0.15) ? [[word(say.each), (l) => `${signs ? '$' : ''}${(l.cost / l.used).toFixed(4)}`]] : [];
  const order = d.mix([buys, [...pays, ...each], uses]);
  const last = d.chance(0.9) ? [...order.flat(), ...costs] : d.mix([...order, costs]).flat();
  const cols: Col[] = [[word(say.name), (l) => l.name], ...last];
  if (d.chance(0.25)) { const [h, cells] = d.pick(NOTES); cols.splice(d.chance(0.5) ? cols.length : 1, 0, [h, (_, i) => cells[i]!]); }
  const more = dice(seed * 7 + 3); const costHead = costs[0]?.[0]; const lastCost = () => cols.findLastIndex(([h]) => h === costHead);
  if (extras.piece) cols.splice(lastCost() + (more.chance(0.8) ? 1 : 0), 0, [more.pick(extras.piece), (l) => money((l.cost * up) / 10)]);
  if (extras.before) { const [h, cells] = more.pick(extras.before); cols.unshift([h, (_, i) => cells[i % cells.length]!]); }
  const nameAt = extras.before ? 1 : 0; const costAt = lastCost();
  const under = (name: string, n: number) => cols.map((_, c) => (c === nameAt ? name : c === costAt ? money(n) : ''));
  const rows = [cols.map(([h]) => h), ...lines.map((l, i) => cols.map(([, cell]) => cell(l, i)))];
  if (extras.foot) { rows.push(under(more.pick(extras.foot), truth.batch * up)); if (more.chance(0.4)) rows.push(under(more.pick(['Retail price', 'Price', 'Sells for']), 40)); }
  else if (withCost && d.chance(0.25)) rows.push(under('Total', truth.batch * up));
  return { about: `${about}, ${style}${sent ? ', delivery' : ''}`, batch: truth.batch * up, names: lines.map((l) => l.name), text: [['Oat Bar', 'makes 10'], ...rows].map((r) => r.join('\t')).join('\n') };
}

export type Verdict = 'right' | 'asks' | 'wrong';
/** Wrong means it could be saved as it stands, at another cost, with nothing asked. */
export function judge(made: Made): { verdict: Verdict; draft: Draft } {
  const s = splitText(made.text); if (!s.ok) throw new Error(s.reason);
  const draft = readSheet(s.grid, NO_FIXES); const [r] = draft.recipes;
  const good = draft.recipes.length === 1 && r!.makes === 10 && r!.complete && Math.abs(r!.batch / 1e6 - made.batch) < 0.02
    && r!.lines.map((l) => l.material).join() === made.names.map(nameKey).join();
  return { draft, verdict: draft.questions.length ? 'asks' : good ? 'right' : 'wrong' };
}
