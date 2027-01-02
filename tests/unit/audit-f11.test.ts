import { describe, expect, it } from 'vitest';
import { fixed } from '../../shared/money.ts';
import { counted, readCell, splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet, type Draft } from '../../shared/import/read.ts';

const read = (text: string): Draft => { const s = splitText(text.split('|').join('\t')); if (!s.ok) throw new Error(s.reason); return readSheet(s.grid, NO_FIXES); };
const two = (n: number) => Number(fixed(n, 2).replace(/,/g, ''));
const kinds = (d: Draft) => [...new Set(d.questions.map((q) => q.kind))];
const sheet = (head: string, ...rows: string[]) => `Linen shirt (makes 1)\nMaterial|${head}|Pack size|Pack price\n${rows.join('\n')}`;
const cell = (t: string) => counted(t, readCell(t, '.'));

describe('F11: measures that are not written the usual way', () => {
  it('a gross, a hundred and a thousand are that many pieces', () => {
    const d = read(sheet('Amount used', 'Buttons|12 pcs|1 gross|$14.40', 'Snaps|4 pcs|5 hundred|$10.00', 'Tags|2 pcs|100 pcs|$5.00'));
    expect(kinds(d)).toEqual([]); expect(two(d.recipes[0]!.batch)).toBe(1.38);
    // 20 at 0.05 and 10 at 0.10.
    const e = read(sheet('Amount used', 'Beads|20 pcs|2 thousand|$100.00', 'Pins|10 pcs|1 gross pins|$14.40'));
    expect(kinds(e)).toEqual([]); expect(two(e.recipes[0]!.batch)).toBe(2);
  });
  it('other spellings of liters and centiliters are volumes', () => {
    // 500 ml of 2000 for 4.00, 100 ml of 750 for 15.00, 10 ml of 100 for 10.00.
    const d = read(sheet('Amount used (ml)', 'Water|500|2 ltrs|$4.00', 'Alcohol|100|75 cl|$15.00', 'Oil|10|100 ml|$10.00'));
    expect(kinds(d)).toEqual([]); expect(two(d.recipes[0]!.batch)).toBe(4);
    expect(readCell('5 dl', '.')).toMatchObject({ kind: 'amount', n: 500_000_000, unit: 'ml' });
    expect(readCell('$20.00 per 50 cl', '.')).toEqual({ kind: 'rate', n: 20_000_000, per: 500_000_000, unit: 'ml' });
    expect(readCell('2 gals', '.')).toMatchObject({ unit: 'gal' }); expect(readCell('3 tblsp', '.')).toMatchObject({ unit: 'tbsp' }); expect(readCell('4 mtrs', '.')).toMatchObject({ unit: 'm' });
  });
  it('packs written as a multiple of pieces are multiplied', () => {
    // 12 of 100 for 10.00 and 4 of 60 for 12.00.
    const d = read(sheet('Amount used', 'Buttons|12 pcs|5 x 20 pcs|$10.00', 'Snaps|4 pcs|3 x 20 sheets|$12.00'));
    expect(kinds(d)).toEqual([]); expect(two(d.recipes[0]!.batch)).toBe(2);
  });
  it('an unknown measure, a multiplier or a container is left unread and asked about', () => {
    for (const t of ['2 tons', '10 sq ft', '3 reams', '5 million', '2 k', '4 times', '2 buckets', '3 pails', '2 containers', '6 sacks', '10 percent', '45 minutes']) expect(cell(t), t).toEqual({ kind: 'text' });
    const d = read(sheet('Amount used', 'Clay|2 kg|2 tons|$400.00', 'Glaze|1 kg|5 kg|$50.00'));
    expect(kinds(d)).toEqual(['price']); expect(d.questions[0]).toMatchObject({ key: 'clay', cost: 400_000_000 });
    expect(cell('100 sheets')).toMatchObject({ kind: 'amount', n: 100_000_000, unit: 'each' });
  });
  it('a guessed count never overrides the unit in the heading', () => {
    const d = read(sheet('Amount used (ml)', 'Water|500|2 blorps|$4.00', 'Oil|10|100 ml|$10.00'));
    expect(d.recipes[0]!.lines[0]).toMatchObject({ unit: 'ml', ok: false }); expect(kinds(d)).toEqual(['price']);
    // A count that is written out still does.
    const e = read(sheet('Amount used (g)', 'Wax|500|1 kg|$8.00', 'Charms|4|10 pcs|$5.00'));
    expect(kinds(e)).toEqual([]); expect(two(e.recipes[0]!.batch)).toBe(6);
  });
});
