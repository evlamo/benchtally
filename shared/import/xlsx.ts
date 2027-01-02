import { MAX_ROWS, type Numeric } from './grid.ts';

// Opens an Excel workbook on the user's own device. Only what a sheet shows is read: text, numbers with their
// currency, percent or unit, and dates. Formulas are never run. Their last saved result is used.

/** `numeric` lists the cells, as "row,column", that the workbook stores as numbers with decimals. Their point is always a decimal point. */
export interface Tab { name: string; rows: string[][]; numeric?: Numeric }
/** `closed` names the sheets that show but were not opened, because a workbook had too many. */
export interface Book { tabs: Tab[]; closed: string[] }
/** Thrown with a sentence for the user. */
export class XlsxError extends Error {}
const BROKEN = 'That is an Excel file, but it could not be opened here. Open it in your spreadsheet, select the cells, copy them, and paste them here. Or use File, Save as, CSV.';

/** The largest part of a workbook that is unpacked. A small file can hold a huge one. */
const MAX_PART = 40_000_000;
export const MAX_TABS = 60;
const MAX_COLS = 200;

export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

interface Part { method: number; packed: number; at: number }

/** The list of files at the end of a zip. */
function partsOf(b: Uint8Array): Map<string, Part> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); const out = new Map<string, Part>();
  let end = b.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new XlsxError(BROKEN);
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0; i--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new XlsxError(BROKEN);
    const long = v.getUint16(at + 28, true);
    out.set(new TextDecoder().decode(b.subarray(at + 46, at + 46 + long)), { method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) });
    at += 46 + long + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

async function textOf(b: Uint8Array, part: Part): Promise<string> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const from = part.at + 30 + v.getUint16(part.at + 26, true) + v.getUint16(part.at + 28, true);
  const packed = b.slice(from, from + part.packed);
  if (part.method !== 0 && part.method !== 8) throw new XlsxError(BROKEN);
  const stream = new Blob([packed]).stream(); const reader = (part.method === 8 ? stream.pipeThrough(new DecompressionStream('deflate-raw')) : stream).getReader();
  const decoder = new TextDecoder(); let out = ''; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PART) { await reader.cancel(); throw new XlsxError('That workbook is too large to open here. Copy the cells you need and paste them instead.'); }
    out += decoder.decode(value, { stream: true });
  }
  // Some programs write every tag with a prefix.
  return (out + decoder.decode()).replace(/<(\/?)[A-Za-z]\w*:/g, '<$1');
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (xml: string): string => xml
  .replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex: string, dec: string, name: string) => { const n = hex ? parseInt(hex, 16) : Number(dec); return name ? NAMED[name] ?? all : n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''; })
  .replace(/_x000d_/gi, ' ');
/** The text inside one string, without the reading hints some languages add. */
const words = (xml: string): string => plain([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => m[1] ?? '').join(''));
const attr = (tag: string, name: string): string | null => { const m = new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? plain(m[1] ?? m[2]!) : null; };
const tags = (xml: string, tag: string): { head: string; body: string }[] => [...xml.matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'g'))].map((m) => ({ head: m[1]!, body: m[2] ?? '' }));

/** What a number format adds to a number: a sign in front, a word behind, a percent, or a date. */
interface Look { before: string; after: string; percent: boolean; date: boolean }
const PLAIN: Look = { before: '', after: '', percent: false, date: false };

export function lookOf(id: number, code: string | undefined): Look {
  if (code === undefined) {
    if (id === 9 || id === 10) return { ...PLAIN, percent: true };
    if ((id >= 5 && id <= 8) || id === 42 || id === 44) return { ...PLAIN, before: '$' };
    return { ...PLAIN, date: (id >= 14 && id <= 17) || id === 22 };
  }
  // Positive numbers use the first part of a format.
  const first = code.split(';')[0]!;
  const sign = /\[\$([^\]-]+)/.exec(first)?.[1] ?? /[$£€]/.exec(first)?.[0] ?? '';
  const bare = first.replace(/\[[^\]]*\]/g, '').replace(/[_*]./g, '');
  const letters = bare.replace(/"[^"]*"/g, '').replace(/\\./g, '');
  if (/%/.test(letters)) return { ...PLAIN, percent: true };
  if (/[yd]/i.test(letters)) return { ...PLAIN, date: true };
  const word = /[0#?]\s*(?:"([^"]*)"|((?:\\.)+))\s*$/.exec(bare); const after = (word?.[1] ?? word?.[2]?.replace(/\\/g, '') ?? '').trim();
  return { ...PLAIN, before: sign.trim(), after: sign && after === sign.trim() ? '' : after };
}

/** 0.1 + 0.2 is stored as 0.30000000000000004. People see 0.3. */
const tidy = (n: number): string => { const s = String(Number(n.toPrecision(12))); return s.includes('e') ? Number(s).toFixed(8).replace(/\.?0+$/, '') : s; };
const DAY = 86_400_000;

function shown(value: string, look: Look, from1904: boolean): string {
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n)) return value;
  if (look.date && n > 0) return new Date(Date.UTC(1899, 11, 30) + Math.floor(n + (from1904 ? 1462 : 0)) * DAY).toISOString().slice(0, 10);
  if (look.percent) return `${tidy(n * 100)}%`;
  return `${n < 0 ? '-' : ''}${look.before}${tidy(Math.abs(n))}${look.after ? ` ${look.after}` : ''}`;
}

