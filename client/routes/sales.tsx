import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { full } from '../../shared/money.ts';
import { amountText } from '../../shared/units.ts';
import type { HistoryRow, SaleOut } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { MOVE_NAMES, useRecord } from '../parts/record.tsx';
import { count, dayText, Empty, LoadError, Loading, MathButton, monthText, SaveError, SelectField, TextField, useSave, useToast, type Step } from '../parts/ui.tsx';
import { keptWord, useShop } from '../store.tsx';

const PAGE = 50;

function Pager({ at, shown, total, more, move }: { at: number; shown: number; total?: number; more: boolean; move: (n: number) => void }) {
  const go = (n: number) => { move(n); window.scrollTo(0, 0); };
  return <nav className="row" aria-label="Older and newer"><button type="button" className="btn plain" disabled={at === 0} onClick={() => go(Math.max(0, at - PAGE))}>Newer</button><button type="button" className="btn plain" disabled={!more} onClick={() => go(at + PAGE)}>Older</button><span className="quiet">{(at + 1).toLocaleString("en-US")} to {(at + shown).toLocaleString("en-US")}{total !== undefined && ` of ${total.toLocaleString("en-US")}`}</span></nav>;
}

export function Sales() {
  const s = useShop();
  const open = useRecord();
  const [params, setParams] = useSearchParams();
  const show = params.get('show') ?? 'all';
  const [q, setQ] = useState('');
  const [find, setFind] = useState('');
  const [data, setData] = useState<{ sales: SaleOut[]; more: boolean; total: number } | null>(null);
  const [fail, setFail] = useState('');
  const [at, setAt] = useState(0);
  useEffect(() => { const t = setTimeout(() => { setFind(q); setAt(0); }, 250); return () => clearTimeout(t); }, [q]);
  const fetchRows = useCallback(() => {
    setFail('');
    api.get<{ sales: SaleOut[]; more: boolean; total: number }>(`/sales?limit=${PAGE}&offset=${at}&show=${show}&q=${encodeURIComponent(find)}`).then(setData, (e) => setFail(e.message));
  }, [at, show, find]);
  useEffect(fetchRows, [fetchRows, s.items]);
  const actions = <Link className="btn plain" to="/sales/import">Import a file</Link>;
  if (!s.counts.sales) return <Page title="Sales" record={false}><Empty action={<div className="row"><button type="button" className="btn yellow" onClick={() => open.open('sale')}>Record a sale</button><Link className="btn plain" to="/sales/import">Import a file</Link></div>}>No sales yet. Record one, or import a file. Materials come off your shelf either way.</Empty></Page>;
  const months = new Map(s.months.map((m) => [m.month, m]));
  let last = '';
  return (
    <Page title="Sales" actions={actions}>
      {s.unmatched > 0 && <Unmatched done={fetchRows} />}
      <div className="fields" style={{ maxWidth: 560 }}>
        <SelectField label="Show" value={show} onChange={(v) => { setAt(0); setParams(v === 'all' ? {} : { show: v }, { replace: true }); }}><option value="all">All sales</option><option value="unmatched">Not matched to a recipe</option><option value="missing">Cost missing</option></SelectField>
        <TextField label="Find" type="search" value={q} onChange={setQ} />
      </div>
      {fail ? <LoadError message={fail} retry={fetchRows} /> : !data ? <Loading /> : !data.sales.length ? <p>No sales match. <button type="button" className="link" onClick={() => { setQ(''); setParams({}, { replace: true }); }}>Show all sales</button></p> : (
        <section className="sheet flush" aria-label="Sales">
          <ul className="rows" data-testid="sales-list">
            {data.sales.map((o) => {
              const month = o.date.slice(0, 7); const first = month !== last; last = month; const sum = show === 'all' && !find ? months.get(month) : undefined;
              return (
                <li key={o.id}>
                  {first && (
                    <div style={{ padding: '14px 16px 8px', background: 'var(--bench)', borderBottom: '1px solid var(--rule)' }}>
                      <div className="between"><h2 style={{ fontSize: 17 }}>{monthText(month)}</h2>{sum && <span className="small quiet num">{s.$(sum.sales)} sold, {sum.missing > 0 && (sum.kept < 0 ? 'at least ' : 'at most ')}{s.$(Math.abs(sum.kept))} {keptWord(sum.kept).toLowerCase()}</span>}</div>
                      {sum && sum.missing > 0 && <p className="small">{count(sum.missing, 'sold item has', 'sold items have')} no cost yet, so the real amount kept is lower. <button type="button" className="link small" style={{ padding: 0, minHeight: 24 }} onClick={() => { setAt(0); setParams({ show: 'missing' }, { replace: true }); }}>Show {sum.missing > 1 ? 'them' : 'it'}</button></p>}
                    </div>)}
                  <SaleRow o={o} />
                </li>);
            })}
          </ul>
        </section>)}
      {data && data.total > PAGE && <Pager at={at} shown={data.sales.length} total={data.total} more={data.more} move={setAt} />}
    </Page>
  );
}

