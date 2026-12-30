/** Spells a value out the same way whatever order its keys are in, so two entries can be compared. */
const spell = (v: unknown): string => JSON.stringify(v ?? null, (_, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export interface Merged<T> {
  /** The entry to save. Where both changed the same thing, it holds the one asked for. */
  entry: T;
  /** Fields somebody else changed that this edit left alone. */
  kept: string[];
  /** Fields both changed, to different things. */
  clash: string[];
}

/**
 * Puts one person's edit on top of what has been saved since they opened it.
 * `was` is the entry as they saw it, `mine` is what they send, and `now` is what is saved.
 * Only what they changed is written, so a form left open in another tab never undoes a later change.
 */
export function mergeEdit<T extends object>(was: Partial<T>, mine: Partial<T>, now: T, settle: 'mine' | 'saved' = 'saved'): Merged<T> {
  const out: Merged<T> = { entry: { ...now }, kept: [], clash: [] };
  for (const key of Object.keys(mine) as (keyof T & string)[]) {
    // A fee is either a set or a typed amount. The two are one choice.
    if (key === 'feeId') continue;
    const keys = (key === 'fee' ? ['feeId', 'fee'] : [key]) as (keyof T)[];
    const of = (e: Partial<T>) => spell(keys.map((k) => e[k]));
    const [then, sent, saved] = [of(was), of(mine), of(now)];
    if (sent === saved) continue;
    if (sent === then) { out.kept.push(key); continue; }
    if (saved !== then) out.clash.push(key);
    if (saved === then || settle === 'mine') for (const k of keys) out.entry[k] = mine[k]!;
  }
  return out;
}
