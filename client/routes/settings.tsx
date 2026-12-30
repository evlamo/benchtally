import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { CURRENCIES, mulDiv, plain, type Currency } from '../../shared/money.ts';
import type { FeeSet } from '../../shared/types.ts';
import { api, ApiFail, today } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { dayText, Dialog, MoneyField, NumField, readNumber, SaveError, SelectField, TextField, useErrors, useSave, useToast } from '../parts/ui.tsx';
import { pct, useShop } from '../store.tsx';

const NAMES: Record<Currency, string> = { USD: 'US dollars', GBP: 'British pounds', EUR: 'Euros', CAD: 'Canadian dollars', AUD: 'Australian dollars', NZD: 'New Zealand dollars' };

export function Settings() {
  const { hash } = useLocation();
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [hash]);
  return (
    <Page title="Settings" record={false}>
      <div className="stack-l" style={{ maxWidth: 760 }}><ShopForm /><Fees /><PlanPart /><Data /><DeletePart /></div>
    </Page>
  );
}

function ShopForm() {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [name, setName] = useState(s.shop.name); const [currency, setCurrency] = useState<string>(s.shop.currency); const [units, setUnits] = useState<string>(s.shop.units);
  const [hourly, setHourly] = useState(plain(s.shop.hourly, 2)); const [auto, setAuto] = useState(s.shop.autoMake); const [start, setStart] = useState(s.shop.recordsStart);
  const [opened] = useState(s.shop);
  const { errors, refuse } = useErrors();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const h = readNumber(hourly, 'your hourly rate', { money: true });
    const bad = { ...(name.trim() ? {} : { name: 'Give your shop a name.' }), ...(h.error ? { hourly: h.error } : {}), ...(start ? {} : { start: 'Pick a date.' }) } as Record<string, string>;
    if (refuse(bad)) return;
    // Only what was changed is sent, so a page left open in another tab does not undo a later change.
    const all = { name: name.trim(), currency, units, hourly: h.value, autoMake: auto, recordsStart: start };
    const changed = Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== opened[k as keyof typeof opened]));
    void save.run(async (key) => { await api.send('PATCH', '/shop', changed, key); await s.refresh(); toast('Settings saved.'); });
  };
  return (
    <section className="sheet" aria-labelledby="shop-h"><form className="stack" onSubmit={go} noValidate>
      <h2 id="shop-h">Shop</h2>
      <div className="fields">
        <TextField label="Shop name" value={name} error={errors.name} onChange={setName} />
        <MoneyField currency={s.shop.currency} label="Your time is worth, per hour" value={hourly} error={errors.hourly} onChange={setHourly} hint="Used on the tape. It never counts in year-end records" />
        <SelectField label="Currency" value={currency} onChange={setCurrency} hint="Changes the symbol only. Amounts are not converted">{Object.entries(CURRENCIES).map(([k, v]) => <option key={k} value={k}>{NAMES[k as Currency]} ({v})</option>)}</SelectField>
        <SelectField label="Usual units" value={units} onChange={setUnits} hint="Where new lines start. You can always mix"><option value="us">Ounces and pounds</option><option value="metric">Grams and kilograms</option></SelectField>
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
    <section className="sheet flush" id="fees" aria-labelledby="fees-h" style={{ scrollMarginTop: 16 }}><div className="sheet-head"><h2 id="fees-h">Selling fees</h2><button type="button" className="link small" style={{ padding: 0, minHeight: 32 }} onClick={() => setEdit('new')}>Add a fee set</button></div>
      {s.fees.length ? <ul className="rows">{s.fees.map((f) => <li key={f.id}><button type="button" className="rowlink" onClick={() => setEdit(f)}><span className="name">{f.name}</span><span className="small quiet">{pct(f.pct)} of the order, {s.$(f.perOrder)} an order, {s.$(f.perItem)} an item{f.isDefault ? '. Used for new recipes' : ''}</span></button></li>)}</ul> : <p style={{ padding: 16 }}>No fee sets. Sales are recorded with no fees unless you type them.</p>}
      <p className="small quiet" style={{ padding: '12px 16px', borderTop: '1px solid var(--rule)' }}>The example rate is only a starting point. Fees change, so copy yours from your own shop's fee page. Changing a rate affects new sales, not old ones.</p>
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
  const remove = () => save.run(async (key) => { await api.send('DELETE', `/fees/${fee!.id}`, {}, key); await s.refresh(); onClose(); });
  return (
    <Dialog title={fee ? 'Edit fees' : 'Add a fee set'} onClose={onClose} foot={<><button type="submit" form="fee" className="btn" disabled={save.busy}>Save fees</button><button type="button" className="btn plain" onClick={onClose}>Cancel</button></>}>
      <form id="fee" className="stack" onSubmit={go} noValidate>
        <TextField label="Name" value={name} error={errors.name} onChange={setName} hint="Such as the site or market you sell at" />
        <div className="fields"><NumField label="Percent of the order" after="%" value={p} error={errors.p} onChange={setP} /><MoneyField currency={s.shop.currency} label="For each order" value={o} error={errors.o} onChange={setO} /><MoneyField currency={s.shop.currency} label="For each item" value={i} error={errors.i} onChange={setI} /></div>
        <label className="check"><input type="checkbox" checked={def} onChange={(e) => setDef(e.target.checked)} />Use this for new recipes</label>
        {fee && <div><button type="button" className="link loss" disabled={save.busy} onClick={remove}>Delete this fee set</button><p className="small quiet">Sales already recorded keep the fees they had.</p></div>}
        <SaveError error={save.error} />
      </form>
    </Dialog>
  );
}

