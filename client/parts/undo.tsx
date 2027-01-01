import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { useShop } from '../store.tsx';
import { count, dayText, Dialog, SaveError, useSave, useToast } from './ui.tsx';

/** A way to undo an import that first says what goes. */
export function UndoImport({ id, which, after, done, children }: { id: number; which: 'this' | 'that'; after: string; done?: () => void; children: ReactNode }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [ask, setAsk] = useState(false);
  const undo = () => save.run(async (key) => { await api.send('POST', `/imports/${id}/undo`, {}, key); setAsk(false); await s.refresh(); toast(`Import undone. ${after}`); done?.(); });
  const close = () => { setAsk(false); save.setError(null); };
  return (
    <div><button type="button" className="link" onClick={() => setAsk(true)}>Undo {which} import</button>
      {ask && <Dialog title={`Undo ${which} import?`} onClose={close} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={undo}>Undo the import</button><button type="button" className="btn plain" onClick={close}>Keep it</button></>}>{children}<p>This can't be taken back.</p><SaveError error={save.error} /></Dialog>}
    </div>
  );
}

/** The last import of a kind. */
const LastImport = ({ id, said, children }: { id: number; said: string; children: ReactNode }) => (
  <div className="note stack-s" data-testid="last-import"><p>{said}</p><UndoImport id={id} which="that" after="Everything it added is gone.">{children}</UndoImport></div>
);

export const RecipesGo = ({ n }: { n: number }) => <p>{n ? `${count(n, 'recipe goes', 'recipes go')}, and the materials that came with ${n === 1 ? 'it' : 'them'}.` : 'The materials that came with it go.'}</p>;
export const SalesGo = ({ n }: { n: number }) => <p>{count(n, 'sale goes', 'sales go')}, and what {n === 1 ? 'it' : 'they'} took off your shelf comes back. How you matched the columns and names of that file is forgotten too.</p>;

export function LastRecipes() {
  const last = useShop().lastImport;
  if (!last) return null;
  const { recipes: n, changed } = last; const one = n === 1;
  return (
    <LastImport id={last.id} said={`Your last import was on ${dayText(last.date)}${n ? `. ${count(n, 'recipe')} from it ${one ? 'is' : 'are'} still here` : ''}.`}>
      <RecipesGo n={n} />
      {n > 0 && changed !== 0 && <p className="note">{changed === null ? `Anything you changed in ${one ? 'it' : 'them'} since then goes too.` : one ? 'You have changed it since then. That goes too.' : `You have changed ${changed === n ? 'all' : changed} of them since then. That goes too.`}</p>}
    </LastImport>
  );
}

export function LastSales() {
  const last = useShop().lastSales;
  if (!last) return null;
  return (
    <LastImport id={last.id} said={`Your last import added ${count(last.sales, 'sale')} on ${dayText(last.date)}.`}>
      <SalesGo n={last.sales} />
    </LastImport>
  );
}
