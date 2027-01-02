import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { headingRole } from '../../shared/import/layout.ts';
import { NO_FIXES, readSheet, type Draft } from '../../shared/import/read.ts';

const read = (text: string): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, NO_FIXES); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const bracelet = (head: string) => `Charm bracelet (makes 10)\nMaterial|${head}|Cost per m\nChain|18|$6.00\nCord|25|$1.50\nRibbon|10|$2.00`;

describe('F8: the unit in a heading for the amount in one product', () => {
  it('is the unit written in brackets', () => {
    for (const head of ['Amount per bracelet (cm)', 'Qty per bracelet (cm)', 'Per bracelet (in cm)', 'Amount for one bracelet (cm)', 'Amount per bracelet [cm]']) {
      const d = read(bracelet(head)); expect(kinds(d), head).toEqual([]);
      // 1.8 m at 6.00, 2.5 m at 1.50 and 1 m at 2.00.
      expect(two(d.recipes[0]!.batch), head).toBe(16.55);
      expect(d.recipes[0]!.lines[0]).toMatchObject({ amount: 180_000_000, unit: 'cm' });
    }
  });
  it('is a measure written before "per"', () => {
    for (const head of ['cm per bracelet', 'Centimeters per bracelet']) {
      const d = read(bracelet(head)); expect(kinds(d), head).toEqual([]); expect(two(d.recipes[0]!.batch), head).toBe(16.55);
    }
  });
  it('is not guessed to be pieces from the word "qty"', () => {
    expect(headingRole('Qty per bracelet')).toEqual({ role: 'amount', unit: null });
    const d = read('Charm bracelet (makes 10)\nMaterial|Qty per bracelet|Cost per kg\nChain|18|$6.00\nCord|25|$1.50\nRibbon|10|$2.00');
    expect(kinds(d)).toEqual(['amountUnit']);
  });
  it('still counts pieces when nothing names a unit', () => {
    const d = read('Charm bracelet (makes 10)\nMaterial|Qty per bracelet|Unit price\nCharm|3|$0.50\nClasp|1|$0.25');
    expect(kinds(d)).toEqual([]); expect(two(d.recipes[0]!.batch)).toBe(17.5);
  });
});
