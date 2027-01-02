import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { mergeEdit, needsLook } from '../../shared/edit.ts';
import { M, mulDiv, plain } from '../../shared/money.ts';
import { orderDefaults, orderFees, recipeUses } from '../../shared/recipe.ts';
import { amountText, fromBase, perOne, toBase, unit, unitName } from '../../shared/units.ts';
import type { BatchIn, PurchaseIn, SaleIn } from '../../shared/schema.ts';
import { type Effect, type SaleOut, type State } from '../../shared/types.ts';
import { answers, api, ApiFail, seenAt, today, type Side } from '../api.ts';
import { feeRule, keptWord, rateText, useShop, viewRecipe, type Shop } from '../store.tsx';
import { costsNow, type NewCost, newCosts, Ripple } from './ripple.tsx';
import { count, Cross, dayText, Cancel, Dialog, EarlyNote, inField, LoadError, Loading, MoneyField, NumField, readNumber, SaveError, SelectField, SideNote, TextField, UnitSelect, useErrors, useSave, useToast } from './ui.tsx';

type Kind = 'batch' | 'sale' | 'purchase' | 'move';
interface Preset { id?: number; recipeId?: number; itemId?: number; productId?: number }
interface Recorder { menu: () => void; open: (kind: Kind, preset?: Preset) => void; remove: (kind: Kind, id: number, what: string, after?: () => void) => void }
const Ctx = createContext<Recorder>({ menu: () => {}, open: () => {}, remove: () => {} });
export const useRecord = (): Recorder => useContext(Ctx);

export function RecordProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<{ kind: Kind | 'menu'; preset: Preset } | null>(null);
  const [kill, setKill] = useState<{ kind: Kind; id: number; what: string; after?: () => void } | null>(null);
  const close = useCallback(() => setView(null), []);
  const value = useMemo<Recorder>(() => ({
    menu: () => setView({ kind: 'menu', preset: {} }), open: (kind, preset = {}) => setView({ kind, preset }),
    remove: (kind, id, what, after) => setKill({ kind, id, what, ...(after ? { after } : {}) }),
  }), []);
  return (
    <Ctx.Provider value={value}>
      {children}
      {view?.kind === 'menu' && <Menu onClose={close} pick={(kind) => setView({ kind, preset: {} })} />}
      {view?.kind === 'batch' && <BatchForm preset={view.preset} onClose={close} />}
      {view?.kind === 'sale' && <SaleForm preset={view.preset} onClose={close} />}
      {view?.kind === 'purchase' && <PurchaseForm preset={view.preset} onClose={close} />}
      {view?.kind === 'move' && <MoveForm preset={view.preset} onClose={close} />}
      {kill && <DeleteDialog {...kill} onClose={() => setKill(null)} />}
    </Ctx.Provider>
  );
}

function Menu({ onClose, pick }: { onClose: () => void; pick: (k: Kind) => void }) {
  const go = useNavigate();
  const items: [string, string, () => void][] = [
    ['Made a batch', 'Materials come off, finished goods go on', () => pick('batch')],
    ['Sold something', 'Stock and materials come off by themselves', () => pick('sale')],
    ['Bought supplies', 'Packs, prices and delivery', () => pick('purchase')],
    ['Counted the shelf', 'Type what is really there', () => { onClose(); void go('/count'); }],
    ['Threw away or took home', 'Waste, gifts and personal use', () => pick('move')],
  ];
  return (
    <Dialog title="What happened?" onClose={onClose}>
      <ul className="rows" style={{ margin: '0 -16px' }}>
        {items.map(([name, hint, run]) => <li key={name}><button type="button" className="rowlink" onClick={run}><span className="name">{name}</span><span className="small quiet">{hint}</span></button></li>)}
      </ul>
    </Dialog>
  );
}

/**
 * Says what a change does to costs already worked out, before it is saved.
 * With `arrive` it is brought into view and focused as "Save anyway" appears, so nobody agrees to something they have not seen.
 */
export function EffectNote({ effect, s, arrive = false }: { effect: Effect; s: Shop; arrive?: boolean }) {
  const ref = useRef<HTMLDivElement>(null); const id = useId();
  useLayoutEffect(() => { if (arrive) { ref.current!.scrollIntoView({ block: 'start' }); ref.current!.focus({ preventScroll: true }); } }, [arrive, effect]);
  return (
    <div className="note stack-s" ref={ref} {...(arrive ? { role: 'group', tabIndex: -1, 'aria-labelledby': `${id}-h`, 'aria-describedby': `${id}-l` } : { role: 'status' })}>
      <p className="strong" id={`${id}-h`}>This changes numbers from before.</p>
      <ul id={`${id}-l`}>
        {effect.salesChanged > 0 && <li>{count(effect.salesChanged, 'past sale')} will show a different cost.</li>}
        {effect.changes?.map(x => <li key={x.id} className="wrap-any">{x.date}, {x.order ? `order ${x.order}` : `sale ${x.id}`}: cost {s.$(x.before)} to {s.$(x.after)}, kept {s.$(x.keptBefore)} to {s.$(x.keptAfter)}.{x.missing && ' Some costs are missing.'}</li>)}
        {effect.years.map((y) => <li key={y.year}>Cost of goods for {y.year} goes from {s.$(y.before)} to {s.$(y.after)}.</li>)}
        {effect.salesChanged > 0 && <li>Sales rounds each line to cents. Year end uses stock and purchases for the whole year, including new sales, before rounding.</li>}
        {effect.below.length > 0 && <li>{effect.below.join(', ')} will drop below zero.</li>}
      </ul>
    </div>
  );
}

function DeleteDialog({ kind, id, what, after, onClose }: { kind: Kind; id: number; what: string; after?: () => void; onClose: () => void }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [effect, setEffect] = useState<Effect | null>(null);
  useEffect(() => { void save.run(async () => setEffect(await api.preview('DELETE', `/entries/${kind}/${id}`))); }, [kind, id]); // eslint-disable-line
  const go = () => save.run(async (key) => {
    await api.send('DELETE', `/entries/${kind}/${id}`, {}, key);
    await s.refresh();
    onClose(); after?.();
    toast(`${what} deleted.`, { label: 'Undo', run: () => { void api.send('POST', `/entries/${kind}/${id}/restore`).then(() => s.refresh()).then(() => after?.(), (e: Error) => toast(e.message)); } });
  });
  return (
    <Dialog title={`Delete ${what.toLowerCase()}?`} onClose={onClose} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={go}>Delete</button><button type="button" className="btn plain" onClick={onClose}>Keep it</button></>}>
      <p>Everything after it is worked out again. You can undo this straight after.</p>
      <p className="small quiet">A .db backup still holds what was deleted. The JSON file does not.</p>
      {effect && (needsLook(effect, today()) || effect.years.length > 0) && <EffectNote effect={effect} s={s} />}
      <SaveError error={save.error} />
    </Dialog>
  );
}

