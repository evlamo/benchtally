import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { mergeEdit } from '../../shared/edit.ts';
import { cents, plain } from '../../shared/money.ts';
import { listed } from '../../shared/recipe.ts';
import type { RecordsOut } from '../../shared/types.ts';
import { LUMP_KINDS, type LumpKind, type Lumps } from '../../shared/yearend.ts';
import { api, ApiFail, download, today } from '../api.ts';
import { reworkedNote } from '../parts/backup.tsx';
import { ClashNote } from '../parts/record.tsx';
import { Page } from '../parts/shell.tsx';
import { count, dayText, Dialog, LoadError, Loading, MathButton, MoneyField, readNumber, SaveError, SelectField, useErrors, useSave, useToast, type Step } from '../parts/ui.tsx';
import { useShop } from '../store.tsx';

const STATUS = {
  empty: ['', 'Nothing recorded for this year yet. Type four totals below, or keep recording as you go.'],
  missing: ['note', 'Not finished. The number below is only as good as what is recorded so far.'],
  sofar: ['note ok', 'Complete so far. The year is still running, so this number will move.'],
  ready: ['note ok', 'Ready. Everything this page needs is recorded.'],
} as const;

export function Records() {
  const s = useShop();
  const [params, setParams] = useSearchParams();
  const now = Number(today().slice(0, 4));
  const year = Number(params.get('year')) || (Number(today().slice(5, 7)) <= 4 ? now - 1 : now);
  const [data, setData] = useState<RecordsOut | null>(null);
  const [fail, setFail] = useState('');
  const [attempt, retry] = useState(0);
  const fetchYear = useCallback(() => retry(n => n + 1), []);
  useEffect(() => {
    let live = true;
    setFail('');
    api.get<RecordsOut>(`/records/${year}`).then(
      next => { if (live) setData(next); },
      e => { if (live) setFail(e.message); },
    );
    return () => { live = false; };
  }, [year, attempt, s.items, s.shop]);
  const { hash } = useLocation();
  const loaded = data?.year === year;
  useEffect(() => { if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }); }, [loaded, hash]);
  const years = [...new Set([now, now - 1, now - 2, year, ...(data?.years ?? [])])].sort((a, b) => b - a);
  return (
    <Page title={`Year-end records ${year}`} actions={<button type="button" className="btn plain" onClick={() => window.print()}>Print</button>}>
      <div className="between no-print"><div style={{ width: 160 }}><SelectField label="Year" value={String(year)} onChange={(v) => setParams({ year: v }, { replace: true })}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</SelectField></div></div>
      {fail ? <LoadError message={fail} retry={fetchYear} /> : !data || !loaded ? <Loading rows={8} /> : <Year key={year} d={data} again={fetchYear} />}
    </Page>
  );
}

/** Said below a table whose lines do not come to its total by hand: products sold, and years locked by an early version. */
const roundedNote = (total: number, lines: number[]): string => {
  const cents = (n: number) => Math.sign(n) * Math.round(Math.abs(n) / 10_000);
  return lines.reduce((a, n) => a + cents(n), 0) === cents(total) ? '' : 'Each line is rounded to the cent, and the total comes from the exact amounts. Added by hand, the lines can be a cent or two off.';
};