function SaleRow({ o }: { o: SaleOut }) {
  const s = useShop();
  const open = useRecord();
  const [more, setMore] = useState(false);
  const names = o.lines.map((l) => `${l.qty > 1 ? `${l.qty} ` : ''}${l.itemId ? s.byId.get(l.itemId)?.name ?? l.label : l.label}`).join(', ');
  const goods = o.lines.reduce((a, l) => a + l.qty * l.price, 0);
  const steps: Step[] = [
    ...o.lines.map((l) => ({ label: l.itemId ? s.byId.get(l.itemId)?.name ?? l.label : l.label, work: `${l.qty} x ${full(l.price, s.shop.currency, 6)}`, value: s.$(l.qty * l.price) })),
    ...(o.postageCharged ? [{ label: 'Postage the buyer paid', value: s.$(o.postageCharged) }] : []),
    ...(o.discount ? [{ label: 'Less discount', value: s.$(-o.discount) }] : []),
    ...(o.refund ? [{ label: 'Less refund', value: s.$(-o.refund) }] : []),
    { label: 'Less selling fees', work: o.feeManual ? 'Typed in' : o.feeId === null ? 'No fees' : `${s.fees.find((f) => f.id === o.feeId)?.name ?? 'Saved rate'}, on ${s.$(goods + o.postageCharged - o.discount)}`, value: s.$(-o.fee) },
    ...(o.postagePaid ? [{ label: 'Less postage you paid', value: s.$(-o.postagePaid) }] : []),
    ...o.lines.map((l) => ({ label: `Less cost of ${l.itemId ? s.byId.get(l.itemId)?.name ?? l.label : l.label}`, work: l.made ? `${l.qty - l.made} from stock, ${l.made} made for this sale` : 'Average cost at the time', value: l.missing ? 'Missing' : s.$(-l.cost) })),
    { label: `${o.missing ? 'Kept' : keptWord(o.kept)}, before your time`, value: o.missing ? 'Cost missing' : s.$(Math.abs(o.kept)), strong: true },
  ];
  return (
    <>
      <button type="button" className="rowlink" aria-expanded={more} onClick={() => setMore(!more)} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
        <span className="name">{names}</span><span className="num right strong">{s.$(o.total)}</span>
        <span className="small quiet">{dayText(o.date, true)}{o.orderNo && `, order ${o.orderNo}`}{o.channel && `, ${o.channel}`}</span>
        <span className="small right">{o.missing ? <span className="tag low">Cost missing</span> : <span className={`num ${o.kept < 0 ? 'loss' : 'quiet'}`}>{keptWord(o.kept)} {s.$(Math.abs(o.kept))}</span>}</span>
      </button>
      {more && (
        <div className="stack-s" style={{ padding: '4px 16px 16px' }} data-testid="sale-detail">
          <dl className="stats"><div><dt>Fees</dt><dd style={{ fontSize: 20 }}>{s.$(o.fee)}</dd></div><div><dt>Cost</dt><dd style={{ fontSize: 20 }}>{o.missing ? 'Missing' : s.$(o.cost)}</dd></div><div><dt>{o.missing ? 'Kept' : keptWord(o.kept)}</dt><dd style={{ fontSize: 20 }}>{o.missing ? 'Not known' : s.$(Math.abs(o.kept))}</dd></div></dl>
          {o.lines.filter((l) => l.made > 0).map((l) => <p key={l.id} className="small quiet">{l.made} made for this sale. Used {l.uses.map((u) => `${amountText(u.qty, u.unit)} ${u.name}`).join(', ')}.</p>)}
          {o.lines.filter((l) => l.waiting).map((l) => { const r = s.recipes.find((x) => x.productId === l.itemId); return <p key={l.id} className="small note">No materials came off for {r?.name ?? 'this'}. {r && <Link to={`/recipes/${r.id}`}>Take them off</Link>}</p>; })}
          {o.note && <p className="small wrap-any">{o.note}</p>}
          <div className="row"><MathButton title={`Sale on ${dayText(o.date)}`} steps={steps} /><button type="button" className="link small" onClick={() => open.open('sale', { id: o.id })}>Edit or refund</button><button type="button" className="link small loss" onClick={() => open.remove('sale', o.id, 'Sale')}>Delete</button></div>
        </div>)}
    </>
  );
}