/** Each part of an entry in words: its name, and what it says. */
type Words<T> = { [K in keyof T]?: [name: string, says: (entry: T) => string] };
/** Who wins where another tab and this form both changed the same thing. */
interface Clash<T, R> { fields: (keyof T)[]; mine: T; there: T; raw: R }

/**
 * What the four forms share. It opens an old entry, warns before an old number moves, then saves.
 * An edit is sent together with the entry as it was opened, so a change made in another tab since then is never undone.
 */
function useEntry<T extends object, R>(onClose: () => void, { id, path, read, fill, words }: { id: number | undefined; path: string; read: (raw: R) => T; fill: (entry: T, raw: R) => void; words: Words<T> }) {
  const s = useShop();
  const save = useSave();
  /** A warning holds only for the request it was worked out for, and for the records as they were then. */
  const [look, setLook] = useState<{ effect: Effect; version: number; of: string } | null>(null);
  const effect = look?.effect ?? null;
  const [early, setEarly] = useState<ApiFail | null>(null);
  /** A count on the same day: the question, the answer, and the entry both are about. */
  const [asked, setAsked] = useState<{ ask: ApiFail; of: string; side: Side | null } | null>(null);
  const chosen = useRef<Side | null>(null);
  /** Answers, and sends the form again as it stands now. */
  const pick = (side: Side) => { chosen.current = side; (document.getElementById('record-form') as HTMLFormElement | null)?.requestSubmit(); chosen.current = null; };
  const setEffect = (_: null) => { setLook(null); setEarly(null); setAsked(null); };
  const [clash, setClash] = useState<Clash<T, R> | null>(null);
  const [opened, setOpened] = useState<T | null>(null);
  const at = id ? `${path}/${id}` : path; const method = id ? 'PATCH' : 'POST';
  const load = () => save.run(async () => { const raw = await api.get<R>(at); const entry = read(raw); setOpened(entry); fill(entry, raw); });
  useEffect(() => { if (id) void load(); }, [id]); // eslint-disable-line
  const commit = (mine: T, how: { check: boolean; done: (next: State | null, out: { id?: number }, also: string, before: boolean) => void }) => { const now = chosen.current; return save.run(async (key) => {
    const { check, done } = how; const of = JSON.stringify(mine);
    const side = now ?? (asked?.of === of ? asked.side : null);
    if (asked) setAsked(now ? { ...asked, of, side: now } : side ? asked : null);
    const body = opened ? { ...mine, was: opened } : mine; const to = `${at}${answers(!!early, side ?? 'ask')}`;
    try {
      const what = `${to} ${JSON.stringify(body)}`;
      const review = async () => {
        const e = await api.look(method, to, body);
        const warn = needsLook(e.effect, today()) || (!!id && (path === '/batches' || path === '/purchases') && e.effect.years.length > 0);
        setLook(warn ? { effect: e.effect, version: e.version, of: what } : null);
        return warn;
      };
      const agreed = look?.of === what && !now ? look : null;
      if (check && !agreed && await review()) return;
      let out: { id?: number; kept?: (keyof T)[] };
      try { out = await api.send(method, seenAt(to, agreed?.version), body, key); } catch (e) {
        if (!(e instanceof ApiFail) || e.code !== 'stale') throw e;
        await s.refresh();
        if (await review()) return;
        throw e;
      }
      const next = await s.refresh();
      onClose();
      done(next, out, out.kept?.length ? ` What you saved elsewhere was kept too: ${out.kept.map((k) => words[k]![0].toLowerCase()).join(', ')}.` : '', side === 'before');
    } catch (e) {
      if (e instanceof ApiFail && e.code === 'early') { setEarly(e); return; }
      if (e instanceof ApiFail && e.code === 'side') {
        setLook(null); setAsked({ ask: e, of, side: null }); return;
      }
      if (!opened || !(e instanceof ApiFail) || e.code !== 'changed') throw e;
      const raw = await api.get<R>(at);
      setEffect(null); setClash({ fields: (e.field ?? '').split(',') as (keyof T)[], mine, there: read(raw), raw });
    }
  }); };
  /** Fills the form with the choice made. From here on it counts as opened after the other change. */
  const settle = (winner: 'mine' | 'saved') => {
    const { mine, there, raw } = clash!;
    fill(mergeEdit(opened!, mine, there, winner).entry, raw); setOpened(there); setClash(null);
    setTimeout(() => document.querySelector<HTMLElement>('dialog[open] button[form="record-form"]')?.focus(), 0);
  };
  return { save, effect, early, asked, pick, setEffect, drop: () => setLook(null), commit, clash, settle, words, ready: !id || !!opened, load };
}
type Entry<T extends object, R> = ReturnType<typeof useEntry<T, R>>;

function EntryDialog<T extends object, R>({ title, label, entry, onClose, onSubmit, children }: { title: string; label: string; entry: Entry<T, R>; onClose: () => void; onSubmit: (e: React.FormEvent) => void; children: ReactNode }) {
  const s = useShop();
  const { save, effect, early, asked, clash, settle, words, ready, load } = entry;
  const cancel = <Cancel />;
  if (clash) return <Dialog title={title} onClose={onClose} foot={<><button key="mine" type="button" className="btn" onClick={() => settle('mine')}>Use mine</button><button type="button" className="btn plain" onClick={() => settle('saved')}>Use the saved one</button>{cancel}</>}><ClashNote clash={clash} words={words} /></Dialog>;
  return (
    <Dialog title={title} onClose={onClose} foot={<><button key="save" type="submit" form="record-form" className="btn" disabled={save.busy || !ready}>{save.busy && ready ? 'Saving' : effect ? 'Save anyway' : early ? 'Start earlier and save' : label}</button>{cancel}</>}>
      {!ready ? (save.error ? <LoadError message={save.error.message} retry={load} /> : <Loading rows={3} />) : (
        <form id="record-form" className="stack" onSubmit={onSubmit} onChange={entry.drop} noValidate>
          {children}
          {early && <EarlyNote early={early} />}
          {asked && <SideNote ask={asked.ask} side={asked.side} pick={entry.pick} />}
          {effect && <EffectNote effect={effect} s={s} arrive />}
          <SaveError error={save.error} />
        </form>)}
    </Dialog>
  );
}

