import { M, mulDiv, plain } from './money.ts';

export type Dim = 'weight' | 'volume' | 'length' | 'count';

export interface Unit {
  id: string;
  dim: Dim;
  /** Millionths of the base (gram, millilitre, metre, piece) in one unit, as num / den. */
  num: number;
  den: number;
  label: string;
  many: string;
  words: string[];
}

const u = (id: string, dim: Dim, num: number, den: number, label: string, many: string, words: string): Unit =>
  ({ id, dim, num, den, label, many, words: words.split(' ') });

export const UNITS: Unit[] = [
  u('oz', 'weight', 453592370, 16, 'oz', 'oz', 'oz oz. ozs ounce ounces oz.wt ozwt'),
  u('lb', 'weight', 453592370, 1, 'lb', 'lb', 'lb lb. lbs lbs. pound pounds pfund'),
  u('g', 'weight', M, 1, 'g', 'g', 'g g. gr gram grams gramm grm gms gm grms grs gramme grammes'),
  u('kg', 'weight', 1000 * M, 1, 'kg', 'kg', 'kg kg. kgs kilo kilos kilogram kilograms kilogramm kilogramme kilogrammes'),
  u('mg', 'weight', 1000, 1, 'mg', 'mg', 'mg mgs milligram milligrams milligramme milligrammes'),
  u('floz', 'volume', 295735295625, 10000, 'fl oz', 'fl oz', 'floz fl.oz fl.oz. fluidounce fluidounces flozs'),
  u('ml', 'volume', M, 1, 'ml', 'ml', 'ml ml. mls milliliter milliliters millilitre millilitres cc ccs'),
  u('l', 'volume', 1000 * M, 1, 'l', 'l', 'l l. ltr ltrs liter liters litre litres'),
  u('tsp', 'volume', 492892159375, 100000, 'tsp', 'tsp', 'tsp tsp. tsps tspn teaspoon teaspoons teelöffel tl'),
  u('tbsp', 'volume', 1478676478125, 100000, 'tbsp', 'tbsp', 'tbsp tbsp. tbsps tbs tbs. tblsp tblspn tbls tbl tablespoon tablespoons esslöffel el'),
  u('cup', 'volume', 2365882365, 10, 'cup', 'cups', 'cup cups'),
  u('pint', 'volume', 473176473, 1, 'pint', 'pints', 'pint pints pt pt. pts'),
  u('quart', 'volume', 946352946, 1, 'quart', 'quarts', 'quart quarts qt qt. qts'),
  u('gal', 'volume', 3785411784, 1, 'gallon', 'gallons', 'gal gal. gals gallon gallons'),
  u('drop', 'volume', 50000, 1, 'drop', 'drops', 'drop drops'),
  u('in', 'length', 25400, 1, 'in', 'in', 'in in. inch inches zoll "'),
  u('ft', 'length', 304800, 1, 'ft', 'ft', "ft ft. foot feet '"),
  u('yd', 'length', 914400, 1, 'yd', 'yd', 'yd yd. yds yard yards'),
  u('mm', 'length', 1000, 1, 'mm', 'mm', 'mm millimeter millimeters millimetre millimetres'),
  u('cm', 'length', 10000, 1, 'cm', 'cm', 'cm centimeter centimeters centimetre centimetres'),
  u('m', 'length', M, 1, 'm', 'm', 'm meter meters metre metres mtr mtrs'),
  u('each', 'count', M, 1, 'piece', 'pieces', 'each ea ea. pc pc. pcs pcs. piece pieces ct ct. count unit units stk stk. stück stueck item items x qty'),
  u('pair', 'count', 2 * M, 1, 'pair', 'pairs', 'pair pairs pr prs'),
  u('dozen', 'count', 12 * M, 1, 'dozen', 'dozen', 'dozen dozens doz dz'),
];

const BY_WORD = new Map<string, Unit>();
const BY_ID = new Map<string, Unit>();
for (const x of UNITS) {
  BY_ID.set(x.id, x);
  for (const w of x.words) BY_WORD.set(w, x);
}

export const DIM_WORDS: Record<Dim, string> = { weight: 'weight', volume: 'volume', length: 'length', count: 'count' };

export function unit(id: string): Unit {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Unknown unit ${id}`);
  return found;
}

export const isUnit = (id: string): boolean => BY_ID.has(id);

export function findUnit(text: string): Unit | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, '').replace(/^per/, '').replace(/^\//, '');
  return BY_WORD.get(t) ?? BY_WORD.get(t.replace(/\.$/, '')) ?? null;
}

/** Centiliters and deciliters, read as so many milliliters. */
const IN_ML = new Map<string, number>([['cl', 10], ['cls', 10], ['centiliter', 10], ['centiliters', 10], ['centilitre', 10], ['centilitres', 10], ['dl', 100], ['deciliter', 100], ['deciliters', 100], ['decilitre', 100], ['decilitres', 100]]);
export const inMl = (text: string): number => IN_ML.get(text.trim().toLowerCase().replace(/\.$/, '')) ?? 0;

export const unitsOf = (dim: Dim): Unit[] => UNITS.filter((x) => x.dim === dim);

/** Amount in millionths of the unit to base quantity. */
export function toBase(amount: number, unitId: string): number {
  const x = unit(unitId);
  return mulDivBig(amount, x.num, x.den * M);
}

/** Base quantity to millionths of the unit. */
export function fromBase(qty: number, unitId: string): number {
  const x = unit(unitId);
  return mulDivBig(qty, x.den * M, x.num);
}

function mulDivBig(a: number, b: number, d: number): number {
  return mulDiv(a, b, d);
}

export interface Density { weight: number; volume: number }

/** Converts between weight and volume when the user has said how much a volume weighs. */
export function convertDim(qty: number, from: Dim, to: Dim, density: Density | null): number | null {
  if (from === to) return qty;
  if (!density || density.weight <= 0 || density.volume <= 0) return null;
  if (from === 'volume' && to === 'weight') return mulDiv(qty, density.weight, density.volume);
  if (from === 'weight' && to === 'volume') return mulDiv(qty, density.volume, density.weight);
  return null;
}

export function unitName(unitId: string, amount = 2 * M): string {
  const x = unit(unitId);
  return amount === M ? x.label : x.many;
}

/** "an oz", "a lb", "each", for prices of one unit. */
export function perOne(unitId: string): string {
  const x = unit(unitId);
  return x.id === "each" ? "each" : `${/^[aeio]/.test(x.label) ? "an" : "a"} ${x.label}`;
}

/** Use a smaller unit instead of printing a real quantity as zero. */
export function displayUnit(qty: number, unitId: string): string {
  if (!qty || Math.abs(fromBase(qty, unitId)) >= 50) return unitId;
  return { weight: 'mg', volume: 'ml', length: 'mm', count: 'each' }[unit(unitId).dim];
}

/** "12 oz", "3 pieces", "1.5 lb" */
export function amountText(qty: number, unitId: string, decimals = 2): string {
  unitId = displayUnit(qty, unitId);
  const n = fromBase(qty, unitId);
  const small = n !== 0 && Math.abs(n) < 10 ** (6 - decimals) * 5;
  const shown = plain(n, small ? 6 : decimals);
  return `${shown} ${unitName(unitId, n)}`;
}
