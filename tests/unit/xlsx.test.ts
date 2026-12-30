import { describe, expect, it } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../../shared/import/read.ts';
import { lookOf, readXlsx, tabsText } from '../../shared/import/xlsx.ts';
import { SHOP, workbook, zip } from '../xlsx.ts';

const read = async (b: Buffer) => (await readXlsx(new Uint8Array(b))).tabs;

describe('Excel files', () => {
  it('reads what each sheet shows, and leaves hidden ones out', async () => {
    const tabs = await read(workbook(SHOP));
    expect(tabs.map((t) => t.name)).toEqual(['Fig candle', 'Mint & lime balm', 'Prices']);
    expect(tabs[0]!.rows).toEqual([['Makes', '6'], [], ['Material', 'Amount', 'Unit'], ['Soy wax', '3', 'lb'], ['Fig scent', '3', 'oz'], ['Glass jar', '6', 'pieces']]);
    expect(tabs[2]!.rows.slice(0, 3)).toEqual([['Material', 'Pack size', 'Pack price', 'Bought on'], ['Soy wax', '10 lb', '$32', '2025-12-01'], ['Fig scent', '16 oz', '$24']]);
  });

  it('gives the same recipes as pasting would, one from each tab, with prices from another', async () => {
    const s = splitText(tabsText(await read(workbook(SHOP)))); if (!s.ok) throw new Error(s.reason);
    const d = readSheet(s.grid, NO_FIXES);
    // 3 lb at 3.20, 3 oz at 1.50 and 6 jars at 1.50. Then 8 oz at 0.50 and 10 jars at 1.50.
    expect(d.recipes.map((r) => [r.name, r.makes, r.batch / 1e6, r.complete])).toEqual([['Fig candle', 6, 23.1, true], ['Mint & lime balm', 10, 19, true]]);
    expect(d.questions).toEqual([]);
  });

  it('copes with prefixed tags and files that are not packed', async () => {
    const plain = await read(workbook(SHOP));
    expect(await read(workbook(SHOP, { prefix: true }))).toEqual(plain);
    expect(await read(workbook(SHOP, { stored: true }))).toEqual(plain);
  });

  it('keeps text in quotes, line breaks and signs whole', async () => {
    const [t] = await read(workbook([{ name: 'Sheet1', rows: [['3" pin & "clasp"', 'a <b>'], ['one\ttwo', -4]] }]));
    expect(t!.rows).toEqual([['3" pin & "clasp"', 'a <b>'], ['one two', '-4']]);
    const s = splitText(tabsText([t!])); expect(s.ok && s.grid).toEqual([['3" pin & "clasp"', 'a <b>'], ['one two', '-4']]);
  });

  it('knows money, percent, dates and units from the number format', () => {
    const say = (code: string) => { const { before, after, percent, date } = lookOf(164, code); return [before, after, percent, date]; };
    expect(say('"$"#,##0.00')).toEqual(['$', '', false, false]);
    expect(say('_-[$£-809]* #,##0.00_-;-[$£-809]* #,##0.00_-')).toEqual(['£', '', false, false]);
    expect(say('#,##0.00 [$€-407];[Red]-#,##0.00 [$€-407]')).toEqual(['€', '', false, false]);
    expect(say('0.0%')).toEqual(['', '', true, false]);
    expect(say('m/d/yy')).toEqual(['', '', false, true]);
    expect(say('0.0" oz"')).toEqual(['', 'oz', false, false]);
    expect(say('0.0\\ \\o\\z')).toEqual(['', 'oz', false, false]);
    expect(say('#,##0.00')).toEqual(['', '', false, false]);
    expect(lookOf(9, undefined).percent).toBe(true); expect(lookOf(44, undefined).before).toBe('$'); expect(lookOf(14, undefined).date).toBe(true);
  });

  it('shows tidy numbers, not how they are stored', async () => {
    const [t] = await read(workbook([{ name: 'A', rows: [[0.1 + 0.2, { n: 0.075, format: '0.0%' }, 1e-7, { n: -5, format: '"$"0.00' }]] }]));
    expect(t!.rows).toEqual([['0.3', '7.5%', '0.0000001', '-$5']]);
  });

  it('says what is wrong instead of guessing', async () => {
    await expect(read(Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 6, 0, 8]))).rejects.toThrow('That is an Excel file, but it could not be opened here');
    await expect(read(zip({ 'Index/Document.iwa': 'x' }))).rejects.toThrow('could not be opened here');
    await expect(read(workbook([{ name: 'A', rows: [['Wax', { f: 'B2*2' }]] }]))).rejects.toThrow('formulas with no saved results');
    await expect(read(workbook([{ name: 'A', rows: [] }]))).rejects.toThrow('nothing in that workbook');
    const cut = workbook(SHOP); await expect(read(Buffer.concat([cut.subarray(0, 400), cut.subarray(900)]))).rejects.toThrow('could not be opened here');
  });

  it('stops unpacking a small file that holds a huge one', async () => {
    const files = { 'xl/workbook.xml': `<workbook>${' '.repeat(41_000_000)}</workbook>`, 'xl/_rels/workbook.xml.rels': '<Relationships/>' };
    const bomb = zip(files); expect(bomb.length).toBeLessThan(100_000);
    await expect(read(bomb)).rejects.toThrow('too large to open here');
  });

  it('stops at the row limit, so the usual message can say so', async () => {
    const [t] = await read(workbook([{ name: 'A', rows: Array.from({ length: 5200 }, (_, i) => [`Row ${i}`, i]) }]));
    const s = splitText(tabsText([t!])); expect(s.ok).toBe(false); expect(!s.ok && s.reason).toContain('The limit is 5,000');
  });
});
