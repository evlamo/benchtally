import { Link } from 'react-router';
import { today } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { useRecord } from '../parts/record.tsx';
import { MiniTape, tapeMath } from '../parts/tape.tsx';
import { count, Empty, monthText } from '../parts/ui.tsx';
import { batchesLeft, onShelf, perHourText, stockOf, useShop, viewRecipe, type View } from '../store.tsx';

interface Todo { key: string; text: string; detail: string; to: string; bad?: boolean }

export function Bench() {
  const s = useShop();
  const open = useRecord();
  const cur = s.shop.currency;
  const views = s.recipes.map((r) => viewRecipe(r, s, s.byId));
  const ranked = views.filter((v) => v.pay?.perHour != null && v.costing.complete).sort((a, b) => b.pay!.perHour! - a.pay!.perHour!);
  const rest = views.filter((v) => !ranked.includes(v));
  const best = ranked[0];
  const month = today().slice(0, 7);
  const now = s.months.find((m) => m.month === month) ?? { month, orders: 0, items: 0, sales: 0, kept: 0, missing: 0 };
  const last = s.months.find((m) => m.month < month);
  const season = [11, 12, 1, 2, 3, 4].includes(Number(month.slice(5)));

  const todo: Todo[] = [];
  for (const i of s.items) {
    if (!onShelf(i)) continue;
    const state = stockOf(i, s.recipes, s.byId);
    if (state === 'below') todo.push({ key: `b${i.id}`, text: `${i.name} is below zero`, detail: i.kind === 'material' ? 'A purchase is missing. Add it or count the shelf.' : 'A batch is missing. Add it or count the shelf.', to: `/shelf/${i.id}`, bad: true });
    if (state === 'low') { const left = batchesLeft(i, s.recipes, s.byId); todo.push({ key: `l${i.id}`, text: `${i.name} is low`, detail: left ? `Enough for ${count(left.n, 'batch', 'batches')} of ${left.recipe}` : 'At or under your low mark', to: `/shelf/${i.id}` }); }
  }
  if (s.unmatched) todo.push({ key: 'u', text: `${count(s.unmatched, 'sold item')} not matched to a recipe`, detail: 'Their cost is missing until you match them.', to: '/sales?show=unmatched' });
  for (const v of views) {
    if (v.recipe.waiting && v.recipe.status === 'paused') todo.push({ key: `z${v.recipe.id}`, text: `${count(v.recipe.waiting, 'sale')} of ${v.recipe.name} with no cost`, detail: 'It is paused, so no materials came off. Wake it, then take them off.', to: `/recipes/${v.recipe.id}` });
    else if (v.recipe.waiting) todo.push({ key: `w${v.recipe.id}`, text: `${v.recipe.name} has sales from while it was paused`, detail: 'Take their materials off the shelf.', to: `/recipes/${v.recipe.id}` });
    else if (v.problems.length && v.recipe.status === 'working') todo.push({ key: `p${v.recipe.id}`, text: v.recipe.name, detail: v.problems[0]!, to: `/recipes/${v.recipe.id}` });
  }

  if (!s.recipes.length) {
    return (
      <Page title="Bench" record={s.materials.length > 0}>
        <Empty action={<div className="row"><Link className="btn yellow" to="/import">Paste my spreadsheet</Link><Link className="btn plain" to="/recipes/new">Type one recipe</Link></div>}>Start with one recipe. Once Benchtally knows what goes in it, this page shows what it pays you.</Empty>
        <p className="quiet">Only here for your year-end number? <Link to="/records">Go to year-end records</Link>. It works with four totals and no recipes.</p>
      </Page>);
  }
  const max = Math.max(...views.map((v) => { const m = tapeMath(v.tape); return Math.max(m.price, m.spent); }), 1);
  return (
    <Page title="Bench">
      <div className="bench-grid">
        <section className="sheet flush" aria-labelledby="best-h">
          <div className="sheet-head"><h2 id="best-h">What pays best</h2><Link to="/recipes">All recipes</Link></div>
          {best && (
            <div style={{ padding: '20px 16px 12px' }}>
              <p className="hero-figure" data-testid="best-pay">{s.$(best.pay!.perHour!)}</p>
              <p className="quiet" style={{ marginTop: 6 }}>an hour for {best.recipe.name}{best.recipe.status === 'paused' && ' (paused)'}, {best.recipe.feeId === null ? <>after materials{best.recipe.postage ? ' and postage' : ''}. No selling fees are counted for it</> : 'after materials, fees and postage'}</p>
            </div>)}
          <ul className="rows">
            {ranked.slice(0, 8).map((v) => <PayRow key={v.recipe.id} v={v} max={max} text={perHourText(v.pay!.perHour, cur)} />)}
            {rest.slice(0, 6).map((v) => <PayRow key={v.recipe.id} v={v} max={max} text={v.problems[0] ?? ''} quiet />)}
          </ul>
        </section>
        <section className="sheet flush" aria-labelledby="todo-h">
          <div className="sheet-head"><h2 id="todo-h">Needs attention</h2>{todo.length > 0 && <span className="quiet">{todo.length}</span>}</div>
          {todo.length === 0 ? <p style={{ padding: 16 }}>Nothing right now. {s.counts.sales === 0 ? 'Record a sale or a batch and this list starts watching your shelf.' : s.materials.some((m) => !m.tracked) ? <>Every recipe is complete. <Link to="/count">Count your shelf</Link> to be told when something runs low.</> : 'Stock is fine and every recipe is complete.'}</p> : (
            <ul className="rows">{todo.slice(0, 8).map((t) => <li key={t.key}><Link className="rowlink" to={t.to}><span className={`name${t.bad ? ' loss' : ''}`}>{t.text}</span><span className="small quiet">{t.detail}</span></Link></li>)}</ul>)}
          {todo.some((t) => t.key.startsWith('l')) && <p style={{ padding: '8px 16px', borderTop: '1px solid var(--rule)' }}><Link to="/shelf/plan">Work out what to buy</Link></p>}
          {todo.length > 8 && <p className="small quiet" style={{ padding: '12px 16px', borderTop: '1px solid var(--rule)' }}>And {todo.length - 8} more. Fix these first.</p>}
        </section>
      </div>
      <section className="sheet stack" aria-labelledby="month-h">
        <div className="between"><h2 id="month-h">{monthText(month)}</h2><Link to="/sales">All sales</Link></div>
        {now.orders === 0 ? <div className="between"><p>No sales recorded this month yet.</p><button type="button" className="btn plain small" onClick={() => open.open('sale')}>Record a sale</button></div> : (
          <dl className="stats">
            <div><dt>Sales</dt><dd>{s.$(now.sales)}</dd></div>
            <div><dt>{now.missing > 0 ? 'Kept, at most' : 'Kept, before your time'}</dt><dd>{s.$(now.kept)}</dd></div>
            <div><dt>Orders</dt><dd>{now.orders.toLocaleString('en-US')}</dd></div>
            <div><dt>Items</dt><dd>{now.items.toLocaleString('en-US')}</dd></div>
          </dl>)}
        <p className="quiet">{now.missing > 0 ? `${count(now.missing, 'sold item has', 'sold items have')} no cost yet, so the real amount kept is lower. ` : ''}{last ? `In ${monthText(last.month)} you kept ${s.$(last.kept)} from ${count(last.orders, 'order')}.` : ''}</p>
      </section>
      {season && <p><Link to="/records">Year-end records</Link> are ready when you are. <span className="quiet">Cost of goods is worked out from what you have recorded so far.</span></p>}
    </Page>
  );
}

function PayRow({ v, max, text, quiet }: { v: View; max: number; text: string; quiet?: boolean }) {
  return (
    <li><Link className="rowlink payrow" to={`/recipes/${v.recipe.id}`}>
      <span className="name">{v.recipe.name}{v.recipe.status === 'paused' && <> <span className="tag">Paused</span></>}</span>
      <MiniTape data={v.tape} max={max} />
      <span className={`pay right ${quiet ? 'small quiet' : 'num strong'}`}>{text.replace(' an hour', '')}{!quiet && <span className="sr"> an hour</span>}</span>
    </Link></li>
  );
}
