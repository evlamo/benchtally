// Money and quantities are whole numbers. Money is millionths of the currency unit.
// Quantities are millionths of a gram, millilitre, metre or piece.

export const M = 1_000_000;
const SAFE = Number.MAX_SAFE_INTEGER;

/** a * b / d for whole numbers, rounded half away from zero. d must be positive. */
export function mulDiv(a: number, b: number, d: number): number {
  if (d <= 0) throw new Error('mulDiv needs a positive divisor');
  if (a === 0 || b === 0) return 0;
  const p = a * b;
  if (Math.abs(p) <= SAFE && d <= SAFE / 2) {
    const r = p % d;
    let q = (p - r) / d;
    if (Math.abs(r) * 2 >= d) q += Math.sign(p);
    return q === 0 ? 0 : q;
  }
  const P = BigInt(a) * BigInt(b);
  const D = BigInt(d);
  const neg = P < 0n;
  const abs = neg ? -P : P;
  const q = (abs * 2n + D) / (D * 2n);
  return Number(neg ? -q : q);
}

const VULGAR: Record<string, string> = {
  '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3',
  '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅕': '1/5',
};

/** Turns "½" and "1½" into "1/2" and "1 1/2". */
export function plainFractions(text: string): string {
  return text.replace(/(\d)?\s*([¼½¾⅓⅔⅛⅜⅝⅞⅕])/g, (_, lead: string | undefined, f: string) => (lead ? `${lead} ` : '') + VULGAR[f]);
}

export type DecimalMark = '.' | ',';

/** Reads a plain number such as "1,234.50", ".5", "1 1/2" or "18,90". Returns millionths, or null. */
export function parseNumber(raw: string, mark?: DecimalMark): number | null {
  const text = plainFractions(raw).replace(/ /g, ' ').trim();
  const frac = /^(-)?(?:(\d+)[ -]+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (frac) {
    const den = Number(frac[4]);
    if (den === 0) return null;
    const value = Number(frac[2] ?? 0) * M + mulDiv(Number(frac[3]), M, den);
    return frac[1] ? -value : value;
  }
  let t = text.replace(/ /g, '').replace(/'/g, '');
  if (!/^-?[\d.,]+$/.test(t) || !/\d/.test(t)) return null;
  // "1,5" in a sheet that writes 2.50 can still only be one and a half.
  const dec = mark && !/^-?(\d*[.,](\d{1,2}|\d{4,})|0[.,]\d+)$/.test(t) ? mark : guessMark(t);
  const group = dec === '.' ? ',' : '.';
  const [whole = '', ...rest] = t.split(dec);
  if (rest.length > 1 || (rest[0] ?? '').includes(group)) return null;
  if (whole.includes(group) && !new RegExp(`^-?\\d{1,3}(\\${group}\\d{3})+$`).test(whole)) return null;
  t = whole.split(group).join('');
  const neg = t.startsWith('-');
  const digits = (neg ? t.slice(1) : t) || '0';
  const decimals = `${rest[0] ?? ''}0000000`;
  let value = Number(digits) * M + Number(decimals.slice(0, 6));
  if (Number(decimals[6]) >= 5) value += 1;
  if (!Number.isSafeInteger(value)) return null;
  return neg ? -value : value;
}

function guessMark(t: string): DecimalMark {
  const dot = t.lastIndexOf('.');
  const comma = t.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) return dot > comma ? '.' : ',';
  // Nobody writes a thousand as "0,250", so a number that starts with "0," is a decimal.
  if (comma >= 0 && (/^-?0,\d+$/.test(t) || !/^-?\d{1,3}(,\d{3})+$/.test(t))) return ',';
  return '.';
}

export const CURRENCIES = {
  USD: '$', GBP: '£', EUR: '€', CAD: 'CA$', AUD: 'A$', NZD: 'NZ$',
} as const;
export type Currency = keyof typeof CURRENCIES;

/** Reads what a person typed into a money field. */
export function parseMoney(raw: string): number | null {
  return parseNumber(raw.replace(/(CA|A|NZ)?[$£€]|USD|EUR|GBP|CAD|AUD|NZD/gi, ''));
}

/** Rounds millionths to a fixed number of decimals, half away from zero. */
export function fixed(value: number, decimals: number): string {
  const step = 10 ** (6 - decimals);
  const n = mulDiv(Math.abs(value), 1, step);
  const s = String(n).padStart(decimals + 1, '0');
  const whole = decimals ? s.slice(0, -decimals) : s;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = decimals ? `${grouped}.${s.slice(-decimals)}` : grouped;
  return value < 0 && n !== 0 ? `-${body}` : body;
}

export const CENT = 10_000;
/** The nearest whole cent, half away from zero. Sums people can check by hand are made of these. */
export const cents = (value: number): number => mulDiv(value, 1, CENT) * CENT;

/** Money for people. Costs under ten cents keep four decimals so they do not vanish. */
export function money(value: number, currency: Currency = 'USD', opts: { fine?: boolean } = {}): string {
  const tiny = opts.fine === true && value !== 0 && Math.abs(value) < 100_000;
  const text = fixed(Math.abs(value), tiny ? 4 : 2);
  const zero = /^[0.,]+$/.test(text);
  return `${value < 0 && !zero ? '-' : ''}${CURRENCIES[currency]}${text}`;
}

/** Money with the decimals it has, two at least, so that a step can be done again with a calculator. */
export function full(value: number, currency: Currency = 'USD', most = 4): string {
  return `${value < 0 ? '-' : ''}${CURRENCIES[currency]}${fixed(Math.abs(value), most).replace(/(\.\d\d\d*?)0+$/, '$1')}`;
}

/** A plain number with no trailing zeros, for amounts and form fields. */
export function plain(value: number, maxDecimals = 6): string {
  const s = fixed(value, maxDecimals).replace(/,/g, '');
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

export const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);