function PlanPart() {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [ask, setAsk] = useState<'cancel' | 'refund' | null>(null);
  const p = s.plan;
  const act = (path: string, done: string) => save.run(async () => { await api.send('POST', path); await s.refresh(); setAsk(null); toast(done); });
  const canRefund = p.refundUntil !== null && p.refundUntil >= today();
  return (
    <section className="sheet stack" id="plan" aria-labelledby="plan-h" style={{ scrollMarginTop: 16 }}><h2 id="plan-h">Plan</h2>
      {s.shop.sample ? <p>The sample shop has everything switched on. Plans apply to your own shop.</p> : p.tier === 'paid' ? (
        <>
          <p data-testid="plan-text"><span className="strong">Benchtally, {p.interval === 'year' ? '$149 a year' : '$19 a month'}.</span> {p.cancelAtEnd ? `Cancelled. Everything works until ${dayText(p.paidUntil!)}, then you choose 3 recipes to keep working.` : `Renews on ${dayText(p.paidUntil!)}.`}</p>
          <p className="small quiet">Local test plan. No card is on file and nothing is charged.</p>
          <div className="row">{p.cancelAtEnd ? <button type="button" className="btn plain" disabled={save.busy} onClick={() => act('/resume', 'Your plan carries on.')}>Keep my plan</button> : <button type="button" className="btn plain" onClick={() => setAsk('cancel')}>Cancel plan</button>}{canRefund && <button type="button" className="link" onClick={() => setAsk('refund')}>Get a full refund</button>}</div>
        </>
      ) : <><p data-testid="plan-text">{p.tier === 'trial' ? `Free trial until ${dayText(p.trialEnds!)}. It never charges you.` : 'Free. 3 working recipes, no order limit.'}</p><div className="row"><Link to="/upgrade" className="btn">{p.trialUsed || p.tier === 'trial' ? 'See plans' : 'See plans and the free trial'}</Link>{p.tier === 'free' && s.recipes.length > 3 && <Link to="/choose" className="link">Choose which 3 work</Link>}</div></>}
      <p className="small quiet">Refund rule: the full amount back within 30 days of your first payment, no reason needed. Cancelling keeps everything working until the time you paid for ends. Nothing is ever deleted because a plan ended.</p>
      {s.local && (p.tier === 'paid' || p.tier === 'trial') && !s.shop.sample && <div className="note stack-s"><p><span className="strong">Local test tool.</span> Skip ahead to the day your {p.tier === 'trial' ? 'trial' : 'plan'} ends.</p><div><button type="button" className="link" disabled={save.busy} onClick={() => act('/local/end-plan', 'Done. You are back on Free.')}>End it now</button></div></div>}
      <SaveError error={save.error} />
      {ask && <Dialog title={ask === 'cancel' ? 'Cancel your plan?' : 'Get a full refund?'} onClose={() => setAsk(null)} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={() => (ask === 'cancel' ? act('/cancel', 'Plan cancelled.') : act('/refund', 'Refunded in test mode. You are back on Free.'))}>{ask === 'cancel' ? 'Cancel plan' : 'Refund and go to Free'}</button><button type="button" className="btn plain" onClick={() => setAsk(null)}>Keep my plan</button></>}><p>{ask === 'cancel' ? `Everything keeps working until ${dayText(p.paidUntil!)}. After that you choose 3 recipes, the rest pause, and all your records stay.` : 'Your plan ends now. You choose 3 recipes to keep working, and all your records stay. This is a test plan, so no money moves.'}</p></Dialog>}
    </section>
  );
}

