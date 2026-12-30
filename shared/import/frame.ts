import { M } from '../money.ts';
import { isName, isNumeric, type Cell, type Grid } from './grid.ts';
import { headingRole, MADE } from './headings.ts';
import { MAKES_ROW, PIECES_ROW, scaleOf, SELLS_ROW, TOTAL } from './layout.ts';
import { BOUGHT } from './sums.ts';

// What a row is can often be told from where it stands and from the sheet's own sums, before any column is read.
// A name whose figure is what the lines under it add up to is their product, whatever the columns are called.
// Settling that here, cell by cell, means the reader that follows only ever meets a name on a row of its own.

const coin = (c: Cell | undefined): number | null => (c?.kind === 'money' ? c.n : null);
const whole = (c: Cell | undefined): number | null => (c?.kind === 'number' && c.n >= M && c.n % M === 0 ? c.n / M : null);

interface Head { row: number; /** Where its total stands, and where its count does. */ total: number; count: number; /** One past its last line. */ end: number }

/** A name with one sum of money beside it, a whole number, or both. Gives the columns of both, -1 for the one that is missing. */
function headAt(row: string[], cells: Cell[]): { total: number; count: number } | null {
  const [name, ...rest] = cells.flatMap((c, i) => (c.kind === 'empty' ? [] : [i]));
  if (name === undefined || !isName(cells[name]!) || !rest.length || rest.length > 2 || [TOTAL, MAKES_ROW, SELLS_ROW].some((re) => re.test(row[name]!))) return null;
  const total = rest.find((i) => coin(cells[i]) !== null) ?? -1; const count = rest.find((i) => whole(cells[i]) !== null) ?? -1;
  return rest.length === (total >= 0 ? 1 : 0) + (count >= 0 ? 1 : 0) ? { total, count } : null;
}

/**
 * "Sol candle, 6, , $9.00" over lines that come to $9.00, then "Fern candle, 4, , $5.00" over its own: products with their totals beside their names.
 * One alone is a product when it has a count beside it or its name is not a thing people buy, as "Oils, , $6.00" over the oils is a group.
 * Names with a count and no total are products only when the sheet shows it another way.
 */
function heads(grid: Grid, cells: Cell[][]): Head[] {
  const out: Head[] = []; let run: Head[] = []; const bought = (r: number) => BOUGHT.test(grid[r]!.find(Boolean)!);
  const shaped = (r: number) => (grid[r]?.some(Boolean) ? headAt(grid[r]!, cells[r]!) : null); const totalled = (r: number) => (shaped(r)?.total ?? -1) >= 0;
  const close = () => { if (run.length > 1 || !run.some((h) => bought(h.row) && h.count < 0)) out.push(...run); run = []; };
  for (let r = 0; r < grid.length;) {
    const head = totalled(r) ? shaped(r) : null; let sum = 0; let lines = 0; let k = r + 1;
    const met = () => lines > 0 && Math.abs(sum - coin(cells[r]![head!.total])!) <= 5_100 * lines;
    for (; head && k < grid.length && isName(cells[k]!.find((c) => c.kind !== 'empty') ?? { kind: 'empty' }) && !TOTAL.test(grid[k]!.find(Boolean)!); k++) {
      const paid = coin(cells[k]![head.total]);
      // The next product begins where this one's lines have come to its total.
      if (paid === null || (met() && lines > 1 && totalled(k))) break;
      sum += paid; lines++;
    }
    if (head && met() && (lines > 1 || !totalled(r + 1))) { run.push({ row: r, ...head, end: k }); r = k; } else { close(); r++; }
  }
  close();
  // A product whose own total is off still stands where products stand: right before or after a proven one, over lines of its own. Its total is asked about.
  const line = (r: number, c: number) => !!grid[r]?.some(Boolean) && !totalled(r) && coin(cells[r]![c]) !== null && !TOTAL.test(grid[r]!.find(Boolean)!);
  for (let i = 0; i < out.length; i++) {
    const { row, total, end } = out[i]!; let up = row - 1; let down = end + 1;
    while (line(up, total)) up--;
    while (line(down, total)) down++;
    for (const [r, e] of [[up, row], [end, down]] as const) {
      const fits = e > r + 1 && shaped(r)?.total === total && !bought(r) && !out.some((h) => h.row === r) && (r === end || !line(r - 1, total) || out.some((h) => h.end === r));
      if (fits) out.push({ row: r, ...shaped(r)!, end: e });
    }
  }
  if (out.length) return out;
  // Without totals, names with only a count beside them are products when a line comes again under each: no recipe lists its wax twice.
  const bare = grid.flatMap((_, r) => (shaped(r)?.total === -1 ? [r] : []));
  const under = bare.map((r) => { const names: string[] = []; for (let k = r + 1; grid[k]?.some(Boolean) && !bare.includes(k) && cells[k]!.some((c) => c.kind === 'money'); k++) names.push(grid[k]!.find(Boolean)!.toLowerCase()); return names; });
  const again = under.every((names, i) => names.some((n) => under.some((other, j) => j !== i && other.includes(n))));
  // Under a recipe that says how many it makes, such a name is a step or a layer of it.
  const sized = cells.some((row) => row.some((c) => c.kind === 'makes'));
  return bare.length > 1 && again && !sized ? bare.map((r) => ({ row: r, ...shaped(r)!, end: r })) : [];
}

