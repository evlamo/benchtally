import { parseNumber, plainFractions, type DecimalMark } from '../money.ts';
import { findUnit, fromBase, inMl, toBase, type Unit } from '../units.ts';

export type Grid = string[][];
/** Cells of a workbook that were stored as numbers, as "row,column". However the text around them is written, their point marks decimals. */
export type Numeric = string[];
const STORED = new WeakMap<Grid, Set<string>>();
/** Whether this cell of the grid came from a workbook as a number. */
export const isStored = (grid: Grid, r: number, c: number): boolean => STORED.get(grid)?.has(`${r},${c}`) ?? false;
/** The decimal mark for one cell. */
export const markAt = (grid: Grid, r: number, c: number | undefined, mark: DecimalMark): DecimalMark => (c !== undefined && isStored(grid, r, c) ? '.' : mark);
/** Hands on to a copy of a grid which of its cells were stored as numbers, except those in `but`. */
export function keepStored(from: Grid, to: Grid, but: Record<string, unknown> = {}): Grid {
  const ids = STORED.get(from); if (ids && (from !== to || Object.keys(but).length)) STORED.set(to, new Set([...ids].filter((id) => !(id in but))));
  return to;
}
export const hasStored = (grid: Grid): boolean => STORED.has(grid);
export const MAX_ROWS = 5000;
export const MAX_BYTES = 2_000_000;

export type SplitResult = { ok: true; grid: Grid; mark: DecimalMark; mixedMarks: boolean; /** Rows where one cell held a name, an amount and a price, now in a cell each. */ unpacked: number } | { ok: false; reason: string };

function parseWith(text: string, sep: string): Grid {
  const rows: Grid = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; }
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.replace(/[ \s]+/g, ' ').trim()));
}

function fit(grid: Grid): number {
  const widths = new Map<number, number>();
  for (const r of grid.slice(0, 200)) if (r.some(Boolean)) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
  let best = 0;
  for (const [w, n] of widths) if (w > 1) best = Math.max(best, n * Math.log2(w));
  return best;
}

/** Splits pasted cells or a CSV into rows, working out the separator from the text itself. */
export function splitText(raw: string, numeric?: Numeric): SplitResult {
  if (raw.startsWith('PK\u0003\u0004')) {
    return { ok: false, reason: 'That is an Excel file, which Benchtally cannot open directly. Open it, select the cells, copy them, and paste them here. Or use File, Save as, CSV.' };
  }
  if (raw.length > MAX_BYTES) return { ok: false, reason: 'That is over 2 MB. Paste one sheet at a time.' };
  const text = raw.replace(/^﻿/, '');
  if (!text.trim()) return { ok: false, reason: 'There is nothing in there yet. Copy the cells from your spreadsheet and paste them here.' };
  if (/\u0000/.test(text)) return { ok: false, reason: 'That file is not text. Save the sheet as CSV, or copy and paste the cells.' };
  let grid: Grid = [];
  let top = -1; let by = '';
  for (const sep of ['\t', ';', ',', '|']) {
    const g = parseWith(text, sep);
    const score = fit(g);
    if (score > top) { top = score; grid = g; by = sep; }
  }
  while (grid.length && !grid[grid.length - 1]!.some(Boolean)) grid.pop();
  if (grid.length > MAX_ROWS) return { ok: false, reason: `That sheet has ${grid.length.toLocaleString('en-US')} rows. The limit is 5,000, so paste one part at a time.` };
  let width = 0;
  for (const r of grid) for (let c = r.length; c > width; c--) if (r[c - 1]) { width = c; break; }
  grid = grid.map((r) => Array.from({ length: width }, (_, c) => r[c] ?? ''));
  const { rows, unpacked, cut } = unpack(grid);
  if (numeric?.length && by === '\t') STORED.set(rows, new Set(numeric.map((id) => { const [r, c] = id.split(',').map(Number) as [number, number]; return `${r},${cut >= 0 && c > cut ? c + 1 : c}`; })));
  return { ok: true, grid: rows, unpacked, ...decimalMark(rows) };
}