const FILES = [['recipes', 'Recipes'], ['materials', 'Materials'], ['stock', 'Shelf'], ['purchases', 'Purchases'], ['batches', 'Batches'], ['sales', 'Sales']];
function Data() {
  return (
    <section className="sheet stack-s" id="data" aria-labelledby="data-h" style={{ scrollMarginTop: 16 }}><h2 id="data-h">Take your data</h2><p className="quiet">Works on every plan. The spreadsheets open in Excel, Numbers and Google Sheets. The full file has everything in one place.</p>
      <ul className="ticks">{FILES.map(([f, n]) => <li key={f}><a href={`/api/export/${f}.csv?today=${today()}`} download>{n} (CSV)</a></li>)}<li><a href="/api/export/everything.json" download>Everything (JSON)</a></li></ul></section>
  );
}

function DeletePart() {
  const s = useShop();
  const go = useNavigate();
  const toast = useToast();
  const [open, setOpen] = useState(false); const [typed, setTyped] = useState('');
  const save = useSave();
  if (s.shop.sample) return null;
  const remove = (e: React.FormEvent) => {
    e.preventDefault();
    if (typed.trim() !== s.shop.name) { save.setError(new ApiFail('name', `Type ${s.shop.name} exactly as shown.`, 'name')); return; }
    void save.run(async () => {
      await api.send('POST', '/account/delete', { name: typed });
      try { localStorage.removeItem('bt-account'); localStorage.removeItem(`bt-import-${s.shop.id}`); localStorage.removeItem(`bt-count-${s.shop.id}`); } catch { /* storage is off */ }
      await go('/'); await s.refresh();
      toast(s.user ? 'Your account and everything in it is gone.' : 'Everything in your shop is gone.');
    });
  };
  return (
    <section className="sheet stack-s" aria-labelledby="del-h"><h2 id="del-h">{s.user ? 'Delete my account' : 'Delete my shop'}</h2><p>Removes {s.user ? 'your login and ' : ''}every recipe, purchase, batch and sale from this server, right away. It can't be undone, so take your data first.</p>
      <div><button type="button" className="btn danger" onClick={() => setOpen(true)}>{s.user ? 'Delete account' : 'Delete shop'}</button></div>
      {open && <Dialog title="Delete everything?" onClose={() => { setOpen(false); save.setError(null); }} foot={<><button type="submit" form="del" className="btn danger" disabled={save.busy}>Delete everything</button><button type="button" className="btn plain" onClick={() => setOpen(false)}>Keep it</button></>}><form id="del" className="stack" onSubmit={remove} noValidate><p>To confirm, type <span className="strong">{s.shop.name}</span></p><TextField label="Shop name" value={typed} onChange={setTyped} autoComplete="off" error={save.error} /></form></Dialog>}
    </section>
  );
}
