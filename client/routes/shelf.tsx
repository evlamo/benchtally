import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { full, M, mulDiv, plain } from '../../shared/money.ts';
import { amountText, fromBase, perOne, toBase, unit, unitName } from '../../shared/units.ts';
import { needsLook } from '../../shared/edit.ts';
import type { CountCheck, Effect, Item, TraceOut } from '../../shared/types.ts';
import { answers, api, ApiFail, seenAt, today, type Side } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { EffectNote, useRecord } from '../parts/record.tsx';
import { costsNow, type NewCost, newCosts, Ripple } from '../parts/ripple.tsx';
import { count, dayText, Cancel, Dialog, EarlyNote, Empty, LoadError, Loading, MathButton, MoneyField, NumField, readNumber, ROUNDED, SaveError, SelectField, TextField, toFirstError, UnitSelect, useErrors, useSave, useToast } from '../parts/ui.tsx';
import { batchesLeft, below, eachText, onShelf, rateText, stockOf, sumCents, useShop, viewRecipe } from '../store.tsx';
import { WeighDialog } from './recipes.tsx';

const STOCK_TAG = { uncounted: ['Not counted yet', ''], below: ['Below zero', 'below'], low: ['Low', 'low'], fine: ['', ''] } as const;

export function Shelf() {
  const s = useShop();
  const [params, setParams] = useSearchParams();
  const show = params.get('show') ?? 'all';
  const [add, setAdd] = useState(false);
  const live = s.items.filter(onShelf);
  const pick = (i: Item) => show === 'low' ? ['low', 'below'].includes(stockOf(i, s.recipes, s.byId)) : show === 'below' ? stockOf(i, s.recipes, s.byId) === 'below' : show === 'noprice' ? i.kind === 'material' && !i.price : show === 'uncounted' ? !i.tracked && i.kind === 'material' : true;
  const mats = live.filter((i) => i.kind === 'material' && pick(i)); const goods = live.filter((i) => i.kind === 'product' && pick(i));
  const value = (list: Item[]) => sumCents(list.map((i) => (i.tracked && i.value > 0 ? i.value : 0)));
  const total = value(live);
  const uncounted = live.filter((i) => i.kind === 'material' && !i.tracked).length;
  const steps = live.filter((i) => i.tracked && i.value > 0).sort((a, b) => b.value - a.value).map((i) => ({ label: i.name, work: `${amountText(i.onHand, i.unit)} at the average paid`, value: s.$(i.value) }));
  if (!live.length) return <Page title="Shelf" record={false}><Empty action={<div className="row"><button type="button" className="btn yellow" onClick={() => setAdd(true)}>Add a material</button><Link className="btn plain" to="/import">Import a spreadsheet</Link></div>}>Your shelf is empty. Materials land here when you add a recipe, a purchase or a spreadsheet.</Empty>{add && <MaterialDialog onClose={() => setAdd(false)} />}</Page>;
  return (
    <Page title="Shelf" actions={<>{s.recipes.length > 0 && <Link className="btn plain" to="/shelf/plan">What to buy</Link>}<Link className="btn plain" to="/count">Count the shelf</Link><button type="button" className="btn plain" onClick={() => setAdd(true)}>Add a material</button></>}>
      <div className="between" style={{ alignItems: 'end' }}>
        <div><p className="quiet">Worth on the shelf</p><p className="hero-figure" style={{ fontSize: 40 }} data-testid="stock-value">{s.$(total)}</p>{steps.length > 0 && <MathButton title="What the shelf is worth" intro="Stock is valued at the average you paid for what is on hand." steps={[...steps, { label: 'Total', value: s.$(total), strong: true }]} />}</div>
        <div style={{ minWidth: 200 }}><SelectField label="Show" value={show} onChange={(v) => setParams(v === 'all' ? {} : { show: v }, { replace: true })}><option value="all">Everything</option><option value="low">Running low</option><option value="below">Below zero</option><option value="uncounted">Not counted yet</option><option value="noprice">No price</option></SelectField></div>
      </div>
      {uncounted > 0 && show === 'all' && <p className="quiet">{count(uncounted, 'material is', 'materials are')} not counted yet. Costs work without it. <Link to="/count">Count when you're ready</Link> to track what is left.</p>}
      <Group title="Materials" list={mats} total={value(mats)} />
      <Group title="Finished goods" list={goods} total={value(goods)} />
      {!mats.length && !goods.length && <p>Nothing matches. <button type="button" className="link" onClick={() => setParams({}, { replace: true })}>Show everything</button></p>}
      {add && <MaterialDialog onClose={() => setAdd(false)} />}
    </Page>
  );
}

function Group({ title, list, total }: { title: string; list: Item[]; total: number }) {
  const s = useShop();
  if (!list.length) return null;
  return (
    <section className="sheet flush"><div className="sheet-head"><h2>{title}</h2><span className="num quiet">{s.$(total)}</span></div>
      <ul className="rows">{list.map((i) => {
        const [tag, cls] = STOCK_TAG[stockOf(i, s.recipes, s.byId)];
        const left = i.kind === 'material' && i.tracked ? batchesLeft(i, s.recipes, s.byId) : null;
        const known = i.tracked || below(i);
        return (
          <li key={i.id}><Link className="rowlink" to={`/shelf/${i.id}`} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <span className="name">{i.name}</span><span className="right num">{known ? amountText(i.onHand, i.unit) : <span className="small quiet" style={{ fontFamily: 'var(--text)' }}>{i.kind === 'product' ? 'None made yet' : tag}</span>}</span>
            <span className="small quiet">{i.kind === 'material' ? `${i.price ? 'latest price ' : ''}${rateText(i, s.$)}` : ''}{left ? `${i.price ? ', ' : ''}enough for ${count(left.n, 'batch', 'batches')} of ${left.recipe}` : ''}</span><span className="right small">{known && tag && <span className={`tag ${cls}`}>{tag}</span>}{i.tracked && !below(i) && <span className="num quiet">{known && tag ? ' ' : ''}{s.$(i.value)}</span>}</span>
          </Link></li>);
      })}</ul></section>
  );
}

const TYPE: Record<string, string> = { start: 'Starting stock, worked out from your first count', opening: 'Starting stock', purchase: 'Bought', used: 'Used for', made: 'Made', sale: 'Sold', waste: 'Thrown away', gift: 'Given away', personal: 'Personal use', count: 'Counted', price: 'Price set' };

export function ShelfItem() {
  const s = useShop();
  const open = useRecord();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const { id } = useParams();
  const item = s.byId.get(Number(id));
  const [rows, setRows] = useState<TraceOut[] | null>(null); const [fail, setFail] = useState(''); const [all, setAll] = useState(false);
  const [edit, setEdit] = useState(false); const [kill, setKill] = useState(false); const [weigh, setWeigh] = useState(false); const [starting, setStarting] = useState(false);
  const fetchRows = () => { setFail(''); api.get<{ rows: TraceOut[] }>(`/items/${id}/trace`).then((r) => setRows(r.rows), (e) => setFail(e.message)); };
  useEffect(fetchRows, [id, s.items]);
  if (!item || !onShelf(item)) return <Page title="Not on the shelf"><p>That isn't on your shelf. It may have been deleted.</p><Link className="btn" to="/shelf">Back to the shelf</Link></Page>;
  const state = stockOf(item, s.recipes, s.byId);
  const left = batchesLeft(item, s.recipes, s.byId);
  const usedIn = s.recipes.filter((r) => r.lines.some((l) => l.itemId === item.id));
  const remove = () => save.run(async (key) => { await api.send('DELETE', `/materials/${item.id}`, {}, key); await go('/shelf'); await s.refresh(); toast(`${item.name} deleted.`); });
  const material = item.kind === 'material';
  return (
    <Page title={item.name} actions={material ? <><button type="button" className="btn plain" onClick={() => setEdit(true)}>Edit</button><button type="button" className="btn plain" onClick={() => open.open('purchase', { itemId: item.id })}>Bought more</button></> : <Link className="btn plain" to={`/recipes/${s.recipes.find((r) => r.productId === item.id)?.id ?? ''}`}>See recipe</Link>}>
      <div className="split">
        <section className="sheet flush"><div className="sheet-head"><h2>History</h2><span className="quiet small">Newest first</span></div>
          {fail ? <div style={{ padding: 16 }}><LoadError message={fail} retry={fetchRows} /></div> : !rows ? <Loading /> : !rows.length ? <p style={{ padding: 16 }}>Nothing recorded for this yet.</p> : (
            <><ul className="rows">{rows.slice(0, all ? 5000 : 40).map((r, i) => (
              <li key={i} className="between" style={{ padding: '10px 16px', flexWrap: 'nowrap', alignItems: 'start' }}>
                <span style={{ minWidth: 0 }}><span className="strong">{TYPE[r.type] ?? r.type}{r.label ? ` ${r.label}` : ''}</span><br /><span className="small quiet">{dayText(r.date, true)}{r.type !== 'price' && `, left ${amountText(r.onHand, item.unit)} worth ${s.$(r.valueAfter)}`}</span>
                  {r.ref && r.type !== 'used' && <><br /><button type="button" className="link small" onClick={() => open.open(r.ref!.kind as 'sale', { id: r.ref!.id })} aria-label={`Edit ${TYPE[r.type]?.toLowerCase()} on ${dayText(r.date)}`}>Edit</button> <button type="button" className="link small" style={{ marginLeft: 12 }} onClick={() => open.remove(r.ref!.kind as 'sale', r.ref!.id, `${TYPE[r.type]} entry`)} aria-label={`Delete ${TYPE[r.type]?.toLowerCase()} on ${dayText(r.date)}`}>Delete</button></>}</span>
                <span className="right num nowrap">{r.type === 'price' ? '' : <>{r.qty > 0 ? '+' : ''}{amountText(r.qty, item.unit)}<br /><span className="small quiet">{s.$(r.value, true)}</span></>}</span>
              </li>))}</ul>{rows.length > 40 && !all && <div style={{ padding: 8 }}><button type="button" className="link" onClick={() => setAll(true)}>Show all {rows.length}</button></div>}</>)}
        </section>
        <div className="stack-l">
          <section className="sheet stack">
            <dl className="stats">
              <div><dt>On hand</dt><dd className={state === 'below' ? 'loss' : ''} data-testid="on-hand">{item.tracked || state === 'below' ? amountText(item.onHand, item.unit) : material ? 'Not counted yet' : 'None'}</dd></div>
              {item.tracked && <div><dt>Worth</dt><dd>{s.$(item.value)}</dd></div>}
            </dl>
            {item.tracked && item.onHand > 0 && <p>Average paid: <span className="num strong" data-testid="average">{s.$(mulDiv(item.value, toBase(M, item.unit), item.onHand), true)}</span> {perOne(item.unit)} <MathButton title={`Average for ${item.name}`} note={ROUNDED} steps={[{ label: 'Value on hand', value: full(item.value, s.shop.currency) }, { label: 'Amount on hand', value: amountText(item.onHand, item.unit, 4) }, { label: 'Average paid', work: 'Value divided by amount', value: s.$(mulDiv(item.value, toBase(M, item.unit), item.onHand), true), strong: true }]} intro="Every purchase is added to what was already there. Using some leaves the average the same." /></p>}
            {material && <p>Latest price: <span className="strong">{rateText(item, s.$)}</span>{item.priceDate && <span className="quiet">, {dayText(item.priceDate, true)}</span>}</p>}
            {state === 'below' && <p className="note bad">More was used than you had. {material ? 'Add the missing purchase, or count what is there.' : 'Add the missing batch, or count what is there.'}</p>}
            {material && item.tracked && !item.known && state !== 'below' && <p className="quiet">Bought, but never counted. If you had some before, count it.</p>}
            {state === 'low' && <p className="note">Running low.{left ? ` Enough for ${count(left.n, 'batch', 'batches')} of ${left.recipe}.` : ''}</p>}
            {material && <p className="quiet small">{item.lowAt === null ? 'Marked low when fewer than 2 batches are left.' : `Marked low at ${amountText(item.lowAt, item.unit)}.`}</p>}
            {item.density && <p className="quiet small">1 tbsp weighs {plain(fromBase(mulDiv(toBase(M, 'tbsp'), item.density.weight, item.density.volume), 'g'), 2)} g.</p>}
            <div className="row"><Link to={`/count?item=${item.id}`} className="link">Count it</Link>{material && ['weight', 'volume'].includes(item.dim) && <button type="button" className="link" onClick={() => setWeigh(true)}>{item.density ? 'Change its weight' : 'Set weight of a spoonful'}</button>}<button type="button" className="link" onClick={() => setStarting(true)}>Set starting stock</button></div>
          </section>
          {material && <section className="sheet stack-s"><h2>Used in</h2>{usedIn.length ? <ul className="ticks">{usedIn.map((r) => <li key={r.id}><Link to={`/recipes/${r.id}`}>{r.name}</Link> <span className="quiet small">{eachText(viewRecipe(r, s, s.byId), s.$)}{viewRecipe(r, s, s.byId).costing.complete && ' each'}</span></li>)}</ul> : <p>No recipes yet.</p>}</section>}
          {material && <div><button type="button" className="link loss" onClick={() => setKill(true)}>Delete material</button></div>}
        </div>
      </div>
      {kill && <Dialog title={`Delete ${item.name}?`} onClose={() => { setKill(false); save.setError(null); }} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={remove}>Delete</button><button type="button" className="btn plain" onClick={() => { setKill(false); save.setError(null); }}>Keep it</button></>}><p>This can't be taken back.</p><SaveError error={save.error} /></Dialog>}
      {edit && <MaterialDialog item={item} onClose={() => setEdit(false)} />}
      {weigh && <WeighDialog item={item} onClose={() => setWeigh(false)} />}
      {starting && <StartDialog item={item} onClose={() => setStarting(false)} />}
    </Page>
  );
}

function StartDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [qty, setQty] = useState(''); const [u, setU] = useState(item.unit); const [value, setValue] = useState(''); const { errors, refuse } = useErrors();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const q = readNumber(qty, 'the amount', { min: 1 }); const v = readNumber(value, 'what it cost', { money: true });
    if (refuse({ ...(q.error ? { qty: q.error } : {}), ...(v.error ? { value: v.error } : {}) })) return;
    void save.run(async (key) => { await api.send('POST', '/openings', { itemId: item.id, qty: toBase(q.value!, u), value: v.value }, key); await s.refresh(); onClose(); toast(`Starting stock of ${item.name} saved.`); });
  };
  return (
    <Dialog title={`${item.name} at the start`} onClose={onClose} foot={<><button type="submit" form="start" className="btn" disabled={save.busy}>Save starting stock</button><Cancel /></>}>
      <form id="start" className="stack" onSubmit={go} noValidate>
        <p>What you had on {dayText(s.shop.recordsStart)}, the first day of your records. This replaces any starting amount entered before.</p>
        <div className="fields"><NumField label="Amount" value={qty} error={errors.qty} onChange={setQty} /><UnitSelect label="Unit" dims={[item.dim]} value={u} onChange={setU} /><MoneyField currency={s.shop.currency} label="What it cost in total" value={value} error={errors.value} onChange={setValue} /></div>
        <p className="quiet small">Not sure? Skip this and count the shelf instead. Your first count works backward to the starting amount.</p>
        <SaveError error={save.error} />
      </form>
    </Dialog>
  );
}