/** A whole line typed into one cell, as in "Clay - 2 lb @ $1.10/lb". Gives the name, the amount and the price. */
function packedLine(text: string): string[] | null {
  const t = text.replace(/^[-*\u2022]\s+/, '');
  if (['makes', 'weighs', 'fact'].includes(readCell(t, '.').kind)) return null;
  // The price follows "@" or "at", or is simply last with its currency sign, as in "Clay - 2 lb - $2.20".
  const [, line = t, price = ''] = /^(.*\S)\s*(?:@|\bat\b)\s*(\S.*)$/i.exec(t) ?? /^(.*[^\s:=,;(\u2013\u2014-])[\s:=,;\u2013\u2014-]+([$£€]\s?[\d.].*)$/.exec(t) ?? [];
  const priced = price !== '' && ['money', 'rate', 'number'].includes(readCell(price, '.').kind);
  if (price && !priced) return null;
  const sized = (amount: string) => ['amount', 'number'].includes(readCell(amount, '.').kind);
  const last = /^(.*\p{L}[)\]]?)\s*[-\u2013\u2014:,(]\s*((?:\d|\.\d)[^()]*?)\)?$/u.exec(line) ?? (priced ? /^(.*\p{L})\s+((?:\d|\.\d)\S*(?:\s?\p{L}+\.?)?)$/u.exec(line) : null);
  if (last && sized(last[2]!)) return [last[1]!, last[2]!, price];
  // The amount first, as in "2 lb clay @ $1.10/lb".
  const first = priced ? /^((?:\d|\.\d)[\d./ ]*\s*(?:\p{L}+\.?))\s+(?:of )?(\p{L}.*)$/u.exec(line) : null;
  return first && sized(first[1]!) ? [first[2]!, first[1]!, price] : null;
}

/** "3 lb @ $0.80" beside a name is an amount and what one pound costs. The price gets a column of its own. */
function unpackPrices(sheet: Grid): { grid: Grid; split: number; cut: number } {
  const both = (t: string) => {
    const [, amount = '', price = ''] = /^(\S.*?)\s*(?:@|\bat\b)\s*([$£€].*)$/i.exec(t) ?? []; const a = readCell(amount, '.');
    return (a.kind === 'amount' || a.kind === 'number') && ['money', 'rate'].includes(readCell(price, '.').kind) ? [amount, eachOf(price, a)] : null;
  };
  const col = sheet[0]?.findIndex((_, c) => c > 0 && sheet.some((row) => row[c - 1] && both(row[c]!))) ?? -1;
  if (col < 0) return { grid: sheet, split: 0, cut: -1 };
  return { cut: col, split: sheet.filter((row) => both(row[col]!)).length, grid: sheet.map((row) => [...row.slice(0, col), ...(both(row[col]!) ?? [row[col]!, '']), ...row.slice(col + 1)]) };
}
/** After "@", a price is for one of whatever the amount is in. */
const eachOf = (price: string, amount: Cell): string => (readCell(price, '.').kind === 'money' ? `${price} ${amount.kind === 'amount' && amount.unit !== 'each' ? `per ${findUnit(amount.unit)!.label}` : 'each'}` : price);

/** Gives each part of a packed line its own cell. Without a price it takes two such rows together, one of them with a unit, since a lone "Bar - 8 oz" is a product. */
function unpack(sheet: Grid): { rows: Grid; unpacked: number; cut: number } {
  const { grid, split, cut } = unpackPrices(sheet);
  const parts = grid.map((row) => { const c = row.findIndex(Boolean); const p = c >= 0 && !row.slice(c + 1).some(Boolean) ? packedLine(row[c]!) : null; return p && { c, p }; });
  const sized = parts.map((x) => !!x && (x.p[2] !== '' || readCell(x.p[1]!, '.').kind === 'amount'));
  const sure = parts.map((x, r) => x && (x.p[2] || sized[r - 1] || (sized[r + 1] && sized[r])) ? x : null);
  const unpacked = sure.filter(Boolean).length;
  if (!unpacked) return { rows: grid, unpacked: split, cut };
  const width = Math.max(grid[0]?.length ?? 0, ...sure.map((x) => (x ? x.c + 3 : 0)));
  return { unpacked: unpacked + split, cut, rows: grid.map((row, r) => { const x = sure[r]; const out = Array.from({ length: width }, (_, c) => row[c] ?? ''); if (x) out.splice(x.c, 3, ...x.p); return out; }) };
}

