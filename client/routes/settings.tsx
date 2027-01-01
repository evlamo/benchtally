import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CURRENCIES, mulDiv, plain, type Currency } from '../../shared/money.ts';
import type { Own } from '../../backend/restore.ts';
import { losesFees } from '../../shared/recipe.ts';
import type { FeeSet } from '../../shared/types.ts';
import { api, ApiFail, download, downloadBackup, today } from '../api.ts';
import { ownShop } from '../desk.ts';
import { forgetTyping, lastBackup, markBackup } from '../drafts.ts';
import { OpenBackup } from '../parts/backup.tsx';
import { Page } from '../parts/shell.tsx';
import { count, dayText, Cancel, Dialog, MoneyField, NumField, readNumber, SaveError, SelectField, TextField, useErrors, useSave, useToast } from '../parts/ui.tsx';
import { pct, useShop } from '../store.tsx';

const NAMES: Record<Currency, string> = { USD: 'US dollars', GBP: 'British pounds', EUR: 'Euros', CAD: 'Canadian dollars', AUD: 'Australian dollars', NZD: 'New Zealand dollars' };

export function Settings() {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <Page title="Settings" record={false}>
      <div className="stack-l" style={{ maxWidth: 760 }}><ShopForm /><Fees /><Data /><DeletePart /></div>
    </Page>
  );
}

function ShopForm() {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [name, setName] = useState(s.shop.name); const [currency, setCurrency] = useState<string>(s.shop.currency); const [units, setUnits] = useState<string>(s.shop.units);
  const [hourly, setHourly] = useState(plain(s.shop.hourly, 2)); const [auto, setAuto] = useState(s.shop.autoMake); const [start, setStart] = useState(s.shop.recordsStart);
  const [opened, setOpened] = useState(s.shop);
  const { errors, refuse } = useErrors();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const h = readNumber(hourly, 'your hourly rate', { money: true });
    const bad = { ...(name.trim() ? {} : { name: 'Give your shop a name.' }), ...(h.error ? { hourly: h.error } : {}), ...(start ? {} : { start: 'Pick a date.' }) } as Record<string, string>;
    if (refuse(bad)) return;
    // Only what was changed is sent, so a page left open in another tab does not undo a later change.
    const all = { name: name.trim(), currency, units, hourly: h.value, autoMake: auto, recordsStart: start };
    const changed = Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== opened[k as keyof typeof opened]));
    void save.run(async (key) => { await api.send('PATCH', '/shop', changed, key); setOpened({ ...opened, ...changed }); await s.refresh(); toast('Settings saved.'); });
  };
  return (
    <section className="sheet" aria-labelledby="shop-h"><form className="stack" onSubmit={go} noValidate>
      <h2 id="shop-h">Shop</h2>
      <div className="fields">
        <TextField label="Shop name" value={name} error={errors.name} onChange={setName} />
        <MoneyField currency={s.shop.currency} label="Your time is worth, per hour" value={hourly} error={errors.hourly} onChange={setHourly} hint="Used on the tape. It never counts in year-end records" />
        <SelectField label="Currency" value={currency} onChange={setCurrency} hint="Changes the symbol only. Amounts are not converted">{Object.entries(CURRENCIES).map(([k, v]) => <option key={k} value={k}>{NAMES[k as Currency]} ({v})</option>)}</SelectField>
        <SelectField label="Usual units" value={units} onChange={setUnits} hint="The first choice when an import asks what a batch weighs"><option value="us">Ounces and pounds</option><option value="metric">Grams and kilograms</option></SelectField>
        <TextField label="Records start on" type="date" value={start} max={today()} error={errors.start} onChange={setStart} hint="Starting stock is dated this day" />
      </div>
      <label className="check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /><span><span className="strong">Make what is missing when something sells</span><br /><span className="small quiet">If you sell more than you have, the rest counts as made for that sale and its materials come off. Turned off, finished goods drop below zero and are flagged.</span></span></label>
      <SaveError error={save.error} /><div><button type="submit" className="btn" disabled={save.busy}>Save settings</button></div>
    </form></section>
  );
}

