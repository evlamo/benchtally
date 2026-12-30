import { nameKey } from '../shared/import/names.ts';
import { plain } from '../shared/money.ts';
import type { Recipe, State } from '../shared/types.ts';
import { today } from './api.ts';

// A recipe being typed is kept in the browser until it is saved or thrown away.

export interface LineEdit { key: number; itemId: string; name: string; amount: string; unit: string; price: string; size: string; priceUnit: string; packByHand?: boolean }
export interface Form { name: string; makes: string; minutes: string; price: string; waste: string; postage: string; fee: string; note: string; lines: LineEdit[] }
/** `base` is the form before anything was typed, and `mark` the saved recipe it came from, so one changed somewhere else can be noticed. */
interface Kept { form: Form; base: string; mark?: string | undefined }
/** What is being written: a recipe's id, "new", or "copy-" and the id it started from. */
export type Slot = number | 'new' | `copy-${number}`;

type Known = Pick<State, 'shop' | 'fees' | 'items'>;
let nextKey = 0;
export const blankLine = (s: Known): LineEdit => {
  // No unit is chosen for the maker: beads are not ounces. Picking a material sets its own unit.
  return { key: ++nextKey, itemId: s.items.some((i) => i.kind === 'material' && !i.archived) ? '' : 'new', name: '', amount: '', unit: '', price: '', size: '', priceUnit: '' };
};
export function formOf(s: Known, r?: Recipe, copy = false): Form {
  const lines = r?.lines.map((l) => ({ ...blankLine(s), itemId: String(l.itemId), amount: plain(l.amount, 6), unit: l.unit })) ?? [];
  return {
    name: r && !copy ? r.name : '', makes: r ? String(r.makes) : '', minutes: r?.minutes ? plain(r.minutes, 2) : '', price: r?.price == null ? '' : plain(r.price, 2),
    waste: r?.waste ? plain(r.waste * 100, 2) : '', postage: r?.postage ? plain(r.postage, 2) : '',
    fee: String((r ? r.feeId : s.fees.find((f) => f.isDefault)?.id) ?? ''), note: r && !copy ? r.note : '', lines: lines.length ? lines : [blankLine(s)],
  };
}
/** The form as text, without the keys that only the screen uses. */
export const textOf = (f: Form): string => JSON.stringify({ ...f, lines: f.lines.map(({ key: _, ...l }) => l) });

/** The fields that say something different in the second form. */
export const changedIn = (from: Form, to: Form): (keyof Form)[] => {
  const [a, b] = [from, to].map((f) => JSON.parse(textOf(f)) as Form) as [Form, Form];
  return (Object.keys(b) as (keyof Form)[]).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
};

/** `shop` is the mark of a shop everywhere below: a number could belong to another shop later. */
const prefix = (shop: string) => `bt-recipe-${shop}-`;
const read = (key: string): Kept | null => {
  try { const k = JSON.parse(localStorage.getItem(key) ?? 'null') as Kept | null; return k && Array.isArray(k.form?.lines) ? k : null; } catch { return null; }
};
export const dropDraft = (shop: string, slot: Slot): void => { try { localStorage.removeItem(prefix(shop) + slot); } catch { /* storage is off */ } };
/** False when the browser could not keep it, because storage is full or off. */
export function keepDraft(shop: string, slot: Slot, form: Form, base: string, mark?: string): boolean {
  if (textOf(form) === base) { dropDraft(shop, slot); return true; }
  try { localStorage.setItem(prefix(shop) + slot, JSON.stringify({ form, base, mark })); return true; } catch { return false; }
}
export function findDraft(s: Known, slot: Slot): Kept | null {
  const kept = read(prefix(s.shop.mark) + slot);
  if (!kept) return null;
  const materials = s.items.filter((i) => i.kind === 'material' && !i.archived);
  const lines = kept.form.lines.map((l) => {
    // A new material may have been saved just before the page closed. One that was deleted has to be picked again.
    const saved = l.itemId === 'new' && l.name.trim() ? materials.find((m) => nameKey(m.name) === nameKey(l.name)) : undefined;
    const gone = l.itemId !== 'new' && l.itemId !== '' && !s.items.some((i) => String(i.id) === l.itemId);
    return { ...l, key: ++nextKey, itemId: saved ? String(saved.id) : gone ? '' : l.itemId };
  });
  return { base: kept.base, mark: kept.mark, form: { ...kept.form, lines } };
}
/** New recipes and copies that were started and never saved. */
export function openDrafts(shop: string): { slot: Slot; name: string }[] {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(`${prefix(shop)}new`) || k.startsWith(`${prefix(shop)}copy-`))
      .flatMap((k) => { const d = read(k); return d ? [{ slot: k.slice(prefix(shop).length) as Slot, name: d.form.name.trim() }] : []; });
  } catch { return []; }
}

/** Anything half typed, and the day of the last backup, goes with the shop it was for. */
export function forgetTyping(mark: string | undefined): void {
  try { for (const k of Object.keys(localStorage)) if (mark && k.startsWith('bt-') && k.includes(mark)) localStorage.removeItem(k); } catch { /* storage is off */ }
}
const backupKey = (mark: string) => `bt-backup-${mark}`;
export const lastBackup = (mark: string): string | null => { try { return localStorage.getItem(backupKey(mark)); } catch { return null; } };
export const markBackup = (mark: string): void => { try { localStorage.setItem(backupKey(mark), today()); } catch { /* storage is off */ } };
