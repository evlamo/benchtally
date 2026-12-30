import { crc32, deflateRawSync } from 'node:zlib';

// Writes small workbooks for the tests, laid out the way Excel lays them out: shared strings, number formats by
// style, cells with an address, and formulas beside their last result.

/** A number with its format, a formula with its last result, or plain text and numbers. */
export type Value = string | number | null | { n: number; format: string } | { f: string; v?: number | string; format?: string };
export interface SheetIn { name: string; rows: Value[][]; hidden?: boolean }

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function zip(files: Record<string, string>, stored = false): Buffer {
  const parts: Buffer[] = []; const list: Buffer[] = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text); const body = stored ? raw : deflateRawSync(raw); const id = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0, 2); common.writeUInt16LE(stored ? 0 : 8, 4); common.writeUInt32LE(crc32(raw), 10); common.writeUInt32LE(body.length, 14); common.writeUInt32LE(raw.length, 18); common.writeUInt16LE(id.length, 22);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, id, body]);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    list.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, id]));
    parts.push(head); at += head.length;
  }
  const dir = Buffer.concat(list); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

export function workbook(sheets: SheetIn[], opts: { prefix?: boolean; stored?: boolean } = {}): Buffer {
  const strings: string[] = []; const formats: string[] = [];
  const str = (t: string) => { let i = strings.indexOf(t); if (i < 0) i = strings.push(t) - 1; return i; };
  const style = (f: string | undefined) => { if (!f) return ''; let i = formats.indexOf(f); if (i < 0) i = formats.push(f) - 1; return ` s="${i + 1}"`; };
  const col = (c: number) => String.fromCharCode(65 + c);
  const xml = sheets.map((s) => `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="20"/></cols><sheetData>${s.rows.map((row, r) => (row.length ? `<row r="${r + 1}" spans="1:${row.length}">${row.map((v, c) => {
    const at = `r="${col(c)}${r + 1}"`;
    if (v === null) return `<c ${at} s="0"/>`;
    if (typeof v === 'string') return `<c ${at} t="s"><v>${str(v)}</v></c>`;
    if (typeof v === 'number') return `<c ${at}><v>${v}</v></c>`;
    if ('f' in v) return `<c ${at}${style(v.format)}${typeof v.v === 'string' ? ' t="str"' : ''}><f>${esc(v.f)}</f>${v.v === undefined ? '' : `<v>${esc(String(v.v))}</v>`}</c>`;
    return `<c ${at}${style(v.format)}><v>${v.n}</v></c>`;
  }).join('')}</row>` : '')).join('')}</sheetData></worksheet>`);
  const tag = (x: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${opts.prefix ? x.replace(/<(\/?)(?=[a-zA-Z])/g, '<$1x:') : x}`;
  return zip({
    '[Content_Types].xml': tag('<Types/>'),
    'xl/workbook.xml': tag(`<workbook><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`,
    'xl/styles.xml': tag(`<styleSheet><numFmts count="${formats.length}">${formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`).join('')}</numFmts><cellStyleXfs count="1"><xf numFmtId="0"/></cellStyleXfs><cellXfs count="${formats.length + 1}"><xf numFmtId="0"/>${formats.map((_, i) => `<xf numFmtId="${164 + i}" applyNumberFormat="1"/>`).join('')}</cellXfs></styleSheet>`),
    ...Object.fromEntries(xml.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, tag(x)])),
    'xl/sharedStrings.xml': tag(`<sst count="${strings.length}">${strings.map((t) => `<si><t xml:space="preserve">${esc(t)}</t></si>`).join('')}</sst>`),
  }, opts.stored);
}

const usd = '"$"#,##0.00';
/** One tab for each product and one for what things cost, as many makers keep them. */
export const SHOP: SheetIn[] = [
  { name: 'Fig candle', rows: [['Makes', 6], [], ['Material', 'Amount', 'Unit'], ['Soy wax', 3, 'lb'], ['Fig scent', 3, 'oz'], ['Glass jar', 6, 'pieces']] },
  { name: 'Mint & lime balm', rows: [['Makes', 10], [], ['Material', 'Amount', 'Unit'], ['Shea butter', 8, 'oz'], ['Glass jar', 10, 'pieces']] },
  { name: 'Prices', rows: [['Material', 'Pack size', 'Pack price', 'Bought on'], ['Soy wax', { n: 10, format: '0 "lb"' }, { n: 32, format: usd }, { n: 45992, format: 'yyyy\\-mm\\-dd' }], ['Fig scent', '16 oz', { f: '20*1.2', v: 24, format: usd }, null], ['Glass jar', 24, { n: 36, format: usd }, null], ['Shea butter', '1 lb', { n: 8, format: usd }, null]] },
  { name: 'Old', hidden: true, rows: [['Not this'], ['Wax', '1 lb', 99]] },
];
