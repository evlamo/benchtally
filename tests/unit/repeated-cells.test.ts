import { expect, test, vi } from 'vitest';
import * as grid from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../../shared/import/read.ts';
import { findSums } from '../../shared/import/sums.ts';

test('a total below many products is checked once per column, without losing uncertain rows', () => {
  for (const total of [3, 6]) {
    const rows = Array.from({ length: 99 }, (_, i) => [`Bar ${Math.floor(i / 3)}`, ['Clay', 'Oil', 'Other'][i % 3]!, `$${1 + i % 3}`]);
    const last = ['', 'Total', `$${total}`]; rows.push(last);
    const cells = rows.map(row => row.map(t => grid.readCell(t, '.')));
    let reads = 0;
    Object.defineProperty(rows, 99, { get() { reads++; return last; } });
    const result = findSums(rows, cells, {});
    expect(result.maybe.map(q => q.row)).toEqual(Array.from({ length: 32 }, (_, i) => i * 3 + 2));
    expect(result.grid[98]![1]).toBe(total === 3 ? 'Total' : 'Other');
    expect(reads).toBeLessThanOrEqual(3); // main pass, column scan and possibly a copy
  }
});

test('S36: repeated cells are parsed once per sheet, but every line still counts', () => {
  const rows = [['Product', 'Material', 'Amount', 'Pack size', 'Pack price']];
  const totals: number[] = [];
  for (let i = 0; rows.length < 5000; i++) {
    const bar = Math.floor(i / 5); const oz = 1 + i % 9; const price = 4 + i % 40;
    rows.push([`Bar ${bar}`, `Oil ${i % 40}`, `${oz} oz`, '1 lb', `$${price}.00`]);
    totals[bar] = (totals[bar] ?? 0) + oz * price * 1_000_000 / 16;
  }
  const parse = vi.spyOn(grid, 'readCell');
  try {
    const d = readSheet(rows, NO_FIXES);
    expect(d.materials).toHaveLength(40);
    expect(d.recipes.map(r => r.batch)).toEqual(totals);
    expect(parse.mock.calls.filter(([text]) => text === '1 lb')).toHaveLength(1);
  } finally { parse.mockRestore(); }
});