/** Listing names that have no recipe yet. One choice fixes every past and future sale with that name. */
function Unmatched({ done }: { done: () => void }) {
  const s = useShop();
  const toast = useToast();
  const save = useSave();
  const [list, setList] = useState<{ label: string; n: number; qty: number }[]>([]);
  useEffect(() => { api.get<{ unmatched: { label: string; n: number; qty: number }[] }>('/listings').then((r) => setList(r.unmatched), () => {}); }, [s.items]);
  if (!list.length) return null;
  const match = (label: string, itemId: string) => save.run(async (key) => {
    const { matched } = await api.send<{ matched: number }>('POST', '/listings', { label, itemId: Number(itemId) }, key);
    await s.refresh(); done();
    toast(`${count(matched, 'sold item')} matched to ${s.byId.get(Number(itemId))?.name}.`);
  });
  return (
    <section className="sheet stack" aria-labelledby="un-h">
      <div><h2 id="un-h">Which recipe are these?</h2><p className="quiet">They count as sales, but their cost is missing. Pick once and it is remembered.</p></div>
      <div className="fields">{list.slice(0, 6).map((l) => (
        <SelectField key={l.label} label={l.label || 'No name'} value="" onChange={(v) => { if (v) void match(l.label, v); }} hint={count(l.qty, 'sold', 'sold')}><option value="">Pick a recipe</option>{s.recipes.map((r) => <option key={r.id} value={r.productId}>{r.name}</option>)}</SelectField>))}</div>
      {list.length > 6 && <p className="quiet small">{list.length - 6} more names after these.</p>}
      <SaveError error={save.error} />
    </section>
  );
}

const KIND: Record<string, string> = { purchase: 'Bought', batch: 'Made', sale: 'Sold', price: 'Price' };

export function History() {
  const s = useShop();
  const open = useRecord();
  const [params, setParams] = useSearchParams();
  const type = params.get('type') ?? '';
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [more, setMore] = useState(false); const [at, setAt] = useState(0); const [fail, setFail] = useState('');
  const fetchRows = useCallback(() => {
    setFail('');
    api.get<{ rows: HistoryRow[]; more: boolean }>(`/history?type=${type}&limit=${PAGE}&offset=${at}`).then((r) => { setRows(r.rows); setMore(r.more); }, (e) => setFail(e.message));
  }, [type, at]);
  useEffect(fetchRows, [fetchRows, s.items]);
  return (
    <Page title="History" record={rows?.length !== 0 || type !== ''}>
      <p className="quiet measure">Batches, sales, purchases and shelf entries can be changed here.</p>
      <div style={{ maxWidth: 280 }}><SelectField label="Show" value={type} onChange={(v) => { setAt(0); setParams(v ? { type: v } : {}, { replace: true }); }}><option value="">Everything</option><option value="batch">Batches</option><option value="sale">Sales</option><option value="purchase">Purchases</option><option value="move">Counts, waste, gifts, personal use</option><option value="price">Prices set</option></SelectField></div>
      {fail ? <LoadError message={fail} retry={fetchRows} /> : !rows ? <Loading /> : !rows.length ? <Empty action={<button type="button" className="btn yellow" onClick={() => open.menu()}>Record something</button>}>Nothing here yet. Batches, sales, purchases and counts all land here, newest first.</Empty> : (
        <section className="sheet flush" aria-label="History"><ul className="rows" data-testid="history-list">
          {rows.map((r) => {
            const what = r.kind === 'move' ? MOVE_NAMES[r.type ?? ''] ?? 'Shelf' : KIND[r.kind]!;
            return (
              <li key={`${r.kind}${r.id}`} style={{ padding: '10px 16px', display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '0 16px' }}>
                <span className="wrap-any"><span className="quiet">{what}</span> <span className="strong">{r.title}</span></span><span className="num right">{r.missing ? 'Cost missing' : r.amount === null ? '' : s.$(r.amount, r.kind === 'price')}</span>
                <span className="small quiet">{dayText(r.date, true)}, {r.detail}</span>
                {r.kind !== 'price' && <span className="row" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="link small" aria-label={`Edit ${what} ${r.title}, ${dayText(r.date)}`} onClick={() => open.open(r.kind as 'sale', { id: r.id })}>Edit</button>
                  <button type="button" className="link small" aria-label={`Delete ${what} ${r.title}, ${dayText(r.date)}`} onClick={() => open.remove(r.kind as 'sale', r.id, r.kind === 'move' ? 'Shelf entry' : r.kind === 'purchase' ? 'Purchase' : r.kind === 'batch' ? 'Batch' : 'Sale')}>Delete</button></span>}
              </li>);
          })}
        </ul></section>)}
      {rows && (more || at > 0) && <Pager at={at} shown={rows.length} more={more} move={setAt} />}
    </Page>
  );
}
