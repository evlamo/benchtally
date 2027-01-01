import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { closeness, mentions, nameKey } from '../../shared/import/names.ts';
import { dateOrder, fingerprint, guessColumns, isPrivate, safeColumns, splitRisk, otherWays, readSales, SALE_ROLES, unclearPrice, type DateOrder, type Counted, type OrderAmount, type SaleColumns, type SaleOrder, type SaleRole } from '../../shared/import/sales.ts';
import { movesPast } from '../../shared/edit.ts';
import type { DecimalMark } from '../../shared/money.ts';
import { orderDefaults, orderFees } from '../../shared/recipe.ts';
import type { Effect } from '../../shared/types.ts';
import { api, ApiFail, today } from '../api.ts';
import { EffectNote } from '../parts/record.tsx';
import { Page } from '../parts/shell.tsx';
import { count, dayText, EarlyNote, SaveError, SelectField, TextField, toFirstError, useSave } from '../parts/ui.tsx';
import { feeRule, useShop } from '../store.tsx';
import { PasteBox } from '../parts/paste.tsx';
import { LastSales, SalesGo, UndoImport } from '../parts/undo.tsx';

interface Sheet { grid: Grid; mark: DecimalMark }
const AMOUNT_NAMES: Record<OrderAmount, string> = { postage: 'Postage', discount: 'Discounts', fee: 'Selling fees', refund: 'Refunds' };
interface Result { importId: number; added: number; repeats: number }

export function ImportSales() {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const read = (text: string) => {
    const r = splitText(text);
    if (!r.ok) { setError(r.reason); return; }
    if (r.grid.length < 2) { setError('That has no rows under its headings. Include the heading row and at least one sale.'); return; }
    setError(''); setSheet({ grid: r.grid, mark: r.mark });
  };
  if (result) return <Finished result={result} again={() => { setResult(null); setSheet(null); }} />;
  if (!sheet) {
    return (
      <Page title="Import sales" record={false}>
        <div className="split">
          <section className="sheet"><PasteBox label="Paste your sales, headings included" action="Read my sales" oneSheet error={error} onText={read} /></section>
          <section className="stack">
            <h2>Before you start</h2>
            <ul className="ticks"><li>You match the columns once. The same kind of file is remembered.</li><li>Import a file again with the same columns and nothing is added twice. To read it another way, undo its import first.</li><li>Names, emails and addresses of your buyers are never saved.</li></ul>
            <LastSales />
          </section>
        </div>
      </Page>);
  }
  return <Match sheet={sheet} back={() => setSheet(null)} onDone={setResult} />;
}

