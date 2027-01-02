import { useMemo, useState } from 'react';
import type { Grid } from '../../shared/import/grid.ts';
import { salesMark, type SaleColumns } from '../../shared/import/sales.ts';
import { fixed, type DecimalMark } from '../../shared/money.ts';
import { useShop } from '../store.tsx';

/** The decimal mark of the chosen columns, and the question to show while the file uses both. */
export function useSalesMark(grid: Grid, cols: SaleColumns) {
  const s = useShop(); const [said, say] = useState<DecimalMark | null>(null);
  const { mark, unclear } = useMemo(() => salesMark(grid, cols), [grid, cols]);
  const show = (n: number) => (unclear?.money ? s.$(n) : fixed(n, 2).replace(/\.?0+$/, ''));
  const ask = unclear && <div className="note stack-s wrap-any" data-testid="ask-mark">
    <p>Some amounts use a point and some use a comma. What does "{unclear.text}" mean?</p>
    <div className="row">{([['.', unclear.point], [',', unclear.comma]] as const).map(([m, n]) => <button key={m} type="button" aria-pressed={said === m} className={said === m ? 'btn' : 'btn plain'} onClick={() => say(m)}>{show(n)}</button>)}</div>
  </div>;
  return { mark: (unclear && said) || mark, open: !!unclear && !said, ask };
}