export function decimalMark(grid: Grid): { mark: DecimalMark; mixedMarks: boolean } {
  let comma = 0; let point = 0;
  for (const [r, row] of grid.entries()) {
    for (const [c, cell] of row.entries()) {
      if (!/^[^\p{L}]{0,3}[\d.]/u.test(cell) || /\d[./-]\d+[./-]\d/.test(cell) && !/[.,]\d{3}[.,]/.test(cell) || isStored(grid, r, c)) continue;
      if (/\d,\d{1,2}(?!\d)/.test(cell) || /\d\.\d{3},\d/.test(cell) || /^\D*0,\d{3,}(?![\d,.])/.test(cell)) comma++;
      if (/(^|\D)\.\d/.test(cell) || /\d\.\d{1,2}(?!\d)/.test(cell) || /\d,\d{3}\.\d/.test(cell)) point++;
    }
  }
  return { mark: comma > point ? ',' : '.', mixedMarks: comma > 0 && point > 0 };
}

export type Cell =
  | { kind: 'empty' }
  | { kind: 'text' }
  | { kind: 'number'; n: number }
  | { kind: 'percent'; n: number }
  | { kind: 'money'; n: number }
  /** `loose` means there were extra words after the unit, as in "8oz blue cup". `also` is the same amount in another unit, as in "1 gal (7.6 lb)". */
  | { kind: 'amount'; n: number; unit: string; loose: boolean; also?: { n: number; unit: string }; /** Pieces only because the word after the number is unknown. */ guessed?: true }
  /** Without a unit, as in "2.50 per 10", the price is for that many of whatever the row counts in. */
  | { kind: 'rate'; n: number; per: number; unit: string | null }
  | { kind: 'unit'; unit: string }
  /** `maybe` when it is a bare number beside the name. It is filled in, and the maker says yes. */
  | { kind: 'makes'; n: number; maybe?: true }
  /** What a whole batch weighs, as in "Batch size 500 g". It is not a number of products. */
  | { kind: 'weighs'; n: number; unit: string }
  /** A fact about the product with its label in the same cell, as in "Price: 6.50" or "Time: 45 min". */
  /** `total` is what the lines under a name come to, written beside that name. */
  | { kind: 'fact'; role: 'salePrice' | 'minutes' | 'total'; n: number };

