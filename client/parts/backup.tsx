import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Found, Opened, Own } from '../../backend/restore.ts';
import { listed } from '../../shared/recipe.ts';
import { ApiFail } from '../api.ts';
import { ownShop, readBackup, useBackup as putBackup } from '../desk.ts';
import { forgetTyping } from '../drafts.ts';
import { useStore } from '../store.tsx';
import { count, dayText, Dialog, SaveError, useSave, useToast } from './ui.tsx';

const said = (f: Pick<Found, 'recipes' | 'sales' | 'newest'>): string => `${count(f.recipes, 'recipe')} and ${count(f.sales, 'sale')}. ${f.newest ? `Its last entry is from ${dayText(f.newest)}` : 'No batch, sale or purchase is recorded in it yet'}`;

/** Said when a file is opened and beside the year, as such a year is locked with other numbers than on the day it was locked. */
export const reworkedNote = (years: number[], inconsistent = false): string => inconsistent
  ? 'The locked figures for ' + listed(years.map(String)) + ' do not add up or cannot be read. The page shows totals worked out again from the entries instead.'
  : `The older JSON file this shop came from did not hold the locked figures of ${listed(years.map(String))}. They were worked out again and can differ from what you locked. A .db backup from back then has them.`;

/** Opens a saved shop. Says what is in it, and asks before it takes the place of the one that is saved here at that moment. */
export function OpenBackup({ row }: { row?: boolean }) {
  const { refresh } = useStore();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<{ from: Opened; own: Own | null } | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const close = () => { found?.from.db.close(); setFound(null); save.setError(null); };
  const read = (file: File) => save.run(async () => {
    const own = await ownShop();
    try { const from = await readBackup(file); setPick(from.shops[0]!.id); setFound({ from, own }); } catch (e) { throw new ApiFail('backup', e instanceof Error ? e.message : 'That file could not be read.'); }
  });
  const use = () => save.run(async () => {
    const { from, own } = found!;
    if (!await putBackup(from, from.shops.find((s) => s.id === pick)!, own)) {
      setFound({ from, own: await ownShop() });
      throw new ApiFail('asked', 'Your shop changed just now, so nothing was replaced. Look again.');
    }
    forgetTyping(own?.mark);
    setFound(null);
    await refresh();
    await go('/bench');
    toast('Backup opened.');
  });
  const choose = () => input.current?.click();
  const shops = found?.from.shops ?? []; const own = found?.own;
  return (
    <>
      {row
        ? <button type="button" className="rowlink" disabled={save.busy} onClick={choose}><span className="name">Open a backup</span><span className="small quiet">Also opens files from older versions</span></button>
        : <button type="button" className="btn plain" disabled={save.busy} onClick={choose}>Open a backup</button>}
      <input ref={input} type="file" hidden accept=".db,.json,.sqlite" aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
      {!found && <SaveError error={save.error} />}
      {found && (
        <Dialog title="Open this backup?" loose onClose={close} foot={<><button type="button" className={own ? 'btn danger' : 'btn'} disabled={save.busy} onClick={use}>{own ? 'Replace my shop' : 'Open'}</button><button type="button" className="btn plain" onClick={close}>Cancel</button></>}>
          {shops.length === 1
            ? <p><span className="strong wrap-any">{shops[0]!.name}</span> has {said(shops[0]!)}.</p>
            : <fieldset className="choice"><legend className="label">This file holds more than one shop. Pick one.</legend>{shops.map((s) => <label key={s.id} className="check"><input type="radio" name="shop" checked={pick === s.id} onChange={() => setPick(s.id)} /><span><span className="strong wrap-any">{s.name}</span><br /><span className="small quiet">{said(s)}</span></span></label>)}</fieldset>}
          {found.from.legacy && <p className="note">This old JSON file lacks import history, the order of entries on a day and how sales used stock. Check stock and costs. Order numbers help spot repeats, even on sales typed by hand. Sales without numbers can count twice if imported again. Use a .db backup instead if available.</p>}
          {found.from.inconsistent.length > 0 && <p className="note">{reworkedNote(found.from.inconsistent, true)}</p>}
          {found.from.changed > 0 && <p className="note">{count(found.from.changed, 'sale has', 'sales have')} a different cost than before. This kind of file leaves out how each batch was costed. A .db backup keeps everything.</p>}
          {found.from.reworked.length > 0 && <p className="note">{reworkedNote(found.from.reworked)}</p>}
          {own && <p>It takes the place of <span className="strong wrap-any">{own.name}</span>, with {said(own)}. Save a backup of that first if you want to keep it.</p>}
          <SaveError error={save.error} />
        </Dialog>)}
    </>
  );
}