function Year({ d, again }: { d: RecordsOut; again: () => void }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const { sum } = d;
  const [cls, text] = STATUS[d.status];
  const [ask, setAsk] = useState(false);
  const open = d.checks.filter((c) => c.blocking);
  const lock = (on: boolean) => save.run(async (key) => {
    try { await api.send('POST', '/records/' + d.year + (on ? '/lock' : '/unlock'), on ? {} : { costs }, key); }
    catch (e) {
      if (e instanceof ApiFail && e.code === 'changed_lock') await askAgain();
      throw e;
    }
    setAsk(false); await s.refresh(); again(); toast(on ? d.year + ' is locked.' : all + (costs.length > 1 ? ' are' : ' is') + ' open for changes.');
  });
  const close = () => { setAsk(false); save.setError(null); };
  const [costs, setCosts] = useState<{ year: number; was: number; now: number }[]>([]);
  const all = listed(costs.map(c => String(c.year)));
  const askAgain = async () => {
    const next = (await api.get<{ costs: typeof costs }>('/records/' + d.year + '/unlock')).costs;
    setCosts(next); setAsk(next.length > 0); if (!next.length) again();
  };
  const press = () => {
    if (d.locked) void save.run(askAgain);
    else if (open.length > 0) setAsk(true); else void lock(true);
  };
  const typed = (k: LumpKind) => (sum.lumps[k] !== undefined ? 'Includes the total you typed' : 'Added up from your entries');
  const steps: Step[] = [
    { label: `Stock on January 1, ${d.year}`, work: typed('opening'), value: s.$(sum.start) }, { label: 'Plus purchases, delivery included', work: typed('purchases'), value: s.$(sum.purchases) },
    ...(sum.unrecorded ? [{ label: 'Plus used but never recorded as bought', work: 'Costed at the last known price', value: s.$(sum.unrecorded) }] : []),
    { label: 'Less taken for personal use', work: typed('personal'), value: s.$(-sum.personal) }, { label: `Less stock on December 31, ${d.year}`, work: typed('closing'), value: s.$(-sum.end) },
    { label: 'Cost of goods', value: s.$(sum.cost), strong: true },
  ];
  const o = sum.other;
  const other: [string, number][] = [['Used in goods sold', o.sold], ['Thrown away or broken', o.waste], ['Given away', o.gift], ['Count differences', o.countDiff], ['Corrections from late or changed prices', o.late], ['From the totals you typed', o.lumps], ['Rounding each line to the cent', o.rounding ?? 0]];
  const top = roundedNote(sum.cost, [sum.start, sum.purchases, sum.unrecorded, -sum.personal, -sum.end]); const second = roundedNote(o.cost, other.map(([, v]) => v));
  // Sales without a cost are not in the total, and the table marks them.
  const sold = d.soldBy.some((r) => r.missing) ? '' : roundedNote(d.soldBy.reduce((a, r) => a + r.cost, 0), d.soldBy.map((r) => r.cost));
  const file = (name: string) => save.run(() => download(`year/${d.year}/${name}.csv`));
  return (
    <>
      <p className="print-only">{s.shop.name}. Printed {dayText(today())} from Benchtally.</p>
      <p className={cls} role="status" data-testid="year-status">{d.locked ? <span className="strong">Locked. Unlock {d.year} below to change these records.</span> : text}</p>
      {d.reworked && <p className="note" data-testid="reworked">{reworkedNote([d.year], d.inconsistent)}</p>}
      <div className="split">
        <div className="stack-l">
          <section className="sheet" aria-labelledby="sum-h">
            <div className="between"><h2 id="sum-h">What your goods cost you in {d.year}</h2><span className="no-print"><MathButton title={`Cost of goods, ${d.year}`} steps={steps} note={top} intro="Stock is valued at the average you paid. Your own time is not part of this." /></span></div>
            <table className="sum" data-testid="sum"><tbody>
              <tr><th scope="row">Stock at the start</th><td>{s.$(sum.start)}</td></tr>
              <tr><th scope="row">Plus purchases</th><td>{s.$(sum.purchases)}</td></tr>
              {sum.unrecorded !== 0 && <tr><th scope="row">Plus used but not recorded as bought</th><td>{s.$(sum.unrecorded)}</td></tr>}
              <tr><th scope="row">Less taken for personal use</th><td>{s.$(-sum.personal)}</td></tr>
              <tr><th scope="row">Less stock at the end</th><td>{s.$(-sum.end)}</td></tr>
              <tr className="total"><th scope="row">Cost of goods</th><td data-testid="cogs">{s.$(sum.cost)}</td></tr>
            </tbody></table>
            {top && <p className="small quiet" style={{ marginTop: 12 }}>{top}</p>}
          </section>
          <section className="sheet" aria-labelledby="other-h">
            <h2 id="other-h">The same number, added up another way</h2>
            <table className="sum"><tbody>{other.filter(([, v]) => v !== 0).map(([name, v]) => <tr key={name}><th scope="row">{name}</th><td>{s.$(v)}</td></tr>)}<tr className="total"><th scope="row">Cost of goods</th><td data-testid="cogs-2">{s.$(o.cost)}</td></tr></tbody></table>
            <p className="small quiet" style={{ marginTop: 12 }}>{second && second !== top && `${second} `}{sum.matches ? 'The two totals match to the cent.' : 'These two should match and do not. Please export your data and treat this year as unfinished.'}</p>
          </section>
          {d.soldBy.length > 0 && (
            <section className="sheet flush" aria-labelledby="sold-h"><div className="sheet-head"><h2 id="sold-h">Sold in {d.year}</h2><span className="quiet"><span className="num">{s.$(d.salesTotal)}</span> <span className="small">before postage, discounts and refunds</span></span></div><div className="scroll" tabIndex={0} role="region" aria-label="Products sold"><table><thead><tr><th>Product</th><th className="right desk-only">Sold</th><th className="right">Sales</th><th className="right">Cost</th></tr></thead><tbody>
              {d.soldBy.map((r) => <tr key={r.name}><th scope="row" className="wrap-any">{r.name}<span className="phone-only under small quiet">{r.qty.toLocaleString('en-US')} sold</span></th><td className="right num desk-only">{r.qty.toLocaleString('en-US')}</td><td className="right num">{s.$(r.sales)}</td><td className="right num">{r.missing ? <span className="tag low">{r.missing < r.qty ? `Cost of ${r.missing.toLocaleString('en-US')} missing` : 'Cost missing'}</span> : s.$(r.cost)}</td></tr>)}
            </tbody></table></div>{sold && <p className="small quiet" style={{ padding: '12px 16px' }}>{sold}</p>}</section>)}
          <section className="stack-s"><h2>How this is worked out</h2>
            <p className="measure">Materials and finished goods are valued at the average price paid, delivery included. Selling fees, postage you pay, tools, equipment, sales tax, paid staff and your own time are not in this number.</p>
            <p className="measure strong">Records, not tax advice. Give these to whoever does your taxes, and ask them which method suits you.</p></section>
        </div>
        <div className="stack-l no-print">
          {!d.locked && d.checks.length > 0 && (
            <section className="sheet flush" aria-labelledby="check-h"><div className="sheet-head"><h2 id="check-h">Still to do</h2></div><ul className="rows" data-testid="checklist">
              {d.checks.map((c) => <li key={c.id} style={{ padding: '12px 16px' }}><p className={c.blocking ? 'strong' : ''}>{c.text}</p>{c.detail && <p className="small quiet wrap-any">{c.detail}</p>}{c.to && (c.to.startsWith('#') ? <a className="link small" href={c.to}>{c.action}</a> : <Link className="link small" to={c.to}>{c.action}</Link>)}</li>)}
            </ul></section>)}
          {!d.locked && <CatchUp d={d} again={again} />}
          <section className="sheet stack-s" aria-labelledby="take-h"><h2 id="take-h">Take it to a tax person</h2>
            <p className="quiet">Print this page, or download the files behind it. Each line in a file is rounded to the cent, so adding them up yourself can come out a few cents different.</p>
            <ul className="ticks">{[['summary', 'Summary'], ['purchases', 'Purchases'], ['stock', 'Stock'], ['sales', 'Sales']].map(([f, name]) => <li key={f}><button type="button" className="link" disabled={save.busy} onClick={() => file(f!)}>{name} for {d.year} (CSV)</button></li>)}</ul></section>
          <section className="sheet stack-s"><h2>{d.locked ? `${d.year} is locked` : `Lock ${d.year}`}</h2><p className="quiet">{d.locked ? 'Nothing dated in this year or before can be added, changed or deleted.' + (d.reworked ? '' : ' These are the numbers from the day you locked it.') : 'Do this once your return is filed. It stops later changes from moving these numbers.'}</p><div><button type="button" className="btn plain" disabled={save.busy} onClick={press}>{d.locked ? `Unlock ${d.year}` : `Lock ${d.year}`}</button></div>{!ask && <SaveError error={save.error} />}</section>
          {ask && (d.locked
            ? <Dialog title={`Unlock ${all}?`} onClose={close} foot={<><button type="button" className="btn" disabled={save.busy} onClick={() => lock(false)}>Unlock {all}</button><button type="button" className="btn plain" onClick={close}>Keep {costs.length > 1 ? 'them' : 'it'} locked</button></>}>
                {costs.length > 1 && <p>A locked year also covers every year before it, so {d.year} can't be opened alone.</p>}
                {costs.map((y) => <p key={y.year}>Cost of goods for {y.year} is locked at {s.$(y.was)}. Worked out again from your entries, it {s.$(y.was) === s.$(y.now) ? 'stays the same' : `becomes ${s.$(y.now)}`}.</p>)}
                <p>Once unlocked, the locked numbers can't be brought back.</p><SaveError error={save.error} /></Dialog>
            : <Dialog title={`Lock ${d.year} as it is?`} onClose={close} foot={<><button type="button" className="btn" disabled={save.busy} onClick={() => lock(true)}>Lock it anyway</button><button type="button" className="btn plain" onClick={close}>Not yet</button></>}><p>{d.year} is not finished:</p><ul className="ticks">{open.map((c) => <li key={c.id}>{c.text}</li>)}</ul><p>The lock keeps the numbers as they are now. A cost filled in later is not added to {d.year}, and not to any other year.</p><SaveError error={save.error} /></Dialog>)}
        </div>
      </div>
    </>
  );
}

const FIELDS: [LumpKind, string, string][] = [
  ['opening', 'Stock at the start', 'What it cost you. Enter 0 if you were just starting'],
  ['purchases', 'Everything bought', 'Materials and packaging, delivery included'],
  ['personal', 'Taken for yourself', 'At cost. Leave empty if none'],
  ['closing', 'Stock at the end', 'At cost. Or count the shelf instead'],
];

const totalsOf = (d: RecordsOut): Lumps => ({ opening: d.sum.lumps.opening ?? null, purchases: d.sum.lumps.purchases ?? null, personal: d.sum.lumps.personal ?? null, closing: d.sum.lumps.closing ?? null, extraOk: d.extraOk });
const shown = (n: number | null): string => (n === null ? '' : plain(n, 2));
const textsOf = (t: Lumps) => Object.fromEntries(LUMP_KINDS.map((k) => [k, shown(t[k])])) as Record<LumpKind, string>;

/** `was` is what each field held when it was last filled from the records. Only what differs from it is sent. */
interface Draft { was: Lumps; v: Record<LumpKind, string>; ok: boolean }
const draftOf = (t: Lumps): Draft => ({ was: t, v: textsOf(t), ok: t.extraOk });

/** Fields nobody touched here follow what was saved elsewhere. */
function follow(f: Draft, now: Lumps): Draft {
  const next: Draft = { was: { ...f.was }, v: { ...f.v }, ok: f.ok };
  for (const k of LUMP_KINDS) if (f.v[k] === shown(f.was[k])) { next.was[k] = now[k]; next.v[k] = shown(now[k]); }
  if (f.ok === f.was.extraOk) { next.was.extraOk = now.extraOk; next.ok = now.extraOk; }
  return next;
}

function CatchUp({ d, again }: { d: RecordsOut; again: () => void }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [form, setForm] = useState<Draft>(() => draftOf(totalsOf(d)));
  const [seen, setSeen] = useState(d);
  if (seen !== d) { setSeen(d); setForm(follow(form, totalsOf(d))); }
  const [clash, setClash] = useState<{ fields: (keyof Lumps)[]; mine: Lumps; there: Lumps; raw: null } | null>(null);
  const { v, ok } = form;
  const { errors, refuse } = useErrors();
  const words = { ...Object.fromEntries(FIELDS.map(([k, name]) => [k, [name, (t: Lumps) => (t[k] === null ? '' : s.$(t[k]!))]])), extraOk: ['My total leaves those out', (t: Lumps) => (t.extraOk ? 'Yes' : 'No')] } as { [K in keyof Lumps]: [string, (t: Lumps) => string] };
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {}; const mine: Lumps = { ...form.was, extraOk: ok };
    for (const [k, name] of FIELDS) { const r = readNumber(v[k], name.toLowerCase(), { blank: null, money: true }); if (r.error) bad[k] = r.error; else mine[k] = r.value === null ? null : cents(r.value); }
    if (refuse(bad)) return;
    const { was } = form;
    const changed = Object.fromEntries((Object.keys(mine) as (keyof Lumps)[]).filter((k) => mine[k] !== was[k]).map((k) => [k, mine[k]]));
    void save.run(async (key) => {
      let kept: (keyof Lumps)[] = [];
      try {
        if (Object.keys(changed).length) kept = (await api.send<{ kept: (keyof Lumps)[] }>('POST', `/records/${d.year}/lumps`, { ...changed, was }, key)).kept;
      } catch (err) {
        if (!(err instanceof ApiFail) || err.code !== 'changed') throw err;
        const there = totalsOf(await api.get<RecordsOut>(`/records/${d.year}`));
        setClash({ fields: (err.field ?? '').split(',') as (keyof Lumps)[], mine, there, raw: null }); again();
        return;
      }
      setForm(draftOf(totalsOf(await api.get<RecordsOut>(`/records/${d.year}`))));
      await s.refresh(); again(); toast(`Totals for ${d.year} saved.${kept.length ? ` What you saved elsewhere was kept too: ${kept.map((k) => words[k][0].toLowerCase()).join(', ')}.` : ''}`);
    });
  };
  const settle = (winner: 'mine' | 'saved') => {
    const { entry } = mergeEdit(form.was, clash!.mine, clash!.there, winner);
    setForm({ was: clash!.there, v: textsOf(entry), ok: entry.extraOk }); setClash(null);
  };
  const both = !!v.purchases && d.detailedPurchases > 0;
  return (
    <section className="sheet" id="catch-up" aria-labelledby="catch-h" style={{ scrollMarginTop: 16 }}>
      {clash ? <div className="stack"><h2 id="catch-h">Didn't track {d.year}?</h2><ClashNote clash={clash} words={words} />
        <div className="row"><button type="button" className="btn" onClick={() => settle('mine')}>Use mine</button><button type="button" className="btn plain" onClick={() => settle('saved')}>Use the saved one</button></div></div> : (
      <form className="stack" onSubmit={go} noValidate>
        <div><h2 id="catch-h">Didn't track {d.year}?</h2><p className="quiet">Four totals are enough. They are added to anything you have recorded.</p></div>
        <div className="fields">{FIELDS.map(([k, name, hint]) => <MoneyField key={k} currency={s.shop.currency} label={name} hint={hint} value={v[k]} error={errors[k]} onChange={(x) => setForm({ ...form, v: { ...v, [k]: x } })} />)}</div>
        {both && <div className="note"><p>You also recorded {count(d.detailedPurchases, 'purchase')} one by one in {d.year}. Your typed total is added on top, so the same purchase may be counted twice.</p><label className="check"><input type="checkbox" checked={ok} onChange={(e) => setForm({ ...form, ok: e.target.checked })} />My total leaves those out</label></div>}
        <SaveError error={save.error} />
        <div><button type="submit" className="btn plain" disabled={save.busy}>{save.busy ? 'Saving' : 'Save these totals'}</button></div>
      </form>)}
    </section>
  );
}
