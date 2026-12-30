import { useState } from 'react';
import { Link } from 'react-router';
import { parseMoney, plain } from '../../shared/money.ts';
import { priceFor } from '../../shared/recipe.ts';
import { api } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { count, MoneyField, readNumber, SaveError, SelectField, useSave, useToast } from '../parts/ui.tsx';
import { useShop, viewRecipe, type Shop, type View } from '../store.tsx';

interface Change { id: number; name: string; from: number | null; to: number }

/** The price that pays `target` an hour, or null while the cost or the time is not known. */
const enough = (v: View, target: number): number | null => {
  const { recipe, costing, fee } = v;
  if (!costing.complete || !recipe.minutes) return null;
  return priceFor(costing.each, fee, recipe.postage, Math.round(recipe.minutes / recipe.makes), target)?.price ?? null;
};
const pays = (v: View, s: Shop) => (v.pay?.perHour == null ? 'No price yet' : `Pays ${s.$(v.pay.perHour)} an hour`);

/** Every price that pays less than the maker wants, changed together. Nothing is saved until they say so. */
export function Prices() {
  const s = useShop();
  const save = useSave(); const toast = useToast();
  const [want, setWant] = useState(plain(s.shop.hourly, 2));
  const [step, setStep] = useState('0.01');
  const [skip, setSkip] = useState<number[]>([]);
  const [done, setDone] = useState<Change[]>([]);
  const { value: target, error: wrong } = readNumber(want, 'an amount, like 20', { money: true }); const by = parseMoney(step)!;

  const low: (Change & { v: View })[] = []; const fine: View[] = []; const unknown: View[] = [];
  for (const r of s.recipes) {
    if (r.status !== 'working') continue;
    const v = viewRecipe(r, s, s.byId); const need = target === null ? null : enough(v, target);
    if (need === null) unknown.push(v);
    else if (r.price !== null && r.price >= need) fine.push(v);
    else low.push({ id: r.id, name: r.name, from: r.price, to: Math.ceil(need / by) * by, v });
  }
  low.sort((a, b) => (a.v.pay?.perHour ?? -Infinity) - (b.v.pay?.perHour ?? -Infinity) || a.name.localeCompare(b.name));
  const chosen = low.filter((x) => !skip.includes(x.id));

  const send = (prices: { id: number; price: number | null }[], key: string) => api.send('POST', '/prices', { prices }, key);
  const change = () => save.run(async (key) => {
    const list = chosen.map(({ id, name, from, to }) => ({ id, name, from, to }));
    await send(list.map((x) => ({ id: x.id, price: x.to })), key); await s.refresh(); setDone(list); window.scrollTo(0, 0);
    toast(`${count(list.length, 'price')} changed.`, { label: 'Undo', run: () => { void save.run(async (again) => { await send(list.map((x) => ({ id: x.id, price: x.from })), again); await s.refresh(); setDone([]); }); } });
  });

  return (
    <Page title="Check all prices" record={false}>
      <p className="measure">See which prices pay less than you want after materials, fees and postage. Nothing changes until you choose it.</p>
      {done.length > 0 && (
        <section className="note ok stack-s" aria-labelledby="done-h" data-testid="prices-done"><h2 id="done-h" style={{ fontSize: 20 }}>Now change them where you sell</h2>
          <p>Benchtally can't change your listings.</p>
          <ul>{done.map((x) => <li key={x.id} className="wrap-any">{x.name}: <span className="strong num">{s.$(x.to)}</span>{x.from !== null && `, was ${s.$(x.from)}`}</li>)}</ul></section>)}
      <div className="fields" style={{ maxWidth: 560 }}>
        <MoneyField currency={s.shop.currency} label="Pay I want per hour" value={want} onChange={setWant} error={wrong} />
        <SelectField label="Round prices up to" value={step} onChange={setStep}><option value="0.01">The next cent</option><option value="0.5">The next 50 cents</option><option value="1">The next whole amount</option></SelectField>
      </div>
      {target !== null && (
        <>
          {low.length > 0 && (
            <section className="sheet flush" aria-labelledby="low-h">
              <div className="sheet-head"><h2 id="low-h">Pays less than that</h2><span className="quiet small">Charge at least</span></div>
              <ul className="rows" data-testid="prices-low">{low.map((x) => (
                <li key={x.id} style={{ padding: '4px 16px' }}><label className="check"><input type="checkbox" checked={!skip.includes(x.id)} onChange={(e) => setSkip(e.target.checked ? skip.filter((id) => id !== x.id) : [...skip, x.id])} />
                  <span className="wrap-any" style={{ flex: 1 }}><span className="strong">{x.name}</span><span className="under small quiet">{pays(x.v, s)}</span></span>
                  <span className="right"><span className="strong num">{s.$(x.to)}</span>{x.from !== null && <span className="under small quiet">now {s.$(x.from)}</span>}</span></label></li>))}</ul>
            </section>)}
          {low.length > 0 && <div><button type="button" className="btn" disabled={save.busy || !chosen.length} onClick={change}>{save.busy ? 'Saving' : chosen.length ? `Change ${count(chosen.length, 'price')}` : 'Choose a price to change'}</button></div>}
          <SaveError error={save.error} />
          {!low.length && fine.length > 0 && <p className="note ok">Every price that can be worked out pays at least {s.$(target)} an hour.</p>}
          {fine.length > 0 && (
            <section className="sheet flush" aria-labelledby="fine-h">
              <div className="sheet-head"><h2 id="fine-h">Pays enough</h2></div>
              <ul className="rows" data-testid="prices-fine">{fine.map((v) => <li key={v.recipe.id}><Link className="rowlink" to={`/recipes/${v.recipe.id}`}><span className="name">{v.recipe.name}</span><span className="small quiet">Sells for {s.$(v.recipe.price!)}. {pays(v, s)}</span></Link></li>)}</ul>
            </section>)}
          {unknown.length > 0 && (
            <section className="sheet flush" aria-labelledby="unknown-h">
              <div className="sheet-head"><h2 id="unknown-h">Can't be worked out yet</h2></div>
              <ul className="rows">{unknown.map((v) => <li key={v.recipe.id}><Link className="rowlink" to={`/recipes/${v.recipe.id}`}><span className="name">{v.recipe.name}</span><span className="small quiet">{v.problems.find((p) => p !== 'Add a selling price') ?? 'The fees take the whole price'}</span></Link></li>)}</ul>
            </section>)}
          {!low.length && !fine.length && !unknown.length && <p>No recipe is working yet. <Link to="/recipes">All recipes</Link></p>}
        </>)}
    </Page>
  );
}
