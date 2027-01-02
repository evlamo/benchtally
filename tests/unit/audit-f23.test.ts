import { describe, expect, it } from 'vitest';
import { splitText } from '../../shared/import/grid.ts';
import { readSales, resolveColumns, salesMark } from '../../shared/import/sales.ts';
import { readXlsx, tabsSheet } from '../../shared/import/xlsx.ts';
import { workbook } from '../xlsx.ts';

const load = (text: string) => { const s = splitText(text); if (!s.ok) throw new Error(s.reason); return s.grid; };
const look = (text: string) => { const grid = load(text); const { cols } = resolveColumns(grid); const m = salesMark(grid, cols); return { ...m, prices: readSales(grid, cols, 'mdy', m.mark).orders.map((o) => o.lines[0]!.price) }; };

describe('F23: the decimal mark of a sales file', () => {
  it('is found behind a currency code', () => {
    expect(look('Date;Item;Price\n2026-03-01;Oak table;EUR 1.250\n2026-03-02;Fig candle;EUR 12,50').prices).toEqual([1_250_000_000, 12_500_000]);
    expect(look('Date;Item;Price\n2026-03-01;Oak table;1.250 €\n2026-03-02;Fig candle;12,50 €').prices).toEqual([1_250_000_000, 12_500_000]);
    expect(look('Date;Item;Price;Discount\n2026-03-01;Oak table;1.250;-EUR 2,50').prices).toEqual([1_250_000_000]);
  });
  it('comes only from the columns of money and quantity that are used', () => {
    const m = look('Date;Order ID;Item;Price;Weight\n2026-03-01;1,5;2,5 kg wax;1.250;3,5\n2026-03-02;1,6;3,5 kg wax;12.50;4,5');
    expect(m).toMatchObject({ mark: '.', unclear: null }); expect(m.prices).toEqual([1_250_000, 12_500_000]);
    expect(look('Date;Item;Price;Weight\n2026-03-01;Oak table;1,250;3,5').prices).toEqual([1_250_000_000]);
    const grid = load('Date;Item;Price;Other\n2026-03-01;Oak table;1.250;3,5');
    expect(salesMark(grid, { date: 0, product: 1, price: 2, postage: 3 }).mark).toBe(',');
  });
  it('is asked about when the amounts disagree and one could be read both ways', () => {
    expect(look('Date;Item;Price\n2026-03-01;Oak table;1.250\n2026-03-02;Fig candle;12,50\n2026-03-03;Pine candle;9.50').unclear).toEqual({ text: '1.250', point: 1_250_000, comma: 1_250_000_000, money: true });
    expect(look('Date;Item;Qty;Price\n2026-03-01;Beads;1,250;2,50\n2026-03-02;Fig candle;1;9.50').unclear).toEqual({ text: '1,250', point: 1_250_000_000, comma: 1_250_000, money: false });
  });
  it('is not asked about when every amount can only be read one way', () => {
    expect(look('Date;Item;Price\n2026-03-02;Fig candle;12,50\n2026-03-03;Pine candle;9.50').unclear).toBeNull();
  });
  it('leaves out numbers an Excel file stored', async () => {
    const { text, numeric } = tabsSheet((await readXlsx(new Uint8Array(workbook([{ name: 'Sheet1', rows: [['Date', 'Item', 'Price', 'Shipping'], ['2026-03-01', 'Oak table', '1.250', '2,50'], ['2026-03-02', 'Fig candle', 9.5, 1.125]] }])))).tabs);
    const s = splitText(text, numeric); if (!s.ok) throw new Error(s.reason);
    expect(salesMark(s.grid, resolveColumns(s.grid).cols)).toEqual({ mark: ',', unclear: null });
  });
});