const NUM = String.raw`-?(?:\d+[ -]+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d{1,3}(?: \d{3})+(?:[.,]\d+)?|\d[\d.,']*|\.\d+)`;
const CUR = String.raw`(?:(?:US|CA|AU|NZ|A)?\$|£|€|USD|EUR|GBP|CAD|AUD|NZD)`;
const MONEY = new RegExp(`^(?:${CUR}\\s*(${NUM})|(${NUM})\\s*${CUR})$`, 'i');
const RATE = new RegExp(`^(${CUR})?\\s*(${NUM})\\s*(${CUR})?\\s*(\\/|per\\b|for\\b|an?\\b|je\\b|pro\\b|@)?\\s*(${NUM})?\\s*([\\p{L}."' ]+)$`, 'iu');
const AMOUNT = new RegExp(`^(?:~|ca\\.?|about)?\\s*(${NUM})\\s*([\\p{L}"'].*)$`, 'iu');
const TWICE = new RegExp(`^([\\p{L}. ]+?)\\s*[(/=,]\\s*(?:=|~|about)?\\s*(${NUM})\\s*([\\p{L}. ]+?)\\)?$`, 'iu');
/** Two units in one amount, as in "1 lb 4 oz" or "5 ft 3 in". */
const COMPOUND = /^(\d[\d.,]*)\s*([\p{L}.'"]+),?\s*(?:and |& )?(\d[\d.,]*)\s*([\p{L}.'"]+)$/iu;
const MAKES = /\b(?:makes|make|yields?|yielding|batch of|batch size|batch(?=\s*:)|per batch|ergibt|(?:qty|quantity|number|units|pieces) (?:made|produced))\b[^\d]{0,12}(\d+)(?!\d|[./]\d)|\b(\d+) per batch\b/i;
/** "pack of 100" or "100 pack". */
const PACK_OF = /^(?:(?:pack|pk|box|bag|set|case|roll|bundle)s? of (\d[\d,]*)|(\d[\d,]*)[ -]?(?:pack|pk|count))$/i;
const PER_COUNT = new RegExp(`^(?:${CUR}\\s*(${NUM})|(${NUM})\\s*${CUR})\\s*(?:\\/|per\\b|for\\b)\\s*(\\d[\\d,]*)$`, 'i');
const WEIGHS = new RegExp(`^(?:batch(?: size| weight| volume| yield)?|makes|yields?|total(?: batch)?(?: weight)?)\\s*[:=]?\\s*(${NUM})\\s*([\\p{L}. ]+)$`, 'iu');
/** The same with the unit in the label, as in "Yield (g): 500". */
const WEIGHS_BY = new RegExp(`^((?:(?:total |recipe )?(?:batch|makes?|yields?)|total weight|weight of (?:the )?batch)\\b[^\\d:=]{0,24}?)\\s*[:=]?\\s*(${NUM})$`, 'iu');
const FACT = /^(?:(sells?(?: for)?|(?:selling|sale|retail|list) price|retail|price)|((?:labou?r )?time|labou?r|minutes))\s*[:=]\s*(\S.*)$/i;
const M1 = 1_000_000;

// How many a batch makes, however it is written: "24", "2 dozen", "half a dozen", "twelve" or "5 pairs".
const ONES = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const SPELLED = String.raw`(?:(?:${TENS.join('|')})(?:[ -](?:${ONES.slice(0, 9).join('|')}))?|${ONES.join('|')})\b`;
const WORDS = new RegExp(`\\b${SPELLED}`, 'gi');
const LOT = new RegExp(String.raw`(?<![\d.,/])\b(half(?: of)?(?: an?)?|(?:\d+[ -]\d\/\d|\d+\/\d|\d+\.\d+|\d+|an?\b|${SPELLED})(?: and a half)?)(?:\s*(?:-|–|to)\s*\d+)?[ -]?((?:baker['’]?s )?dozens?|doz|dz|gross|hundred)\b\.?`, 'gi');
function valueOf(word: string): number {
  const [first = '', then = ''] = word.toLowerCase().split(/[ -]/); if (/^an?$/.test(first)) return 1;
  return TENS.includes(first) ? 20 + 10 * TENS.indexOf(first) + ONES.indexOf(then) + 1 : ONES.indexOf(first) + 1 || (parseNumber(word, '.') ?? 0) / M1;
}
/** "2 dozen" as 24. Of "2-3 dozen" the first counts, as it does in "10-12". */
export const inDigits = (text: string): string => text.replace(LOT, (all, many: string, lot: string) => {
  const more = / and a half$/i; const n = (/^half/i.test(many) ? 0.5 : valueOf(many.replace(more, '')) + (more.test(many) ? 0.5 : 0)) * ({ h: 100, g: 144, b: 13 }[lot[0]!.toLowerCase()] ?? 12);
  return Number.isInteger(n) ? String(n) : all;
});
/** "2 x 12", "3 trays of 12" and "3 dozen + 2" are sums. In "1 loaf (10 bars)", "3 batches, 36 bars" and "12 earrings (6 pairs)" the second number is what is sold. */
const joined = (text: string): string => text.replace(/\b(\d{1,4})( x | ?\+ ?|(?: \p{L}+)? (?=\(\d+ pairs?\b)\(| (?:batch(?:es)?|loaf|loaves|slabs?|logs?|mou?lds?|trays?|pans?|blocks?)\b(?: of |[^\p{L}\d]+))(\d{1,4})\b(?![.,/]\d)/iu, (all, a: string, link: string, b: string, at: number) =>
  (isMeasure(text.slice(at + all.length)) ? all : String(/ (?:x|of) $/i.test(link) ? Number(a) * Number(b) : link.includes('+') ? Number(a) + Number(b) : b)));
const spelledOut = (text: string): string => joined(inDigits(text).replace(/(?<![\d,])(\d{1,3}),(\d{3})(?![\d,])/g, '$1$2').replace(WORDS, (w) => String(valueOf(w))).replace(/\ban? (?=(?:pair|set|single)\b)/i, '1 '));
/** "8 oz" after "makes a" is the size of one, not a number of them. Cups can be counted, and so can the 12 of "12 in total". */
function measureAfter(after: string): Unit | null {
  const m = /^[ -]?(\p{L}+)\.?(?:[ -]?(\p{L}+))?/u.exec(after); const word = m?.[1] ?? '';
  const two = m?.[2] && /^(fl|fluid)$/i.test(word) ? findUnit(word + m[2]) : null;
  const u = two ?? (/^(M|in|cups?|pints?|quarts?)$/.test(word) ? null : findUnit(word));
  return u && u.dim !== 'count' ? u : null;
}
const isMeasure = (after: string): boolean => measureAfter(after) !== null;
const SHARE_WORD = /%|\b(percent(age)?|pct|per cent)\b/i;
const SPAN_WORD = /\b(minutes?|mins?|hours?|hrs?|time|labou?r|duration|seconds?|secs?)\b/i;
const SIZE_WORD = /\b(weight|wt|volume|vol|mass|length|gewicht)\b/i;
/** What a figure about a batch stands for. Only a count says how many products are made. */
export type BatchKind = { kind: 'count' } | { kind: 'measure'; unit: string | null } | { kind: 'time' } | { kind: 'percent' };
const COUNT: BatchKind = { kind: 'count' };
/** What the label of a batch size says its figure is: "Yield (g)", "Grams per batch", "Batch time" or "Yield %". */
export function batchKind(label: string): BatchKind {
  if (SHARE_WORD.test(label)) return { kind: 'percent' };
  if (SPAN_WORD.test(label)) return { kind: 'time' };
  const words = label.split(/[^\p{L}.]+/u).filter(Boolean);
  for (const [i, w] of words.entries()) {
    const two = words[i + 1] && /^(fl|fluid)\.?$/i.test(w) ? findUnit(w + words[i + 1]) : null;
    // "in" is a word here, and cups can be counted.
    const u = two ?? (/^(in|cups?|pints?|quarts?|drops?)$/i.test(w) ? null : findUnit(w));
    if (u && u.dim !== 'count') return { kind: 'measure', unit: u.id };
  }
  return SIZE_WORD.test(label) ? { kind: 'measure', unit: null } : COUNT;
}
/** What follows a number says the same: "90%", "45 min" or "32 fl oz". */
function kindAfter(after: string): BatchKind {
  if (/^\s*(%|(percent|pct|per cent)\b)/i.test(after)) return { kind: 'percent' };
  if (/^[ -]?(minutes?|mins?|hours?|hrs?|seconds?|secs?)\b/i.test(after)) return { kind: 'time' };
  const noted = /^\s*[([]\s*([^\d)\]]+?)\s*[)\]]$/.exec(after); const u = noted ? findUnit(noted[1]!) : measureAfter(after);
  return u && u.dim !== 'count' ? { kind: 'measure', unit: u.id } : COUNT;
}
function madeIn(raw: string): number | null {
  if (!/make|yield|batch|ergibt|made|produced/i.test(raw)) return null;
  const text = spelledOut(raw); const m = MAKES.exec(text); if (!m) return null;
  const after = text.slice(m.index + m[0].length); const measure = isMeasure(after);
  if (/\ban? \d+$/i.test(m[0]) && (measure || /^[ -]?in(ch)?\b/i.test(after))) return 1;
  // "Yield (g): 500" and "Yield %: 90" say in the label what the number is.
  if (m[1] && batchKind(m[0].slice(0, -m[1].length)).kind !== 'count') return null;
  // "4x4 coasters" could be a number of them or their size.
  return kindAfter(after).kind !== 'count' || /^x\d/i.test(after) ? null : Number(m[1] ?? m[2]) || null;
}
/** What a whole batch weighs, from a figure beside or under `label`. */
export function weightIn(label: string, text: string, c: Cell): { n: number; unit: string } | null {
  const by = batchKind(label); if (by.kind === 'time' || by.kind === 'percent') return null;
  if (c.kind === 'amount') return findUnit(c.unit)!.dim !== 'count' ? { n: c.n, unit: c.unit } : null;
  if (c.kind === 'number') return by.kind === 'measure' && by.unit && c.n > 0 ? { n: c.n, unit: by.unit } : null;
  const m = c.kind === 'text' ? /^(\d[\d.,]*)(\s*[([][^\d)\]]+[)\]])$/.exec(text) : null; const k = m && kindAfter(m[2]!); const n = m && parseNumber(m[1]!);
  return k?.kind === 'measure' && k.unit && n ? { n, unit: k.unit } : null;
}
/** How many products a cell about a batch size stands for. Earrings and socks are sold by the pair, so a pair is one. Null for a weight, a length, a time, a share or no number, whether the cell or its `label` says so. */
export function piecesIn(text: string, c: Cell, label = ''): number | null {
  if (label && batchKind(label).kind !== 'count') return null;
  if (c.kind === 'makes') return c.n;
  if (c.kind === 'number') return Math.round(c.n / M1) || null;
  if (c.kind === 'amount' && findUnit(c.unit)!.dim !== 'count') return null;
  const m = /^(?:about |around |approx\.? |~ ?)?(\d{1,5})(?![\d.,/%]|-\d+-|x\d)(.*)$/i.exec(spelledOut(text));
  return m && kindAfter(m[2]!).kind === 'count' ? Number(m[1]) || null : null;
}