/**
 * "Item, Ash candle, Elm candle" over plain numbers: costs or amounts? A total row that adds them up, written in cents or called a cost, says costs.
 * So does a whole sheet with no money sign, no unit and every figure in cents. Gives the cells that are money after all.
 */
function plainCosts(grid: Grid, cells: Cell[][]): [number, number][] {
  const out: [number, number][] = []; const signs = cells.some((row) => row.some((c) => ['money', 'rate', 'amount'].includes(c.kind)));
  for (let h = 0; h < grid.length; h++) {
    const at = cells[h]!.flatMap((c, i) => (c.kind === 'empty' ? [] : [i])); const [side, ...cols] = at;
    const names = cols.every((c) => isName(cells[h]![c]!) && !scaleOf(grid[h]![c]!) && [undefined, 'product'].includes(headingRole(grid[h]![c]!)?.role));
    if (side === undefined || cols.length < 2 || !names || !isName(cells[h]![side]!)) continue;
    let end = h + 1; while (end < grid.length && grid[end]!.some(Boolean)) end++;
    const body = Array.from({ length: end - h - 1 }, (_, i) => h + 1 + i); const label = (r: number) => grid[r]![side]!;
    const isFact = (r: number) => [MAKES_ROW, PIECES_ROW, SELLS_ROW, MADE].some((re) => re.test(label(r)));
    const total = body.find((r) => TOTAL.test(label(r)) && !isFact(r)); const lines = body.filter((r) => r !== total && !isFact(r) && (total === undefined || r < total));
    const plain = (r: number) => isName(cells[r]![side]!) && cells[r]!.every((c, i) => i === side || (cols.includes(i) ? c.kind === 'number' || c.kind === 'empty' : c.kind === 'empty')) && cols.some((c) => cells[r]![c]!.kind === 'number');
    const cents = (r: number) => cols.every((c) => !grid[r]![c] || /^\d*[.,]\d\d$/.test(grid[r]![c]!));
    const n = (r: number, c: number) => { const x = cells[r]![c]!; return x.kind === 'number' ? x.n : 0; };
    if (lines.length < 2 || !lines.every(plain)) continue;
    // A total that is off but written in cents and called a cost is still a total of costs. It is asked about later.
    const adds = total !== undefined && cols.every((c) => Math.abs(lines.reduce((a, r) => a + n(r, c), 0) - n(total, c)) <= 15_000);
    const inCents = [...lines, ...(total === undefined ? [] : [total])].every(cents); const worded = total !== undefined && /cost|material|spen[dt]/i.test(label(total));
    if (total === undefined ? signs || !inCents : !plain(total) || !(adds ? inCents || worded : inCents && worded)) continue;
    for (const r of total === undefined ? lines : [...lines, total]) for (const c of cols) if (cells[r]![c]!.kind === 'number') out.push([r, c]);
    h = end - 1;
  }
  return out;
}

/** The cells with what their place and the sheet's sums say about them. */
export function frame(grid: Grid, cells: Cell[][]): Cell[][] {
  const found = cells.some((row) => row.filter(isNumeric).length > 1) ? heads(grid, cells) : []; const costs = plainCosts(grid, cells);
  if (!found.length && !costs.length) return cells;
  const out = cells.map((row) => [...row]);
  for (const [r, c] of costs) out[r]![c] = { kind: 'money', n: (cells[r]![c] as { n: number }).n };
  for (const h of found) {
    if (h.total >= 0) out[h.row]![h.total] = { kind: 'fact', role: 'total', n: coin(cells[h.row]![h.total])! };
    if (h.count >= 0) out[h.row]![h.count] = { kind: 'makes', n: whole(cells[h.row]![h.count])!, maybe: true };
  }
  return out;
}
