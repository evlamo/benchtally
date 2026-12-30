import { useState } from 'react';
import { Link } from 'react-router';
import { planNeeds, wholePacks } from '../../shared/plan.ts';
import { amountText } from '../../shared/units.ts';
import { Page } from '../parts/shell.tsx';
import { count, Empty, NumField, useToast } from '../parts/ui.tsx';
import { useShop, viewRecipe } from '../store.tsx';

const LIMIT = 1000;
const batchesIn = (text: string): number | null => { const t = text.trim(); return !t ? 0 : /^\d+$/.test(t) && Number(t) <= LIMIT ? Number(t) : null; };

/** What the next batches need, what is on the shelf, and what is left to buy. Nothing here is recorded. */
export function Plan() {
  const s = useShop();
  const toast = useToast();
  const key = `bt-plan-${s.shop.id}`;
  const [typed, setTyped] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>; } catch { return {}; } });
  const change = (next: Record<string, string>) => { setTyped(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* storage is full or off */ } };
  const recipes = s.recipes.filter((r) => r.status === 'working' && r.lines.length > 0);
  if (!recipes.length) return <Page title="What to buy" record={false}><Empty action={<Link className="btn yellow" to="/recipes/new">Type one recipe</Link>}>This page needs a recipe that says what goes in it.</Empty></Page>;

  const plan = recipes.map((recipe) => ({ recipe, batches: batchesIn(typed[recipe.id] ?? '') ?? 0 })).filter((p) => p.batches > 0);
  const needs = planNeeds(plan, s.byId); const buy = needs.filter((n) => n.buy > 0);
  const total = buy.reduce((a, n) => a + (n.cost ?? 0), 0); const unpriced = buy.filter((n) => n.cost === null).length;
  const packs = new Map(buy.flatMap((n) => { const m = s.byId.get(n.itemId)!; return m.pack ? [[n.itemId, wholePacks(n.buy, m.pack, m.price)] as const] : []; }));
  const whole = buy.reduce((a, n) => a + (packs.get(n.itemId)?.cost ?? n.cost ?? 0), 0);
  const uncounted = needs.filter((n) => !s.byId.get(n.itemId)!.tracked).length;
  // A line that can't turn cups into pounds would leave a gap nobody sees.
  const gaps = plan.flatMap((p) => viewRecipe(p.recipe, s, s.byId).costing.lines.filter((l) => l.problem === 'weigh' || l.problem === 'units').map((l) => ({ recipe: p.recipe, name: s.byId.get(l.line.itemId)?.name ?? 'A material' })));
  const copy = async () => {
    const text = buy.map((n) => { const m = s.byId.get(n.itemId)!; return `${m.name}: ${amountText(n.buy, m.unit)}`; }).join('\n');
    try { await navigator.clipboard.writeText(text); toast('Shopping list copied.'); } catch { toast("Your browser didn't allow copying. Select the list and copy it instead."); }
  };
  return (
    <Page title="What to buy" record={false}>
      <p className="measure">Say what you plan to make. This works out what it takes, less what is on your shelf. Nothing is recorded.</p>
      <div className="split">
        <section className="sheet stack" aria-labelledby="make-h">
          <div className="between"><h2 id="make-h">Batches to make</h2>{plan.length > 0 && <button type="button" className="link" onClick={() => change({})}>Clear</button>}</div>
          <div className="fields">{recipes.map((r) => {
            const n = batchesIn(typed[r.id] ?? '');
            return <NumField key={r.id} label={r.name} value={typed[r.id] ?? ''} onChange={(v) => change({ ...typed, [r.id]: v })} error={n === null ? `Use a whole number up to ${LIMIT.toLocaleString('en-US')}.` : null} hint={n ? `Makes ${(n * r.makes).toLocaleString('en-US')}` : `${r.makes} in a batch`} />;
          })}</div>
        </section>
        <section className="sheet stack" aria-labelledby="buy-h">
          <div className="between"><h2 id="buy-h">To buy</h2>{buy.length > 0 && <button type="button" className="btn plain small" onClick={() => void copy()}>Copy the list</button>}</div>
          {!plan.length ? <p className="quiet">Type how many batches, and the list builds here.</p> : (
            <>
              {needs.length > 0 && !buy.length && <p role="status"><span className="strong">You have enough of everything.</span></p>}
              <ul className="rows" data-testid="needs">{needs.map((n) => {
                const m = s.byId.get(n.itemId)!; const p = packs.get(n.itemId);
                return <li key={n.itemId} className="buyrow">
                  <Link to={`/shelf/${m.id}`} className="strong wrap-any">{m.name}</Link><span className="num strong">{n.buy ? amountText(n.buy, m.unit) : 'Enough'}</span>
                  <span className="small quiet">Needs {amountText(n.need, m.unit)}, {m.tracked ? `${amountText(Math.max(0, m.onHand), m.unit)} on hand` : 'not counted'}</span><span className="small num quiet">{!n.buy ? '' : n.cost === null ? 'No price' : s.$(n.cost)}</span>
                  {p && <><span className="small">{count(p.n, 'pack')} of {amountText(m.pack!, m.unit)}</span><span className="small num">{p.cost === null ? '' : s.$(p.cost)}</span></>}
                </li>;
              })}</ul>
              <p className="between strong"><span>Total, about</span><span className="num" data-testid="plan-total">{s.$(total)}</span></p>
              {packs.size > 0 && <p className="between"><span>In whole packs, about</span><span className="num strong" data-testid="plan-packs">{s.$(whole)}</span></p>}
              <p className="small quiet">Costs use the latest price you paid. {packs.size === buy.length ? 'Pack sizes are the ones you bought last.' : packs.size ? 'Pack sizes are the ones you bought last. Without one, only the amount needed is counted.' : 'Packs are sold whole, so you may spend more.'}{unpriced > 0 && ` ${count(unpriced, 'material has', 'materials have')} no price and ${unpriced === 1 ? 'is' : 'are'} not in the total.`}</p>
              {uncounted > 0 && <p className="note">{count(uncounted, 'material has', 'materials have')} never been counted, so the whole amount is listed. <Link to="/count">Count the shelf</Link> to take off what you have.</p>}
              {gaps.length > 0 && <ul className="note stack-s">{gaps.map((g, i) => <li key={i}>{g.name} is missing from this list. Its amount in <Link to={`/recipes/${g.recipe.id}`}>{g.recipe.name}</Link> can't be turned into the unit you buy it by.</li>)}</ul>}
            </>)}
        </section>
      </div>
    </Page>
  );
}