/** "1 hr", "45 min", "1.5 hours", or a bare number when the label says which. */
export function minutesIn(text: string, bare: number | null, label: string): number | null {
  const m = /^([\d.,/ ]*\d)\s*(h|hrs?|hours?|m|mins?|minutes?)\.?$/i.exec(text);
  const n = m ? parseNumber(m[1]!) : bare;
  const word = m ? m[2]! : label;
  if (n === null || n <= 0) return null;
  return /\bh(ou)?rs?\b|^h/i.test(word) ? n * 60 : m || /\bmin/i.test(word) ? n : null;
}

const CENTS = /^(\d*\.?\d+)\s*(?:¢|cents?\b|pence\b)\s*(.*)$/i;
/** "2 x 1 lb" is 2 lb. Two bare numbers could as well be the size of a sheet, so those stay as they are. */
const TIMES = /^(\d{1,4})\s*[x\u00d7]\s*(\d.*\p{L}.*)$/iu;
/** "2 for $5.00" */
const LOT_FIRST = new RegExp(`^(\\d{1,4})\\s*(?:for|/)\\s*(${CUR}\\s*${NUM})$`, 'i');

export function readCell(raw: string, mark: DecimalMark): Cell {
  // "$32.00 (10 lb)" is a price for 10 lb.
  // "$12/100" is a price for a hundred, not a fraction.
  const text = plainFractions(raw.replace(/^(\s*[$£€]\s?[\d.,]+)\s*\/\s*(\d{2,}\s*)$/, '$1 per $2')).trim().replace(/^([$£€]\s*[\d.,]+)\s*\(([^()]*\d[^()]*)\)$/, '$1 for $2');
  if (/^(free|gratis)$/i.test(text)) return { kind: 'money', n: 0 };
  const cents = CENTS.exec(text);
  if (cents) return readCell(`$${(Number(cents[1]) / 100).toFixed(6)} ${cents[2]}`, '.');
  const times = TIMES.exec(text); const one = times && readCell(times[2]!, mark);
  // "5 x 20 pcs" is 100 pieces. "4 x 4 in" is the size of a sheet.
  if (one?.kind === 'amount' && (['weight', 'volume'].includes(findUnit(one.unit)!.dim) || (findUnit(one.unit)!.dim === 'count' && !one.loose && !/\s*x$/i.test(times![2]!)))) return { ...one, n: one.n * Number(times![1]) };
  const lotFirst = LOT_FIRST.exec(text); const paid = lotFirst && readCell(lotFirst[2]!, mark);
  if (paid?.kind === 'money') return { kind: 'rate', n: paid.n, per: Number(lotFirst![1]) * M1, unit: null };
  if (!text || /^[-\u2013\u2014_.]+$/.test(text) || /^(n\/?a|none|nil)$/i.test(text)) return { kind: 'empty' };
  const num = (t: string) => parseNumber(t, mark);
  const plain = num(/^x ?\d+$|^\d+ ?x$/i.test(text) ? text.replace(/[x ]/gi, '') : text); // "x2" is two
  if (plain !== null) return { kind: 'number', n: plain };
  const pct = /^(.+?)\s*%$/.exec(text);
  if (pct) { const n = num(pct[1]!); if (n !== null) return { kind: 'percent', n }; }
  const m = MONEY.exec(text);
  if (m) { const n = num((m[1] ?? m[2])!); if (n !== null) return { kind: 'money', n }; }
  const r = RATE.exec(text);
  if (r && (r[1] || r[3] || (r[4] && /^(\/|per)$/i.test(r[4]) && !r[5]))) {
    const n = num(r[2]!);
    const per = r[5] ? num(r[5]) : M1;
    const ml = inMl(r[6]!); if (n !== null && per && ml) return { kind: 'rate', n, per: per * ml, unit: 'ml' };
    const unit = findUnit(r[6]!) ?? firstUnit(r[6]!)?.unit ?? null;
    if (n !== null && per && unit) return { kind: 'rate', n, per, unit: typeof unit === 'string' ? unit : unit.id };
  }
  const pack = PACK_OF.exec(text); const inPack = pack && num((pack[1] ?? pack[2])!);
  if (inPack) return { kind: 'amount', n: inPack, unit: 'each', loose: false };
  const lot = PER_COUNT.exec(text);
  if (lot) { const n = num((lot[1] ?? lot[2])!); const per = num(lot[3]!); if (n !== null && per) return { kind: 'rate', n, per, unit: null }; }
  const whole = WEIGHS.exec(text); const by = whole && findUnit(whole[2]!);
  if (whole && by && (by.dim === 'weight' || by.dim === 'volume')) { const n = num(whole[1]!); if (n) return { kind: 'weighs', n, unit: by.id }; }
  const named = whole ? null : WEIGHS_BY.exec(text); const said = named && batchKind(named[1]!);
  if (named && said?.kind === 'measure' && said.unit && ['weight', 'volume'].includes(findUnit(said.unit)!.dim)) { const n = num(named[2]!); if (n) return { kind: 'weighs', n, unit: said.unit }; }
  const fact = FACT.exec(text);
  if (fact) {
    const c = readCell(fact[3]!, mark); const n = c.kind === 'number' || (c.kind === 'money' && fact[1]) ? c.n : null;
    if (fact[1] && n) return { kind: 'fact', role: 'salePrice', n };
    const time = fact[2] ? minutesIn(fact[3]!, n, /hour|hr/i.test(fact[2]) ? 'h' : 'min') : null;
    if (time) return { kind: 'fact', role: 'minutes', n: time };
  }
  const makes = madeIn(text);
  if (makes) return { kind: 'makes', n: makes };
  const both = COMPOUND.exec(text); const big = both && findUnit(both[2]!); const small = both && findUnit(both[4]!);
  if (both && big && small && big.dim === small.dim && big.dim !== 'count' && toBase(M1, big.id) > toBase(M1, small.id)) {
    const n = num(both[1]!); const rest = num(both[3]!);
    if (n !== null && rest !== null) return { kind: 'amount', n: n + fromBase(toBase(rest, small.id), big.id), unit: big.id, loose: false };
  }
  const a = AMOUNT.exec(text);
  if (a) {
    const n = num(a[1]!);
    if (n !== null) {
      const whole = findUnit(a[2]!);
      if (whole) return { kind: 'amount', n, unit: whole.id, loose: false };
      const ml = inMl(a[2]!); if (ml) return { kind: 'amount', n: n * ml, unit: 'ml', loose: false };
      const twice = TWICE.exec(a[2]!);
      const one = twice && findUnit(twice[1]!); const other = twice && findUnit(twice[3]!); const same = twice && num(twice[2]!);
      if (one && other && same) return { kind: 'amount', n, unit: one.id, loose: false, also: { n: same, unit: other.id } };
      const first = firstUnit(a[2]!);
      if (first) return { kind: 'amount', n, unit: first.unit, loose: true };
    }
  }
  const only = findUnit(text);
  if (only) return { kind: 'unit', unit: only.id };
  return { kind: 'text' };
}

