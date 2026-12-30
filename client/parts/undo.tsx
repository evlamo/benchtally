import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { useShop } from '../store.tsx';
import { count, dayText, Dialog, SaveError, useSave, useToast } from './ui.tsx';

/** The last import of a kind, with a way to undo it that first says what goes. */
function LastImport({ id, said, children }: { id: number; said: string; children: ReactNode }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [ask, setAsk] = useState(false);
  const undo = () => save.run(async (key) => { await api.send('POST', `/imports/${id}/undo`, {}, key); setAsk(false); await s.refresh(); toast('Import undone. Everything it added is gone.'); });
  const close = () => { setAsk(false); save.setError(null); };
  return (
    <div className="note stack-s" data-testid="last-import"><p>{said}</p><div><button type="button" className="link" onClick={() => setAsk(true)}>Undo that import</button></div>
      {ask && <Dialog title="Undo that import?" onClose={close} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={undo}>Undo the import</button><button type="button" className="btn plain" onClick={close}>Keep it</button></>}>{children}<p>This can't be taken back.</p><SaveError error={save.error} /></Dialog>}
    </div>
  );
}

export function LastRecipes() {
  const last = useShop().lastImport;
  if (!last) return null;
  const { recipes: n, changed } = last; const one = n === 1;
  return (
    <LastImport id={last.id} said={`Your last import was on ${dayText(last.date)}${n ? `. ${count(n, 'recipe')} from it ${one ? 'is' : 'are'} still here` : ''}.`}>
      <p>{n ? `${count(n, 'recipe goes', 'recipes go')}, and the materials that came with ${one ? 'it' : 'them'}.` : 'The materials that came with it go.'}</p>
      {n > 0 && changed !== 0 && <p className="note">{changed === null ? `Anything you changed in ${one ? 'it' : 'them'} since then goes too.` : one ? 'You have changed it since then. That goes too.' : `You have changed ${changed === n ? 'all' : changed} of them since then. That goes too.`}</p>}
    </LastImport>
  );
}

export function LastSales() {
  const last = useShop().lastSales;
  if (!last) return null;
  return (
    <LastImport id={last.id} said={`Your last import added ${count(last.sales, 'sale')} on ${dayText(last.date)}.`}>
      <p>{count(last.sales, 'sale goes', 'sales go')}, and what {last.sales === 1 ? 'it' : 'they'} took off your shelf comes back. How you matched the columns and names of that file is forgotten too.</p>
    </LastImport>
  );
}
