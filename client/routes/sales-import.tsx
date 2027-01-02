import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { closeness, mentions, nameKey } from '../../shared/import/names.ts';
import { dateOrder, fingerprint, resolveColumns, safeColumns, splitRisk, withNumbers, readSales, SALE_ROLES, unclearPrice, type DateOrder, type Counted, type OrderAmount, type SaleColumns, type SaleLine, type SaleOrder, type SaleRole } from '../../shared/import/sales.ts';
import { movesPast } from '../../shared/edit.ts';
import type { DecimalMark } from '../../shared/money.ts';
import { orderDefaults, orderFees } from '../../shared/recipe.ts';
import type { Review } from '../../backend/repeats.ts';
import type { Effect } from '../../shared/types.ts';
import { answers, api, ApiFail, today, type Side } from '../api.ts';
import { EffectNote } from '../parts/record.tsx';
import { useRemembered } from '../parts/remembered.tsx';
import { Page } from '../parts/shell.tsx';
import { count, dayText, EarlyNote, SaveError, SelectField, SideNote, TextField, toFirstError, useSave } from '../parts/ui.tsx';
import { feeRule, useShop } from '../store.tsx';
import { PasteBox } from '../parts/paste.tsx';
import { LastSales, SalesGo, UndoImport } from '../parts/undo.tsx';