function MaterialDialog({ item: now, onClose }: { item?: Item; onClose: () => void }) {
  // As it was when this opened. The page behind can move on, and what was typed is compared with what was shown.
  const [item] = useState(now);
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const record = useRecord();
  const [name, setName] = useState(item?.name ?? ''); const [u, setU] = useState(item?.unit ?? '');
  const priced = item?.price;
  const [price, setPrice] = useState(priced ? plain(priced.cost, 4) : ''); 
  /** The price as this form shows it, which has four decimals. Only a text that differs from it is a change. */
  const shown = (v: string) => (priced ? { cost: plain(priced.cost, 4), size: plain(fromBase(priced.qty, v), 4) } : { cost: '', size: '' });
  const [size, setSize] = useState(item ? shown(item.unit).size : '');
  // Only what was changed is sent, so a page left open in another tab does not undo a later change.
  const lowWas = item?.lowAt ? plain(fromBase(item.lowAt, item.unit), 4) : ''; const [low, setLow] = useState(lowWas); const [fix, setFix] = useState(false);
  const { errors, refuse } = useErrors();
  const p = readNumber(price, 'the price', { blank: null, money: true }); const z = readNumber(size, 'how much that buys', { blank: null, min: 1 });
  const sameKind = !!item && !!u && unit(u).dim === item.dim; const newCost = price !== shown(u || 'each').cost; const newSize = !sameKind || size !== shown(u).size;
  const changed = !!priced && p.value !== null && z.value !== null && (newCost || newSize);
  // A price from a purchase or from starting stock is corrected there. Changing an older typed price would change nothing here.
  const from = item?.priceFrom ?? null; const elsewhere = changed && fix && !!from;
  const [effect, setEffect] = useState<Effect | null>(null); const [ripple, setRipple] = useState<NewCost[] | null>(null);
  useEffect(() => { setEffect(null); }, [price, size, u, fix]);
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const l = readNumber(low, 'the low mark', { blank: null, min: 1 }); const bad: Record<string, string> = {};
    if (!name.trim()) bad.name = 'Give it a name.'; if (!u) bad.unit = 'Pick a unit.'; if (p.error) bad.price = p.error; if (z.error) bad.size = z.error; if (l.error) bad.low = l.error;
    if (p.value !== null && z.value === null && !z.error) bad.size = 'Enter how much that buys.';
    if (refuse(bad)) return;
    const rate = p.value !== null && z.value !== null ? { cost: priced && !newCost ? priced.cost : p.value, qty: priced && !newSize ? priced.qty : toBase(z.value, u) } : null;
    const lowAt = l.value === null ? null : toBase(l.value, u);
    void save.run(async (key) => {
      if (item && elsewhere) {
        const rest = { ...(name.trim() !== item.name ? { name } : {}), ...(u !== item.unit ? { unit: u } : {}), ...(low !== lowWas ? { lowAt } : {}) };
        if (Object.keys(rest).length) { await api.send('PATCH', `/materials/${item.id}`, rest, key); await s.refresh(); }
        onClose(); record.open(from.kind, { id: from.id }); return;
      }
      const before = costsNow(s); const moves = !!item && !!rate && (!priced || changed);
      if (item) {
        const body = { ...(name.trim() !== item.name ? { name } : {}), ...(u !== item.unit ? { unit: u } : {}), ...(low !== lowWas ? { lowAt } : {}), ...(moves ? { price: { ...rate, fix }, date: today() } : {}) };
        // A cost that was missing only fills in. A price that takes the place of another can move sales that are saved.
        if (moves && priced && !effect) { const e = await api.preview('PATCH', `/materials/${item.id}`, body); if (needsLook(e, today()) || (fix && e.years.length > 0)) { setEffect(e); return; } }
        await api.send('PATCH', `/materials/${item.id}`, body, key);
      } else await api.send('POST', '/materials', { name, unit: u, lowAt, price: rate, date: today() }, key);
      const next = await s.refresh(); toast(item ? 'Material saved.' : `${name} added.`);
      const changes = moves && next ? newCosts(before, next, s) : [];
      if (changes.length) setRipple(changes); else onClose();
    });
  };
  if (ripple) return <Ripple list={ripple} onClose={onClose} />;
  return (
    <Dialog title={item ? `Edit ${item.name}` : 'Add a material'} onClose={onClose} foot={<><button type="submit" form="mat" className="btn" disabled={save.busy}>{!elsewhere ? (effect ? 'Save anyway' : 'Save') : from.kind === 'purchase' ? 'Open the purchase' : 'Open the starting stock'}</button><Cancel /></>}>
      <form id="mat" className="stack" onSubmit={go} noValidate>
        <TextField label="Name" value={name} error={errors.name ?? (save.error?.field === 'name' ? save.error : null)} onChange={setName} />
        <div className="fields">
          <UnitSelect label="Kept in" value={u} error={errors.unit} onChange={(v) => { const same = !!u && unit(v).dim === unit(u).dim; if (same && z.value) setSize(size === shown(u).size ? shown(v).size : plain(fromBase(toBase(z.value, u), v), 4)); if (low && same) { const l = readNumber(low, '', { blank: null }); if (l.value) setLow(plain(fromBase(toBase(l.value, u), v), 4)); } setU(v); }} />
          <MoneyField currency={s.shop.currency} label="You pay" value={price} error={errors.price} onChange={setPrice} />
          <NumField label={u ? `For this many ${unitName(u)}` : 'For how much'} value={size} error={errors.size} onChange={setSize} />
        </div>
        {changed && <fieldset className="choice"><legend className="label">What changed?</legend>
          <label><input type="radio" name="fix" checked={!fix} onChange={() => setFix(false)} /><span><span className="strong">The price went up or down</span><br /><span className="small quiet">Counts from today, so the cost of today's sales can change too. Earlier costs stay as they were.</span></span></label>
          <label><input type="radio" name="fix" checked={fix} onChange={() => setFix(true)} /><span><span className="strong">It was typed wrong</span><br /><span className="small quiet">{from ? `This price came from ${from.kind === 'purchase' ? 'something you bought' : 'your starting stock'}. The button below opens it, so you can correct it there.` : 'Corrects the last typed price wherever it was used.'}</span></span></label></fieldset>}
        <NumField label={u ? `Tell me when I'm down to (${unitName(u)})` : "Tell me when I'm down to"} value={low} error={errors.low} onChange={setLow} hint="Optional. Left empty, it counts as low when fewer than 2 batches are left." />
        {effect && <EffectNote effect={effect} s={s} arrive />}
        <SaveError error={save.error} />
      </form>
    </Dialog>
  );
}