function Fees() {
  const s = useShop();
  const [edit, setEdit] = useState<FeeSet | 'new' | null>(null);
  return (
    <section className="sheet flush" id="fees" aria-labelledby="fees-h" style={{ scrollMarginTop: 16 }}><div className="sheet-head"><h2 id="fees-h">Selling fees</h2><button type="button" className="link small" onClick={() => setEdit('new')}>Add a fee set</button></div>
      {s.fees.length ? <ul className="rows">{s.fees.map((f) => <li key={f.id}><button type="button" className="rowlink" onClick={() => setEdit(f)}><span className="name">{f.name}</span><span className="small quiet">{pct(f.pct)} of the order, {s.$(f.perOrder)} an order, {s.$(f.perItem)} an item{f.isDefault ? '. Used for new recipes' : ''}</span></button></li>)}</ul> : <p style={{ padding: 16 }}>No fee sets. Sales are recorded with no fees unless you type them.</p>}
      <p className="small quiet" style={{ padding: '12px 16px', borderTop: '1px solid var(--rule)' }}>These rates are only a starting point. Copy yours from your own shop's fee page. Changing a rate affects new sales, not old ones.</p>
      {edit && <FeeDialog fee={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function FeeDialog({ fee, onClose }: { fee: FeeSet | null; onClose: () => void }) {
  const s = useShop();
  const save = useSave();
  const [name, setName] = useState(fee?.name ?? ''); const [p, setP] = useState(fee ? plain(fee.pct * 100, 4) : ''); const [o, setO] = useState(fee ? plain(fee.perOrder, 4) : ''); const [i, setI] = useState(fee ? plain(fee.perItem, 4) : ''); const [def, setDef] = useState(fee?.isDefault ?? false);
  const { errors, refuse } = useErrors();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const a = readNumber(p, 'the percent', { blank: 0 }); const b = readNumber(o, 'the order fee', { blank: 0, money: true }); const c = readNumber(i, 'the item fee', { blank: 0, money: true });
    const bad = { ...(name.trim() ? {} : { name: 'Give it a name.' }), ...(a.error ? { p: a.error } : a.value! > 90_000_000 ? { p: 'Use 90% or less.' } : {}), ...(b.error ? { o: b.error } : {}), ...(c.error ? { i: c.error } : {}) } as Record<string, string>;
    if (refuse(bad)) return;
    void save.run(async (key) => { await api.send(fee ? 'PATCH' : 'POST', fee ? `/fees/${fee.id}` : '/fees', { name, pct: mulDiv(a.value!, 1, 100), perOrder: b.value, perItem: c.value, isDefault: def }, key); await s.refresh(); onClose(); });
  };
  const [kill, setKill] = useState(false);
  const used = s.recipes.filter((r) => r.feeId === fee?.id).map((r) => r.name);
  const remove = () => save.run(async (key) => {
    // Refused when another tab changed which recipes use it. Then the names are read again.
    try { await api.send('DELETE', `/fees/${fee!.id}`, { recipes: used.length }, key); } catch (e) { if (e instanceof ApiFail && e.code === 'in_use') await s.refresh(); throw e; }
    await s.refresh(); onClose();
  });
  if (kill) return (
    <Dialog key="kill" title={`Delete ${fee!.name}?`} onClose={onClose} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={remove}>Delete</button><button type="button" className="btn plain" onClick={onClose}>Keep it</button></>}>
      <p className={used.length ? 'note' : ''}>{losesFees(used)}</p><p>Sales already recorded keep the fees they had.</p><SaveError error={save.error} />
    </Dialog>);
  return (
    <Dialog title={fee ? 'Edit fees' : 'Add a fee set'} onClose={onClose} foot={<><button type="submit" form="fee" className="btn" disabled={save.busy}>Save fees</button><Cancel /></>}>
      <form id="fee" className="stack" onSubmit={go} noValidate>
        <TextField label="Name" value={name} error={errors.name} onChange={setName} hint="Such as the site or market you sell at" />
        <div className="fields"><NumField label="Percent of the order" after="%" value={p} error={errors.p} onChange={setP} /><MoneyField currency={s.shop.currency} label="For each order" value={o} error={errors.o} onChange={setO} /><MoneyField currency={s.shop.currency} label="For each item" value={i} error={errors.i} onChange={setI} /></div>
        <label className="check"><input type="checkbox" checked={def} onChange={(e) => setDef(e.target.checked)} />Use this for new recipes</label>
        {fee && <div><button type="button" className="link loss" disabled={save.busy} onClick={() => setKill(true)}>Delete this fee set</button></div>}
        <SaveError error={save.error} />
      </form>
    </Dialog>
  );
}

const FILES = [['recipes', 'Recipes'], ['materials', 'Materials'], ['stock', 'Shelf'], ['purchases', 'Purchases'], ['batches', 'Batches'], ['sales', 'Sales']];
function Data() {
  const s = useShop();
  const save = useSave();
  const [last, setLast] = useState(() => lastBackup(s.shop.mark));
  const keep = () => save.run(async () => { await downloadBackup(); markBackup(s.shop.mark); setLast(today()); });
  const file = (path: string) => save.run(() => download(path));
  return (
    <section className="sheet stack" id="data" aria-labelledby="data-h" style={{ scrollMarginTop: 16 }}><h2 id="data-h">Your data</h2>
      <p>Your shop is kept in this browser, on this device. Clearing the browser's data erases it. Some browsers also clear a site's data by themselves when it hasn't been opened for a while, or when the disk is nearly full. A backup kept somewhere else is the only sure protection.</p>
      <div className="row"><button type="button" className="btn plain" disabled={save.busy} onClick={keep}>Save a backup</button><OpenBackup /></div>
      {!s.shop.sample && <p className="small quiet">{last ? `Backup made on ${dayText(last)}. Check that the file is there.` : 'No backup saved yet.'}</p>}
      <h3>Download as files</h3>
      <div className="row">{FILES.map(([f, n]) => <button key={f} type="button" className="link" disabled={save.busy} onClick={() => file(`${f}.csv`)}>{n}</button>)}<button type="button" className="link" disabled={save.busy} onClick={() => file('everything.json')}>Everything (JSON)</button></div>
      <p className="small quiet">A .db backup keeps deleted History entries and their notes. A new JSON file leaves them out. Both keep notes on current entries. Check before sharing.</p>
      <SaveError error={save.error} />
    </section>
  );
}

function DeletePart() {
  const s = useShop();
  const go = useNavigate();
  const toast = useToast();
  // What is saved at the moment of asking. Only that can be deleted.
  const [own, setOwn] = useState<Own | null>(null); const [typed, setTyped] = useState('');
  const save = useSave();
  if (s.shop.sample) return null;
  const look = async () => { await api.get('/state'); setOwn(await ownShop()); };
  const remove = (e: React.FormEvent) => {
    e.preventDefault();
    if (typed.trim() !== own!.name) { save.setError(new ApiFail('name', `Type ${own!.name} exactly as shown.`, 'name')); return; }
    void save.run(async () => {
      try { await api.send('POST', '/shop/delete', { name: typed, version: own!.version }); } catch (e) { if (e instanceof ApiFail && e.code === 'asked') await look(); throw e; }
      forgetTyping(s.shop.mark);
      await go('/start'); await s.refresh();
      toast('Everything in your shop is gone.');
    });
  };
  return (
    <section className="sheet stack-s" aria-labelledby="del-h"><h2 id="del-h">Delete my shop</h2><p>Erases every recipe, purchase, batch and sale from this browser. It can't be undone.</p>
      <div><button type="button" className="btn danger" disabled={save.busy} onClick={() => save.run(look)}>Delete shop</button></div>
      {!own && <SaveError error={save.error} />}
      {own && <Dialog title="Delete everything?" loose onClose={() => { setOwn(null); save.setError(null); }} foot={<><button type="submit" form="del" className="btn danger" disabled={save.busy}>Delete everything</button><button type="button" className="btn plain" onClick={() => { setOwn(null); save.setError(null); }}>Cancel</button></>}><form id="del" className="stack" onSubmit={remove} noValidate><p>{own.name} has {count(own.recipes, 'recipe')} and {count(own.sales, 'sale')}. To confirm, type <span className="strong wrap-any">{own.name}</span></p><TextField label="Shop name" value={typed} onChange={setTyped} autoComplete="off" error={save.error?.field ? save.error : null} />{!save.error?.field && <SaveError error={save.error} />}</form></Dialog>}
    </section>
  );
}
