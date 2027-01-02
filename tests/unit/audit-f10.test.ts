import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, resection, type Fixes } from '../../shared/import/read.ts';
import { readSales, resolveColumns, unclearPrice } from '../../shared/import/sales.ts';
import { readXlsx, tabsSheet } from '../../shared/import/xlsx.ts';
import { workbook, type SheetIn, type Value } from '../xlsx.ts';

const open = async (...sheets: SheetIn[]) => {
  const { text, numeric } = tabsSheet((await readXlsx(new Uint8Array(workbook(sheets)))).tabs);
  // As it comes back from a saved draft.
  const s = splitText(text, JSON.parse(JSON.stringify(numeric))); if (!s.ok) throw new Error(s.reason); return s;
};
const one = (...rows: Value[][]) => open({ name: 'Sheet1', rows });
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const read = async (rows: Value[][], fixes: Partial<Fixes> = {}) => readSheet((await one(...rows)).grid, { ...NO_FIXES, ...fixes });
const OILS: Value[][] = [['Olive soap (makes 10)'], ['Ingredient', 'Amount (kg)', 'Cost per kg'], ['Olive oil', 1.125, '8,50 €'], ['Coconut oil', 0.625, '6,20 €'], ['Shea butter', 1.375, '12,40 €']];

describe('F10: numbers stored in an Excel file', () => {
  it('keep their value beside text with decimal commas', async () => {
    // 9.5625 + 3.875 + 17.05 = 30.4875.
    const d = await read(OILS); expect(d.questions).toEqual([]);
    expect(d.recipes[0]!.lines.map((l) => l.amount)).toEqual([1_125_000, 625_000, 1_375_000]);
    expect(two(d.recipes[0]!.batch)).toBe(30.49);
  });
  it('keep their value with a unit or a currency format, and after a note with commas', async () => {
    const d = await read([['Olive soap (makes 10)'], ['Ingredient', 'Amount', 'Cost per kg', 'Notes'], ['Olive oil', { n: 1.125, format: '0.000 "kg"' }, { n: 8.125, format: '"$"0.000' }, '4,6,8 mm links'], ['Lye', '2 kg', { f: 'A1', v: 5.125 }, ''], ['Clay', { n: 0.5, format: '0 "kg"' }, 2, '']]);
    expect(d.questions).toEqual([]); expect(d.recipes[0]!.lines[0]!.amount).toBe(1_125_000);
    // 9.140625 + 10.25 + 1.
    expect(d.recipes[0]!.batch).toBe(20_390_625);
  });
  it('do not vote on the decimal mark of the text cells, or raise a question about it', async () => {
    const s = await one(['Olive soap (makes 10)'], ['Ingredient', 'Amount (g)', 'Cost per kg'], ['Olive oil', '1.500', 2.5], ['Lye', '250,5', 4.2], ['Clay', '100', 3.1]);
    expect(s).toMatchObject({ mark: ',', mixedMarks: false });
    const d = readSheet(s.grid, NO_FIXES); expect(d.questions).toEqual([]);
    expect(d.recipes[0]!.lines[0]!.amount).toBe(1_500_000_000);
    // 3.75 + 1.0521 + 0.31.
    expect(d.recipes[0]!.batch).toBe(5_112_100);
  });
  it('stay put when the maker picks a decimal mark or changes the layout', async () => {
    expect(two((await read(OILS, { mark: ',' })).recipes[0]!.batch)).toBe(30.49);
    const d = await read(OILS); const s = resection(d.grid, d.sections[0]!, 'recipes', d.mark);
    expect(two((await read(OILS, { sections: [s] })).recipes[0]!.batch)).toBe(30.49);
  });
  it('a cell the maker retypes is read as text', async () => {
    const e = await read(OILS, { edits: { '2,1': '1.250' } }); expect(e.recipes[0]!.lines[0]!.amount).toBe(1_250_000_000);
  });
  it('are found again across several sheets and moved columns', async () => {
    const s = await open({ name: 'Fig balm', rows: [['Makes', 10], [], ['Ingredient', 'Amount (kg)', 'Cost per kg'], ['Shea', 1.125, '8,00 €'], ['Lye', 0.5, '6,20 €']] },
      { name: 'Mint balm', rows: [['Makes', 10], ['Ingredient', 'Amount', 'Cost per kg'], ['Wax', '2 kg @ €8,00', null], ['Oil', '1,5 kg', 4.125], ['Clay', '2 kg', 2.375]] });
    expect(s.unpacked).toBe(1);
    const d = readSheet(s.grid, NO_FIXES);
    expect(d.recipes[0]!.lines[0]!.amount).toBe(1_125_000); expect(two(d.recipes[0]!.batch)).toBe(12.1);
    // 16 + 6.1875 + 4.75.
    expect(d.recipes[1]!.batch).toBe(26_937_500);
  });
  it('keep their value in a sales file', async () => {
    const s = await one(['Date', 'Item', 'Price', 'Shipping'], ['2026-03-01', 'Fig candle', 12.125, '4,50'], ['2026-03-02', 'Oak table', '1.250', '5,50']);
    const out = readSales(s.grid, resolveColumns(s.grid).cols, 'mdy', s.mark);
    expect(out.problems).toEqual([]);
    expect(out.orders.map((o) => [o.lines[0]!.price, o.postage])).toEqual([[12_125_000, 4_500_000], [1_250_000_000, 5_500_000]]);
    const t = await one(['Date', 'Item', 'Qty', 'Amount', 'Shipping'], ['2026-03-01', 'Fig candle', 2, 12.125, '4,50']);
    expect(unclearPrice(t.grid, resolveColumns(t.grid).cols, t.mark)?.amount).toBe(12_125_000);
  });
});