// Counting the shelf. What has been typed is kept in the browser until it is applied.

export function Count() {
  const s = useShop();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const [params] = useSearchParams();
  const only = Number(params.get('item')) || null;
  const store = `bt-count-${s.shop.mark}`;
  type Entries = Record<string, string>;
  const [draft] = useState(() => {
    try {
      const raw = localStorage.getItem(store);
      if (!raw) return null;
      const d = JSON.parse(raw);
      return { typed: (d.typed ?? d) as Entries, prices: (d.prices ?? {}) as Entries, date: String(d.date ?? '') };
    } catch { return null; }
  });
  const [typed, setTyped] = useState<Entries>(draft?.typed ?? {});
  const [date, setDate] = useState(draft?.date ?? today());
  const [review, setReview] = useState(false);
  const [prices, setPrices] = useState<Entries>(draft?.prices ?? {});
  const [tried, setTried] = useState(false);
  /** What was typed could not be kept, because storage is full or off. */
  const [loose, setLoose] = useState(false);
  useEffect(() => { try { if (Object.keys(typed).length) localStorage.setItem(store, JSON.stringify({ typed, date, prices })); else localStorage.removeItem(store); setLoose(false); } catch { setLoose(true); } }, [typed, date, prices, store]);
  const warning = loose && <p className="note bad" role="status">This browser can't keep what you type here. Finish the count before you close the page.</p>;
  const items = s.items.filter((i) => onShelf(i) && (only ? i.id === only : true));
  const done = Object.values(typed).filter((v) => v.trim()).length;
  const rows = useMemo(() => s.items.flatMap((i) => {
    const text = typed[i.id];
    if (!text?.trim()) return [];
    const r = readNumber(text, 'an amount');
    return [{ i, error: r.error, qty: r.value === null ? 0 : toBase(r.value, i.unit) }];
  }), [typed, s.items]);
  const bad = rows.filter((r) => r.error);
  const needPrice = rows.filter((r) => !r.error && r.qty > 0 && !r.i.price && (r.i.kind === 'material' || !r.i.tracked));
  const recipeRate = (i: Item) => { const r = s.recipes.find((x) => x.productId === i.id); const c = r && viewRecipe(r, s, s.byId).costing; return c?.complete ? c.each : 0; };
  const next = () => { setTried(true); if (!bad.length && done) { setReview(true); window.scrollTo(0, 0); } else if (bad.length) setTimeout(toFirstError, 0); };
  const lines = rows.map((r) => {
    const p = needPrice.includes(r) ? readNumber(prices[r.i.id] ?? '', 'a price', { blank: null, money: true }).value : null;
    const each = p !== null ? { cost: p, qty: toBase(M, r.i.unit) } : r.i.kind === 'product' && !r.i.price && recipeRate(r.i) ? { cost: recipeRate(r.i), qty: M } : null;
    return { itemId: r.i.id, qty: r.qty, ...(each ? { rate: each } : {}) };
  });
  const body = JSON.stringify({ date, lines });
  // The review is worked out with the same steps that will save it, then throws them away.
  const [check, setCheck] = useState<{ body: string; from: string; out: CountCheck } | null>(null);
  const [fail, setFail] = useState<ApiFail | null>(null); const [again, setAgain] = useState(0);
  const [early, setEarly] = useState(false); const [side, setSide] = useState<Side>('after');
  const from = answers(early, side === 'before' ? side : null);
  useEffect(() => {
    if (!review) return;
    let on = true;
    const t = setTimeout(() => { setFail(null); api.send<CountCheck>('POST', `/counts/check${from}`, JSON.parse(body)).then((out) => { if (on) setCheck({ body, from, out }); }, (e: ApiFail) => { if (on) setFail(e); }); }, check ? 250 : 0);
    return () => { on = false; clearTimeout(t); };
  }, [review, body, again, from, s.items]); // eslint-disable-line
  const apply = () => save.run(async (key) => {
    try { await api.send('POST', seenAt(`/counts${from}`, check?.out.version), { date, lines }, key); } catch (e) {
      if (e instanceof ApiFail && e.code === 'stale') { setCheck(null); setAgain((n) => n + 1); }
      throw e;
    }
    setTyped({});
    try { localStorage.removeItem(store); } catch { /* storage is off */ }
    await s.refresh();
    await go(only ? `/shelf/${only}` : '/shelf');
    toast(`${count(lines.length, 'item')} counted.`);
  });
  if (!items.length) return <Page title="Count the shelf" record={false}><Empty action={<Link className="btn yellow" to="/import">Paste my spreadsheet</Link>}>There is nothing to count yet. Add a recipe or a material first.</Empty></Page>;
  if (review) {
    const seen = check?.out.lines ?? [];
    const other = check ? check.out.total - seen.reduce((a, l) => a + l.cost, 0) : 0;
    return (
      <Page title="Check the count" record={false}>
        {warning}
        <p className="measure">Nothing has changed yet. Differences become part of cost of goods, dated {dayText(date)}.</p>
        <div className="sheet flush"><table data-testid="count-review"><thead><tr><th>Item</th><th className="right desk-only">Expected</th><th className="right desk-only">Found</th><th className="right">Difference</th></tr></thead><tbody>
          {seen.map((l) => {
            const i = s.byId.get(l.itemId)!; const found = amountText(rows.find((r) => r.i.id === l.itemId)?.qty ?? 0, i.unit); const expected = i.tracked || l.expected !== 0 ? amountText(l.expected, i.unit) : '';
            return (
              <tr key={i.id}><th scope="row" className="wrap-any"><span className="strong">{i.name}</span><span className="phone-only">{expected && <span className="under small quiet">Expected {expected}</span>}<span className="under small quiet">Found {found}</span></span></th>
                <td className="right num nowrap desk-only">{expected}</td><td className="right num nowrap desk-only">{found}</td>
                <td className="right num">{l.start > 0 ? <>First count<span className="under small quiet">{amountText(l.start, i.unit)} on hand at the start</span></> : l.gap === 0 ? 'None' : <><span className="nowrap">{l.gap > 0 ? '+' : ''}{amountText(l.gap, i.unit)}</span><span className="under small quiet">{l.cost > 0 ? `${s.$(l.cost)} used up` : l.cost < 0 ? `${s.$(-l.cost)} more than expected` : ''}</span></>}</td></tr>);
          })}
          {other !== 0 && <tr><th scope="row">Corrections to earlier costs</th><td className="desk-only" /><td className="desk-only" /><td className="right num">{s.$(other)}</td></tr>}
          <tr><th scope="row" className="strong">{check && check.out.total < 0 ? 'Taken off cost of goods' : 'Added to cost of goods'}</th><td className="desk-only" /><td className="desk-only" /><td className="right num strong" data-testid="count-total">{check ? s.$(Math.abs(check.out.total)) : 'Working it out'}</td></tr>
        </tbody></table></div>
        {fail && (fail.code === 'early' ? <><EarlyNote early={fail} /><button type="button" className="btn plain" onClick={() => setEarly(true)}>Start earlier</button></> : <LoadError message={fail.message} retry={() => setAgain(again + 1)} />)}
        {!!check?.out.sameDay && <fieldset className="choice"><legend className="label">When did you count?</legend>
          <label><input type="radio" name="side" checked={side === 'after'} onChange={() => setSide('after')} /><span><span className="strong">After what I recorded that day</span><br /><span className="small quiet">{count(check.out.sameDay, 'entry', 'entries')} for these items on {dayText(date)}</span></span></label>
          <label><input type="radio" name="side" checked={side === 'before'} onChange={() => setSide('before')} /><span><span className="strong">Before what I recorded that day</span><br /><span className="small quiet">Those entries change the shelf after this count</span></span></label></fieldset>}
        {seen.some((l) => l.start > 0) && <p className="quiet">You had more than your records show, so the first count adds that as starting stock. It isn't a loss or a gain.</p>}
        {needPrice.length > 0 && <section className="sheet stack"><h2>What did these cost?</h2><p className="quiet">They have no price yet, so their value would be $0.</p><div className="fields">{needPrice.map((r) => <MoneyField key={r.i.id} currency={s.shop.currency} label={`${r.i.name}, for 1 ${unitName(r.i.unit, M)}`} value={prices[r.i.id] ?? ''} onChange={(v) => setPrices({ ...prices, [r.i.id]: v })} />)}</div></section>}
        <SaveError error={save.error} />
        <div className="row"><button type="button" className="btn" disabled={save.busy || check?.body !== body || check.from !== from} onClick={apply}>{save.busy ? 'Saving' : 'Apply this count'}</button><button type="button" className="btn plain" onClick={() => setReview(false)}>Go back</button></div>
      </Page>
    );
  }
  return (
    <Page title="Count the shelf" record={false}>
      <div className="between"><p className="measure">Type what is really there. Leave the rest empty.{!loose && ' It saves as you go, so you can put the phone down.'}</p><div style={{ width: 200 }}><TextField label="Counted on" type="date" value={date} max={today()} onChange={(v) => { setDate(v); setEarly(false); setSide('after'); }} /></div></div>
      {warning}
      {!date && <p className="note" role="status">This count has no saved date. Choose the day you counted before going on.</p>}
      {(['material', 'product'] as const).map((k) => {
        const list = items.filter((i) => i.kind === k);
        return list.length ? (
          <section className="sheet flush" key={k}><div className="sheet-head"><h2>{k === 'material' ? 'Materials' : 'Finished goods'}</h2></div>
            <ul className="rows">{list.map((i) => {
              const r = rows.find((x) => x.i.id === i.id);
              return <li key={i.id} className="countrow"><div><div className="strong wrap-any">{i.name}</div><div className="small quiet">{i.tracked || below(i) ? `Expecting ${amountText(i.onHand, i.unit)}` : 'Not counted yet'}</div></div>
                <NumField label={`${i.name} found, in ${unitName(i.unit)}`} hideLabel after={i.unit === 'each' ? '' : unitName(i.unit)} value={typed[i.id] ?? ''} onChange={(v) => setTyped((t) => { const n: Record<string, string> = { ...t, [i.id]: v }; if (!v) delete n[i.id]; return n; })} error={tried ? r?.error : null} big /></li>;
            })}</ul></section>) : null;
      })}
      <div className="savebar"><span className="strong" role="status">{done ? `${count(done, 'item')} typed` : 'Nothing typed yet'}</span><div className="row">{done > 0 && <button type="button" className="link" onClick={() => { setTyped({}); setPrices({}); }}>Clear</button>}<button type="button" className="btn" disabled={!done || !date} onClick={next}>Check the count</button></div></div>
    </Page>
  );
}
