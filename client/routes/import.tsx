import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { CURRENCIES, M, mulDiv, plain } from '../../shared/money.ts';
import { atRate, type Rate } from '../../shared/engine.ts';
import { splitText, type Grid } from '../../shared/import/grid.ts';
import { layoutsOf } from '../../shared/import/confirm.ts';
import { KIND_NAMES, ROLE_NAMES, type Kind, type Role } from '../../shared/import/layout.ts';
import { ABOUT_RECIPE, answerCost, answerReading, answerUnused, applyEdits, cellId, layoutKey, NO_FIXES, remember, resection, setAmountUnit, splitSection, type Draft, type DraftMaterial, type DraftRecipe, type Fixes, type Known, type Priced, type Question, type Unread } from '../../shared/import/read.ts';
import { readForShop, type PriceClash } from '../../shared/import/shop.ts';
import { recipeMark } from '../../shared/recipe.ts';
import { fromBase, perOne, toBase, unit, unitName } from '../../shared/units.ts';
import { FREE_RECIPES } from '../../shared/types.ts';
import { api, today } from '../api.ts';
import { PASTE_KEY, PasteBox } from '../parts/paste.tsx';
import { Columns, placeName, TemplateLink } from '../parts/columns.tsx';
import { Page } from '../parts/shell.tsx';
import { count, dayText, Dialog, MoneyField, NumField, readNumber, SaveError, SelectField, TextField, UnitSelect, useErrors, useSave, useToast } from '../parts/ui.tsx';
import { useShop, useStore, viewRecipe } from '../store.tsx';

interface Saved { text: string; fixes: Fixes; later: string[]; /** Take the stock in the sheet as today's count. */ stock?: boolean; /** Materials the shop already has that should take the sheet's price. */ prices?: Record<string, boolean> }
const load = (key: string): Saved | null => {
  try {
    const paste = localStorage.getItem(PASTE_KEY);
    if (paste) { localStorage.removeItem(PASTE_KEY); const s = { text: paste, fixes: NO_FIXES, later: [] }; localStorage.setItem(key, JSON.stringify(s)); return s; }
    const s = JSON.parse(localStorage.getItem(key) ?? 'null') as Saved | null;
    return s && typeof s.text === 'string' ? { text: s.text, fixes: { ...NO_FIXES, ...s.fixes }, later: s.later ?? [], stock: s.stock === true, prices: s.prices ?? {} } : null;
  } catch { return null; }
};
const store = (key: string, s: Saved | null) => { try { if (s) localStorage.setItem(key, JSON.stringify(s)); else localStorage.removeItem(key); } catch { /* storage is full or off */ } };

interface DoneInfo { id: number; recipes: number[]; paused: number }

export function ImportSheet() {
  const s = useShop();
  const { mine } = useStore();
  const save = useSave();
  if (s.shop.sample) {
    return (
      <Page title="Import a spreadsheet" record={false}>
        <div className="sheet stack measure"><h2>You are in the sample shop</h2><p>Your own recipes never go into it. Clear the sample first, then your sheet opens here.</p><div><button type="button" className="btn" disabled={save.busy} onClick={() => save.run(() => mine())}>Clear sample and start mine</button></div><SaveError error={save.error} /></div>
      </Page>);
  }
  return <Importer key={s.shop.id} />;
}

function Importer() {
  const s = useShop();
  const key = `bt-import-${s.shop.id}`;
  const [saved, setSaved] = useState<Saved | null>(() => load(key));
  const [done, setDone] = useState<DoneInfo | null>(null);
  const change = (next: Saved | null) => { setSaved(next); store(key, next); };
  const split = useMemo(() => (saved ? splitText(saved.text) : null), [saved?.text]); // eslint-disable-line
  if (done) return <Done info={done} onUndo={() => { setDone(null); if (saved) store(key, saved); }} onAnother={() => { change(null); setDone(null); }} />;
  if (!saved || !split) return <Paste onText={(text) => change({ text, fixes: NO_FIXES, later: [] })} />;
  if (!split.ok) return <Paste start={saved.text.startsWith('PK') ? '' : saved.text} error={split.reason} onText={(text) => change({ text, fixes: NO_FIXES, later: [] })} />;
  return <Check grid={split.grid} unpacked={split.unpacked} saved={saved} change={change} onDone={(d) => { store(key, null); setDone(d); }} />;
}

// Step 1

function Paste({ start, error, onText }: { start?: string; error?: string; onText: (t: string) => void }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const last = s.lastImport;
  const undo = () => save.run(async (key) => { await api.send('POST', `/imports/${last!.id}/undo`, {}, key); await s.refresh(); toast('Import undone. Everything it added is gone.'); });
  return (
    <Page title="Import a spreadsheet" record={false}>
      <div className="split">
        <section className="sheet"><PasteBox {...(start ? { start } : {})} error={error} onText={onText} /></section>
        <section className="stack">
          <h2>What it can read</h2>
          <ul className="ticks"><li>Product names with materials listed under them</li><li>One long list, a grid, or two separate tables</li><li>Groups inside a recipe, such as oils and packaging</li><li>Recipes side by side, or under a list of what you buy</li><li>One row for each product, with Material 1, Material 2 and so on</li><li>Prices by the pound or "per 10 lb", amounts by the ounce or in percent</li><li>Costs for one product, or how many products a pack makes</li><li>Fractions, commas for cents, repeated headings and totals</li></ul>
          <p className="quiet">You are shown what each column was taken to mean, with a line worked out. Nothing is saved until you say it is right.</p>
          <p>No sheet yet, or a muddled one? <TemplateLink />, fill it in and paste it here.</p>
          {last && <div className="note stack-s"><p>Your last import added {count(last.recipes, 'recipe')} on {dayText(last.date)}.</p><div><button type="button" className="link" disabled={save.busy} onClick={undo}>Undo that import</button></div><SaveError error={save.error} /></div>}
        </section>
      </div>
    </Page>
  );
}

// Step 2

const plural = (n: number) => count(n, 'question');

