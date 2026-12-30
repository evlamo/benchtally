import type { Rate } from '../engine.ts';
import { M } from '../money.ts';
import type { Role, Section } from './layout.ts';
import { layoutKey, type Draft, type DraftLine, type DraftMaterial, type DraftRecipe } from './read.ts';

// Nothing read from a sheet is saved on a guess. The maker is shown what every column was taken to mean, with one line of their
// own sheet worked out that way, and says whether it is right.

/** Parts of a sheet laid out alike. One answer counts for all of them. */
export interface Layout {
  /** Indexes into the draft's sections, in the order of the sheet. */
  parts: number[];
  /** The columns of the first part that hold anything. Later materials of the same row are left out, since they follow the first. */
  columns: number[];
}

const from = (s: Section): number => s.cols?.[0] ?? 0;
/** Where a column stands among those of its own material, for "Material 1, Qty 1, Material 2, Qty 2". */
const placeInSet = (s: Section, c: number): number => s.sets!.slice(0, c).filter((n) => n === s.sets![c]).length;

/** Every layout that takes part in the recipes, or could. Titles and notes are left out unless nothing was found. `apart` keeps parts laid out alike on their own. */
export function layoutsOf(draft: Draft, apart = false): Layout[] {
  const groups = new Map<string, Layout>();
  draft.sections.forEach((s, i) => {
    if (s.kind === 'ignore' && draft.recipes.length && !s.off && !draft.unread.some((u) => u.section === i)) return;
    const [lo, hi] = s.cols ?? [0, s.roles.length]; const rows = draft.grid.slice(s.start, s.end).filter((_, r) => s.start + r !== s.header);
    const first = s.sets?.find((n) => n !== null);
    const columns = s.roles.flatMap((_, c) => (c >= lo && c < hi && (s.sets?.[c] == null || s.sets[c] === first) && (rows.some((row) => row[c]) || (s.header !== null && draft.grid[s.header]![c])) ? [c] : []));
    if (!columns.length) return;
    const key = JSON.stringify([apart && i, s.kind, layoutKey(draft.grid, s), columns.map((c) => [c - lo, s.roles[c], s.units[c] ?? null])]);
    const same = groups.get(key);
    if (same) same.parts.push(i); else groups.set(key, { parts: [i], columns });
  });
  return [...groups.values()];
}

/** Roles that several columns can share. Any other role belongs to one column at a time. */
const SHARED: Role[] = ['grid', 'delivery', 'note', 'ignore'];

/** Says what a column means, or what its figures are in, for every part laid out like this one. */
export function setColumn(sections: Section[], { parts }: Layout, col: number, change: { role: Role } | { unit: string | null }): Section[] {
  const at = col - from(sections[parts[0]!]!);
  return sections.map(({ doubt, ...s }, i) => {
    if (!parts.includes(i)) return sections[i]!;
    const c = at + from(s); const follows = (x: number) => x === c || (s.sets?.[c] != null && s.sets[x] != null && placeInSet(s, x) === placeInSet(s, c));
    if ('unit' in change) return { ...s, ...(doubt ? { doubt } : {}), units: s.roles.map((_, x) => (follows(x) ? change.unit : s.units[x] ?? null)) };
    const { role } = change; const was = s.roles[c]!;
    // The column that had this meaning takes the old one of the column that has it now, as when two amounts were mixed up.
    const roles = s.roles.map((r, x): Role => (follows(x) ? role : r === role && !SHARED.includes(role) && !s.sets ? was : r));
    const out = (s.out ?? []).filter((x) => x !== c);
    return { ...s, roles, out: role === 'ignore' ? [...out, c] : out, ...(role === 'packPrice' ? { packs: true as const } : {}) };
  });
}

/** One line worked out, with everything needed to say it in words. */
export interface Example { recipe: DraftRecipe; line: DraftLine; material: DraftMaterial; /** The price it was worked out with. */ rate: Rate; /** The sheet only gives a cost, with no amount. */ flat: boolean }

/** Lines of a layout that could be worked out. Those that take part of a pack come first, because they show the most. */
export function examplesOf(draft: Draft, { parts }: Layout, kept: Map<string, Rate>): Example[] {
  const byKey = new Map(draft.materials.map((m) => [m.key, m]));
  const all = draft.recipes.flatMap((recipe) => (recipe.skipped ? [] : recipe.lines.flatMap((line): Example[] => {
    const material = byKey.get(line.material)!; const rate = kept.get(material.key) ?? material.price;
    return line.ok && rate && parts.includes(line.section) ? [{ recipe, line, material, rate, flat: line.amount === M && line.unit === 'each' && line.cells.some((id) => draft.marks[id] === 'lineCost' || draft.marks[id] === 'oneCost') }] : [];
  })));
  const telling = (x: Example) => (x.line.cost > 0 ? 0 : 2) + (x.line.qty === x.rate.qty || (x.line.amount === M && x.line.unit === 'each') ? 1 : 0);
  return all.map((x, i) => ({ x, i })).sort((a, b) => telling(a.x) - telling(b.x) || a.i - b.i).map(({ x }) => x);
}

/** A sheet laid out the way it reads best, with one product to replace. */
export const TEMPLATE = [
  ['Product', 'Makes', 'Material', 'Amount used', 'Unit used', 'Pack price', 'Pack size', 'Pack unit'],
  ['Example candle', '6', 'Wax flakes', '3', 'lb', '32.00', '10', 'lb'],
  ['Example candle', '6', 'Scent oil', '3', 'oz', '24.00', '16', 'oz'],
  ['Example candle', '6', 'Tin', '6', 'each', '36.00', '24', 'each'],
];
