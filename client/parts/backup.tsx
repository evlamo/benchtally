import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Found, Opened } from '../../backend/restore.ts';
import { ApiFail } from '../api.ts';
import { readBackup, useBackup as putBackup } from '../desk.ts';
import { forgetTyping } from '../drafts.ts';
import { useStore } from '../store.tsx';
import { count, Dialog, SaveError, useSave, useToast } from './ui.tsx';

const said = (f: Found): string => `${count(f.recipes, 'recipe')} and ${count(f.sales, 'sale')}`;

/** Opens a saved shop. Says what is in it, and asks before it takes the place of the one that is here. */
export function OpenBackup({ row }: { row?: boolean }) {
  const { load, refresh } = useStore();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Opened | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const own = load.status === 'ready' && load.state.mine;
  const close = () => { found?.db.close(); setFound(null); save.setError(null); };
  const read = (file: File) => save.run(async () => {
    try { const f = await readBackup(file); setPick(f.shops[0]!.id); setFound(f); } catch (e) { throw new ApiFail('backup', e instanceof Error ? e.message : 'That file could not be read.'); }
  });
  const use = () => save.run(async () => {
    await putBackup(found!, found!.shops.find((s) => s.id === pick)!);
    forgetTyping();
    setFound(null);
    await refresh();
    toast('Backup opened.');
    await go('/bench');
  });
  const choose = () => input.current?.click();
  return (
    <>
      {row
        ? <button type="button" className="rowlink" disabled={save.busy} onClick={choose}><span className="name">Open a backup</span><span className="small quiet">Also opens files from older versions</span></button>
        : <button type="button" className="btn plain" disabled={save.busy} onClick={choose}>Open a backup</button>}
      <input ref={input} type="file" hidden accept=".db,.json,.sqlite" aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void read(f); }} />
      {!found && <SaveError error={save.error} />}
      {found && (
        <Dialog title="Open this backup?" onClose={close} foot={<><button type="button" className={own ? 'btn danger' : 'btn'} disabled={save.busy} onClick={use}>{own ? 'Replace my shop' : 'Open'}</button><button type="button" className="btn plain" onClick={close}>Cancel</button></>}>
          {found.shops.length === 1
            ? <p><span className="strong wrap-any">{found.shops[0]!.name}</span> has {said(found.shops[0]!)}.</p>
            : <fieldset className="choice"><legend className="label">This file holds more than one shop. Pick one.</legend>{found.shops.map((s) => <label key={s.id} className="check"><input type="radio" name="shop" checked={pick === s.id} onChange={() => setPick(s.id)} /><span><span className="strong wrap-any">{s.name}</span><br /><span className="small quiet">{said(s)}</span></span></label>)}</fieldset>}
          {found.changed > 0 && <p className="note">{count(found.changed, 'sale has', 'sales have')} a slightly different cost than before. This kind of file leaves out how each batch was costed. A .db backup keeps everything.</p>}
          {own && <p>It takes the place of the shop you have now. Save a backup of that first if you want to keep it.</p>}
          <SaveError error={save.error} />
        </Dialog>)}
    </>
  );
}