/** Both versions of what two tabs changed, side by side. */
export function ClashNote<T extends object, R>({ clash: { fields, mine, there }, words }: { clash: Clash<T, R>; words: Words<T> }) {
  const ref = useRef<HTMLDivElement>(null); const id = useId();
  useLayoutEffect(() => { ref.current!.focus(); }, []);
  return (
    <div className="stack" ref={ref} role="group" tabIndex={-1} aria-labelledby={`${id}-h`} aria-describedby={`${id}-p`}>
      <p className="strong" id={`${id}-h`}>This was also changed somewhere else.</p>
      <p id={`${id}-p`}>Another tab saved this after you opened it here. Nothing was saved over it. Pick which to use, then check the form and save.</p>
      <div className="scroll"><table data-testid="clash"><thead><tr><th scope="col">Changed twice</th><th scope="col">Saved there</th><th scope="col">Yours</th></tr></thead><tbody>
        {fields.map((k) => { const [name, says] = words[k]!; return <tr key={String(k)}><th scope="row">{name}</th><td className="wrap-any">{says(there) || 'Empty'}</td><td className="wrap-any strong">{says(mine) || 'Empty'}</td></tr>; })}
      </tbody></table></div>
    </div>
  );
}

/** The name of a product, also after it was deleted. */
const nameOf = (s: Shop, productId: number): string => `${s.byId.get(productId)?.name ?? 'A product'} (deleted)`;
const earlier = (date: string): boolean => date < today();
const IN_COUNT = 'Already in your count.';
const dateError = (d: string): string | null => (!d ? 'Pick a date.' : d > today() ? 'That date is in the future. Use today or earlier.' : d < '2000-01-01' ? 'That date is too long ago.' : null);

// A batch

function BatchForm({ preset, onClose }: { preset: Preset; onClose: () => void }) {
  const s = useShop();
  const toast = useToast();
  const [recipeId, setRecipe] = useState(String(preset.recipeId ?? s.recipes[0]?.id ?? ''));
  const recipe = s.recipes.find((r) => r.id === Number(recipeId));
  const [planned, setPlanned] = useState(recipe ? String(recipe.makes) : '');
  const [made, setMade] = useState<string | null>(null);
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  /** The recipe this batch was made with, when it is deleted by now. */
  const [gone, setGone] = useState<{ id: string; name: string } | null>(null);
  const { errors, refuse } = useErrors();
  const entry = useEntry<BatchIn, BatchIn & { productId: number }>(onClose, {
    id: preset.id, path: '/batches',
    read: (b) => ({ date: b.date, recipeId: b.recipeId, planned: b.planned, made: b.made, note: b.note }),
    fill: (b, raw) => { if (raw.recipeId === b.recipeId && !s.recipes.some((r) => r.id === b.recipeId)) setGone({ id: String(b.recipeId), name: nameOf(s, raw.productId) }); setRecipe(String(b.recipeId)); setPlanned(String(b.planned)); setMade(String(b.made)); setDate(b.date); setNote(b.note); },
    words: {
      recipeId: ['What you made', (b) => s.recipes.find((r) => r.id === b.recipeId)?.name ?? gone?.name ?? ''], planned: ['Set out to make', (b) => String(b.planned)], made: ['How many came out', (b) => String(b.made)],
      date: ['Date', (b) => dayText(b.date)], note: ['Note', (b) => b.note],
    },
  });
  const { setEffect, commit } = entry;
  // What the batch leaves on the shelf, worked out by the same steps that will save it.
  const whole = (t: string) => readNumber(t, '', { whole: true }).value;
  const [p0, m0] = [whole(planned), whole(made ?? planned)];
  const wanted = preset.id || !recipe || !p0 || m0 === null || dateError(date) ? 'null' : JSON.stringify({ date, recipeId: recipe.id, planned: p0, made: m0, note: '' });
  const sideNow = entry.asked?.side ? `&side=${entry.asked.side}` : '';
  const [exact, setExact] = useState<{ of: string; left: Record<number, number> } | null>(null);
  useEffect(() => {
    if (wanted === 'null') return;
    let live = true;
    const wait = setTimeout(() => { void api.tryBatch(JSON.parse(wanted), sideNow).then((left) => { if (live) setExact({ of: wanted + sideNow, left }); }, () => {}); }, 150);
    return () => { live = false; clearTimeout(wait); };
  }, [wanted, sideNow]);
  const sure = exact?.of === wanted + sideNow ? exact.left : null;
  if (!s.recipes.length && !preset.id) {
    return <Dialog title="Made a batch" onClose={onClose}><p>A batch needs a recipe first, so Benchtally knows what to take off the shelf.</p><NewRecipeLink onClose={onClose} /></Dialog>;
  }
  const n = Number(planned) || 0;
  const uses = recipe && n > 0 ? recipeUses(recipe, s.byId).map((u) => ({ item: s.byId.get(u.item)!, qty: mulDiv(u.qty, n, recipe.makes) })) : [];
  const lost = inField(made ?? planned) === 0;
  const view = recipe && !preset.id ? viewRecipe(recipe, s, s.byId) : null;
  const gap = view && !view.costing.complete ? view.problems[0] : null;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = readNumber(planned, 'how many you set out to make', { min: M, whole: true });
    const m = readNumber(made ?? planned, 'how many came out', { whole: true });
    const bad = { ...(recipe || gone?.id === recipeId ? {} : { recipe: 'Pick a recipe.' }), ...(p.error ? { planned: p.error } : {}), ...(m.error ? { made: m.error } : {}), ...(dateError(date) ? { date: dateError(date)! } : {}) } as Record<string, string>;
    if (refuse(bad)) return;
    void commit({ date, recipeId: Number(recipeId), planned: p.value!, made: m.value!, note }, {
      check: !!preset.id || earlier(date),
      done: (_, __, also, before) => toast(preset.id ? `Batch updated.${also}` : `${m.value ? `${m.value} ${recipe!.name} made` : `Lost batch of ${recipe!.name} recorded`}. ${before ? IN_COUNT : `${uses.slice(0, 3).map((u) => `-${amountText(u.qty, u.item.unit)} ${u.item.name}`).join(', ')}${uses.length > 3 ? ' and more' : ''}`}`),
    });
  };
  return (
    <EntryDialog title={preset.id ? 'Edit batch' : 'Made a batch'} label="Save batch" entry={entry} onClose={onClose} onSubmit={submit}>
        <SelectField label="What did you make?" value={recipeId} error={errors.recipe} onChange={(v) => { setRecipe(v); setEffect(null); const r = s.recipes.find((x) => x.id === Number(v)); if (r) { setPlanned(String(r.makes)); setMade(null); } }}>
          {gone && <option value={gone.id}>{gone.name}</option>}
          {s.recipes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </SelectField>
        <div className="fields">
          <NumField label="Set out to make" value={planned} error={errors.planned} onChange={(v) => { setPlanned(v); setEffect(null); }} />
          <NumField label="How many came out" value={made ?? planned} error={errors.made} hint="Leave out any that failed. 0 if the whole batch was lost" onChange={(v) => { setMade(v); setEffect(null); }} />
          <TextField label="Date" type="date" value={date} max={today()} error={errors.date} onChange={(v) => { setDate(v); setEffect(null); }} />
        </div>
        {lost && <p className="note" role="status">Nothing came out. The materials still come off, and their cost counts as thrown away in your year-end records.</p>}
        {uses.length > 0 && !preset.id && (
          <div><h3>Comes off the shelf</h3>
            <table><thead><tr><th>Material</th><th className="right">Used</th><th className="right">Left after</th></tr></thead><tbody>
              {uses.map((u) => { const left = sure?.[u.item.id] ?? u.item.onHand - u.qty; return <tr key={u.item.id}><th scope="row" className="wrap-any">{u.item.name}</th><td className="right num">{amountText(u.qty, u.item.unit)}</td><td className="right num">{!u.item.tracked ? <span className="quiet">Not counted</span> : <span className={left < 0 ? 'loss' : ''}>{amountText(left, u.item.unit)}{left < 0 ? ' short' : ''}</span>}</td></tr>; })}
            </tbody></table></div>)}
        {gap && <p className="note wrap-any" role="status">{recipe!.name}: {gap}. Until then part of the cost is missing, here and on every sale from this batch. It is filled in by itself after that.</p>}
        {preset.id && <p className="small quiet">This batch keeps the recipe it was made with, even if you have changed the recipe since.</p>}
        <TextField label="Note (optional)" value={note} onChange={setNote} />
    </EntryDialog>
  );
}