function Check({ grid, unpacked, saved, change, onDone }: { grid: Grid; unpacked: number; saved: Saved; change: (s: Saved | null) => void; onDone: (d: DoneInfo) => void }) {
  const s = useShop();
  const toast = useToast();
  const save = useSave();
  const { fixes, later } = saved;
  const { draft, clashes, filled } = useMemo(() => readForShop(grid, fixes, s.items, saved.prices), [grid, fixes, s.items, saved.prices]);
  const [apart, setApart] = useState(false);
  const layouts = useMemo(() => layoutsOf(draft, apart), [draft, apart]);
  /** Goes to the columns of a part, which stand with the first part laid out like it. */
  const openPart = (section: number) => { const at = layouts.find((l) => l.parts.includes(section))?.parts[0] ?? section; const el = colsRef.current?.querySelector<HTMLElement>(`[data-part="${at}"]`); (el ?? colsRef.current)?.scrollIntoView({ block: 'start' }); el?.querySelector<HTMLElement>('.layout-body select')?.focus({ preventScroll: true }); };
  const [hot, setHot] = useState<string[]>([]);
  const [tab, setTab] = useState<'recipes' | 'sheet'>('recipes');
  const [many, setMany] = useState(60);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [cell, setCell] = useState<{ r: number; c: number } | null>(null);
  const colsRef = useRef<HTMLElement>(null);
  // What the columns meant the last time a sheet had these headings.
  const latest = useRef(saved); latest.current = saved;
  useEffect(() => {
    if (fixes.sections || Object.keys(fixes.known).length) return;
    const keys = [...new Set(draft.sections.flatMap((x) => layoutKey(draft.grid, x) ?? []))].slice(0, 8);
    void Promise.all(keys.map(async (k) => [k, (await api.get<{ columns: Known | null }>(`/column-map/${k}`).catch(() => null))?.columns] as const)).then((all) => {
      const known = Object.fromEntries(all.flatMap(([k, v]) => (v ? [[k, v]] : []))); const now = latest.current;
      if (Object.keys(known).length && !now.fixes.sections) change({ ...now, fixes: { ...now.fixes, known } });
    });
  }, []); // eslint-disable-line
  const remembered = !fixes.sections && draft.sections.some((x) => { const k = layoutKey(draft.grid, x); return k !== null && k in fixes.known; });
  const fix = (f: Partial<Fixes>, moreLater = later) => change({ ...saved, fixes: { ...fixes, ...f }, later: moreLater });
  const open = draft.questions.filter((q) => !later.includes(q.id));
  /** Questions about a part are answered with its columns. The others have a list of their own. */
  const aboutPart = open.filter((q) => 'section' in q && !ABOUT_RECIPE.has(q.kind) && layouts.some((l) => l.parts.includes(q.section))); const others = open.filter((q) => !aboutPart.includes(q));
  const unclear = new Set(aboutPart.flatMap((q) => (q.kind === 'costMeaning' || q.kind === 'unused' ? [`${q.section},${q.col}`] : [])));
  const live = draft.recipes.filter((r) => !r.skipped);
  const working = s.recipes.filter((r) => r.status === 'working').length;
  const slots = s.plan.tier === 'free' ? Math.max(0, FREE_RECIPES - working) : Infinity;
  const over = live.length > slots;
  const chosen = over ? (picked ?? live.slice(0, slots).map((r) => r.key)).filter((k) => live.some((r) => r.key === k)).slice(0, slots) : live.map((r) => r.key);
  const used = new Set(live.flatMap((r) => r.lines.map((l) => l.material)));
  const kept = draft.materials.filter((m) => used.has(m.key) || (m.price && !m.used));
  const stock = draft.stock.filter((x) => kept.some((m) => m.key === x.key));
  const [trial, setTrial] = useState(false);
  const useTrial = over && trial && !!s.user && !s.plan.trialUsed;

  const confirm = () => save.run(async (key) => {
    if (useTrial) await api.send('POST', '/trial');
    const body = {
      date: today(),
      materials: kept.map((m) => ({ key: m.key, name: m.name, unit: m.unit, price: m.price, density: m.density, ...(saved.prices?.[m.key] ? { replace: true } : {}) })),
      recipes: live.map((r) => ({ name: r.name, makes: r.makes, minutes: r.minutes, price: r.price, working: useTrial || chosen.includes(r.key), lines: r.lines.map((l) => ({ key: l.material, amount: l.amount, unit: l.unit || 'each' })) })),
      columns: remember(draft),
      ...(saved.stock && stock.length ? { stock: stock.map((x) => ({ key: x.key, qty: toBase(x.amount, x.unit) })) } : {}),
    };
    const out = await api.send<{ importId: number; recipes: number[]; paused: number }>('POST', '/imports/recipes', body, key);
    await s.refresh();
    toast(`${count(out.recipes.length, 'recipe')} saved.`);
    window.scrollTo(0, 0);
    onDone({ id: out.importId, recipes: out.recipes, paused: out.paused });
  });
  // A sheet in euros should not turn into dollars without a word.
  const seen = useMemo(() => { const n = { EUR: 0, GBP: 0, USD: 0 }; for (const row of grid) for (const t of row) { if (t.includes('€')) n.EUR++; else if (t.includes('£')) n.GBP++; else if (/^[^A-Z]*\$/.test(t)) n.USD++; } return (Object.entries(n) as [keyof typeof n, number][]).sort((a, b) => b[1] - a[1])[0]!; }, [grid]);
  const foreign = seen[1] > 0 && !(seen[0] === 'USD' && CURRENCIES[s.shop.currency].endsWith('$')) && seen[0] !== s.shop.currency ? seen[0] : null;
  const useCurrency = () => save.run(async (key) => { await api.send('PATCH', '/shop', { currency: foreign }, key); await s.refresh(); });
  const show = (cells: string[]) => { setHot(cells); };
  const seePart = (u: Unread) => { setTab('sheet'); const { start } = draft.sections[u.section]!; show(grid[start]!.map((_, c) => cellId(start, c))); };
  const startOver = () => { change(null); };
  const ask = (q: Question) => <Ask key={q.id} q={q} draft={draft} fixes={fixes} fix={fix} openPart={openPart} later={() => change({ ...saved, later: [...later, q.id] })} />;
  const priceKept = new Map(clashes.filter((x) => !x.useSheet).map((x) => [x.key, x.mine]));
  const doubles = live.filter((r) => s.recipes.some((x) => x.name.toLowerCase() === r.name.toLowerCase()));

  return (
    <Page title="Check what was read" record={false}>
      <div className="between"><p className="measure" role="status">{draft.recipes.length ? <><span className="strong">Found {count(live.length, 'recipe')} and {count(draft.materials.filter((m) => m.used).length, 'material')}.</span> {open.length ? `${plural(open.length)} to answer.` : 'Nothing left to answer.'} Nothing is saved yet.</> : 'No recipes were found yet.'}</p><button type="button" className="link" onClick={startOver}>Start over</button></div>
      {draft.why && !draft.questions.some((q) => q.kind === 'list') && <div className="note stack-s" data-testid="why"><p className="measure">{draft.why}</p><p className="measure">If it is laid out in a way we can't read, these are the quick ways in. <Link to="/recipes/new">Type a recipe in instead</Link> or <TemplateLink />, fill it in and paste it here.</p></div>}
      {draft.unread.length > 0 && <ul className="note stack-s" data-testid="unread">{draft.unread.slice(0, 8).map((u) => <li key={`${u.section},${u.col}`}>{u.text} {u.col === null
        ? <button type="button" className="link" onClick={() => seePart(u)}>Show me that part</button>
        : <button type="button" className="link" onClick={() => fix({ sections: splitSection(draft.grid, draft.sections, u.section, { col: u.col! }, draft.mark) })}>Read them as their own part</button>}</li>)}</ul>}
      {layouts.length > 0 && (
        <section className="sheet flush" ref={colsRef} aria-labelledby="cols-h" data-testid="columns">
          <div className="sheet-head"><h2 id="cols-h">Is this what your columns mean?</h2>{fixes.sections ? <button type="button" className="link small" onClick={() => fix({ sections: undefined })}>Undo layout changes</button> : remembered ? <span className="small">Filled in as you confirmed last time. <button type="button" className="link small" onClick={() => fix({ known: {} })}>Read it afresh</button></span> : <span className="quiet small">Change any that are wrong</span>}</div>
          <Columns draft={draft} layouts={layouts} kept={priceKept} open={unclear} change={(sections) => fix({ sections })} setApart={() => setApart(true)} asks={(l) => aboutPart.filter((q) => 'section' in q && l.parts.includes(q.section)).map(ask)} />
        </section>)}
      {others.length > 0 && (
        <section className="sheet flush" aria-labelledby="q-h" style={{ borderColor: '#D9B93A' }}>
          <div className="sheet-head" style={{ background: 'var(--warn-bg)' }}><h2 id="q-h">{others.length === 1 ? 'One question' : `${others.length} questions`}</h2></div>
          {others.slice(0, 8).map(ask)}
          {others.length > 8 && <p className="small quiet" style={{ padding: 16 }}>{others.length - 8} more after these.</p>}
        </section>)}
      {filled.length > 0 && <p className="note" data-testid="filled">Your sheet has no price for {listed(filled)}. The {filled.length === 1 ? 'price' : 'prices'} already in your shop {filled.length === 1 ? 'is' : 'are'} used.</p>}
      {live.length > 0 && clashes.some((x) => kept.some((m) => m.key === x.key)) && <Prices clashes={clashes.filter((x) => kept.some((m) => m.key === x.key))} pick={(keys, sheet) => change({ ...saved, prices: { ...saved.prices, ...Object.fromEntries(keys.map((k) => [k, sheet])) } })} />}
      {foreign && <div className="note between"><span>Your sheet uses {CURRENCIES[foreign]}, and your shop is set to {CURRENCIES[s.shop.currency]}. Amounts are never converted.</span>{!s.recipes.length && <button type="button" className="link" disabled={save.busy} onClick={useCurrency}>Use {CURRENCIES[foreign]} in my shop</button>}</div>}
      {unpacked > 0 && <p className="note">{count(unpacked, 'cell')} held a whole line, such as a name, an amount and a price. Each part now has its own cell below, so you can check it.</p>}
      {stock.length > 0 && live.length > 0 && (
        <label className="note check" data-testid="stock"><input type="checkbox" checked={saved.stock === true} onChange={(e) => change({ ...saved, stock: e.target.checked })} />
          <span><span className="strong">Your sheet says how much of {stock.length === 1 ? 'one material' : `${stock.length} materials`} you have.</span> It is not imported unless you tick this. Tick it if those amounts are right today, and they become your first count.</span></label>)}
      {draft.notices.length > 0 && <ul className="note stack-s">{draft.notices.slice(0, 8).map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="tabs phone-only" role="tablist" aria-label="What to look at">
        <button type="button" role="tab" id="tab-recipes" aria-selected={tab === 'recipes'} aria-controls="panel-recipes" onClick={() => setTab('recipes')}>Recipes</button>
        <button type="button" role="tab" id="tab-sheet" aria-selected={tab === 'sheet'} aria-controls="panel-sheet" onClick={() => setTab('sheet')}>My sheet</button>
      </div>
      <div className="split even">
        <div id="panel-sheet" className={tab === 'sheet' ? '' : 'desk-only'}><SheetView openPart={openPart} original={grid} draft={draft} fixes={fixes} hot={hot} onCell={(r, c) => setCell({ r, c })} /></div>
        <div id="panel-recipes" className={`stack-l${tab === 'recipes' ? '' : ' desk-only'}`}>
          <section className="sheet flush" aria-label="Recipes found"><div className="sheet-head"><h2>Recipes</h2><span className="quiet small">Cost to make each</span></div>
            <ul className="rows" data-testid="found">{draft.recipes.slice(0, many).map((r, i) => <Found key={r.key} r={r} above={draft.recipes[i - 1]?.name ?? null} draft={draft} fixes={fixes} fix={fix} show={(cells) => { show(cells); }} seeSheet={() => setTab('sheet')} />)}</ul>
            {draft.recipes.length > many && <div style={{ padding: '8px 16px' }}><button type="button" className="link" onClick={() => setMany(many + 200)}>Show more recipes ({(draft.recipes.length - many).toLocaleString('en-US')} left)</button></div>}
            {!draft.recipes.length && <p style={{ padding: 16 }}>If this sheet does list materials and amounts, set what each part of it is, then what its columns mean. Recipes appear here as you go.</p>}
          </section>
          {draft.materials.length > 0 && <Materials draft={draft} kept={priceKept} fixes={fixes} fix={fix} />}
          {draft.ignored.length > 0 && (
            <details className="sheet"><summary className="strong" style={{ cursor: 'pointer', minHeight: 28 }}>{count(draft.ignored.length, 'row')} left out</summary>
              <ul className="ticks" data-testid="ignored">{draft.ignored.slice(0, 200).map((g, i) => <li key={i}><span className="wrap-any">Row {g.row + 1}: {g.text.slice(0, 90)}</span><br /><span className="small quiet">{g.reason}</span></li>)}</ul></details>)}
        </div>
      </div>
      {over && (
        <section className="sheet stack" aria-labelledby="over-h" data-testid="over">
          <h2 id="over-h">{count(live.length, 'recipe')} read{working > 0 && `, and ${working} already working`}. Free keeps {FREE_RECIPES} working</h2>
          <p className="measure">All {live.length} are saved and stay readable, costs included. Paused ones don't take materials off the shelf.</p>
          {s.user && !s.plan.trialUsed && <fieldset className="choice"><legend className="sr">How to continue</legend>
            <label><input type="radio" name="how" checked={trial} onChange={() => setTrial(true)} /><span><span className="strong">Start the 14-day trial, so all {live.length} work</span><br /><span className="small quiet">No card, so it can't charge you.</span></span></label>
            <label><input type="radio" name="how" checked={!trial} onChange={() => setTrial(false)} /><span><span className="strong">Stay on Free and choose {slots === FREE_RECIPES ? FREE_RECIPES : `${slots} more`}</span></span></label></fieldset>}
          {!useTrial && slots > 0 && <fieldset><legend className="label">Keep these working ({chosen.length} of {slots})</legend>
            <div className="fields">{live.slice(0, many).map((r) => { const on = chosen.includes(r.key); return <label className="check" key={r.key}><input type="checkbox" checked={on} disabled={!on && chosen.length >= slots} onChange={() => setPicked(on ? chosen.filter((k) => k !== r.key) : [...chosen, r.key])} /><span className="wrap-any">{r.name}</span></label>; })}</div>{live.length > many && <button type="button" className="link" onClick={() => setMany(many + 200)}>Show more to choose from</button>}</fieldset>}
          {!useTrial && slots === 0 && <p>You already have {FREE_RECIPES} working, so these are saved as paused. You can swap them in later.</p>}
          {!s.user && !s.plan.trialUsed && <p className="quiet">Want all of them? Save first, then try everything free for 14 days with no card. That needs an account.</p>}
        </section>)}
      {doubles.length > 0 && <p className="note">You already have {doubles.slice(0, 3).map((r) => r.name).join(', ')}{doubles.length > 3 ? ' and more' : ''}. Saving adds a second copy. Leave out any you don't want again.</p>}
      <SaveError error={save.error} />
      <div className="savebar">
        <span className="strong">{!live.length ? 'No recipes yet' : open.length ? count(live.length, 'recipe') : `${count(live.length, 'recipe')} ready`}</span>
        {open.length > 0
          ? <button type="button" className="btn plain" onClick={() => { const q = document.querySelector('.question'); q?.scrollIntoView({ block: 'start' }); q?.querySelector<HTMLElement>('input,select,button')?.focus({ preventScroll: true }); }}>Answer {plural(open.length)}</button>
          : <button type="button" className="btn" disabled={save.busy || !live.length} onClick={confirm}>{save.busy ? 'Saving' : !live.length ? 'Nothing to save yet' : `Yes, that's right. Save ${count(live.length, 'recipe')}`}</button>}
      </div>
      {cell && <CellDialog r={cell.r} c={cell.c} grid={applyEdits(grid, fixes.edits)} original={grid} draft={draft} fixes={fixes} fix={fix} onClose={() => setCell(null)} />}
    </Page>
  );
}

const listed = (names: string[], show = 3) => `${names.slice(0, show).join(', ')}${names.length > show ? ` and ${names.length - show} more` : ''}`;

/** Materials the shop already has, where the sheet says another price. Other recipes are costed with them, so nothing changes unless it is picked here. */
function Prices({ clashes, pick }: { clashes: PriceClash[]; pick: (keys: string[], sheet: boolean) => void }) {
  const s = useShop();
  const all = clashes.every((x) => x.useSheet);
  const rate = (x: PriceClash, r: Rate) => `${s.$(atRate(toBase(M, x.item.unit), r), true)} ${perOne(x.item.unit)}`;
  return (
    <section className="sheet flush" aria-labelledby="prices-h" data-testid="prices">
      <div className="sheet-head"><h2 id="prices-h">{clashes.length === 1 ? 'A price you already have' : `${clashes.length} prices you already have`}</h2>{clashes.length > 1 && <button type="button" className="link small" onClick={() => pick(clashes.map((x) => x.key), !all)}>{all ? 'Keep all of mine' : "Use all of the sheet's"}</button>}</div>
      <p className="measure" style={{ padding: '12px 16px 0' }}>Your sheet says something else. Your shop's price stays unless you pick the sheet's.</p>
      <ul className="rows">{clashes.slice(0, 40).map((x) => {
        const byId = new Map(s.byId).set(x.item.id, { ...x.item, price: x.sheet });
        const moved = s.recipes.flatMap((r) => { const now = viewRecipe(r, s, s.byId).costing; const then = viewRecipe(r, s, byId).costing; return now.complete && then.complete && now.each !== then.each ? [`${r.name} from ${s.$(now.each, true)} to ${s.$(then.each, true)}`] : []; });
        return (
          <li key={x.key} style={{ padding: '12px 16px' }}><fieldset className="choice"><legend className="strong wrap-any">{x.item.name}</legend>
            <label><input type="radio" name={`price-${x.key}`} checked={!x.useSheet} onChange={() => pick([x.key], false)} /><span><span className="num">Keep {rate(x, x.mine)}</span>{x.item.priceDate && <><br /><span className="small quiet">In your shop since {dayText(x.item.priceDate)}</span></>}</span></label>
            <label><input type="radio" name={`price-${x.key}`} checked={x.useSheet} onChange={() => pick([x.key], true)} /><span><span className="num">Use {rate(x, x.sheet)} from the sheet</span><br /><span className="small quiet wrap-any">{moved.length ? `Changes the cost of ${listed(moved)}` : 'None of your other recipes change'}</span></span></label></fieldset></li>);
      })}</ul>
      {clashes.length > 40 && <p className="small quiet" style={{ padding: '0 16px 12px' }}>{clashes.length - 40} more keep your shop's price.</p>}
    </section>);
}

// Questions

function Ask({ q, draft, fixes, fix, openPart, later }: { q: Question; draft: Draft; fixes: Fixes; fix: (f: Partial<Fixes>) => void; openPart: (section: number) => void; later: () => void }) {
  const s = useShop();
  const [n, setN] = useState(q.kind === 'makes' && q.suggest ? String(q.suggest) : ''); const [u, setU] = useState(q.kind === 'unit' ? q.suggest ?? '' : q.kind === 'weight' && s.shop.units === 'us' ? 'oz' : 'g'); const { errors, refuse } = useErrors();
  const number = (e: React.FormEvent, what: string, opts: Parameters<typeof readNumber>[2]) => { e.preventDefault(); const r = readNumber(n, what, opts); return refuse(r.error ? { it: r.error } : {}, e.currentTarget) ? null : r.value; };
  const perUnit = (p: Priced) => `${s.$(atRate(toBase(M, p.unit), p.rate), true)} ${perOne(p.unit)}`;
  const layout = (section: number, kind: Kind) => fix({ sections: draft.sections.map((x, i) => (i === section ? resection(draft.grid, x, kind, draft.mark) : x)) });
  const used = (l: { amount: number; unit: string }) => `${plain(l.amount, 4)}${l.unit && l.unit !== 'each' ? ` ${unitName(l.unit, l.amount)}` : ''}`;
  /** Where the sheet and the reading here come to different money: keep ours, leave the recipe out, or look at the columns. */
  const settle = (key: string, section: number) => <><button type="button" className="btn plain" onClick={() => fix({ agreed: [...fixes.agreed, key] })}>Keep what was worked out here</button>
    <button type="button" className="link" onClick={() => openPart(section)}>Check the columns</button><button type="button" className="link" onClick={() => fix({ skip: [...fixes.skip, key] })}>Leave this recipe out</button></>;
  const body = ((): React.ReactNode => {
    switch (q.kind) {
      case 'mark': return <div className="row"><button type="button" className="btn plain" onClick={() => fix({ mark: '.' })}>A point, like 4.50</button><button type="button" className="btn plain" onClick={() => fix({ mark: ',' })}>A comma, like 4,50</button></div>;
      case 'same': return <div className="row"><button type="button" className="btn" onClick={() => fix({ same: { ...fixes.same, [q.key]: q.other } })}>Yes, the same</button><button type="button" className="btn plain" onClick={() => fix({ same: { ...fixes.same, [q.key]: false } })}>No, different</button></div>;
      case 'oz': return <div className="row"><button type="button" className="btn plain" onClick={() => fix({ oz: { ...fixes.oz, [q.key]: 'fluid' } })}>Fluid ounces</button><button type="button" className="btn plain" onClick={() => fix({ oz: { ...fixes.oz, [q.key]: 'weight' } })}>Weight</button></div>;
      case 'costMeaning': {
        const set = (role: 'lineCost' | 'unitPrice' | 'packPrice') => fix({ sections: [q, ...q.also].reduce((all, x) => answerCost(draft.grid, all, x.section, x.col, role, draft.mark), draft.sections) });
        // The same line of the sheet read each way, so the answer can be seen instead of worked out.
        const x = q.example; const one = x?.unit && x.unit !== 'each' ? perOne(x.unit) : 'each'; const some = x && used({ amount: x.amount, unit: x.unit ?? '' });
        const ways: ['lineCost' | 'unitPrice' | 'packPrice', string, string][] = [
          ['lineCost', 'Cost of the amount used', x ? `${some} for ${s.$(x.cost, true)}` : ''],
          ['unitPrice', 'Price of one unit', x ? `${s.$(x.cost, true)} ${one}, so ${some} for ${s.$(mulDiv(x.amount, x.cost, M), true)}` : ''],
          ['packPrice', 'Price of the pack', x ? `${s.$(x.cost, true)} for a pack. You say what is in it` : ''],
        ];
        return <div className="stack-s">{x && <p className="small quiet wrap-any">Row {x.row + 1} says {x.name}, {some}, {s.$(x.cost, true)}. Is that:</p>}
          <div className="row">{ways.map(([role, name, sum]) => <button type="button" className="btn plain" key={role} style={{ display: 'grid', textAlign: 'left' }} onClick={() => set(role)}><span>{name}</span>{sum && <span className="small quiet num">{sum}</span>}</button>)}</div></div>;
      }
      case 'reading': return <div className="stack-s"><p className="small quiet wrap-any">The columns can be read {q.options.length === 2 ? 'two' : 'three'} ways. This is row {q.row + 1}. Your answer counts for every row of that part.</p>
        <div className="row">{q.options.map((o, i) => {
          const say = (x: { n: number; unit: string | null }) => used({ amount: x.n, unit: x.unit ?? '' });
          return <button type="button" className="btn plain" key={i} style={{ display: 'grid', textAlign: 'left' }} onClick={() => fix({ sections: [q, ...q.also].reduce((all, x) => answerReading(all, x.section, o.roles), draft.sections) })}><span>I use {say(o.use)}, which costs {s.$(o.cost, true)}</span>{o.buys && <span className="small quiet num">I pay {s.$(o.buys.cost, true)} for {say(o.buys)}</span>}</button>;
        })}</div><div><button type="button" className="link" onClick={() => openPart(q.section)}>None of these. Check the columns</button></div></div>;
      case 'list': return <div className="row"><button type="button" className="btn plain" onClick={() => layout(q.section, 'recipes')}>A recipe, with what each material costs in it</button><button type="button" className="btn plain" onClick={() => layout(q.section, 'prices')}>A price list, what I pay for things</button></div>;
      case 'column': return <div className="row"><button type="button" className="btn plain" onClick={() => layout(q.section, 'recipes')}>How much is used</button><button type="button" className="btn plain" onClick={() => layout(q.section, 'grid')}>Something I make</button></div>;
      case 'either': return <div className="row">{([['gridRows', q.down], ['grid', q.across]] as const).map(([kind, names]) => <button type="button" className="btn plain" key={kind} style={{ display: 'grid', textAlign: 'left' }} onClick={() => layout(q.section, kind)}><span className="wrap-any">{listed(names)}</span><span className="small quiet">{kind === 'grid' ? 'The names across the top' : 'The names down the side'}</span></button>)}</div>;
      case 'selling': return <Selling lines={q.lines} many={draft.recipes.length > 1} save={(sold) => fix({ sold: { ...fixes.sold, ...sold } })} />;
      case 'sum': { const is = (total: boolean, out: string[] = []) => fix({ sums: { ...fixes.sums, [q.cell]: total }, out: [...fixes.out, ...out] });
        return <div className="row"><button type="button" className="btn plain" onClick={() => is(true)}>{q.same ? 'No, it is their total' : 'No, it is a total'}</button><button type="button" className="btn plain" onClick={() => is(false)}>Yes, one more material</button>{!q.same && <button type="button" className="btn plain" onClick={() => is(false, q.lines)}>Neither, leave it out</button>}</div>; }
      case 'differs': return (
        <div className="stack-s">
          <div className="scroll"><table><thead><tr><th scope="col">Material</th><th scope="col" className="right desk-only">Uses</th><th scope="col" className="right">Your sheet</th><th scope="col" className="right">Here</th></tr></thead>
            <tbody>{q.lines.slice(0, 6).map((l) => <tr key={l.material}><th scope="row" className="wrap-any">{l.name}<span className="phone-only under small quiet">Uses {used(l)}</span></th><td className="num right nowrap desk-only">{used(l)}</td><td className="num right">{s.$(l.says, true)}</td><td className="num right">{s.$(l.ours, true)}</td></tr>)}</tbody></table></div>
          <p className="small quiet">Check the amounts first. They come off your shelf with every batch, whichever cost you pick. If one is wrong, the columns were read wrongly.</p>
          <div className="row"><button type="button" className="btn plain" onClick={() => fix({ price: { ...fixes.price, ...Object.fromEntries(q.lines.map((l) => [l.material, l.price])) } })}>Use the costs in my sheet</button>{settle(q.key, q.section)}</div>
        </div>);
      case 'total': return (
        <div className="stack-s">
          <div className="scroll"><table><thead><tr><th scope="col">Material</th><th scope="col" className="right desk-only">Uses</th><th scope="col" className="right">Cost</th><th scope="col"><span className="sr">Leave out</span></th></tr></thead>
            <tbody>{q.lines.slice(0, 12).map((l, i) => <tr key={i}><th scope="row" className="wrap-any">{l.name}<span className="phone-only under small quiet">Uses {used(l)}</span></th><td className="num right nowrap desk-only">{used(l)}</td><td className="num right">{s.$(l.cost, true)}</td><td className="right">{q.lines.length > 1 && <LeaveOut id={l.id} name={l.name} fixes={fixes} fix={fix} />}</td></tr>)}</tbody></table></div>
          <p className="small quiet">{q.lines.length > 12 ? `${q.lines.length - 12} more lines are under Recipes. ` : ''}Look for a missing line, one that is counted twice, a wrong amount or a wrong price.</p>
          <div className="row">{settle(q.key, q.section)}</div>
        </div>);
      case 'unused': {
        const all = [q, ...q.also]; const set = (role: Parameters<typeof answerUnused>[4]) => fix({ sections: all.reduce((list, x) => answerUnused(draft.grid, list, x.section, x.col, role), draft.sections) });
        const { kind } = draft.sections[q.section]!; const ways: [Parameters<typeof answerUnused>[4], string][] = kind === 'grid' ? [['grid', 'Something I make']] : kind === 'gridRows' ? [['grid', 'What a material costs in each product']] : q.waste ? [['waste', 'Waste, in percent of the amount'], ['amount', 'What one batch uses']] : q.money ? [['lineCost', 'What the amount used cost'], ['delivery', 'Paid on top of the price']] : [['amount', 'What one batch uses'], ['packSize', 'What the price buys']];
        return <div className="stack-s">{q.example && <p className="small quiet wrap-any">Your sheet says {q.example}. Is that:</p>}<div className="row">{ways.map(([role, name]) => <button type="button" className="btn plain" key={role} onClick={() => set(role)}>{name}</button>)}<button type="button" className="btn plain" onClick={() => fix({ agreed: [...fixes.agreed, ...all.map((x) => `unused:${x.section}:${x.col}`)] })}>Something else, leave it out</button></div></div>;
      }
      case 'amountUnit': return <div className="row">{SMALLER[unit(q.unit).dim]!.map((x) => <button type="button" className="btn plain" key={x} onClick={() => fix({ sections: setAmountUnit(draft.sections, q.section, x) })}>{unit(x).many}</button>)}<span className="small quiet">For anything else, set the column's unit just below.</span></div>;
      case 'weight': return (
        <form className="row" style={{ alignItems: 'end' }} noValidate onSubmit={(e) => { const v = number(e, 'the weight', { min: 1 }); if (v) fix({ weight: { ...fixes.weight, [q.key]: { n: v, unit: u } } }); }}>
          <div style={{ width: 160 }}><NumField label="A batch weighs" value={n} onChange={setN} error={errors.it} /></div><div style={{ width: 120 }}><UnitSelect label="Unit" dims={['weight']} value={u} onChange={setU} /></div><button type="submit" className="btn">Save</button>
          <button type="button" className="link" onClick={() => fix({ skip: [...fixes.skip, q.key] })}>Leave this recipe out</button></form>);
      case 'conflict': return <div className="row">{q.options.map((o, i) => <button type="button" className="btn plain" key={i} onClick={() => fix({ conflict: { ...fixes.conflict, [q.key]: i } })}>{perUnit(o.price)} <span className="quiet small">row {o.rows[0]! + 1}</span></button>)}{q.apart && <button type="button" className="btn plain" onClick={() => fix({ apart: [...fixes.apart, q.key] })}>All of them, they are different things</button>}</div>;
      case 'price': return <PriceForm unitId={q.unit} {...(q.cost ? { cost: q.cost } : {})} currency={s.shop.currency} onSave={(p) => fix({ price: { ...fixes.price, [q.key]: p } })} onSkip={() => fix({ price: { ...fixes.price, [q.key]: 'skip' } })} />;
      case 'weigh': return (
        <form className="row" style={{ alignItems: 'end' }} noValidate onSubmit={(e) => { const v = number(e, 'the weight', { min: 1 }); if (v) fix({ weigh: { ...fixes.weigh, [q.key]: { weight: toBase(v, u), volume: toBase(M, q.unit) } } }); }}>
          <div style={{ width: 130 }}><NumField label="Weight" value={n} onChange={setN} error={errors.it} /></div><div style={{ width: 120 }}><UnitSelect label="Unit" dims={['weight']} value={u} onChange={setU} /></div>
          <button type="submit" className="btn">Save</button><button type="button" className="link" onClick={later}>I'll weigh it later</button></form>);
      case 'unit': return (
        <form className="row" style={{ alignItems: 'end' }} onSubmit={(e) => { e.preventDefault(); if (u) fix({ unit: { ...fixes.unit, [q.key]: u } }); else refuse({ it: 'Pick a unit.' }, e.currentTarget); }}>
          <div style={{ width: 200 }}><UnitSelect label="Unit" value={u} onChange={setU} error={errors.it} /></div><button type="submit" className="btn">Use this unit</button></form>);
      case 'makes': {
        // One tap for a sheet of forty products, once the maker has seen what the numbers are.
        // A part with no name of its own is often more of the recipe above it. Then it makes nothing by itself.
        const i = draft.recipes.findIndex((x) => x.key === q.key); const part = draft.recipes[i]; const over = i > 0 && part!.unnamed && part!.nameRows.length ? draft.recipes[i - 1]!.name : null;
        const at = typeof q.at === 'object' && q.at.col >= 0 ? q.at : null; const same = at ? draft.questions.filter((x) => x.kind === 'makes' && typeof x.at === 'object' && x.at.section === at.section && x.at.col === at.col) : [];
        return <div className="stack-s"><form className="row" style={{ alignItems: 'end' }} noValidate onSubmit={(e) => { const v = number(e, 'how many', { min: M, whole: true }); if (v) fix({ makes: { ...fixes.makes, [q.key]: v } }); }}>
          <div style={{ width: 160 }}><NumField label="One batch makes" value={n} onChange={setN} error={errors.it} /></div><button type="submit" className="btn">Save</button>
          <button type="button" className="link" onClick={() => fix({ skip: [...fixes.skip, q.key] })}>Leave this recipe out</button></form>
          {at && same.length > 1 && same[0] === q && <div><button type="button" className="link" onClick={() => fix({ sections: draft.sections.map((x, i) => (i === at.section ? { ...x, roles: x.roles.map((role, c) => (c === at.col ? 'makes' : role)) } : x)) })}>"{at.heading}" is one batch for {same.length === 2 ? 'both' : `all ${same.length}`} products</button></div>}
          {over && <div><button type="button" className="link" onClick={() => fix({ groups: { ...fixes.groups, ...Object.fromEntries(part!.nameRows.map((r) => [r, true])) } })}>These lines are part of {over}</button></div>}</div>;
      }
    }
  })();
  const rows = 'key' in q && !ABOUT_RECIPE.has(q.kind) ? [...new Set(draft.recipes.filter((r) => r.lines.some((l) => l.material === q.key)).map((r) => r.name))] : [];
  return <div className="question" data-testid={`ask-${q.kind}`} role="group" aria-label={q.text}><div><p className="strong wrap-any">{q.text}</p>{q.kind === 'makes' && q.suggest && <p className="small quiet">{q.suggest} is {q.at === 'above' ? 'written above these columns' : q.at === 'beside' ? 'written beside the name' : q.at ? `in the "${q.at.heading}" ${q.at.col < 0 ? 'row' : 'column'}` : 'in the name'}. {typeof q.at === 'object' ? 'If that is one batch, save it.' : 'Check it, then save.'}</p>}{rows.length > 0 && <p className="small quiet wrap-any">Used in {rows.slice(0, 3).join(', ')}{rows.length > 3 ? ` and ${rows.length - 3} more` : ''}</p>}</div>{body}</div>;
}

/** Lines with a cost and no amount, once each, with our best guess filled in. */
function Selling({ lines, many, save }: { lines: Extract<Question, { kind: 'selling' }>['lines']; /** More than one recipe, so each line says where it stands. */ many: boolean; save: (sold: Record<string, boolean>) => void }) {
  const s = useShop(); const [mine, setMine] = useState<Record<string, boolean>>({});
  const all = Object.fromEntries(lines.map((l) => [l.key, mine[l.key] ?? l.sold]));
  return (
    <form className="stack-s" onSubmit={(e) => { e.preventDefault(); save(all); }}>
      <p className="small quiet measure">A material goes into the product and comes off your shelf. Fees, postage and ads are costs of selling, so they stay out of what it costs to make. Our guess is filled in.</p>
      <ul className="rows">{lines.map((l) => (
        <li key={l.key} style={{ padding: '12px 0' }}><fieldset className="choice pair"><legend className="wrap-any"><span className="strong">{l.name}</span> <span className="num">{s.$(l.cost, true)}</span>{many && <span className="small quiet"> in {listed(l.recipes)}</span>}</legend>
          {[false, true].map((sold) => <label key={String(sold)}><input type="radio" name={`selling-${l.key}`} checked={all[l.key] === sold} onChange={() => setMine({ ...mine, [l.key]: sold })} /><span>{sold ? 'Cost of selling' : 'Material'}</span></label>)}</fieldset></li>))}</ul>
      <div><button type="submit" className="btn">{lines.length === 1 ? 'Save this answer' : 'Save these answers'}</button></div>
    </form>);
}

/** Units offered as one tap when amounts have none. The rest are in the layout controls. */
const SMALLER: Record<string, string[]> = { weight: ['oz', 'lb', 'g', 'kg'], volume: ['floz', 'cup', 'gal', 'ml', 'l'], length: ['in', 'ft', 'yd', 'cm', 'm'], count: ['each'] };

/** `cost` is what a pack costs when only its size is missing. */
function PriceForm({ unitId, currency, start, cost: known, onSave, onSkip }: { unitId: string; cost?: number; currency: Parameters<typeof MoneyField>[0]['currency']; start?: { cost: Rate; unit: string }; onSave: (p: Priced) => void; onSkip?: () => void }) {
  const [cost, setCost] = useState(start ? plain(start.cost.cost, 4) : known ? plain(known, 4) : ''); const [size, setSize] = useState(start ? plain(fromBase(start.cost.qty, start.unit), 4) : known ? '' : '1'); const [u, setU] = useState(start?.unit ?? unitId);
  const { errors, refuse } = useErrors();
  return (
    <form className="stack-s" noValidate onSubmit={(e) => {
      e.preventDefault();
      const c = readNumber(cost, 'the price', { money: true }); const z = readNumber(size, 'how much that buys', { min: 1 });
      if (refuse({ ...(c.error ? { cost: c.error } : {}), ...(z.error ? { size: z.error } : {}) }, e.currentTarget)) return;
      if (c.value !== null && z.value) onSave({ rate: { cost: c.value, qty: toBase(z.value, u) }, dim: unit(u).dim, unit: u });
    }}>
      <div className="fields"><MoneyField currency={currency} label="You pay" value={cost} onChange={setCost} error={errors.cost} /><NumField label="For" value={size} onChange={setSize} error={errors.size} /><UnitSelect label="Unit" value={u} onChange={setU} /></div>
      <div className="row"><button type="submit" className="btn">Save price</button>{onSkip && <button type="button" className="link" onClick={onSkip}>Skip for now</button>}</div>
    </form>
  );
}

// Recipes as read

/** Takes one line out of a recipe, such as a total that was read as a material. */
const LeaveOut = ({ id, name, fixes, fix }: { id: string; name: string; fixes: Fixes; fix: (f: Partial<Fixes>) => void }) => <button type="button" className="link small leave" aria-label={`Leave out ${name}`} onClick={() => fix({ out: [...fixes.out, id] })}>Leave out</button>;

function Found({ r, above, draft, fixes, fix, show, seeSheet }: { r: DraftRecipe; above: string | null; draft: Draft; fixes: Fixes; fix: (f: Partial<Fixes>) => void; show: (cells: string[]) => void; seeSheet: () => void }) {
  const s = useShop();
  const [open, setOpen] = useState(false);
  const [makes, setMakes] = useState(String(r.makes));
  const [err, setErr] = useState('');
  const [name, setName] = useState(r.name); const [nameErr, setNameErr] = useState('');
  useEffect(() => setName(r.name), [open]); // eslint-disable-line
  useEffect(() => setMakes(String(r.makes)), [r.makes]);
  const byKey = new Map(draft.materials.map((m) => [m.key, m]));
  /** How many a batch makes is still being asked, so what one costs is not known. */
  const asked = !r.skipped && draft.questions.some((q) => q.kind === 'makes' && q.key === r.key);
  const rateOf = (key: string) => { const m = byKey.get(key); return m?.price ? `${s.$(atRate(toBase(M, m.unit), m.price), true)} ${perOne(m.unit)}` : ''; };
  const join = above !== null && r.nameRows.length > 0 ? () => fix({ groups: { ...fixes.groups, ...Object.fromEntries(r.nameRows.map((n) => [n, true])) } }) : null;
  return (
    <li className="appear">
      <button type="button" className="rowlink" aria-expanded={open} style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }} onClick={() => { setOpen(!open); show(open ? [] : [...r.cells, ...r.lines.flatMap((l) => l.cells)]); }}>
        <span className="name">{r.name}</span><span className="num strong right" data-testid="found-each">{r.skipped ? 'Left out' : asked ? 'Not known yet' : r.complete ? s.$(r.each, true) : 'Part missing'}</span>
        <span className="small quiet">{r.unnamed && <><span className="strong">No name in your sheet. Open this to give it one.</span><br /></>}{asked ? 'How many it makes is asked above' : `Makes ${r.makes}`}, {count(r.lines.length, 'material')}{r.price ? `, sells for ${s.$(r.price)}` : ''}</span><span className="small quiet right num">{r.skipped ? '' : `${s.$(r.batch)} a batch${r.complete ? '' : ' so far'}`}</span>
      </button>
      {open && (
        <div className="stack-s" style={{ padding: '4px 16px 16px' }}>
          <ul className="rows" style={{ border: '1px solid var(--rule)', borderRadius: 3 }}>{r.lines.map((l, i) => (
            <li key={i} className="lineout"><button type="button" className="rowlink" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 44, padding: '6px 12px' }} onClick={() => show(l.cells)}>
              <span className="wrap-any">{byKey.get(l.material)?.name}<br /><span className="small quiet num">{plain(l.amount, 4)}{l.unit ? ` ${unitName(l.unit, l.amount)}` : ''}{l.ok && ` at ${rateOf(l.material)}`}</span></span><span className="num small right" style={{ minWidth: 64 }}>{l.ok ? s.$(l.cost, true) : '?'}</span><span className="sr">Show where this came from</span></button>{r.lines.length > 1 && <LeaveOut id={l.id} name={byKey.get(l.material)!.name} fixes={fixes} fix={fix} />}</li>))}</ul>
          {r.out.length > 0 && <div className="small quiet" data-testid="left-out">Left out: <ul>{r.out.map((x) => <li key={x.id} className="between"><span className="wrap-any">{x.name}</span><button type="button" className="link small" aria-label={`Bring back ${x.name}`} onClick={() => fix(x.sold ? { sold: { ...fixes.sold, [x.sold]: false } } : { out: fixes.out.filter((id) => id !== x.id) })}>Bring back</button></li>)}</ul></div>}
          <button type="button" className="link small phone-only" onClick={seeSheet}>See these cells in my sheet</button>
          <TextField label="Product name" value={name} error={nameErr} onChange={(v) => { setName(v); const t = v.trim(); setNameErr(!t ? 'Give it a name.' : t.length > 120 ? 'Use 120 letters or fewer.' : ''); if (t && t.length <= 120) fix({ names: { ...fixes.names, [r.key]: t } }); }} />
          <div className="row" style={{ alignItems: 'end' }}>
            <div style={{ width: 150 }}><NumField label="One batch makes" value={makes} error={err} onChange={(v) => { setMakes(v); const n = readNumber(v, 'how many', { min: M, whole: true }); setErr(n.error ?? ''); if (n.value) fix({ makes: { ...fixes.makes, [r.key]: n.value } }); }} /></div>
            <button type="button" className="link" onClick={() => fix({ skip: r.skipped ? fixes.skip.filter((k) => k !== r.key) : [...fixes.skip, r.key] })}>{r.skipped ? 'Bring it back' : 'Leave this recipe out'}</button>
            {join && !r.unnamed && <button type="button" className="link" onClick={join}>A group in {above}, not a product</button>}</div>
        </div>)}
      {/* A part with no name of its own is often more of the recipe above. One tap, without opening anything. */}
      {join && r.unnamed && <div style={{ padding: '0 16px 12px' }}><button type="button" className="link" onClick={join}>A group in {above}, not a product</button></div>}
    </li>
  );
}

function Materials({ draft, kept, fixes, fix }: { draft: Draft; /** Prices the shop keeps, whatever the sheet says. */ kept: Map<string, Rate>; fixes: Fixes; fix: (f: Partial<Fixes>) => void }) {
  const s = useShop();
  const [edit, setEdit] = useState<DraftMaterial | null>(null);
  const rate = (m: DraftMaterial) => { const price = kept.get(m.key) ?? m.price; return price ? `${s.$(atRate(toBase(M, m.unit), price), true)} ${perOne(m.unit)}` : 'No price'; };
  return (
    <section className="sheet flush" aria-label="Materials found"><div className="sheet-head"><h2>Materials</h2><span className="quiet small">Price you pay</span></div>
      <ul className="rows" data-testid="found-materials">{draft.materials.map((m) => (
        <li key={m.key}><button type="button" className="rowlink" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', minHeight: 48 }} onClick={() => setEdit(m)}>
          <span className="wrap-any">{m.name}</span><span className="num small">{rate(m)}</span>
          {kept.has(m.key) && <span className="small quiet" style={{ gridColumn: '1 / -1' }}>Your shop's price</span>}
          {m.joined.length > 0 && <span className="small quiet wrap-any" style={{ gridColumn: '1 / -1' }}>Also written {m.joined.map((j) => `"${j.name}"`).join(', ')}</span>}
        </button></li>))}</ul>
      {edit && (
        <Dialog title={edit.name} onClose={() => setEdit(null)}>
          <PriceForm currency={s.shop.currency} unitId={edit.unit} {...(edit.price ? { start: { cost: edit.price, unit: edit.unit } } : {})} onSave={(p) => { fix({ price: { ...fixes.price, [edit.key]: p } }); setEdit(null); }} />
          <SelectField label="Is it the same as another material?" value="" onChange={(v) => { if (v) { fix({ same: { ...fixes.same, [edit.key]: v } }); setEdit(null); } }}><option value="">No, keep it separate</option>{draft.materials.filter((m) => m.key !== edit.key).map((m) => <option key={m.key} value={m.key}>Yes, {m.name}</option>)}</SelectField>
          {edit.joined.map((j) => <div className="between" key={j.key}><span>"{j.name}" was joined to this</span><button type="button" className="link" onClick={() => { fix({ same: { ...fixes.same, [j.key]: false } }); setEdit(null); }}>Separate it</button></div>)}
        </Dialog>)}
    </section>
  );
}

// The original sheet, with each cell marked

const TONE: Partial<Record<Role, string>> = { product: 'r-product', variant: 'r-product', packs: 'r-price', delivery: 'r-price', more: 'r-amount', waste: 'r-amount', stock: 'r-ignore', group: 'r-ignore', makes: 'r-product', material: 'r-material', amount: 'r-amount', unit: 'r-amount', grid: 'r-amount', packSize: 'r-price', packUnit: 'r-price', packPrice: 'r-price', perUnit: 'r-price', unitPrice: 'r-price', lineCost: 'r-price', oneCost: 'r-price', yield: 'r-price', salePrice: 'r-price', minutes: 'r-product', note: 'r-ignore', ignore: 'r-ignore' };
const SHORT: Partial<Record<Role, string>> = { product: 'Product', variant: 'Size or scent', packs: 'Packs', delivery: 'Delivery', more: 'Amount', waste: 'Waste', stock: 'On hand', group: 'Group', makes: 'Makes', material: 'Material', amount: 'Amount', unit: 'Unit', packSize: 'Pack size', packUnit: 'Pack unit', packPrice: 'Price', perUnit: 'Per', unitPrice: 'Price', lineCost: 'Cost', oneCost: 'Cost in one', yield: 'Pack makes', salePrice: 'Sells for', minutes: 'Minutes', ignore: 'Ignored', note: 'Ignored' };
function SheetView({ original, draft, fixes, hot, onCell, openPart }: { openPart: (section: number) => void; original: Grid; draft: Draft; fixes: Fixes; hot: string[]; onCell: (r: number, c: number) => void }) {
  const grid = useMemo(() => applyEdits(original, fixes.edits), [original, fixes.edits]);
  const [limit, setLimit] = useState(120);
  const box = useRef<HTMLDivElement>(null);
  const lit = useMemo(() => new Set(hot), [hot]);
  useEffect(() => {
    if (!hot.length) return;
    const row = Math.min(...hot.map((h) => Number(h.split(',')[0])));
    if (row >= limit) setLimit(row + 40);
    requestAnimationFrame(() => {
      const el = box.current?.querySelector<HTMLElement>(`[data-row="${row}"]`); const b = box.current;
      if (el && b && b.offsetParent) b.scrollTop = Math.max(0, el.offsetTop - 90);
    });
  }, [hot]); // eslint-disable-line
  const width = grid[0]?.length ?? 0;
  return (
    <section className="sheet flush" aria-label="Your sheet">
      <div className="sheet-head"><h2>Your sheet</h2><span className="quiet small">Choose a cell to change it</span></div>
      <div className="scroll sheet-rows" ref={box} style={{ maxHeight: '72dvh', position: 'relative' }} tabIndex={0} role="region" aria-label="Rows of your sheet">
        <table className="grid-table"><tbody>
          {grid.slice(0, limit).flatMap((row, r) => {
            const out: React.ReactNode[] = [];
            draft.sections.forEach((sec, i) => {
              if (sec.start !== r) return;
              out.push(<tr key={`s${i}`}><td className="rownum" /><td colSpan={width} style={{ padding: 8, background: 'var(--bench)' }}>
                <div className="row part-head"><span className="strong">{placeName(sec)}</span><span className="quiet">{KIND_NAMES[sec.kind]}</span><button type="button" className="link small" onClick={() => openPart(i)}>Change layout</button></div></td></tr>);
            });
            out.push(
              <tr key={r} data-row={r} className="appear" style={{ animationDelay: `${Math.min(r, 24) * 12}ms` }}><td className="rownum">{r + 1}</td>{row.map((t, c) => {
                const role = draft.marks[cellId(r, c)];
                return <td key={c} className={t ? (role ? TONE[role] : '') : ''}><button type="button" className={`cell${lit.has(cellId(r, c)) ? ' hot' : ''}`} onClick={() => onCell(r, c)}><span className="sr">{`Row ${r + 1}, column ${c + 1}: ${t ? '' : 'empty'}`}</span><span>{t}</span>{t && role && <small>{SHORT[role]}</small>}</button></td>;
              })}</tr>);
            return out;
          })}
        </tbody></table>
      </div>
      {grid.length > limit && <div style={{ padding: 8 }}><button type="button" className="link" onClick={() => setLimit(limit + 300)}>Show more rows ({(grid.length - limit).toLocaleString('en-US')} left)</button></div>}
    </section>
  );
}

function CellDialog({ r, c, grid, original, draft, fixes, fix, onClose }: { r: number; c: number; grid: Grid; original: Grid; draft: Draft; fixes: Fixes; fix: (f: Partial<Fixes>) => void; onClose: () => void }) {
  const [text, setText] = useState(grid[r]![c]!);
  const role = draft.marks[cellId(r, c)];
  const i = draft.sections.findIndex((x) => r >= x.start && r < x.end && (!x.cols || (c >= x.cols[0] && c < x.cols[1])));
  const sec = draft.sections[i];
  const split = (at: { row: number } | { col: number }) => { fix({ sections: splitSection(draft.grid, draft.sections, i, at, draft.mark) }); onClose(); };
  const was = original[r]![c]!;
  const setGroup = (on: boolean) => { fix({ groups: { ...fixes.groups, [r]: on } }); onClose(); };
  return (
    <Dialog title={`Row ${r + 1}, column ${c + 1}`} onClose={onClose} foot={<><button type="submit" form="cell" className="btn">Save cell</button><button type="button" className="btn plain" onClick={onClose}>Cancel</button></>}>
      <form id="cell" className="stack" onSubmit={(e) => { e.preventDefault(); const edits = { ...fixes.edits }; if (text === was) delete edits[cellId(r, c)]; else edits[cellId(r, c)] = text.trim(); fix({ edits }); onClose(); }}>
        <p className="quiet">{role ? <>Read as: <span className="strong">{ROLE_NAMES[role]}</span></> : 'Empty or not used.'}{was !== grid[r]![c] && ` Your sheet had "${was}".`}</p>
        <TextField label="What it should say" value={text} onChange={setText} />
      </form>
      {draft.recipes.some((x) => x.nameRows.includes(r)) && <div><button type="button" className="link" onClick={() => setGroup(true)}>This is a group, not a product</button></div>}
      {role === 'group' && <div><button type="button" className="link" onClick={() => setGroup(false)}>This is a product, not a group</button></div>}
      {sec && sec.header !== r && <div><button type="button" className="link" onClick={() => { fix({ sections: draft.sections.map((x, n) => (n === i ? resection(draft.grid, sec, sec.kind === 'ignore' ? 'recipes' : sec.kind, draft.mark, r) : x)) }); onClose(); }}>Row {r + 1} is the column headings</button></div>}
      {sec && r > sec.start && <div><button type="button" className="link" onClick={() => split({ row: r })}>A new part starts at row {r + 1}</button></div>}
      {sec && c > (sec.cols?.[0] ?? 0) && <div><button type="button" className="link" onClick={() => split({ col: c })}>A separate table starts at column {c + 1}</button></div>}
    </Dialog>
  );
}

// Step 3

function Done({ info, onUndo, onAnother }: { info: DoneInfo; onUndo: () => void; onAnother: () => void }) {
  const s = useShop();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const [typed, setTyped] = useState<Record<number, { price: string; minutes: string }>>({});
  const { errors: bad, refuse } = useErrors();
  const [fee, setFee] = useState('');
  const mine = info.recipes.flatMap((id) => s.recipes.filter((r) => r.id === id));
  const need = mine.filter((r) => r.status === 'working' && (r.price === null || r.minutes === null));
  const undo = () => save.run(async (key) => { await api.send('POST', `/imports/${info.id}/undo`, {}, key); await s.refresh(); toast('Import undone. Your sheet is still here.'); onUndo(); });
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {}; const jobs: { id: number; body: unknown }[] = [];
    for (const r of need) {
      const t = typed[r.id] ?? (fee ? { price: '', minutes: '' } : null); if (!t) continue;
      const p = readNumber(t.price, 'a price', { blank: r.price, money: true }); const m = readNumber(t.minutes, 'minutes', { blank: r.minutes });
      if (p.error) errors[`p${r.id}`] = p.error; if (m.error) errors[`m${r.id}`] = m.error;
      const { id, name, makes, waste, postage, note } = r; const feeId = fee ? Number(fee) : r.feeId;
      jobs.push({ id, body: { was: recipeMark(r), name, makes, waste, postage, feeId, note, price: p.value, minutes: m.value, lines: r.lines.map((l) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) } });
    }
    if (refuse(errors)) return;
    // A recipe changed in another tab is refused. Reading the shop again first means a second press adds these to the newer one.
    void save.run(async (key) => { try { for (const j of jobs) await api.send('PATCH', `/recipes/${j.id}`, j.body, `${key}-${j.id}`); } finally { await s.refresh(); } await go('/bench'); });
  };
  const set = (id: number, k: 'price' | 'minutes', v: string) => setTyped({ ...typed, [id]: { price: '', minutes: '', ...typed[id], [k]: v } });
  return (
    <Page title={`${count(mine.length, 'recipe')} saved`} record={false}>
      <div className="split">
        {need.length ? (
          <form className="sheet stack" onSubmit={add} noValidate>
            <div><h2>What do they pay you?</h2><p className="quiet">Add a selling price and the minutes one batch takes. Skip any you like.</p></div>
            {need.slice(0, 12).map((r) => <fieldset key={r.id} className="stack-s" style={{ borderTop: '1px solid var(--rule)', paddingTop: 12 }}><legend className="strong wrap-any" style={{ float: 'left', width: '100%', paddingTop: 12 }}>{r.name}</legend><div className="fields two" style={{ clear: 'both' }}><MoneyField currency={s.shop.currency} label="Sells for" value={typed[r.id]?.price ?? ''} error={bad[`p${r.id}`]} onChange={(v) => set(r.id, 'price', v)} /><NumField label={`Minutes for ${r.makes}`} value={typed[r.id]?.minutes ?? ''} error={bad[`m${r.id}`]} onChange={(v) => set(r.id, 'minutes', v)} /></div></fieldset>)}
            {s.fees.length > 0 && need.some((r) => r.feeId === null) && <SelectField label="Selling fees on these" value={fee} onChange={setFee} hint="Your shop's cut. Rates can be changed in Settings"><option value="">None counted yet</option>{s.fees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</SelectField>}
            <SaveError error={save.error} />
            <div className="row"><button type="submit" className="btn" disabled={save.busy}>Show me what pays best</button><Link to="/recipes" className="link">Later</Link></div>
          </form>) : <div className="sheet stack"><h2>All set</h2><p>Your recipes are ready.</p><div><Link to="/bench" className="btn">See what pays best</Link></div></div>}
        <div className="stack-l">
          <section className="sheet flush"><div className="sheet-head"><h2>What was added</h2></div><ul className="rows">{mine.map((r) => <li key={r.id}><Link className="rowlink" style={{ minHeight: 48, gridTemplateColumns: '1fr auto' }} to={`/recipes/${r.id}`}><span className="name">{r.name}</span>{r.status === 'paused' && <span className="tag">Paused on Free</span>}</Link></li>)}</ul></section>
          {info.paused > 0 && !s.plan.trialUsed && s.plan.tier === 'free' && <section className="note stack-s"><p>{count(info.paused, 'recipe is', 'recipes are')} paused. A 14-day trial wakes them all. No card, so it can't charge you.</p><div><Link className="btn small" to={s.user ? '/upgrade' : '/signup?next=/upgrade'}>{s.user ? 'See the free trial' : 'Create an account to try it'}</Link></div></section>}
          {!s.user && <p>You are working without an account. <Link to="/signup">Create one</Link> to open this on another device. Guest work is removed after 14 days without a visit.</p>}
          <div className="row"><button type="button" className="link" disabled={save.busy} onClick={undo}>Undo this import</button><button type="button" className="link" onClick={onAnother}>Import another sheet</button></div>
          {!need.length && <SaveError error={save.error} />}
        </div>
      </div>
    </Page>
  );
}