function firstUnit(text: string): { unit: string } | null {
  const words = text.trim().split(/[\s(),]+/).filter(Boolean);
  const two = words.length > 1 ? findUnit(words.slice(0, 2).join(' ')) : null;
  const found = two ?? (words[0] ? findUnit(words[0]) : null);
  return found ? { unit: found.id } : null;
}

/** Words after a number that are no things to count: containers that could hold anything, measures we have no unit for, multipliers and spans of time. */
const NOT_COUNTED = /^(box|boxes|bags?|packs?|packages?|pkgs?|pkts?|packets?|cases?|rolls?|spools?|bundles?|cartons?|sets?|kits?|lots?|orders?|containers?|buckets?|pails?|sacks?|crates?|barrels?|tubs?|jugs?|canisters?|pallets?|bales?|reams?|assortments?|tons?|tonnes?|sq|sqft|sqm|sqin|square|cubic|cu|cbm|bushels?|carats?|cwt|pecks?|gills?|drams?|fluid|fl|k|millions?|billions?|x|times|percent|pct|minutes?|mins?|hours?|hrs?|seconds?|secs?|days?|weeks?|months?|years?)$/i;
const MANY = new Map<string, number>([['gross', 144], ['hundred', 100], ['hundreds', 100], ['thousand', 1000], ['thousands', 1000]]);
/** "100 sheets" as a pack size or an amount is 100 pieces, whatever they are called. "1 box" is not: a box could hold anything. */
export function counted(text: string, c: Cell | undefined): Cell | undefined {
  // "5 x 20" in a pack is 100, and so is "5 x 20 sheets".
  const packs = /^(\d{1,4})\s*[x\u00d7]\s*(\d{1,4})( \p{L}.*)?$/iu.exec(text);
  if (packs && !packs[3]) return { kind: 'number', n: Number(packs[1]) * Number(packs[2]) * M1 };
  // "x" alone reads as pieces, so "3 x 20 sheets" arrives as 3.
  if (packs && (c?.kind === 'text' || (c?.kind === 'amount' && c.loose && c.unit === 'each'))) {
    const one = counted(packs[2]! + packs[3], { kind: 'text' }); return one?.kind === 'amount' ? { ...one, n: one.n * Number(packs[1]) } : { kind: 'text' };
  }
  const m = c?.kind === 'text' ? /^(?:per )?(\d[\d,]*) (\p{L}+)(?: (\p{L}+))?$/iu.exec(text) : null;
  const n = m ? Number(m[1]!.replace(/,/g, '')) : 0; if (!(n > 0)) return c;
  const many = MANY.get(m![2]!.toLowerCase()); const word = many ? m![3] ?? '' : m![2]!;
  if (NOT_COUNTED.test(word)) return c;
  return { kind: 'amount', n: n * (many ?? 1) * M1, unit: 'each', loose: true, ...(many ? {} : { guessed: true as const }) };
}

export const isNumeric = (c: Cell): boolean => c.kind === 'number' || c.kind === 'money' || c.kind === 'rate' || (c.kind === 'amount' && !c.loose);
export const isName = (c: Cell): boolean => c.kind === 'text' || c.kind === 'makes' || c.kind === 'unit' || (c.kind === 'amount' && c.loose);