function NewRecipeLink({ onClose }: { onClose: () => void }) {
  const go = useNavigate();
  return <div className="row"><button type="button" className="btn" onClick={() => { onClose(); void go('/recipes/new'); }}>Add a recipe</button><button type="button" className="btn plain" onClick={() => { onClose(); void go('/import'); }}>Import a spreadsheet</button></div>;
}

// A sale

interface LineEdit { key: number; id?: number; itemId: string; label: string; qty: string; price: string }
let lineKey = 0;

function SaleForm({ preset, onClose }: { preset: Preset; onClose: () => void }) {
  const s = useShop();
  const toast = useToast();
  const priceOf = (itemId: number) => { const p = s.recipes.find((r) => r.productId === itemId)?.price; return p == null ? '' : plain(p, 2); };
  const firstId = preset.productId ?? s.recipes[0]?.productId;
  const start = (id?: number): LineEdit => ({ key: ++lineKey, itemId: id ? String(id) : '', label: '', qty: '1', price: id ? priceOf(id) : '' });
  const [lines, setLines] = useState<LineEdit[]>([start(firstId)]);
  const [date, setDate] = useState(today());
  const [more, setMore] = useState(false);
  const [orderNo, setOrder] = useState(''); const [channel, setChannel] = useState(''); const [note, setNote] = useState('');
  const [charged, setCharged] = useState(''); const [discount, setDiscount] = useState(''); const [refund, setRefund] = useState('');
  // Fees and postage follow the recipes in the order until someone picks their own. Null means still following.
  const startWith = (items: { itemId: string | number | null }[]) => {
    const d = orderDefaults(items.flatMap((l) => s.recipes.find((r) => String(r.productId) === String(l.itemId)) ?? []), s.fees.find((f) => f.isDefault)?.id ?? null);
    return { fee: d.feeId === null ? 'none' : String(d.feeId), paid: d.postage ? plain(d.postage, 4) : '', mixed: d.mixed };
  };
  const own = startWith(lines);
  const [pickedFee, setFee] = useState<string | null>(null); const [typedPaid, setPaid] = useState<string | null>(null);
  const fee = pickedFee ?? own.fee; const paid = typedPaid ?? own.paid;
  const [feeAmount, setFeeAmount] = useState('');
  const [saved, setSaved] = useState<{ fee: string; total: number; items: number; amount: number } | null>(null);
  const { errors, refuse } = useErrors();
  const money = (t: string) => inField(t) ?? 0;
  const feeKind = (e: Pick<SaleIn, 'fee' | 'feeId'>) => (e.fee !== null ? 'typed' : e.feeId === null ? 'none' : String(e.feeId));
  const read = (o: SaleOut): SaleIn => ({
    date: o.date, orderNo: o.orderNo, channel: o.channel, note: o.note, postageCharged: o.postageCharged, postagePaid: o.postagePaid, discount: o.discount, refund: o.refund,
    feeId: o.feeManual ? null : o.feeId, fee: o.feeManual ? o.fee : null, lines: o.lines.map((l) => ({ id: l.id, itemId: l.itemId, label: l.label, qty: l.qty, price: l.price })),
  });
  const cash = (name: string, key: 'postageCharged' | 'postagePaid' | 'discount' | 'refund'): [string, (e: SaleIn) => string] => [name, (e) => s.$(e[key])];
  const entry = useEntry<SaleIn, SaleOut>(onClose, {
    id: preset.id, path: '/sales', read,
    fill: (e, o) => {
      const typed = (n: number) => (n ? plain(n) : '');
      setLines(e.lines.map((l) => ({ key: ++lineKey, ...(l.id ? { id: l.id } : {}), itemId: l.itemId === null ? '' : String(l.itemId), label: l.label, qty: String(l.qty), price: plain(l.price) })));
      setDate(e.date); setOrder(e.orderNo); setChannel(e.channel); setNote(e.note); setCharged(typed(e.postageCharged)); setDiscount(typed(e.discount)); setRefund(typed(e.refund));
      const usual = startWith(e.lines); const kind = feeKind(e);
      setFee(kind === usual.fee ? null : kind); setPaid(e.postagePaid === money(usual.paid) ? null : plain(e.postagePaid)); setFeeAmount(e.fee === null ? '' : plain(e.fee)); setMore(true);
      setSaved({ fee: feeKind(read(o)), total: o.total, items: o.lines.reduce((a, l) => a + l.qty, 0), amount: o.fee });
    },
    words: {
      lines: ['What sold', (e) => e.lines.map((l) => `${l.qty} ${s.byId.get(l.itemId ?? 0)?.name ?? l.label} at ${s.$(l.price)}`).join(', ')], date: ['Date', (e) => dayText(e.date)],
      postageCharged: cash('Postage charged', 'postageCharged'), postagePaid: cash('Postage paid', 'postagePaid'), discount: cash('Discount', 'discount'), refund: cash('Refund', 'refund'),
      fee: ['Selling fees', (e) => (e.fee !== null ? s.$(e.fee) : s.fees.find((f) => f.id === e.feeId)?.name ?? 'No fees')], orderNo: ['Order number', (e) => e.orderNo], channel: ['Where it sold', (e) => e.channel], note: ['Note', (e) => e.note],
    },
  });
  const { setEffect, commit } = entry;
  const set = (key: number, change: Partial<LineEdit>) => { setLines((l) => l.map((x) => (x.key === key ? { ...x, ...change } : x))); setEffect(null); };
  const goods = lines.reduce((a, l) => a + money(l.price) * (Number(l.qty) || 0), 0);
  const items = lines.reduce((a, l) => a + (Number(l.qty) || 0), 0);
  // Without a price every sale would look like a loss.
  const priced = lines.every((l) => inField(l.price) !== null);
  const total = goods + money(charged) - money(discount);
  // An old sale keeps the fee it was charged unless the fee set or the amount changes.
  const fees = saved && saved.fee === fee && fee !== 'typed' && saved.total === total && saved.items === items ? saved.amount : fee === 'typed' ? money(feeAmount) : fee === 'none' ? 0 : orderFees(total, items, feeRule(s.fees, Number(fee)));
  let short = 0; let cost = 0; let unknown = false; const unfinished: { name: string; problem: string }[] = [];
  // What is on the shelf goes to the first line that asks for it, so two lines of one product never both count on it.
  const left = new Map<string, number>();
  for (const l of lines) {
    const r = s.recipes.find((x) => String(x.productId) === l.itemId); const q = Number(l.qty) || 0;
    const item = s.byId.get(Number(l.itemId));
    if (!r) { unknown = true; continue; }
    const all = Math.max(0, item?.onHand ?? 0) / M; const stocked = Math.min(q, left.get(l.itemId) ?? all);
    left.set(l.itemId, (left.get(l.itemId) ?? all) - stocked);
    if (s.shop.autoMake) short += q - stocked;
    const v = viewRecipe(r, s, s.byId);
    if (!v.costing.complete) { unknown = true; if (!unfinished.some((x) => x.name === r.name)) unfinished.push({ name: r.name, problem: v.problems[0] ?? 'Its cost is not complete' }); }
    cost += (all > 0 ? Math.round((item!.value / all) * stocked) : 0) + Math.round(v.costing.each * (q - stocked));
  }
  // The estimate above shows at once. The exact answer replaces it as soon as it is worked out.
  const trial = (): SaleIn | null => {
    const whole = lines.map((l) => ({ itemId: l.itemId ? Number(l.itemId) : null, label: l.label, qty: Number(l.qty), price: inField(l.price) }));
    if (preset.id || dateError(date) || whole.some((l) => !Number.isInteger(l.qty) || l.qty < 1 || l.price === null || (!l.itemId && !l.label.trim()))) return null;
    return {
      date, orderNo: '', channel: '', note: '', postageCharged: money(charged), postagePaid: money(paid), discount: money(discount), refund: money(refund),
      feeId: fee === 'none' || fee === 'typed' ? null : Number(fee), fee: fee === 'typed' ? money(feeAmount) : null, lines: whole.map((l) => ({ ...l, price: l.price! })),
    };
  };
  const wanted = JSON.stringify(trial()); const sideNow = entry.asked?.side ? `&side=${entry.asked.side}` : '';
  const [exact, setExact] = useState<{ of: string; sale: SaleOut } | null>(null);
  useEffect(() => {
    if (wanted === 'null') return;
    let live = true;
    const wait = setTimeout(() => { void api.trySale(JSON.parse(wanted), sideNow).then((sale) => { if (live) setExact({ of: wanted + sideNow, sale }); }, () => {}); }, 150);
    return () => { live = false; clearTimeout(wait); };
  }, [wanted, sideNow]);
  const sure = exact?.of === wanted + sideNow && !exact.sale.missing ? exact.sale : null;
  const kept = sure?.kept ?? total - fees - money(paid) - money(refund) - cost;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const out = lines.map((l) => {
      const q = readNumber(l.qty, 'how many', { min: M, whole: true }); const p = readNumber(l.price, 'the price each', { money: true });
      if (!l.itemId && !l.label.trim()) bad[`name${l.key}`] = 'Pick a product above, or type a name.';
      if (q.error) bad[`qty${l.key}`] = q.error;
      if (p.error) bad[`price${l.key}`] = p.error;
      return { ...(l.id ? { id: l.id } : {}), itemId: l.itemId ? Number(l.itemId) : null, label: l.label, qty: q.value!, price: p.value! };
    });
    const opt = (t: string, k: string) => { const r = readNumber(t, k, { blank: 0, money: true }); if (r.error) bad[k] = r.error; return r.value!; };
    const body: SaleIn = { date, orderNo, channel, note, postageCharged: opt(charged, 'charged'), postagePaid: opt(paid, 'paid'), discount: opt(discount, 'discount'), refund: opt(refund, 'refund'), feeId: fee === 'none' || fee === 'typed' ? null : Number(fee), fee: fee === 'typed' ? opt(feeAmount, 'fee') : null, lines: out };
    const d = dateError(date); if (d) bad.date = d;
    if (['charged', 'paid', 'discount', 'refund', 'fee'].some((k) => bad[k])) setMore(true);
    if (refuse(bad)) return;
    void commit(body, {
      check: !!preset.id || earlier(date),
      done: (_, r, also, before) => {
        if (preset.id) { toast(`Sale updated.${also}`); return; }
        void api.get<SaleOut>(`/sales/${r.id}`).then((o) => {
          const made = o.lines.reduce((a, l) => a + l.made, 0);
          toast(<>Sale saved. {o.missing ? 'Its cost is still missing.' : `${keptWord(o.kept)} ${s.$(Math.abs(o.kept))}.`}{before ? ` ${IN_COUNT}` : made > 0 && ` ${made} made for this sale, materials taken off.`}</>);
        }).catch(() => toast('Sale saved.'));
      },
    });
  };
  if (!s.recipes.length && !preset.id) return <Dialog title="Sold something" onClose={onClose}><p>Add what you sell first, so materials can come off by themselves.</p><NewRecipeLink onClose={onClose} /></Dialog>;
  return (
    <EntryDialog title={preset.id ? 'Edit sale' : 'Sold something'} label="Save sale" entry={entry} onClose={onClose} onSubmit={submit}>
        {lines.map((l, i) => (
          <fieldset key={l.key} className="stack-s" style={i ? { borderTop: '1px solid var(--rule)', paddingTop: 16 } : {}}>
            <legend className="sr">Item {i + 1}</legend>
            <SelectField label="What sold?" value={l.itemId} onChange={(v) => set(l.key, { itemId: v, price: v ? priceOf(Number(v)) || l.price : l.price })}>
              {l.itemId && !s.recipes.some((r) => String(r.productId) === l.itemId) && <option value={l.itemId}>{nameOf(s, Number(l.itemId))}</option>}
              {s.recipes.map((r) => <option key={r.id} value={r.productId}>{r.name}</option>)}
              <option value="">Something without a recipe</option>
            </SelectField>
            {!l.itemId && <TextField label="Name" value={l.label} error={errors[`name${l.key}`]} onChange={(v) => set(l.key, { label: v })} hint="Counts as a sale. Its cost stays missing until it has a recipe." />}
            <div style={{ display: 'grid', gridTemplateColumns: `1fr 1fr${lines.length > 1 ? ' 44px' : ''}`, gap: 12, alignItems: 'start' }}>
              <NumField label="How many" value={l.qty} error={errors[`qty${l.key}`]} onChange={(v) => set(l.key, { qty: v })} />
              <MoneyField currency={s.shop.currency} label="Price each" value={l.price} error={errors[`price${l.key}`]} onChange={(v) => set(l.key, { price: v })} />
              {lines.length > 1 && <button type="button" className="iconbtn" style={{ marginTop: 26 }} aria-label={`Remove item ${i + 1}`} onClick={() => { setLines(lines.filter((x) => x.key !== l.key)); setEffect(null); }}><Cross /></button>}
            </div>
          </fieldset>))}
        <div className="between"><button type="button" className="link" onClick={() => setLines([...lines, start(s.recipes.find((r) => !lines.some((l) => l.itemId === String(r.productId)))?.productId)])}>Add another item</button>
          <button type="button" className="link" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide postage and fees' : 'Postage, discount, fees'}</button></div>
        <TextField label="Date" type="date" value={date} max={today()} error={errors.date} onChange={(v) => { setDate(v); setEffect(null); }} />
        {more && (
          <div className="stack">
            <div className="fields two">
              <MoneyField currency={s.shop.currency} label="Postage charged" value={charged} error={errors.charged} onChange={setCharged} hint="The buyer paid you" />
              <MoneyField currency={s.shop.currency} label="Postage paid" value={paid} error={errors.paid} onChange={setPaid} hint={own.paid && typedPaid === null ? 'From the recipe. Change it if the label cost something else' : 'The label cost you'} />
              <MoneyField currency={s.shop.currency} label="Discount" value={discount} error={errors.discount} onChange={setDiscount} />
              <MoneyField currency={s.shop.currency} label="Refund" value={refund} error={errors.refund} onChange={setRefund} hint={refund ? 'If it came back in good shape, count it back onto the shelf' : undefined} />
            </div>
            <div className="fields">
              <SelectField label="Selling fees" value={fee} onChange={(v) => { setFee(v); setEffect(null); }}><option value="none">No fees</option>{s.fees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}<option value="typed">Type the fee</option></SelectField>
              {fee === 'typed' && <MoneyField currency={s.shop.currency} label="Fee" value={feeAmount} error={errors.fee} onChange={setFeeAmount} />}
            </div>
            <div className="fields"><TextField label="Order number" value={orderNo} onChange={setOrder} /><TextField label="Where it sold" value={channel} onChange={setChannel} /></div>
            <TextField label="Note" value={note} onChange={setNote} hint="Leave out the buyer's name and address" />
          </div>)}
        <div className="sheet stack-s" style={{ background: 'var(--bench)' }} data-testid="sale-sum">
          <div className="between"><span>Buyer pays</span><span className="num strong">{s.$(total)}</span></div>
          <div className="between"><span>Fees{fee !== 'none' && fee !== 'typed' && <span className="small quiet">, {s.fees.find((f) => f.id === Number(fee))?.name}</span>}</span><span className="num">{s.$(-fees)}</span></div>
          {money(paid) > 0 && <div className="between"><span>Postage you pay</span><span className="num">{s.$(-money(paid))}</span></div>}
          {!preset.id && <div className="between"><span>Goods{sure ? '' : ', about'}</span><span className={unknown ? 'quiet' : 'num'}>{unknown ? 'Part missing' : s.$(-(sure?.cost ?? cost))}</span></div>}
          {!preset.id && !unknown && <div className="between"><span><span className="strong">{keptWord(priced ? kept : 0)}{sure ? '' : ', about'}</span> <span className="small quiet">before your time</span></span><span className={priced ? 'num strong' : 'quiet'}>{priced ? s.$(Math.abs(kept)) : 'Add a price'}</span></div>}
          {own.mixed && (pickedFee === null || typedPaid === null) && <p className="small quiet">These products have different fees or postage. One order is one parcel, so it uses the fees of the first product and the highest postage. <button type="button" className="link small" style={{ padding: 0, minHeight: 24 }} onClick={() => setMore(true)}>Change them</button></p>}
          {!preset.id && unfinished.map((x) => <p key={x.name} className="small quiet wrap-any">{x.name}: {x.problem}. The sale can be saved now and gets its cost once that is filled in.</p>)}
          {short > 0 && !preset.id && <p className="small quiet">{short} will be made for this sale. The materials come off by themselves.</p>}
        </div>
    </EntryDialog>
  );
}