const colOf = (ref: string): number => [...ref.replace(/\d+/g, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** Every sheet that is not hidden and has something in it. */
export async function readXlsx(bytes: Uint8Array): Promise<Book> {
  try { return await open(bytes); } catch (e) { throw e instanceof XlsxError ? e : new XlsxError(BROKEN); }
}

async function open(bytes: Uint8Array): Promise<Book> {
  const parts = partsOf(bytes);
  const get = async (path: string): Promise<string | null> => { const p = parts.get(path); return p ? textOf(bytes, p) : null; };
  const book = await get('xl/workbook.xml'); const links = await get('xl/_rels/workbook.xml.rels');
  if (book === null || links === null) throw new XlsxError(BROKEN);
  const target = new Map(tags(links, 'Relationship').map((r) => [attr(r.head, 'Id'), (attr(r.head, 'Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/')]));
  const from1904 = /^(1|true)$/.test(attr(tags(book, 'workbookPr')[0]?.head ?? '', 'date1904') ?? '');
  const strings = tags((await get('xl/sharedStrings.xml')) ?? '', 'si').map((s) => words(s.body));
  const styles = (await get('xl/styles.xml')) ?? '';
  const codes = new Map(tags(styles, 'numFmt').map((f) => [Number(attr(f.head, 'numFmtId')), attr(f.head, 'formatCode') ?? '']));
  const looks = tags(tags(styles, 'cellXfs')[0]?.body ?? '', 'xf').map((x) => { const id = Number(attr(x.head, 'numFmtId') ?? 0); return lookOf(id, codes.get(id)); });

  const out: Tab[] = []; let unsaved = 0;
  const shows = tags(book, 'sheet').filter((s) => !/hidden/i.test(attr(s.head, 'state') ?? ''));
  for (const s of shows.slice(0, MAX_TABS)) {
    const xml = await get(target.get(attr(s.head, 'id')) ?? '');
    if (xml === null) continue; // a chart on a sheet of its own
    const rows: string[][] = []; const numeric: Numeric = []; let last = 0;
    for (const row of tags(xml, 'row')) {
      const at = Number(attr(row.head, 'r') ?? last + 1);
      const cells: string[] = []; const numbers: number[] = [];
      for (const c of tags(row.body, 'c')) {
        const ref = attr(c.head, 'r'); const col = ref ? colOf(ref) : cells.length;
        if (col >= MAX_COLS) break;
        const kind = attr(c.head, 't'); const raw = tags(c.body, 'v')[0]?.body;
        if (raw === undefined && /<f\b/.test(c.body)) unsaved++;
        const number = raw !== undefined && !['inlineStr', 'e', 's', 'str', 'b'].includes(kind ?? '');
        const text = kind === 'inlineStr' ? words(c.body) : raw === undefined || kind === 'e' ? '' : kind === 's' ? strings[Number(raw)] ?? '' : kind === 'str' || kind === 'b' ? plain(raw) : shown(plain(raw), looks[Number(attr(c.head, 's') ?? 0)] ?? PLAIN, from1904);
        while (cells.length < col) cells.push('');
        cells[col] = text.replace(/\s+/g, ' ').trim();
        if (number && /\d\.\d/.test(text) && Number.isFinite(Number(plain(raw!)))) numbers.push(col);
      }
      while (cells.length && !cells.at(-1)) cells.pop();
      if (!cells.length) continue;
      // Rows keep their numbers, except past a long empty stretch.
      const gap = at - last - 1; last = at;
      for (let i = 0; i < (gap > 30 ? 1 : gap); i++) rows.push([]);
      for (const col of numbers) numeric.push(`${rows.length},${col}`);
      rows.push(cells);
      if (rows.length > MAX_ROWS) break;
    }
    if (rows.length) out.push({ name: attr(s.head, 'name') ?? '', rows, ...(numeric.length ? { numeric } : {}) });
  }
  if (unsaved) throw new XlsxError('That file has formulas with no saved results, so their numbers are missing. Open it in your spreadsheet, save it, and choose it again. Or copy the cells and paste them here.');
  if (!out.length) throw new XlsxError('There is nothing in that workbook yet.');
  return { tabs: out, closed: shows.slice(MAX_TABS).map((s, i) => attr(s.head, 'name') || `Sheet ${MAX_TABS + i + 1}`) };
}

const cell = (t: string): string => (/["\t\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t);
const DEFAULT_NAME = /^(sheet|tabelle|blad|feuil|hoja|foglio|planilha|table) ?\d*$/i;

/** Sheets as pasted text, one under another. With several, each starts with its own name, which is often the product's. */
export const tabsText = (tabs: Tab[]): string => tabsSheet(tabs).text;
/** The same text, with the cells in it that were stored as numbers. */
export function tabsSheet(tabs: Tab[]): { text: string; numeric: Numeric } {
  const numeric: Numeric = []; let at = 0;
  const text = tabs.map((t) => {
    const name = tabs.length > 1 && !DEFAULT_NAME.test(t.name.trim()) ? [[t.name.trim().replace(/\s+/g, ' ')]] : []; const from = at + name.length;
    for (const id of t.numeric ?? []) { const [r, c] = id.split(','); numeric.push(`${from + Number(r)},${c}`); }
    at = from + t.rows.length + 1;
    return [...name, ...t.rows].map((r) => r.map(cell).join('\t')).join('\n');
  }).join('\n\n');
  return { text, numeric };
}
