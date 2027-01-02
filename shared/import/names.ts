/** Names that differ only by case, spaces or a trailing mark are the same thing. */
export const nameKey = (raw: string): string =>
  raw.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').replace(/^[\s*\-.]+|[\s*:;,.]+$/g, '').trim();

export const cleanName = (raw: string): string => raw.replace(/\s+/g, ' ').replace(/^(?:[\s*\u2022]|- )+|[\s*:;,]+$/g, '').trim();

/** Edits needed to turn one word into another, where swapping two neighbors counts once. */
export function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + same);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[a.length]![b.length]!;
}

const simple = (raw: string): string => nameKey(raw).replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
/** True when a longer listing title holds every word of the product name, in any order. "Mystery tin" does not mention a product called "E". */
export function mentions(listing: string, name: string): boolean {
  const n = simple(name);
  const words = new Set(simple(listing).split(' '));
  return n.length >= 4 && n.split(' ').every((w) => words.has(w));
}
const digits = (raw: string): string => raw.replace(/\D+/g, ' ').trim();

/** 0 is the same, 1 is a near spelling, null is a different thing. "2oz bag" and "6oz bag" are different. */
export function closeness(a: string, b: string): 0 | 1 | null {
  if (nameKey(a) === nameKey(b)) return 0;
  const x = simple(a); const y = simple(b);
  if (!x || !y || digits(x) !== digits(y)) return null;
  if (x === y || x.split(' ').sort().join(' ') === y.split(' ').sort().join(' ')) return 1;
  const shorter = Math.min(x.length, y.length);
  if (shorter < 5) return null;
  return distance(x, y) <= (shorter >= 9 ? 2 : 1) ? 1 : null;
}

/** The product a listing most likely is: one whose name it holds, the longest first, or else one spelled nearly the same. */
export function nearest<T extends { name: string }>(label: string, products: T[]): T | undefined {
  return products.filter((r) => mentions(label, r.name)).sort((a, b) => b.name.length - a.name.length)[0] ?? products.find((r) => closeness(r.name, label) !== null);
}