// A purchase

interface BuyLine { key: number; itemId: string; name: string; packs: string; size: string; unit: string; cost: string }

function PurchaseForm({ preset, onClose }: { preset: Preset; onClose: () => void }) {
  const s = useShop();
  const toast = useToast();
  const lastPack = (id: number) => { const m = s.byId.get(id); return m ? { size: m.price ? plain(fromBase(m.price.qty, m.unit), 4) : '', unit: m.unit } : { size: '', unit: '' }; };
  const start = (id?: number): BuyLine => ({ key: ++lineKey, itemId: id ? String(id) : 'new', name: '', packs: '1', cost: '', ...(id ? { ...lastPack(id), size: '' } : { size: '', unit: '' }) });
  const [lines, setLines] = useState<BuyLine[]>([start(preset.itemId ?? s.materials[0]?.id)]);
  const [date, setDate] = useState(today()); const [supplier, setSupplier] = useState(''); const [delivery, setDelivery] = useState(''); const [note, setNote] = useState('');
  const { errors, refuse } = useErrors();
  const [ripple, setRipple] = useState<NewCost[] | null>(null);
  const entry = useEntry<PurchaseIn, PurchaseIn>(() => {}, {
    id: preset.id, path: '/purchases',
    read: (p) => ({ date: p.date, supplier: p.supplier, delivery: p.delivery, note: p.note, lines: p.lines.map((l) => ({ itemId: l.itemId, packs: l.packs, size: l.size, unit: l.unit, cost: l.cost })) }),
    fill: (p) => {
      setDate(p.date); setSupplier(p.supplier); setDelivery(p.delivery ? plain(p.delivery) : ''); setNote(p.note);
      setLines(p.lines.map((l) => ({ key: ++lineKey, itemId: l.newName ? 'new' : String(l.itemId), name: l.newName ?? '', packs: plain(l.packs), size: plain(l.size), unit: l.unit, cost: plain(l.cost) })));
    },
    words: {
      lines: ['What you bought', (p) => p.lines.map((l) => `${plain(l.packs)} x ${plain(l.size)} ${unitName(l.unit)} ${l.newName ?? s.byId.get(l.itemId)?.name ?? ''} for ${s.$(l.cost)}`).join(', ')],
      delivery: ['Delivery', (p) => s.$(p.delivery)], date: ['Date', (p) => dayText(p.date)], supplier: ['Bought from', (p) => p.supplier], note: ['Note', (p) => p.note],
    },
  });
  const { setEffect, commit } = entry;
  const set = (key: number, change: Partial<BuyLine>) => { setLines((l) => l.map((x) => (x.key === key ? { ...x, ...change } : x))); setEffect(null); };
  const totalCost = lines.reduce((a, l) => a + (inField(l.cost) ?? 0), 0); const deliver = inField(delivery) ?? 0;
  const each = (l: BuyLine): string | null => {
    const cost = inField(l.cost); const packs = inField(l.packs); const size = inField(l.size);
    if (!cost || !packs || !size || !l.unit) return null;
    const share = totalCost > 0 ? mulDiv(deliver, cost, totalCost) : 0;
    const amount = mulDiv(packs, size, M);
    return amount > 0 ? `${s.$(mulDiv(cost + share, M, amount), true)} ${perOne(l.unit)}${deliver ? ' with delivery' : ''}` : null;
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const bad: Record<string, string> = {};
    const read = lines.map((l) => {
      const packs = readNumber(l.packs, 'how many packs', { min: 1 }); const size = readNumber(l.size, 'what is in a pack', { min: 1 }); const cost = readNumber(l.cost, 'what you paid', { money: true });
      if (packs.error) bad[`packs${l.key}`] = packs.error; if (size.error) bad[`size${l.key}`] = size.error; if (cost.error) bad[`cost${l.key}`] = cost.error;
      if (l.itemId === 'new' && !l.name.trim()) bad[`name${l.key}`] = 'Name the material.';
      if (!l.unit) bad[`unit${l.key}`] = 'Pick a unit.';
      return { l, packs: packs.value, size: size.value, cost: cost.value };
    });
    const dl = readNumber(delivery, 'delivery', { blank: 0, money: true }); if (dl.error) bad.delivery = dl.error;
    const d = dateError(date); if (d) bad.date = d;
    if (refuse(bad)) return;
    const before = costsNow(s);
    void commit({ date, supplier, delivery: dl.value!, note, lines: read.map((r) => ({ ...(r.l.itemId === 'new' ? { itemId: 0, newName: r.l.name } : { itemId: Number(r.l.itemId) }), packs: r.packs!, size: r.size!, unit: r.l.unit, cost: r.cost! })) }, {
      check: true,
      done: (next, _, also, counted) => {
        const changed = next ? newCosts(before, next, s) : [];
        toast(preset.id ? `Purchase updated.${also}` : `Purchase saved. ${counted ? IN_COUNT : `${read.slice(0, 2).map((r) => `+${plain(mulDiv(r.packs!, r.size!, M), 2)} ${unitName(r.l.unit)} ${r.l.itemId === 'new' ? r.l.name : s.byId.get(Number(r.l.itemId))?.name}`).join(', ')}${read.length > 2 ? ' and more' : ''}`}`);
        if (changed.length) setRipple(changed); else onClose();
      },
    });
  };
  if (ripple) return <Ripple list={ripple} onClose={onClose} />;
  return (
    <EntryDialog title={preset.id ? 'Edit purchase' : 'Bought supplies'} label="Save purchase" entry={entry} onClose={onClose} onSubmit={submit}>
        {lines.map((l, i) => {
          const item = s.byId.get(Number(l.itemId));
          return (
            <fieldset key={l.key} className="stack-s" style={i ? { borderTop: '1px solid var(--rule)', paddingTop: 16 } : {}}>
              <legend className="sr">Line {i + 1}</legend>
              <div style={{ display: 'grid', gridTemplateColumns: lines.length > 1 ? '1fr 44px' : '1fr', gap: 8, alignItems: 'end' }}>
                <SelectField label="What did you buy?" value={l.itemId} onChange={(v) => set(l.key, v === 'new' ? { itemId: v, unit: lines.findLast((x) => x.key !== l.key && x.itemId === 'new')?.unit ?? '' } : { itemId: v, unit: s.byId.get(Number(v))?.unit ?? l.unit })}>
                  {s.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  {item?.archived && <option value={item.id}>{item.name}</option>}
                  <option value="new">A new material</option>
                </SelectField>
                {lines.length > 1 && <button type="button" className="iconbtn" aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((x) => x.key !== l.key))}><Cross /></button>}
              </div>
              {l.itemId === 'new' && <TextField label="Name of the material" value={l.name} error={errors[`name${l.key}`]} onChange={(v) => set(l.key, { name: v })} />}
              <div className="fields two">
                <NumField label="Packs" value={l.packs} error={errors[`packs${l.key}`]} onChange={(v) => set(l.key, { packs: v })} />
                <MoneyField currency={s.shop.currency} label="Total paid" value={l.cost} error={errors[`cost${l.key}`]} onChange={(v) => set(l.key, { cost: v })} hint="For all the packs" />
                <NumField label="In each pack" value={l.size} error={errors[`size${l.key}`]} onChange={(v) => set(l.key, { size: v })} />
                <UnitSelect label="Unit" value={l.unit} error={errors[`unit${l.key}`]} onChange={(v) => set(l.key, { unit: v })} {...(item ? { dims: [item.dim] } : {})} />
              </div>
              {each(l) && <p className="small quiet">Works out to <span className="num strong">{each(l)}</span>{item?.price ? `. Last time: ${rateText(item, s.$)}` : ''}</p>}
            </fieldset>);
        })}
        <button type="button" className="link" onClick={() => setLines([...lines, start(s.materials.find((m) => !lines.some((l) => l.itemId === String(m.id)))?.id)])}>Add another line</button>
        <div className="fields">
          <MoneyField currency={s.shop.currency} label="Delivery" value={delivery} error={errors.delivery} onChange={(v) => { setDelivery(v); setEffect(null); }} hint="Shared across the lines by value" />
          <TextField label="Date" type="date" value={date} max={today()} error={errors.date} onChange={(v) => { setDate(v); setEffect(null); }} />
          <TextField label="Bought from (optional)" value={supplier} onChange={setSupplier} />
        </div>
    </EntryDialog>
  );
}