function Match({ sheet, back, onDone }: { sheet: Sheet; back: () => void; onDone: (r: Result) => void }) {
  const s = useShop();
  const save = useSave();
  const { grid, mark } = sheet;
  const heading = grid[0]!;
  const print = useMemo(() => fingerprint(heading), [heading]);
  const [cols, setCols] = useState<SaleColumns>(() => safeColumns(grid, guessColumns(heading)));
  const [remembered, setRemembered] = useState(false);
  const risk = useMemo(() => splitRisk(grid, cols), [grid, cols]);
  const [separate, setSeparate] = useState(false);
  const askSplit = !!risk && !separate;
  const [known, setKnown] = useState<Map<string, number>>(new Map());
  const [picked, setPicked] = useState<Record<string, string>>({});
  const settled = useMemo(() => dateOrder(cols.date === undefined ? [] : grid.slice(1).map((r) => r[cols.date!] ?? '')), [grid, cols.date]);
  const [order, setOrder] = useState<DateOrder | null>(null);
  const usualFee = s.fees.find((f) => f.isDefault)?.id ?? null;
  const [fee, setFee] = useState(String(usualFee ?? ''));
  const [ownPostage, setOwnPostage] = useState(true);
  const [channel, setChannel] = useState('');
  /** Set once the user has said what the price column holds, or picked it by hand. */
  const [priceKnown, setPriceKnown] = useState(false);
  const [addUp, setAddUp] = useState<OrderAmount[]>([]);
  useEffect(() => {
    api.get<{ columns: SaleColumns & { dayFirst?: number } | null }>(`/column-map/${print}`).then((r) => { if (r.columns) { const { dayFirst, ...rest } = r.columns; if (dayFirst !== undefined) setOrder(dayFirst ? 'dmy' : 'mdy'); setCols(safeColumns(grid, rest)); setSeparate(false); setRemembered(true); setPriceKnown(true); } }, () => {});
    api.get<{ known: { label_key: string; item_id: number }[] }>('/listings').then((r) => setKnown(new Map(r.known.map((k) => [k.label_key, k.item_id]))), () => {});
  }, [print]);
  const use = settled ?? order;
  const priced = cols.price ?? cols.total;
  const unclear = useMemo(() => unclearPrice(grid, cols, mark), [grid, cols, mark]);
  const ask = !priceKnown && unclear !== null;
  const ready = cols.date !== undefined && cols.product !== undefined && priced !== undefined && use !== null && !ask;
  const read = useMemo(() => (ready ? readSales(grid, cols, use!, mark, addUp) : null), [ready, grid, cols, use, mark, addUp]);
  const [showAll, setShowAll] = useState(false);
  const future = read ? read.orders.filter((o) => o.date > today()) : [];
  const dated = read ? read.orders.filter((o) => o.date <= today()) : [];
  // Which of them are here from an earlier import. Null until that has been looked up.
  const [here, setHere] = useState<Set<string> | null>(null);
  const [apart, setApart] = useState<{ differ: Map<string, number>; twins: number }>({ differ: new Map(), twins: 0 });
  /** What the buyer paid in the end, worked out as saving does. */
  const net = (o: SaleOrder) => o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.postage - o.discount - o.refund;
  const asked = JSON.stringify({ keys: dated.map((o) => o.key), paid: dated.map(net), dates: dated.map((o) => o.date), channel: channel.trim() });
  /** Rows of this file that are here already, saved when another column was the order number. */
  const [before, setBefore] = useState<Set<number>>(new Set());
  const [other, setOther] = useState(false);
  const ways = useMemo(() => (ready ? otherWays(grid, cols, use!, mark, addUp) : []), [ready, grid, cols, use, mark, addUp]);
  useEffect(() => {
    setBefore(new Set()); setOther(false);
    if (!dated.length) return;
    let live = true; setHere(null);
    const own = new Set(dated.map((o) => o.key)); const look = ways.filter((w) => !own.has(w.key));
    const parts = Array.from({ length: Math.ceil(look.length / 5000) }, (_, i) => look.slice(i * 5000, (i + 1) * 5000));
    const earlier = Promise.all(parts.map(async (part) => {
      const r = await api.send<{ known: string[]; differ: { key: string }[] }>('POST', '/imports/sales/check', { keys: part.map((w) => w.key), paid: part.map((w) => w.paid), channel: channel.trim() });
      // A row without a number is known by what it holds. A number alone could be another order, so its amount has to match too.
      const known = new Set(r.known); const differ = new Set(r.differ.map((d) => d.key));
      return part.filter((w) => known.has(w.key) && (w.key.startsWith('r:') || !differ.has(w.key))).flatMap((w) => w.rows);
    })).then((rows) => new Set(rows.flat()));
    // If the check fails, saving still leaves repeats alone.
    api.send<{ known: string[]; differ: { key: string; paid: number }[]; twins: number }>('POST', '/imports/sales/check', JSON.parse(asked)).then(async (r) => { const rows = await earlier; if (live) { setBefore(rows); setHere(new Set(r.known)); setApart({ differ: new Map(r.differ.map((d) => [d.key, d.paid])), twins: r.twins }); } }, () => { if (live) setHere(new Set()); });
    return () => { live = false; };
  }, [asked, ways]); // eslint-disable-line
  const orders = dated.filter((o) => !here?.has(o.key)); const repeats = dated.filter((o) => here?.has(o.key));
  const again = orders.filter((o) => read?.rows.get(o.key)?.some((r) => before.has(r))).length;
  const askAgain = again > 0 && !other;
  const labels = useMemo(() => {
    const by = new Map<string, { label: string; qty: number }>();
    for (const o of orders) for (const l of o.lines) { const k = nameKey(l.label); const x = by.get(k); if (x) x.qty += l.qty; else by.set(k, { label: l.label, qty: l.qty }); }
    return [...by].map(([key, v]) => ({ key, ...v })).sort((a, b) => b.qty - a.qty);
  }, [read, here]); // eslint-disable-line
  const sure = (key: string): string | null => {
    if (picked[key] !== undefined) return picked[key];
    const k = known.get(key); if (k && s.byId.has(k)) return String(k);
    const exact = s.recipes.find((r) => nameKey(r.name) === key);
    return exact ? String(exact.productId) : null;
  };
  const guess = (key: string, label: string): string => {
    const known = sure(key); if (known !== null) return known;
    const inside = s.recipes.filter((r) => mentions(label, r.name)).sort((a, b) => b.name.length - a.name.length)[0];
    const near = s.recipes.find((r) => closeness(r.name, label) !== null);
    return String((inside ?? near)?.productId ?? '');
  };
  const goesTo = useMemo(() => new Map(labels.map((l) => [l.key, guess(l.key, l.label)])), [labels, picked, known, s.recipes]); // eslint-disable-line
  /** What each order costs to sell: the amount in the file, or the fees and postage picked on this page. */
  const costOf = (o: SaleOrder) => {
    const own = orderDefaults(o.lines.flatMap((l) => s.recipes.find((r) => String(r.productId) === goesTo.get(nameKey(l.label))) ?? []), usualFee);
    const feeId = fee === 'own' ? own.feeId : fee ? Number(fee) : null;
    const paid = o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.postage - o.discount;
    return { paid, feeId, fee: o.fee ?? orderFees(paid, o.lines.reduce((a, l) => a + l.qty, 0), feeRule(s.fees, feeId)), postagePaid: ownPostage ? own.postage : 0 };
  };
  const sums = orders.map(costOf).reduce((a, c) => ({ paid: a.paid + c.paid, fee: a.fee + c.fee, postage: a.postage + c.postagePaid }), { paid: 0, fee: 0, postage: 0 });
  const anyPostage = s.recipes.some((r) => r.postage > 0); const anyFee = s.recipes.some((r) => r.feeId !== null);
  const unmatched = labels.filter((l) => !goesTo.get(l.key)).length;
  const locked = s.shop.lockedThrough;
  const inLocked = locked ? orders.filter((o) => Number(o.date.slice(0, 4)) <= locked).length : 0;
  const setCol = (role: SaleRole, v: string) => { if (role === 'price' || role === 'total') setPriceKnown(v !== ''); setCols((c) => { const n = { ...c }; if (v !== '' && (role === 'price' || role === 'total')) delete n[role === 'price' ? 'total' : 'price']; for (const k of Object.keys(n) as SaleRole[]) if (String(n[k]) === v) delete n[k]; if (v === '') delete n[role]; else n[role] = Number(v); return n; }); };
  const [early, setEarly] = useState<ApiFail | null>(null);
  const first = orders.reduce((a, o) => (a && a < o.date ? a : o.date), '');
  useEffect(() => setEarly(null), [first]);
  const [effect, setEffect] = useState<Effect | null>(null);
  useEffect(() => setEffect(null), [read, here, channel, fee, ownPostage, goesTo]);
  const confirm = () => save.run(async (key) => {
    const to = `/imports/sales${early ? '?early=1' : ''}`; const body = {
      fingerprint: print, columns: { ...cols, ...(settled === null && order ? { dayFirst: order === 'dmy' ? 1 : 0 } : {}) }, channel, feeId: null,
      match: labels.map((l) => ({ label: l.label.slice(0, 300), itemId: Number(goesTo.get(l.key)) || null })),
      orders: orders.map((o) => { const { feeId, postagePaid } = costOf(o); return { ...o, feeId, postagePaid, lines: o.lines.map((l) => ({ ...l, label: l.label.slice(0, 300) })) }; }),
    };
    try {
      if (!effect) { const e = await api.preview('POST', to, body); if (movesPast(e, today())) { setEffect(e); return; } }
      const r = await api.send<Result>('POST', to, body, key);
      await s.refresh(); window.scrollTo(0, 0); onDone(r);
    } catch (e) { if (!(e instanceof ApiFail) || e.code !== 'early') throw e; setEarly(e); }
  });
  // What still has to be settled before anything can be read, in words.
  const columns = [cols.date === undefined && 'date', cols.product === undefined && 'product', priced === undefined && 'price'].filter((x) => x !== false);
  const questions = [use === null && 'the dates', ask && 'the price'].filter((x) => x !== false);
  const status = columns.length ? `Pick the ${columns.length > 1 ? `${columns.slice(0, -1).join(', ')} and ${columns.at(-1)} columns` : `${columns[0]} column`}`
    : questions.length ? `${questions.length > 1 ? 'Two questions' : 'One question'} about ${questions.join(' and ')}`
      : here === null && dated.length ? 'Checking for repeats' : !orders.length && repeats.length ? 'Nothing new in this file' : `${count(orders.length, 'order')}${unmatched ? `, ${count(unmatched, 'name')} without a recipe` : ''}`;
  const open = columns.length + questions.length > 0;
  const colsRef = useRef<HTMLElement>(null);
  const showOpen = () => {
    if (columns.length) return toFirstError();
    const el = colsRef.current?.querySelector<HTMLElement>(use === null ? '[name="order"]' : '[data-testid="ask-price"] button');
    el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'center' });
  };
  const named = heading.findIndex(h => /^name$/i.test(h.trim()));
  const useName = named >= 0 && safeColumns(grid, { order: named }).order === named;
  const left = (read ? read.canceled.length + read.problems.length : 0) + repeats.length + future.length;
  const rowsOf = (key: string) => read?.rows.get(key)?.map(r => r + 1).join(', ');
  const unlike = repeats.filter((o) => apart.differ.has(o.key));
  const secret = heading.filter((h) => h && isPrivate(h)).length;
  return (
    <Page title="Check your sales" record={false}>
      <div className="between"><p className="measure">{remembered ? 'You have imported a file like this before, so its columns are filled in. ' : ''}Nothing is saved yet.</p><button type="button" className="link" onClick={back}>Use another file</button></div>
      <p className="note" data-testid="honest">Check the dates and amounts below against your own file.</p>
      <section className="sheet stack" aria-labelledby="cols-h" ref={colsRef}><h2 id="cols-h">Which column is which?</h2>
        <div className="fields">{SALE_ROLES.map((r) => (
          <SelectField key={r.role} label={`${r.name}${r.needed || r.role === 'price' || r.role === 'total' ? '' : ' (optional)'}`} hint={r.hint || undefined} value={cols[r.role] === undefined ? '' : String(cols[r.role])} error={r.needed && cols[r.role] === undefined ? `Pick the ${r.name.toLowerCase()} column.` : r.role === 'price' && priced === undefined ? 'Pick this one, or the total for the line.' : null} onChange={(v) => { setSeparate(false); setCol(r.role, v); }}>
            <option value="">{r.needed ? 'Pick a column' : 'Not in this file'}</option>
            {heading.map((h, i) => (isPrivate(h) || (/^name$/i.test(h.trim()) && (!useName || r.role !== 'order')) ? null : <option key={i} value={i}>{h || `Column ${i + 1}`}{grid[1]?.[i] && !/^name$/i.test(h.trim()) ? `: ${grid[1][i].slice(0, 24)}` : ''}</option>))}
          </SelectField>))}</div>
        {risk && <div className="note bad stack-s">
          <p>Orders may be split. The same value appears more than once in {risk}, but it is not used to join rows. Check the totals and pick the right order number column above.</p>
          <label className="check"><input type="checkbox" checked={separate} onChange={e => setSeparate(e.target.checked)} />{cols.order === undefined ? 'Each row is a separate order' : 'The selected order numbers are right'}</label>
        </div>}
        {again > 0 && <div className="note bad stack-s" data-testid="again">
          <p><span className="strong">{again === 1 ? 'This sale may' : 'These sales may'} be here already.</span> {count(again, 'order')} in this file {again === 1 ? 'matches' : 'match'} sales you saved when the order number was read another way. Saving again would count them twice.</p>
          <p>To correct the earlier import, press <span className="strong">Use another file</span>, undo that import, then read this file again. If you have imported something since, delete those sales on the <Link to="/sales">Sales page</Link> instead.</p>
          <label className="check"><input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} />These are different sales, so add them too</label>
        </div>}
        {named >= 0 && !useName && <p className="note" data-testid="name-column">The Name column is left out because it could hold buyer names. If it contains order numbers, rename the heading Order number and read the file again.</p>}
        {secret > 0 && <p className="small quiet">{count(secret, 'column')} about your buyers left out. They stay on your device.</p>}
        {settled === null && <fieldset><legend className="label">Is {grid.slice(1).map((r) => r[cols.date!] ?? '').find((t) => dateOrder([t]) === null)} month first or day first?</legend><div className="row"><label className="check"><input type="radio" name="order" checked={order === 'mdy'} onChange={() => setOrder('mdy')} />Month first</label><label className="check"><input type="radio" name="order" checked={order === 'dmy'} onChange={() => setOrder('dmy')} />Day first</label></div></fieldset>}
        {ask && <fieldset className="note stack-s" data-testid="ask-price"><legend className="sr">What the {heading[priced!]} column holds</legend>
          <p><span className="strong">Is "{heading[priced!]}" the price of one, or the total for the line?</span> Row {unclear.row + 1} has {unclear.qty} of {grid[unclear.row]![cols.product ?? -1]?.slice(0, 50) || 'one product'} and {s.$(unclear.amount)}.</p>
          <div className="row"><button type="button" className="btn plain" onClick={() => setCol('total', String(priced))}>Total for the line: {unclear.qty} for {s.$(unclear.amount)}</button><button type="button" className="btn plain" onClick={() => setCol('price', String(priced))}>Price of one: {unclear.qty} for {s.$(unclear.amount * unclear.qty)}</button></div></fieldset>}
        <div className="fields">
          {cols.fee === undefined && <SelectField label="Selling fees to use" value={fee} onChange={setFee} hint={<Link to="/settings#fees">Change fee rates</Link>}><option value="">No fees</option>{anyFee && <option value="own">The fees set on each recipe</option>}{s.fees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</SelectField>}
          <TextField label="Where these sold (optional)" value={channel} onChange={setChannel} />
        </div>
        {anyPostage && <label className="check"><input type="checkbox" checked={ownPostage} onChange={(e) => setOwnPostage(e.target.checked)} /><span>Take off the postage you pay, as set on each recipe<br /><span className="small quiet">Once for each order. An order with several products uses the highest.</span></span></label>}
      </section>
      {read && [read.repeated, read.added, read.minus].some((x) => Object.keys(x).length > 0) && (
        <section className="sheet stack" aria-labelledby="count-h" data-testid="how-counted"><h2 id="count-h">How order amounts were counted</h2>
          {(Object.entries(read.repeated) as [OrderAmount, Counted][]).map(([k, x]) => (
            <label className="check" key={k}><input type="checkbox" checked={addUp.includes(k)} onChange={(e) => setAddUp(e.target.checked ? [...addUp, k] : addUp.filter((o) => o !== k))} />
              <span><span className="strong">{AMOUNT_NAMES[k]}: {addUp.includes(k) ? 'every line added up' : 'counted once for each order'}.</span> {x.orders === 1 ? 'One order repeats' : `${x.orders} orders repeat`} the same amount on every line{x.example.order ? `, such as ${s.$(x.example.amounts[0]!)} on all ${x.example.amounts.length} lines of order ${x.example.order}` : ''}. Tick this if each line has its own.</span></label>))}
          {(Object.entries(read.added) as [OrderAmount, Counted][]).map(([k, x]) => <p key={k}><span className="strong">{AMOUNT_NAMES[k]}: added up.</span> {x.orders === 1 ? 'One order has' : `${x.orders} orders have`} amounts on some or all lines{x.example.order ? `, such as ${x.example.amounts.slice(0, 3).map((n) => s.$(n)).join(' and ')} on order ${x.example.order}` : ''}.</p>)}
          {(Object.entries(read.minus) as [OrderAmount, Counted][]).map(([k, x]) => <p key={k}><span className="strong">{AMOUNT_NAMES[k]}: taken off.</span> Every {k === 'fee' ? 'selling fee' : 'discount'} on a sale in this file has a minus sign, so {k === 'fee' ? 'it counts as a cost to you' : 'it lowers what the buyer paid'}, such as {s.$(x.example.amounts[0]!)}{x.example.order ? ` on order ${x.example.order}` : ''}. If that is not what the minus means, change the column above to Not in this file.</p>)}
        </section>)}
      {read && labels.length > 0 && (
        <section className="sheet stack" aria-labelledby="lab-h"><div><h2 id="lab-h">Which recipe is each listing?</h2><p className="quiet">Matched once and remembered. Anything left unmatched counts as a sale with its cost marked missing.</p></div>
          <div className="fields">{labels.slice(0, 60).map((l) => <SelectField key={l.key} label={l.label.slice(0, 90)} hint={`${count(l.qty, 'sold', 'sold')}${sure(l.key) === null && guess(l.key, l.label) ? '. Our guess from the name, so check it' : ''}`} value={guess(l.key, l.label)} onChange={(v) => setPicked({ ...picked, [l.key]: v })}><option value="">No recipe yet</option>{s.recipes.map((r) => <option key={r.id} value={r.productId}>{r.name}</option>)}</SelectField>)}</div>
          {labels.length > 60 && <p className="quiet">{labels.length - 60} more names use the closest recipe, or stay unmatched. You can match them on the Sales page.</p>}
        </section>)}
      {read && (
        <section className="sheet flush" aria-labelledby="pre-h"><div className="sheet-head"><h2 id="pre-h">{count(orders.length, 'order')} to add</h2><span className="quiet small">{dated.length > 6 && <button type="button" className="link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show first 6' : 'Show all ' + dated.length}</button>}</span></div>
          {repeats.length > 0 && <p className="note" style={{ margin: '12px 16px 0' }} data-testid="repeats">{count(repeats.length, 'order is', 'orders are')} already here, so {repeats.length === 1 ? 'it is' : 'they are'} left out of these totals and won't be added again.</p>}
          {unlike.length > 0 && <div className="note bad stack-s" style={{ margin: '12px 16px 0' }} data-testid="differ"><p><span className="strong">Same number, different amount.</span> {unlike.map((o) => `Order ${o.order} is ${s.$(apart.differ.get(o.key)!)} in your sales and ${s.$(net(o))} in this file`).join('. ')}.</p><p>If this file is from another shop, say where these sold above, and on the sales from the first shop too. If there was a refund, type it on the sale yourself.</p></div>}
          {apart.twins > 0 && <p className="note" style={{ margin: '12px 16px 0' }} data-testid="twins">{count(apart.twins, 'order has', 'orders have')} the same number, date and amount as a sale from another place. If it is the same shop, type its name as you did before, or {apart.twins === 1 ? 'it' : 'they'} will count twice.</p>}
          <p style={{ padding: '12px 16px' }} data-testid="sales-totals">Buyers paid <span className="num strong">{s.$(sums.paid)}</span>. Fees <span className="num strong">{s.$(sums.fee)}</span>.{anyPostage && <> Postage you pay <span className="num strong">{s.$(sums.postage)}</span>.</>}</p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Orders to add"><table className="orders" data-testid="sales-preview"><thead><tr><th>Date</th><th>Order</th><th>Items</th><th className="right">Buyer paid</th><th className="right">Fee</th>{anyPostage && <th className="right">Postage you pay</th>}</tr></thead><tbody>
            {[...orders, ...repeats].slice(0, showAll ? undefined : 6).map((o) => { const c = costOf(o); return <tr key={o.key}><td className="nowrap">{dayText(o.date)}</td><td className={o.order ? 'numbered' : undefined}>{o.order}{here?.has(o.key) && <> <span className="tag">Already here</span></>}</td><td className="wrap-any">{o.lines.map((l) => `${l.qty} x ${l.label.slice(0, 50)}`).join(', ')}{o.refund > 0 && <span className="quiet"> (refund {s.$(o.refund)})</span>}</td><td className="right num">{s.$(c.paid)}</td><td className="right num">{s.$(c.fee)}</td>{anyPostage && <td className="right num">{s.$(c.postagePaid)}</td>}</tr>; })}
          </tbody></table></div></section>)}
      {read && left > 0 && (
        <details className="sheet wrap-any" open><summary className="strong">Left out: {count(left, 'order')}</summary>
          <ul className="ticks">
            {read.canceled.map(n => <li key={'c:' + n}>1 canceled order: {n} (rows: {rowsOf('c:' + n)})</li>)}
            {future.map(o => <li key={o.key}>Order {o.order} (rows: {rowsOf(o.key)}) is dated in the future: {o.date}.</li>)}
            {repeats.map(o => <li key={o.key}>Order {o.order} (rows: {rowsOf(o.key)}) is already here.</li>)}
            {read.problems.map(p => <li key={p.row}>{p.reason}.</li>)}
          </ul>
          {read.problems.length > 0 && <p>Check the original order. For a real sale, type the whole sale by hand on the <Link to="/sales">Sales page</Link>. Use positive amounts for discounts and refunds.</p>}
        </details>)}
      {inLocked > 0 && <p className="note bad">{count(inLocked, 'order is', 'orders are')} in {locked} or earlier, which you have locked. <Link to={`/records?year=${locked}`}>Unlock the year</Link> before importing them.</p>}
      {early && <EarlyNote early={early} />}
      {effect && <EffectNote effect={effect} s={s} arrive />}
      <SaveError error={save.error} />
      <div className="savebar"><span className="strong">{askSplit ? 'Check the order numbers' : askAgain ? 'Check for sales already here' : status}</span><div className="row">{open && <button type="button" className="link" onClick={showOpen}>Show me</button>}<button type="button" className="btn" disabled={askSplit || askAgain || !orders.length || here === null || save.busy || inLocked > 0} onClick={confirm}>{save.busy ? 'Saving' : `${effect ? 'Save anyway:' : early ? 'Start earlier and save' : 'Save'} ${count(orders.length, 'order')}, ${left} left out`}</button></div></div>
    </Page>
  );
}

function Finished({ result, again }: { result: Result; again: () => void }) {
  const s = useShop();
  return (
    <Page title={result.added ? `${count(result.added, 'sale')} added` : 'Nothing new in that file'} record={false}>
      <div className="sheet stack measure">
        {result.repeats > 0 && <p>{count(result.repeats, 'order was', 'orders were')} already here, so {result.repeats === 1 ? 'it was' : 'they were'} left alone.</p>}
        {result.added > 0 && <p>Finished goods and materials have come off your shelf.</p>}
        {s.unmatched > 0 && <p><Link to="/sales?show=unmatched">Match {count(s.unmatched, 'sold item')}</Link> to a recipe so their cost counts.</p>}
        <div className="row"><Link to="/sales" className="btn">See my sales</Link><button type="button" className="btn plain" onClick={again}>Import another file</button>{result.added > 0 && <UndoImport id={result.importId} which="this" after="Everything it added is gone." done={again}><SalesGo n={result.added} /></UndoImport>}</div>
      </div>
    </Page>
  );
}