interface Sheet { grid: Grid; mark: DecimalMark }
const AMOUNT_NAMES: Record<OrderAmount, string> = { postage: 'Postage', discount: 'Discounts', fee: 'Selling fees', refund: 'Refunds' };
const itemsText = (items: SaleLine[]) => items.map(l => `${l.qty} x ${l.label}`).join(', ');
const differences = (saved: Review['possible'][number], file: SaleOrder, paid: number) => {
  const signs = (lines: SaleLine[]) => JSON.stringify(lines.map(l => [l.label, l.qty, l.price]).sort());
  return [saved.date !== file.date && 'date', saved.order !== file.order && 'number',
    signs(saved.items) !== signs(file.lines) && 'items', saved.paid !== paid && 'amount'].filter(Boolean).join(', ');
};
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
            <ul className="ticks"><li>Remove buyer details first. Check the columns before saving.</li><li>Import one shop at a time. Check for earlier sales, especially if the file has changed.</li></ul>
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
  const reading = useMemo(() => resolveColumns(grid), [grid]);
  const [cols, setCols] = useState<SaleColumns>(reading.cols);
  const [remembered, setRemembered] = useState(false);
  const [answered, setAnswered] = useState<SaleRole[]>([]);
  const pending = reading.questions.filter(q => !answered.includes(q.role));
  const risk = useMemo(() => splitRisk(grid, cols, reading), [grid, cols, reading]);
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
  const waiting = useRemembered(async () => {
    const [map, names] = await Promise.all([api.get<{ columns: SaleColumns & { dayFirst?: number; priceKnown?: number } | null }>(`/column-map/${print}`),
      api.get<{ known: { label_key: string; item_id: number }[] }>('/listings')]);
    if (map.columns === undefined || !Array.isArray(names.known)) throw Error();
    return () => {
      setKnown(new Map(names.known.map(k => [k.label_key, k.item_id])));
      if (!map.columns) return;
      const { dayFirst, priceKnown, ...rest } = map.columns;
      const previous = safeColumns(grid, rest, reading);
      // A remembered guess must never answer today's question or turn shipping into a selling fee.
      if (previous.fee !== undefined && reading.shipping(previous.fee)) delete previous.fee;
      for (const role of ['price', 'total'] as const) {
        if (previous[role] !== undefined && reading.orderTotal(previous[role])) delete previous[role];
      }
      const next = { ...reading.cols, ...previous };
      for (const role of Object.keys(reading.cols) as SaleRole[]) {
        if (previous[role] === undefined && Object.values(previous).includes(next[role]!)) delete next[role];
      }
      if (previous.total !== undefined) delete next.price;
      if (previous.price !== undefined) delete next.total;
      for (const q of reading.questions) delete next[q.role];
      if (dayFirst !== undefined && next.date === previous.date) setOrder(dayFirst ? 'dmy' : 'mdy');
      setCols(next); setRemembered(true); setPriceKnown(priceKnown === 1);
    };
  }, back);
  const loaded = !waiting;
  const use = settled ?? order;
  const priced = cols.price ?? cols.total;
  const unclear = useMemo(() => unclearPrice(grid, cols, mark, reading), [grid, cols, mark, reading]);
  const ask = !priceKnown && unclear !== null;
  const ready = loaded && cols.date !== undefined && cols.product !== undefined && priced !== undefined && use !== null && !ask;
  const [scope, setScope] = useState<'line' | 'order' | null>(null);
  const [decisions, setDecisions] = useState(new Map<string, boolean>());
  const perLine = useMemo(() => ready ? readSales(grid, cols, use!, mark, addUp, false, decisions) : null, [ready, grid, cols, use, mark, addUp, decisions]);
  const read = useMemo(() => perLine && scope === 'order' ? readSales(grid, cols, use!, mark, addUp, true, decisions) : perLine, [perLine, grid, cols, use, mark, addUp, scope, decisions]);
  const askStatus = read?.unknown.some(q => !decisions.has(q.key));
  const [showAll, setShowAll] = useState(false);
  const [allColumns, setAllColumns] = useState(false);
  const future = read ? read.orders.filter((o) => o.date > today()) : [];
  const dated = useMemo(() => read ? withNumbers(grid, read, reading).filter(o => o.date <= today()) : [], [read, grid, reading]);
  const source = perLine?.orders.filter(o => o.date <= today()) ?? [];
  const extra = source.reduce((sum, o) => sum + (perLine?.scope.get(o.key) ?? 0), 0);
  const askScope = extra > 0 && scope === null;
  const [retry, tryAgain] = useState(0);
  const request = useMemo(() => ({ orders: dated, channel }), [dated, channel, retry]);
  const [check, setCheck] = useState<{ request: typeof request; result: Review | null }>();
  const [choice, setChoice] = useState<'skip' | 'different' | null>(null);
  useEffect(() => {
    let live = true; setChoice(null);
    if (!dated.length || !loaded || askScope || askStatus) return;
    const fail = () => { if (live) setCheck({ request, result: null }); live = false; };
    const timer = window.setTimeout(fail, 15000);
    api.send<Review>('POST', '/imports/sales/check', request).then(result => {
      if (!Number.isInteger(result.version) || !Array.isArray(result.known) || !Array.isArray(result.possible)) return fail();
      if (live) setCheck({ request, result });
    }, fail).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [request, loaded, askScope, askStatus]);
  // An answer belongs to one reading, including while a new check is starting.
  const result = check?.request === request ? check.result : undefined;
  const possible = result?.possible ?? [];
  const here = useMemo(() => result ? new Set([...result.known, ...(choice === 'skip' ? result.possible.map(x => x.key) : [])]) : null, [result, choice]);
  const orders = dated.filter(o => !here?.has(o.key)); const repeats = dated.filter(o => here?.has(o.key));
  const unnumbered = repeats.some(o => !o.order);
  const noNew = unnumbered ? 'All sales match saved entries' : 'Nothing new in this file';
  const askAgain = possible.length > 0 && !choice;
  const byKey = new Map(dated.map(o => [o.key, o]));
  const net = (o: SaleOrder) => o.lines.reduce((a, l) => a + l.qty * l.price, 0) + o.postage - o.discount - o.refund;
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
  const setCol = (role: SaleRole, v: string) => {
    setSeparate(false); setAddUp([]); setScope(null);
    if (role === 'date') setOrder(null);
    if (role === 'price' || role === 'total') setPriceKnown(v !== '');
    const next = { ...cols }; const displaced = new Set<SaleRole>();
    if (v && (role === 'price' || role === 'total')) displaced.add(role === 'price' ? 'total' : 'price');
    for (const k of Object.keys(next) as SaleRole[]) if (String(next[k]) === v) displaced.add(k);
    for (const k of displaced) delete next[k];
    if (!v) delete next[role]; else next[role] = Number(v);
    setAnswered(a => [...a.filter(k => !displaced.has(k) && k !== role), role]);
    setCols(next);
  };
  const [early, setEarly] = useState<ApiFail | null>(null);
  const first = orders.reduce((a, o) => (a && a < o.date ? a : o.date), '');
  useEffect(() => setEarly(null), [first]);
  const [effect, setEffect] = useState<Effect | null>(null);
  useEffect(() => setEffect(null), [read, here, channel, fee, ownPostage, goesTo]);
  const [sameDay, setSameDay] = useState<{ ask: ApiFail; side: Side | null } | null>(null);
  useEffect(() => setSameDay(null), [read, here, goesTo]);
  const [uncertain, setUncertain] = useState(false);
  const confirm = (now?: Side) => save.run(async (key) => {
    const side = now ?? sameDay?.side ?? null;
    if (now && sameDay) setSameDay({ ...sameDay, side: now });
    const to = `/imports/sales${answers(!!early, side ?? 'ask')}`; const body = {
      version: result?.version, different: choice === 'different',
      fingerprint: print, columns: { ...cols, ...(priceKnown ? { priceKnown: 1 } : {}), ...(settled === null && order ? { dayFirst: order === 'dmy' ? 1 : 0 } : {}) }, channel, feeId: null,
      match: labels.map((l) => ({ label: l.label.slice(0, 300), itemId: Number(goesTo.get(l.key)) || null })),
      orders: orders.map((o) => { const { feeId, postagePaid } = costOf(o); return { ...o, feeId, postagePaid, lines: o.lines.map((l) => ({ ...l, label: l.label.slice(0, 300) })) }; }),
    };
    let writing = false;
    try {
      if (!effect || now) { setEffect(null); const e = await api.preview('POST', to, body); if (movesPast(e, today())) { setEffect(e); return; } }
      writing = true;
      const r = await api.send<Result>('POST', to, body, key);
      if (!Number.isInteger(r.added)) throw Error();
      await s.refresh(); window.scrollTo(0, 0); onDone(r);
    } catch (e) {
      if (e instanceof ApiFail && e.code === 'early') { setEarly(e); return; }
      if (e instanceof ApiFail && e.code === 'side') { setSameDay({ ask: e, side: null }); return; }
      setCheck({ request, result: null });
      if (writing && (!(e instanceof ApiFail) || e.code === 'fault' || e.code === 'storage')) {
        setUncertain(true); return;
      }
      throw e;
    }
  });
  if (waiting) return waiting;
  // What still has to be settled before anything can be read, in words.
  const columns = [cols.date === undefined && 'date', cols.product === undefined && 'product', priced === undefined && 'price'].filter((x) => x !== false);
  const questions = [use === null && 'the dates', ask && 'the price'].filter((x) => x !== false);
  const status = columns.length ? `Pick the ${columns.length > 1 ? `${columns.slice(0, -1).join(', ')} and ${columns.at(-1)} columns` : `${columns[0]} column`}`
    : questions.length ? `${questions.length > 1 ? 'Two questions' : 'One question'} about ${questions.join(' and ')}`
      : here === null && dated.length ? 'Checking for repeats' : !orders.length && repeats.length ? noNew : `${count(orders.length, 'sale')}, ${s.$(orders.reduce((sum, o) => sum + net(o), 0))}${orders.some(o => o.refund) ? ' after refunds' : ''}${unmatched ? `, ${count(unmatched, 'name')} without a recipe` : ''}`;
  const issue = pending.length ? ['Choose the columns', '[data-testid^="choose-"] button']
    : columns.length ? [status, 'missing']
    : use === null ? [status, '[name="order"]']
    : ask ? [status, '[data-testid="ask-price"] button']
    : askSplit ? ['Check the order numbers', '[data-testid="split"] input']
    : askStatus ? ['Check for cancellations', '[data-testid="status-question"][data-open="true"] button']
    : askScope ? ['Check the repeated totals', '[data-testid="scope"] button']
    : askAgain ? ['Check for sales already here', '[data-testid="again"] button']
    : inLocked ? ['The year is locked', '#locked-year a']
    : !orders.length ? [repeats.length ? noNew : 'No orders to add', choice === 'skip' ? '[data-testid="again"] button' : '#left-out summary'] : null;
  const showOpen = () => {
    if (issue?.[1] === 'missing') return toFirstError();
    if (!issue?.[1]) return;
    const el = document.querySelector<HTMLElement>(issue[1]);
    el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: 'center' });
  };
  const left = (read ? read.canceled.length + read.problems.length : 0) + repeats.length + future.length;
  const rowsOf = (key: string) => read?.rows.get(key)?.map(r => r + 1).join(', ');
  const title = (i: number) => heading[i] || `Column ${i + 1}`;
  const unused = reading.unused(cols);
  const shown = allColumns ? unused : unused.slice(0, 4);
  const hidden = shown.filter(i => reading.hidden.has(i));
  const amounts = unused.filter(i => reading.amounts.has(i) && reading.allowed(i, 'total'));
  const amount = amounts.find(reading.orderTotal) ?? amounts[0];
  const priceHelp = amount === undefined ? 'Pick this one, or the total for the line.'
    : `${title(amount).length <= 13 ? title(amount) : `Column ${amount + 1}`}? ${reading.orderTotal(amount) ? 'Pick as total.' : 'Check the price.'}`;
  const whole = scope === 'order' && extra > 0;
  const fields = SALE_ROLES.map(r => {
    if (!whole) return r;
    if (r.role === (cols.total === undefined ? 'price' : 'total')) return { ...r, name: 'Whole order when repeated', hint: `Counted once when repeated. Otherwise: ${r.role === 'total' ? 'each line' : 'each item'}.` };
    return r.role === 'total' ? { ...r, name: 'Other total', hint: 'Choose to change the amount column' } : r;
  });
  const lineSum = extra ? source.reduce((sum, o) => sum + net(o) + o.refund, 0) : 0;
  const checked = new Set(reading.statuses);
  if (cols.canceled !== undefined) checked.add(cols.canceled);
  const retryCheck = () => { save.setError(null); setEarly(null); tryAgain(n => n + 1); };
  const single = possible.length === 1;
  const skipped = possible.reduce((sum, x) => sum + net(byKey.get(x.key)!), 0);
  return (
    <Page title="Check your sales" record={false}>
      <div className="between"><p className="measure">{uncertain ? <>We don't know whether those sales were saved. Check <Link to="/sales">Sales</Link> before saving again.</> : <>{remembered ? 'You have imported a file like this before, so its columns are filled in. ' : ''}Nothing is saved yet.</>}</p><button type="button" className="link" onClick={back}>Use another file</button></div>
      <p className="note" data-testid="honest">Check the dates and amounts below against your own file.</p>
      <section className="sheet stack" aria-labelledby="cols-h"><h2 id="cols-h">Which column is which?</h2>
        {pending.map(q => <div className="note bad stack-s wrap-any" key={q.role} data-testid={`choose-${q.role}`}>
          <p>{q.columns.length === 1 ? `Does this column show the ${SALE_ROLES.find(r => r.role === q.role)!.name.toLowerCase()} in money? Check row ${q.row + 1}.`
            : q.role === 'order' ? `Which order number should we use to join rows and spot repeats? Row ${q.row + 1} has different numbers in these columns.`
            : q.role === 'qty' ? `Which column tells us how many sold? The quantities on row ${q.row + 1} disagree.`
            : `Which column gives the ${SALE_ROLES.find(r => r.role === q.role)!.name.toLowerCase()}? The values on row ${q.row + 1} disagree.`}</p>
          <div className="row">{q.columns.map(i => <button className="btn plain wrap-any" type="button" key={i} onClick={() => setCol(q.role, String(i))}>{i + 1}. {title(i)}: {grid[q.row]![i] || '(blank)'}</button>)}
          {!['date', 'product', 'price', 'total'].includes(q.role) && <button className="link" type="button" onClick={() => setCol(q.role, '')}>Use none of these</button>}</div>
        </div>)}
        <div className="fields">{fields.map((r) => (
          <SelectField key={r.role} label={`${r.name}${r.needed || r.role === 'price' || r.role === 'total' ? '' : ' (optional)'}`} hint={r.hint || undefined} value={cols[r.role] === undefined ? '' : String(cols[r.role])} error={r.needed && cols[r.role] === undefined ? `Pick the ${r.name.toLowerCase()} column.` : r.role === 'price' && priced === undefined ? priceHelp : null} onChange={v => setCol(r.role, v)}>
            <option value="">{r.needed || pending.some(q => q.role === r.role) ? 'Pick a column' : cols[r.role] !== undefined || answered.includes(r.role) ? 'Use none' : 'None found'}</option>
            {heading.map((h, i) => (!reading.allowed(i, r.role) || (r.role === 'order' && reading.answers.has(i)) ? null : <option key={i} value={i}>{title(i)}{grid[1]?.[i] && !reading.statusOnly.has(i) && !/^name$/i.test(h.trim()) ? `: ${grid[1][i].slice(0, 24)}` : ''}</option>))}
          </SelectField>))}</div>
        {checked.size > 0 && <p className="small quiet wrap-any">Columns checked for cancellations, voids and refunds: {[...checked].map(title).join(', ')}. We check all recognized status columns, even if you pick another.</p>}
        {read?.unknown.map(q => <div key={q.key} className="note stack-s wrap-any" data-testid="status-question" data-open={!decisions.has(q.key)}>
          <p>In column {q.column + 1}, {title(q.column)}, does {q.code ? `"${q.code}"` : q.date ? 'the date' : 'the entry'} on row {q.row + 1} mean the order was canceled or voided? This answer applies to every {q.date ? 'date' : 'matching entry'} in that column.</p>
          <div className="row">{[true, false].map(skip => <button key={String(skip)} type="button" aria-pressed={decisions.get(q.key) === skip} className={decisions.get(q.key) === skip ? 'btn' : 'btn plain'} onClick={() => {
            setDecisions(new Map(decisions).set(q.key, skip)); setScope(null);
          }}>{skip ? 'Yes, leave it out' : 'No, keep it'}</button>)}</div>
        </div>)}
        {read && checked.size > 0 && !askStatus && <p data-testid="canceled" className="note wrap-any">{count(read.canceled.length, 'sale')} left out as canceled or voided{read.canceled.length ? `: ${read.canceled.join(', ')}` : ''}.</p>}
        {unused.length > 0 && <div className="note wrap-any" data-testid="unused">
          Not counted: {shown.map(title).join(', ')}.{' '}
          {unused.length > 4 && <button className="link" type="button" aria-expanded={allColumns} onClick={() => setAllColumns(!allColumns)}>{allColumns ? 'Show fewer' : `Show all ${unused.length} columns`}</button>}
          {unused.some(i => reading.rates.has(i)) && ' Replace percentages with money amounts and change the heading before reading again.'}
          {hidden.length > 0 && <p className="small quiet" data-testid="hidden">Hidden for privacy or unclear contents: {hidden.map(title).join(', ')}. Remove personal details before renaming a sale column.</p>}
        </div>}
        {risk && <div data-testid="split" className="note bad stack-s">
          <p>Orders may be split. The same value appears more than once in {risk}, but it is not used to join rows. Check the totals and pick the right order number column above.</p>
          <label className="check"><input type="checkbox" checked={separate} onChange={e => setSeparate(e.target.checked)} />{cols.order === undefined ? 'Each row is a separate order' : 'The selected order numbers are right'}</label>
        </div>}
        {possible.length > 0 && <div className="note bad stack-s wrap-any" data-testid="again">
          <p className="strong">{single ? 'Is this order already recorded?' : `Are all ${possible.length} of these orders already recorded?`}</p>
          <ul>{possible.map(x => {
            const o = byKey.get(x.key)!; const diff = differences(x, o, net(o));
            return <li key={x.key}>
              <p>Saved: {x.date}, {x.order || 'no number'}, {itemsText(x.items)}, {s.$(x.paid)}.</p>
              <p>{read?.rows.get(x.key)?.length === 1 ? 'Row' : 'Rows'} {rowsOf(x.key)} in this file: {o.date}, {o.order || 'no number'}, {itemsText(o.lines)}, {s.$(net(o))}.</p>
              <p>{diff ? `Different: ${diff}.` : 'These details match.'}</p>
            </li>;
          })}</ul>
          <p>Amounts are after refunds. Edit changed orders on <Link to="/sales">Sales</Link>.{!single && ' If only some are new, give each new sale a unique order number in an Order ID column and import just those sales.'}</p>
          <p className="strong">Skip {count(possible.length, 'sale')} worth {s.$(skipped)} only if every item is already recorded. Two customers can buy the same thing for the same price.</p>
          <div className="row">
            <button type="button" className={choice === 'skip' ? 'btn' : 'btn plain'} aria-pressed={choice === 'skip'} onClick={() => setChoice(choice === 'skip' ? null : 'skip')}>{single ? "Yes, it's the same sale. Skip it." : 'Yes, these are the same sales. Skip them.'}</button>
            <button type="button" className={choice === 'different' ? 'btn' : 'btn plain'} aria-pressed={choice === 'different'} onClick={() => setChoice(choice === 'different' ? null : 'different')}>{single ? "No, it's a different sale. Add it." : 'No, these are different sales. Add them.'}</button>
          </div>
        </div>}
        {settled === null && <fieldset><legend className="label">Is {grid.slice(1).map((r) => r[cols.date!] ?? '').find((t) => dateOrder([t]) === null)} month first or day first?</legend><div className="row"><label className="check"><input type="radio" name="order" checked={order === 'mdy'} onChange={() => setOrder('mdy')} />Month first</label><label className="check"><input type="radio" name="order" checked={order === 'dmy'} onChange={() => setOrder('dmy')} />Day first</label></div></fieldset>}
        {!askStatus && extra > 0 && <div className="note stack-s wrap-any" data-testid="scope">
          <p>Where "{title(priced!)}" repeats on every line of an order, is it for each line{cols.price !== undefined && ' at the price per item'} or the whole order? Compare the file totals before refunds and repeats. A whole order total is shared equally across items, with any spare cents on the first items.</p>
          <div className="row">{(['line', 'order'] as const).map(k => <button key={k} type="button" aria-pressed={scope === k} className={scope === k ? 'btn' : 'btn plain'} onClick={() => setScope(k)}>{k === 'line' ? 'Each line' : 'Whole order'}: {s.$(k === 'line' ? lineSum : lineSum - extra)}</button>)}</div>
        </div>}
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
          {(Object.entries(read.minus) as [OrderAmount, Counted][]).map(([k, x]) => <p key={k}><span className="strong">{AMOUNT_NAMES[k]}: taken off.</span> Every {k === 'fee' ? 'selling fee' : 'discount'} on a sale in this file has a minus sign, so {k === 'fee' ? 'it counts as a cost to you' : 'it lowers what the buyer paid'}, such as {s.$(x.example.amounts[0]!)}{x.example.order ? ` on order ${x.example.order}` : ''}. If that is not what the minus means, choose Use none for that column above.</p>)}
        </section>)}
      {read && labels.length > 0 && (
        <section className="sheet stack" aria-labelledby="lab-h"><div><h2 id="lab-h">Which recipe is each listing?</h2><p className="quiet">Matched once and remembered. Anything left unmatched counts as a sale with its cost marked missing.</p></div>
          <div className="fields">{labels.slice(0, 60).map((l) => <SelectField key={l.key} label={l.label.slice(0, 90)} hint={`${count(l.qty, 'sold', 'sold')}${sure(l.key) === null && guess(l.key, l.label) ? '. Our guess from the name, so check it' : ''}`} value={guess(l.key, l.label)} onChange={(v) => setPicked({ ...picked, [l.key]: v })}><option value="">No recipe yet</option>{s.recipes.map((r) => <option key={r.id} value={r.productId}>{r.name}</option>)}</SelectField>)}</div>
          {labels.length > 60 && <p className="quiet">{labels.length - 60} more names use the closest recipe, or stay unmatched. You can match them on the Sales page.</p>}
        </section>)}
      {read && (
        <section className="sheet flush" aria-labelledby="pre-h"><div className="sheet-head"><h2 id="pre-h">{count(orders.length, 'order')} to add</h2><span className="quiet small">{dated.length > 6 && <button type="button" className="link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show first 6' : 'Show all ' + dated.length}</button>}</span></div>
          {repeats.length > 0 && <p className="note" style={{ margin: '12px 16px 0' }} data-testid="repeats">{unnumbered ? <>{count(repeats.length, 'sale matches', 'sales match')} saved entries and {repeats.length === 1 ? 'is' : 'are'} left out. Without numbers, equal sales can look like repeats. Give each new sale a unique order number in an Order ID column. Import only the new sales and choose to add them if asked.</> : <>{count(repeats.length, 'order is', 'orders are')} already here, so {repeats.length === 1 ? 'it is' : 'they are'} left out of these totals and won't be added again.</>}</p>}
          <p style={{ padding: '12px 16px' }} data-testid="sales-totals">Buyers paid <span className="num strong">{s.$(sums.paid)}</span>. Fees <span className="num strong">{s.$(sums.fee)}</span>.{anyPostage && <> Postage you pay <span className="num strong">{s.$(sums.postage)}</span>.</>}</p>
          <div className="scroll" tabIndex={0} role="region" aria-label="Orders to add"><table className="orders" data-testid="sales-preview"><thead><tr><th>Date</th><th>Order</th><th>Items</th><th className="right">Buyer paid</th><th className="right">Fee</th>{anyPostage && <th className="right">Postage you pay</th>}</tr></thead><tbody>
            {[...orders, ...repeats].slice(0, showAll ? undefined : 6).map((o) => { const c = costOf(o); return <tr key={o.key}><td className="nowrap">{dayText(o.date)}</td><td className={o.order ? 'numbered' : undefined}>{o.order}{here?.has(o.key) && <> <span className="tag">{o.order ? 'Already here' : 'Matches a saved sale'}</span></>}</td><td className="wrap-any">{o.lines.map((l) => `${l.qty} x ${l.label.slice(0, 50)}`).join(', ')}{o.refund > 0 && <span className="quiet"> (refund {s.$(o.refund)})</span>}</td><td className="right num">{s.$(c.paid)}</td><td className="right num">{s.$(c.fee)}</td>{anyPostage && <td className="right num">{s.$(c.postagePaid)}</td>}</tr>; })}
          </tbody></table></div></section>)}
      {read && left > 0 && (
        <details id="left-out" className="sheet wrap-any" open><summary className="strong">Left out: {count(left, 'order')}</summary>
          <ul className="ticks">
            {read.canceled.map(n => <li key={'c:' + n}>1 canceled order: {n} (rows: {rowsOf('c:' + n)})</li>)}
            {future.map(o => <li key={o.key}>Order {o.order} (rows: {rowsOf(o.key)}) is dated in the future: {o.date}.</li>)}
            {repeats.map(o => <li key={o.key}>{o.order ? `Order ${o.order} (rows: ${rowsOf(o.key)}) is already here.` : `Row ${rowsOf(o.key)} matches a saved sale.`}</li>)}
            {read.problems.map(p => <li key={p.row}>{p.reason}.</li>)}
          </ul>
          {read.problems.length > 0 && <p>Check the original order. For a real sale, type the whole sale by hand on the <Link to="/sales">Sales page</Link>. Use positive amounts for discounts and refunds.</p>}
        </details>)}
      {inLocked > 0 && <p id="locked-year" className="note bad">{count(inLocked, 'order is', 'orders are')} in {locked} or earlier, which you have locked. <Link to={`/records?year=${locked}`}>Unlock the year</Link> before importing them.</p>}
      {early && <EarlyNote early={early} />}
      {sameDay && <SideNote ask={sameDay.ask} side={sameDay.side} pick={(k) => void confirm(k)} many />}
      {effect && <EffectNote effect={effect} s={s} arrive />}
      <SaveError error={save.error} />
      <div className="savebar"><span className="strong">{result === null ? uncertain ? 'Save not confirmed. Check Sales.' : 'Check failed. Nothing saved.' : issue?.[0] ?? status}</span><div className="row">
        {result === null ? <button type="button" className="link" onClick={retryCheck}>Try again</button> : issue && <button type="button" className="link" onClick={showOpen}>Show me</button>}
        <button type="button" className="btn" disabled={!!issue || !result || save.busy} onClick={() => void confirm()}>{save.busy ? 'Saving' : `${effect ? 'Save anyway:' : early ? 'Start earlier and save' : 'Save'} ${count(orders.length, 'order')}, ${left} left out`}</button></div></div>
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