// Waste, gifts, personal use, and edits to counts

const MOVES = { waste: ['Thrown away or broken', 'Stays in cost of goods'], gift: ['Given away', 'Samples and gifts from the business. Stays in cost of goods'], personal: ['Kept for myself', 'Taken out of cost of goods, on its own line'] } as const;
export const MOVE_NAMES: Record<string, string> = { waste: 'Thrown away', gift: 'Given away', personal: 'Personal use', count: 'Counted', opening: 'Starting stock' };

interface MoveBody { date: string; qty: number; note: string; value?: number }

function MoveForm({ preset, onClose }: { preset: Preset; onClose: () => void }) {
  const s = useShop();
  const toast = useToast();
  const options = s.items.filter((i) => !i.archived || i.id === preset.itemId);
  const [type, setType] = useState<string>('waste');
  const [itemId, setItem] = useState(String(preset.itemId ?? options[0]?.id ?? ''));
  const item = s.byId.get(Number(itemId));
  const [qty, setQty] = useState(''); const [unitId, setUnit] = useState(item?.unit ?? 'each');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today()); const [note, setNote] = useState('');
  const { errors, refuse } = useErrors();
  // An amount shown in ounces is rounded. While nobody changes it, the exact one is what gets saved.
  const [exact, setExact] = useState<{ qty: string; unitId: string; base: number } | null>(null);
  const entry = useEntry<MoveBody, MoveBody & { type: string; itemId: number }>(onClose, {
    id: preset.id, path: '/moves',
    read: (m) => ({ date: m.date, qty: m.qty, note: m.note, ...(m.type === 'opening' ? { value: m.value } : {}) }),
    fill: (m, { type: kind, itemId: of }) => {
      const as = s.byId.get(of)?.unit ?? 'each'; const text = plain(fromBase(m.qty, as), 4);
      setType(kind); setItem(String(of)); setUnit(as); setQty(text); setExact({ qty: text, unitId: as, base: m.qty }); setDate(m.date); setNote(m.note); setValue(plain(m.value ?? 0));
    },
    words: { qty: ['Amount', (m) => amountText(m.qty, item?.unit ?? 'each')], value: ['What it cost', (m) => s.$(m.value ?? 0)], date: ['Date', (m) => dayText(m.date)], note: ['Note', (m) => m.note] },
  });
  const { setEffect, commit } = entry;
  if (!options.length) return <Dialog title="Threw away or took home" onClose={onClose}><p>There is nothing on your shelf yet. Add a recipe or a purchase first.</p><NewRecipeLink onClose={onClose} /></Dialog>;
  const fixed = type === 'count' || type === 'opening';
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = readNumber(qty, 'the amount', type === 'count' ? {} : { min: 1 }); const v = readNumber(value, 'the value', { blank: 0, money: true });
    const bad: Record<string, string> = {};
    if (q.error) bad.qty = q.error; if (v.error) bad.value = v.error; const d = dateError(date); if (d) bad.date = d;
    if (refuse(bad)) return;
    const base = exact?.qty === qty && exact.unitId === unitId ? exact.base : toBase(q.value!, unitId);
    void commit({ date, qty: base, note, ...(preset.id ? (type === 'opening' ? { value: v.value! } : {}) : { type, itemId: Number(itemId) }) }, {
      check: !!preset.id || earlier(date),
      done: (_, __, also, before) => toast(preset.id ? `Entry updated.${also}` : `${MOVE_NAMES[type]}: -${amountText(base, unitId)} ${item?.name}${before ? `. ${IN_COUNT}` : ''}`),
    });
  };
  return (
    <EntryDialog title={preset.id ? `Edit: ${MOVE_NAMES[type] ?? 'entry'}` : 'Threw away or took home'} label="Save" entry={entry} onClose={onClose} onSubmit={submit}>
        {!preset.id && <fieldset className="choice"><legend className="label">What happened to it?</legend>
          {Object.entries(MOVES).map(([k, [name, hint]]) => <label key={k}><input type="radio" name="why" checked={type === k} onChange={() => setType(k)} /><span><span className="strong">{name}</span><br /><span className="small quiet">{hint}</span></span></label>)}</fieldset>}
        {preset.id ? <p><span className="strong">{item?.name}</span></p> : (
          <SelectField label="What was it?" value={itemId} onChange={(v) => { setItem(v); setUnit(s.byId.get(Number(v))?.unit ?? 'each'); }}>
            <optgroup label="Finished goods">{options.filter((i) => i.kind === 'product').map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>
            <optgroup label="Materials">{options.filter((i) => i.kind === 'material').map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>
          </SelectField>)}
        <div className="fields two">
          <NumField label={type === 'count' ? 'Amount found' : 'Amount'} value={qty} error={errors.qty} onChange={(v) => { setQty(v); setEffect(null); }} />
          <UnitSelect label="Unit" value={unitId} onChange={setUnit} dims={[item ? item.dim : unit(unitId).dim]} />
          {type === 'opening' && <MoneyField currency={s.shop.currency} label="What it cost" value={value} error={errors.value} onChange={(v) => { setValue(v); setEffect(null); }} />}
        </div>
        <TextField label="Date" type="date" value={date} max={today()} error={errors.date} onChange={(v) => { setDate(v); setEffect(null); }} />
        {!fixed && <TextField label="Note (optional)" value={note} onChange={setNote} />}
    </EntryDialog>
  );
}

