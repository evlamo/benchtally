import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { M, plain } from '../../shared/money.ts';
import { NO_FEES, payFor, priceFor, recipeMark } from '../../shared/recipe.ts';
import { toBase, unit, unitName } from '../../shared/units.ts';
import { FREE_RECIPES, type Item, type Recipe } from '../../shared/types.ts';
import { api, ApiFail, today } from '../api.ts';
import { blankLine, changedIn, dropDraft, findDraft, formOf, keepDraft, openDrafts, textOf, type Form, type LineEdit, type Slot } from '../drafts.ts';
import { Page } from '../parts/shell.tsx';
import { useRecord } from '../parts/record.tsx';
import { MiniTape, Tape, tapeMath } from '../parts/tape.tsx';
import { Cross, count, Dialog, Empty, inField, MathButton, MoneyField, NumField, readNumber, SaveError, SelectField, TextField, UnitSelect, useErrors, useSave, useToast } from '../parts/ui.tsx';
import { batchSteps, below, eachText, paySteps, perHourText, rateText, useShop, type View, viewRecipe } from '../store.tsx';

export function Recipes() {
  const s = useShop();
  const [sort, setSort] = useState('pay');
  const [q, setQ] = useState('');
  const views = s.recipes.map((r) => viewRecipe(r, s, s.byId)).filter((v) => v.recipe.name.toLowerCase().includes(q.toLowerCase()));
  views.sort((a, b) => sort === 'name' ? a.recipe.name.localeCompare(b.recipe.name) : sort === 'cost' ? b.costing.each - a.costing.each : (b.pay?.perHour ?? -Infinity) - (a.pay?.perHour ?? -Infinity) || a.recipe.name.localeCompare(b.recipe.name));
  const working = s.recipes.filter((r) => r.status === 'working').length;
  const actions = <><Link className="btn plain" to="/import">Import a spreadsheet</Link><Link className="btn" to="/recipes/new">Add a recipe</Link></>;
  if (!s.recipes.length) return <Page title="Recipes"><Unfinished /><Empty action={<div className="row"><Link className="btn yellow" to="/import">Paste my spreadsheet</Link><Link className="btn plain" to="/recipes/new">Type one recipe</Link></div>}>No recipes yet. A recipe is one product, what goes in it, and how many a batch makes.</Empty></Page>;
  const max = Math.max(...views.map((v) => { const m = tapeMath(v.tape); return Math.max(m.price, m.spent); }), 1);
  return (
    <Page title="Recipes" actions={actions}>
      <Unfinished />
      {s.plan.tier === 'free' && <p className="quiet">{working} of {FREE_RECIPES} recipes working on Free. <Link to="/upgrade">See what a plan adds</Link></p>}
      <div className="between" style={{ alignItems: 'end' }}>
        <div className="fields" style={{ flex: '1 1 260px', maxWidth: 560 }}>
          <SelectField label="Sort by" value={sort} onChange={setSort}><option value="pay">Pay per hour</option><option value="cost">Cost each</option><option value="name">Name</option></SelectField>
          {s.recipes.length > 8 && <TextField label="Find" type="search" value={q} onChange={setQ} />}
        </div>
        <Link className="link" to="/recipes/prices">Check all prices</Link>
      </div>
      <div className="sheet flush">
        <ul className="rows" data-testid="recipe-list">
          {views.map((v) => (
            <li key={v.recipe.id}><Link className="rowlink" to={`/recipes/${v.recipe.id}`}>
              <span className="between"><span className="name">{v.recipe.name}</span>{v.recipe.status === 'paused' ? <span className="tag">Paused{s.plan.tier === 'free' ? ' on Free' : ''}</span> : v.problems.length > 0 && <span className="tag low">{v.problems[0]}</span>}</span>
              <MiniTape data={v.tape} max={max} />
              <span className="recline small">
                <span className="quiet">Costs <span className="num strong" style={{ color: 'var(--ink)' }}>{v.costing.complete ? s.$(v.costing.each, true) : 'not finished'}</span>{v.recipe.price !== null && <>, sells for <span className="num strong" style={{ color: 'var(--ink)' }}>{s.$(v.recipe.price)}</span></>}</span>
                <span className={`num strong${v.pay?.perHour != null && v.pay.perHour < 0 ? ' loss' : ''}`}>{v.pay?.perHour != null ? perHourText(v.pay.perHour, s.shop.currency) : ''}</span>
              </span>
            </Link></li>))}
        </ul>
        {!views.length && <p style={{ padding: 16 }}>No recipe has "{q}" in its name.</p>}
      </div>
      <p className="small quiet">Bars share one scale: materials, fees and postage, your time, kept.</p>
    </Page>
  );
}

/** Recipes that were started and never saved, so nobody has to remember where they were. */
function Unfinished() {
  const s = useShop();
  const [drafts, setDrafts] = useState(() => openDrafts(s.shop.id));
  const drop = (slot: Slot) => { dropDraft(s.shop.id, slot); setDrafts(openDrafts(s.shop.id)); };
  return drafts.map((d) => (
    <div className="note between" key={d.slot}><span>You started {d.name ? <span className="strong wrap-any">{d.name}</span> : 'a recipe'} and haven't saved it.</span>
      <span className="row"><Link className="btn small" to={d.slot === 'new' ? '/recipes/new' : `/recipes/new?from=${String(d.slot).slice(5)}`}>Carry on</Link><button type="button" className="link" onClick={() => drop(d.slot)}>Throw it away</button></span></div>));
}

export function RecipePage() {
  const s = useShop();
  const { id } = useParams();
  const recipe = s.recipes.find((r) => r.id === Number(id));
  if (!recipe) return <Page title="Recipe not found"><p>That recipe isn't here. It may have been deleted.</p><Link className="btn" to="/recipes">All recipes</Link></Page>;
  return <Detail key={recipe.id} recipe={recipe} />;
}

function Detail({ recipe }: { recipe: Recipe }) {
  const s = useShop();
  const open = useRecord();
  const toast = useToast();
  const go = useNavigate();
  const save = useSave();
  // In the address, so a reload comes back to the form.
  const [params, setParams] = useSearchParams();
  const setEdit = (on: boolean) => setParams(on ? { edit: '1' } : {}, { replace: !on });
  const [kill, setKill] = useState(false);
  const [, redraw] = useState(0);
  const v = viewRecipe(recipe, s, s.byId);
  const paused = recipe.status === 'paused';
  const frozen = paused && s.plan.tier === 'free';
  const product = s.byId.get(recipe.productId);
  const wake = (deductPast: boolean) => save.run(async (key) => { await api.send('POST', `/recipes/${recipe.id}/wake`, { deductPast }, key); await s.refresh(); toast(deductPast ? 'Materials for those sales are off the shelf.' : `${recipe.name} is working again.`); });
  const pause = () => save.run(async (key) => { await api.send('POST', `/recipes/${recipe.id}/pause`, {}, key); await s.refresh(); });
  const remove = () => save.run(async (key) => {
    await api.send('DELETE', `/recipes/${recipe.id}`, {}, key);
    await go('/recipes'); await s.refresh();
    toast(`${recipe.name} deleted.`, { label: 'Undo', run: () => { void api.send('POST', `/recipes/${recipe.id}/restore`).then(() => s.refresh()); } });
  });
  if (params.get('edit') === '1' && !frozen) return <Editor recipe={recipe} onDone={() => setEdit(false)} />;
  const unsaved = !frozen && findDraft(s, recipe.id) !== null;
  const hourly = s.shop.hourly;
  return (
    <Page title={recipe.name} actions={<>{!frozen && <button type="button" className="btn plain" onClick={() => setEdit(true)}>Edit recipe</button>}<Link className="btn plain" to={`/recipes/new?from=${recipe.id}`}>Copy this recipe</Link>{!paused && <button type="button" className="btn plain" onClick={() => open.open('batch', { recipeId: recipe.id })}>Made a batch</button>}</>}>
      {unsaved && <div className="note between"><span>You changed this recipe and didn't save it.</span><span className="row"><button type="button" className="btn small" onClick={() => setEdit(true)}>Carry on</button><button type="button" className="link" onClick={() => { dropDraft(s.shop.id, recipe.id); redraw((n) => n + 1); }}>Throw the changes away</button></span></div>}
      {paused && (
        <div className="note between"><span><span className="strong">Paused{s.plan.tier === 'free' ? ' on Free' : ''}.</span> You can read everything here. Sales of it are recorded, but materials don't come off.</span>
          {frozen && s.recipes.filter((r) => r.status === 'working').length >= FREE_RECIPES ? <span className="row"><Link to="/upgrade" className="btn small">Wake all recipes</Link><Link to="/choose" className="link">Swap it in</Link></span> : <button type="button" className="btn small" disabled={save.busy} onClick={() => wake(false)}>Wake this recipe</button>}</div>)}
      {!paused && recipe.waiting > 0 && <div className="note between"><span>{count(recipe.waiting, 'sale was', 'sales were')} recorded while this was paused, so no materials came off.</span><button type="button" className="btn small" disabled={save.busy} onClick={() => wake(true)}>Take them off now</button></div>}
      <SaveError error={save.error} />
      <div className="split">
        <div className="stack-l">
          <section className="sheet stack" aria-labelledby="tape-h">
            <div className="between"><h2 id="tape-h">Where the price goes</h2><span className="quiet">{recipe.price !== null ? `One sold at ${s.$(recipe.price)}` : 'No price yet'}</span></div>
            <Tape data={v.tape} pull onAddTime={frozen ? undefined : <button type="button" className="link" onClick={() => setEdit(true)}>Add your time</button>} onAddPrice={frozen ? undefined : <button type="button" className="link" onClick={() => setEdit(true)}>Add a price</button>} />
            <Figures v={v} hourly={hourly} />
          </section>
          <section className="sheet stack" aria-labelledby="lines-h">
            <div className="between"><h2 id="lines-h">What goes in a batch of {recipe.makes}</h2><MathButton title={`What a batch of ${recipe.name} costs`} steps={batchSteps(v, s.byId, s.$)} intro="Cost to make the next one, using the latest price you paid. What past sales cost uses the average price at the time." /></div>
            {recipe.lines.length === 0 ? <p>Nothing in it yet. <button type="button" className="link" onClick={() => setEdit(true)}>Add materials</button></p> : (
              <div className="scroll" tabIndex={0} role="region" aria-label="What goes in a batch"><table data-testid="recipe-lines"><thead><tr><th>Material</th><th className="right">Amount</th><th className="right">Cost</th></tr></thead><tbody>
                {v.costing.lines.map((l, i) => {
                  const item = s.byId.get(l.line.itemId);
                  return <tr key={i}><th scope="row" className="wrap-any"><Link to={`/shelf/${l.line.itemId}`}>{item?.name}</Link><div className="small quiet">{item ? rateText(item, s.$) : ''}</div></th><td className="right num nowrap">{plain(l.line.amount, 4)} {unitName(l.line.unit, l.line.amount)}</td><td className={l.problem ? 'right' : 'right num nowrap'}>{l.problem ? <span className="tag low">{l.problem === 'price' ? 'Needs a price' : l.problem === 'weigh' ? 'Needs a weight' : 'Units differ'}</span> : s.$(l.cost, true)}</td></tr>;
                })}
                <tr><th scope="row" className="strong">One batch{recipe.waste ? `, with ${plain(recipe.waste * 100, 2)}% waste` : ''}</th><td colSpan={2} className={`right strong${v.costing.complete ? ' num' : ''}`} data-testid="batch-cost">{v.costing.complete ? s.$(v.costing.batch) : 'Part missing'}</td></tr>
                <tr><th scope="row" className="strong">Cost to make each</th><td colSpan={2} className={`right strong${v.costing.complete ? ' num' : ''}`} data-testid="cost-each">{eachText(v, s.$)}</td></tr>
              </tbody></table></div>)}
            {!v.costing.complete && recipe.lines.length > 0 && <p className="note">{v.costing.batch > 0 && `The rest comes to ${s.$(v.costing.batch)} for one batch. `}{v.problems[0]}.</p>}
            {recipe.note && <p className="quiet wrap-any">{recipe.note}</p>}
          </section>
        </div>
        <div className="stack-l">
          <PriceFinder v={v} frozen={frozen} />
          <section className="sheet stack-s"><h2>On the shelf</h2>
            <p>{product && below(product) ? <span className="loss">{plain(-product.onHand, 0)} more went out than you made. Add the missing batch, or <Link to={`/count?item=${product.id}`}>count what is there</Link>.</span> : product && product.onHand !== 0 ? <><span className="strong num">{plain(product.onHand, 0)}</span> finished, worth {s.$(product.value)}</> : 'None made ahead. When one sells, it counts as made for that sale and materials come off.'}</p>
            <p className="quiet small">{count(s.sold[recipe.productId] ?? 0, 'sold', 'sold')} so far. <Link to={`/shelf/${recipe.productId}`}>See its history</Link></p>
          </section>
          <div className="row">{!paused && <button type="button" className="link" disabled={save.busy} onClick={pause}>Pause</button>}<button type="button" className="link loss" onClick={() => setKill(true)}>Delete recipe</button></div>
        </div>
      </div>
      {kill && <Dialog title={`Delete ${recipe.name}?`} onClose={() => setKill(false)} foot={<><button type="button" className="btn danger" disabled={save.busy} onClick={remove}>Delete</button><button type="button" className="btn plain" onClick={() => setKill(false)}>Keep it</button></>}><p>Past sales and batches stay as they are, with their costs. You can undo this straight after.</p><SaveError error={save.error} /></Dialog>}
    </Page>
  );
}

function Figures({ v, hourly }: { v: View; hourly: number }) {
  const s = useShop();
  if (!v.costing.complete) return <p className="note" data-testid="unfinished">{v.problems[0]} to see what this costs and what a sale keeps.</p>;
  if (!v.pay) return null;
  return (
    <div className="between" style={{ alignItems: 'end' }}>
      <dl className="stats" style={{ flex: 1 }}>
        <div><dt>Pay per hour</dt><dd className={v.pay.perHour !== null && v.pay.perHour < 0 ? 'loss' : ''} data-testid="pay-hour">{v.pay.perHour === null ? 'Add your time' : s.$(v.pay.perHour)}</dd></div>
        <div><dt>Kept, before your time</dt><dd className={v.pay.kept < 0 ? 'loss' : ''}>{s.$(v.pay.kept)}</dd></div>
      </dl>
      <MathButton title={`What one ${v.recipe.name} pays`} steps={paySteps(v, s.$, hourly)} />
    </div>
  );
}

/** Asks what to charge for a wanted hourly pay. Nothing is saved until "Use this price". */
function PriceFinder({ v, frozen }: { v: View; frozen: boolean }) {
  const s = useShop();
  const save = useSave();
  const toast = useToast();
  const [want, setWant] = useState(plain(s.shop.hourly, 2));
  const [price, setPrice] = useState(v.recipe.price === null ? '' : plain(v.recipe.price, 2));
  const minutesEach = v.recipe.minutes ? Math.round(v.recipe.minutes / v.recipe.makes) : null;
  const { value: target, error: wrongPay } = readNumber(want, 'an amount', { blank: null, money: true });
  const found = minutesEach && target !== null ? priceFor(v.costing.each, v.fee, v.recipe.postage, minutesEach, target) : null;
  const { value: tried, error: wrongPrice } = readNumber(price, 'a price', { blank: null, money: true });
  const test = tried !== null ? viewRecipe({ ...v.recipe, price: tried }, s, s.byId) : null;
  // A shop that sells it on commonly pays half. There are no marketplace fees then, and one parcel holds many.
  const half = tried === null ? 0 : Math.round(tried / 2); const trade = half > 0 ? payFor(v.costing.each, half, NO_FEES, 0, v.recipe.minutes, v.recipe.makes, s.shop.hourly) : null;
  const use = () => save.run(async (key) => { await api.send('POST', `/recipes/${v.recipe.id}/price`, { price: tried }, key); await s.refresh(); toast(`${v.recipe.name} now sells for ${s.$(tried!)}.`); });
  if (!v.costing.complete) return <section className="sheet stack" aria-labelledby="find-h"><h2 id="find-h">Find a price</h2><p>This needs the whole cost first. {v.problems[0]}.</p></section>;
  return (
    <section className="sheet stack" aria-labelledby="find-h">
      <h2 id="find-h">Find a price</h2>
      {!minutesEach ? <p>Add how many minutes a batch takes, and this works out what to charge for the pay you want.</p> : (
        <>
          <MoneyField currency={s.shop.currency} label="Pay I want per hour" value={want} onChange={setWant} error={wrongPay} />
          {found && <div className="between"><p>Charge <span className="strong num" data-testid="found-price">{s.$(found.price)}</span> {plain(found.exact, 4) !== plain(found.price, 4) && <span className="quiet small">(exactly {plain(found.exact, 4)}, rounded up)</span>}</p><button type="button" className="btn plain small" onClick={() => setPrice(plain(found.price, 2))}>Try it</button></div>}
        </>)}
      <MoneyField currency={s.shop.currency} label="Try a price" value={price} onChange={setPrice} error={wrongPrice} hint="Nothing changes until you choose it" />
      {test && test.pay && tried !== v.recipe.price && (
        <div className="stack-s">
          <Tape data={test.tape} tight />
          <p>{test.pay.perHour === null ? `Keeps ${s.$(test.pay.kept)} each` : <>Pays <span className="strong num">{s.$(test.pay.perHour)}</span> an hour</>}{v.pay?.perHour != null && test.pay.perHour !== null && <span className="quiet"> instead of {s.$(v.pay.perHour)}</span>}</p>
          {!frozen && <button type="button" className="btn" disabled={save.busy} onClick={use}>Use this price</button>}
        </div>)}
      {trade && <p data-testid="wholesale"><span className="strong">Selling to shops?</span> At half that price, {s.$(half)}, {trade.kept < 0 ? <span className="loss">you lose {s.$(-trade.kept)} on each one</span> : trade.perHour === null ? <>you keep {s.$(trade.kept)} each</> : <>it pays <span className="strong num">{s.$(trade.perHour)}</span> an hour</>}. <span className="quiet small">Without selling fees or postage.</span></p>}
      <SaveError error={save.error} />
    </section>
  );
}

// Creating and editing

export function NewRecipe() {
  const s = useShop();
  const full = s.plan.tier === 'free' && s.recipes.filter((r) => r.status === 'working').length >= FREE_RECIPES;
  const [params] = useSearchParams();
  const from = s.recipes.find((r) => r.id === Number(params.get('from')));
  return <Editor key={from?.id ?? 0} full={full} {...(from ? { copy: from } : {})} />;
}

/** A new material starts with the units of the last one added here, or with none: beads are not ounces. */
const lastUnits = (lines: LineEdit[], but?: number): Pick<LineEdit, 'unit' | 'priceUnit'> => { const x = lines.findLast((l) => l.key !== but && l.itemId === 'new' && l.unit); return { unit: x?.unit ?? '', priceUnit: x?.priceUnit ?? '' }; };

/** `recipe` is the one being changed. `copy` is the one a new recipe starts from. */
function Editor({ recipe, copy, onDone, full = false }: { recipe?: Recipe; copy?: Recipe; onDone?: () => void; full?: boolean }) {
  const s = useShop();
  const go = useNavigate();
  const toast = useToast();
  const save = useSave();
  const slot: Slot = recipe ? recipe.id : copy ? `copy-${copy.id}` : 'new';
  const [start] = useState(() => formOf(s, recipe ?? copy, !recipe));
  const [kept] = useState(() => findDraft(s, slot));
  const [form, setForm] = useState<Form>(kept?.form ?? start);
  const [restored, setRestored] = useState(kept !== null);
  const finished = useRef(false);
  // What the saved recipe said when this was started. Unknown for typing kept from before marks were.
  const [mark] = useState(() => (recipe ? (kept && kept.base !== textOf(start) ? kept.mark ?? '' : recipeMark(recipe)) : undefined));
  const [began] = useState<Form>(() => (kept ? JSON.parse(kept.base) as Form : start));
  const [newer, setNewer] = useState<Recipe | null>(null);
  useEffect(() => { if (!finished.current) keepDraft(s.shop.id, slot, form, textOf(began), mark); }, [form]); // eslint-disable-line
  const forget = () => { finished.current = true; dropDraft(s.shop.id, slot); };
  const { name, makes, minutes, price, waste, postage, fee, note, lines } = form;
  const put = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));
  const setLines = (next: (l: LineEdit[]) => LineEdit[]) => setForm((f) => ({ ...f, lines: next(f.lines) }));
  const { errors, refuse } = useErrors();
  const [limit, setLimit] = useState(false);
  const [weigh, setWeigh] = useState<Item | null>(null);
  const set = (key: number, change: Partial<LineEdit>) => setLines((l) => l.map((x) => (x.key === key ? { ...x, ...change } : x)));

  // A copy of the shop with the unsaved materials in it, so costs move while typing.
  const draft = useMemo(() => {
    const byId = new Map(s.byId);
    const drafted = lines.flatMap((l, i) => {
      let itemId = Number(l.itemId);
      if (l.itemId === 'new') {
        const cost = inField(l.price); const size = inField(l.size);
        itemId = -(i + 1);
        const by = l.priceUnit || l.unit; if (!by) return [];
        byId.set(itemId, { id: itemId, kind: 'material', name: l.name || 'New material', dim: unit(by).dim, unit: by, lowAt: null, density: null, price: cost !== null && size && l.priceUnit ? { cost, qty: toBase(size, by) } : null, priceDate: null, pack: null, onHand: 0, value: 0, tracked: false, lastCount: null, archived: false });
      }
      const amount = inField(l.amount);
      return itemId && amount && amount > 0 && l.unit ? [{ key: l.key, id: 0, itemId, amount, unit: l.unit }] : [];
    });
    const r: Recipe = { id: 0, productId: 0, name, makes: Math.max(0, Math.floor(Number(makes)) || 0), waste: Math.round((inField(waste) ?? 0) / 100), minutes: inField(minutes), price: price.trim() ? inField(price) : null, postage: inField(postage) ?? 0, feeId: fee ? Number(fee) : null, status: 'working', note, lines: drafted, waiting: 0 };
    return { view: viewRecipe(r, s, byId), byId, keys: drafted.map((l) => l.key) };
  }, [lines, name, makes, waste, minutes, price, postage, fee, note, s]);
  const costOf = (key: number) => { const i = draft.keys.indexOf(key); return i < 0 ? null : draft.view.costing.lines[i]!; };

  /** `over` is what to save, and the newer recipe it goes over, once the user has seen that one. */
  const submit = async (e: React.FormEvent | null, { paused = false, again = false, over }: { paused?: boolean; again?: boolean; over?: { form: Form; mark: string } } = {}) => {
    e?.preventDefault();
    const { name, makes, minutes, price, waste, postage, fee, note, lines } = over?.form ?? form;
    const bad: Record<string, string> = {};
    const m = readNumber(makes, 'how many a batch makes', { min: M, whole: true }); if (m.error) bad.makes = m.error;
    if (!name.trim()) bad.name = 'Give the product a name.';
    const mins = readNumber(minutes, 'minutes', { blank: null }); if (mins.error) bad.minutes = mins.error;
    const p = readNumber(price, 'a price', { blank: null, money: true }); if (p.error) bad.price = p.error;
    const w = readNumber(waste, 'waste', { blank: 0 }); if (w.error || w.value! > 90 * M) bad.waste = w.error ?? 'Use 90% or less.';
    const post = readNumber(postage, 'postage', { blank: 0, money: true }); if (post.error) bad.postage = post.error;
    const kept = lines.filter((l) => l.itemId || l.amount.trim() || l.name.trim());
    const read = kept.filter((l) => !(l.itemId === 'new' && !l.name.trim() && !l.amount.trim())).map((l) => {
      const a = readNumber(l.amount, 'an amount', { min: 1 }); if (a.error) bad[`amount${l.key}`] = a.error;
      if (!l.itemId) bad[`item${l.key}`] = 'Pick a material.'; else if (!l.unit) bad[`unit${l.key}`] = 'Pick a unit.';
      if (l.itemId === 'new' && !l.name.trim()) bad[`name${l.key}`] = 'Name the material.';
      const cost = readNumber(l.price, 'the price', { blank: null, money: true }); const size = readNumber(l.size, 'the pack size', { blank: null, min: 1 });
      if (l.itemId === 'new') { if (cost.error) bad[`price${l.key}`] = cost.error; if (size.error) bad[`size${l.key}`] = size.error; if (cost.value !== null && size.value === null) bad[`size${l.key}`] = 'Enter how much that buys.'; if (size.value !== null && !l.priceUnit) bad[`priceUnit${l.key}`] = 'Pick a unit.'; }
      return { l, amount: a.value!, cost: cost.value, size: size.value };
    });
    if (refuse(bad)) return;
    if (full && !paused && !recipe) { setLimit(true); return; }
    await save.run(async (key) => {
      const ids: number[] = [];
      for (const r of read) {
        if (r.l.itemId !== 'new') { ids.push(Number(r.l.itemId)); continue; }
        const { id } = await api.send<{ id: number }>('POST', '/materials', { name: r.l.name, unit: r.l.priceUnit || r.l.unit, price: r.cost !== null && r.size !== null ? { cost: r.cost, qty: toBase(r.size, r.l.priceUnit) } : null, date: today() }, `${key}-${r.l.key}`);
        ids.push(id);
      }
      const body = { name, makes: m.value, waste: Math.round(w.value! / 100), minutes: mins.value, price: p.value, postage: post.value, feeId: fee ? Number(fee) : null, note, lines: read.map((r, i) => ({ itemId: ids[i], amount: r.amount, unit: r.l.unit })), ...(recipe ? {} : { status: paused ? 'paused' : 'working' }) };
      if (recipe) {
        try { await api.send('PATCH', `/recipes/${recipe.id}`, { ...body, was: over?.mark ?? mark }, key); } catch (x) {
          if (x instanceof ApiFail && x.code === 'changed') setNewer((await s.refresh())?.recipes.find((r) => r.id === recipe.id) ?? null);
          throw x;
        }
        forget(); await s.refresh(); toast('Recipe saved.'); onDone?.(); return;
      }
      const { id } = await api.send<{ id: number }>('POST', '/recipes', body, key);
      forget();
      await s.refresh();
      toast(`${name} saved.`);
      window.scrollTo(0, 0);
      await go(again ? `/recipes/new?from=${id}` : `/recipes/${id}`, { replace: true });
    });
    setLimit(false);
  };
  const leave = () => { forget(); if (onDone) onDone(); else void go(copy ? `/recipes/${copy.id}` : '/recipes'); };
  const startOver = () => { setForm({ ...start, lines: start.lines.map((l) => ({ ...l })) }); refuse({}); setRestored(false); };
  const v = draft.view;
  // Every line that was started needs a cost before the total means anything.
  const begun = lines.filter((l) => l.itemId || l.name.trim() || l.amount.trim()); const whole = v.costing.complete && begun.length === v.costing.lines.length;
  return (
    <Page title={recipe ? `Edit ${recipe.name}` : copy ? `Copy of ${copy.name}` : 'New recipe'} record={false}>
      {restored && <div className="note between" role="status"><span>{kept!.base === textOf(start) ? 'What you typed last time is back. It is not saved yet.' : 'What you typed last time is back, but this recipe has been saved differently since. Check it before you save.'}</span><button type="button" className="link" onClick={startOver}>{recipe ? 'Go back to the saved recipe' : 'Start over'}</button></div>}
      <form className="split" onSubmit={(e) => void submit(e)} noValidate>
        <div className="stack-l">
          <section className="sheet stack">
            <TextField label="Product name" value={name} error={errors.name} onChange={(v) => put({ name: v })} autoFocus={!recipe} {...(copy ? { hint: `Everything else is filled in from ${copy.name}. Change what is different.` } : {})} />
            <div className="fields">
              <NumField label="A batch makes" value={makes} error={errors.makes} onChange={(v) => put({ makes: v })} hint="Good ones you can sell" />
              <NumField label="Minutes a batch takes" value={minutes} error={errors.minutes} onChange={(v) => put({ minutes: v })} hint="Your hands-on time, including packing" />
              <MoneyField currency={s.shop.currency} label="Selling price" value={price} error={errors.price} onChange={(v) => put({ price: v })} hint="For one" />
            </div>
          </section>
          <section className="sheet stack">
            <h2>What goes in one batch</h2>
            <div>
              {lines.map((l, i) => {
                const got = costOf(l.key); const item = draft.byId.get(l.itemId === 'new' ? -(i + 1) : Number(l.itemId));
                return (
                  <div className="line" key={l.key} role="group" aria-label={`Material ${i + 1}`}>
                    <div className="mat-pick"><SelectField label="Material" value={l.itemId} error={errors[`item${l.key}`]} onChange={(val) => { const it = s.byId.get(Number(val)); set(l.key, { itemId: val, ...(it ? { unit: it.unit === 'lb' ? 'oz' : it.unit === 'kg' ? 'g' : it.unit } : val === 'new' ? lastUnits(lines, l.key) : {}) }); }}>
                      <option value="">Pick one</option><option value="new">Add a new material</option>
                      {s.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      {item?.archived && <option value={item.id}>{item.name}</option>}
                    </SelectField></div>
                    <NumField label="Amount" value={l.amount} error={errors[`amount${l.key}`]} onChange={(val) => set(l.key, { amount: val })} />
                    <UnitSelect label="Unit" value={l.unit} error={errors[`unit${l.key}`]} onChange={(val) => set(l.key, { unit: val, ...(l.itemId === 'new' && !l.priceUnit ? { priceUnit: val } : {}) })} />
                    <div className="cost num" aria-live="off">{got && !got.problem ? s.$(got.cost, true) : ''}</div>
                    <button type="button" className="iconbtn kill" aria-label={`Remove material ${i + 1}`} onClick={() => setLines((all) => (all.length > 1 ? all.filter((x) => x.key !== l.key) : [blankLine(s)]))}><Cross /></button>
                    {l.itemId === 'new' && (
                      <div className="problem fields two" style={{ background: 'var(--bench)', padding: 12, borderRadius: 3 }}>
                        <TextField label="Name" value={l.name} error={errors[`name${l.key}`]} onChange={(val) => set(l.key, { name: val })} />
                        <MoneyField currency={s.shop.currency} label="You pay" value={l.price} error={errors[`price${l.key}`]} onChange={(val) => set(l.key, { price: val })} />
                        <NumField label="For how much" value={l.size} error={errors[`size${l.key}`]} onChange={(val) => set(l.key, { size: val })} />
                        <UnitSelect label="Bought by" value={l.priceUnit} error={errors[`priceUnit${l.key}`]} onChange={(val) => set(l.key, { priceUnit: val, ...(!l.unit || unit(val).dim !== unit(l.unit).dim ? { unit: val } : {}) })} />
                      </div>)}
                    {got?.problem && item && l.itemId !== '' && (
                      <p className="problem note small">
                        {got.problem === 'price' ? (l.itemId === 'new' ? 'Add what you pay for it to see the cost.' : <>{item.name} has no price yet. <Link to={`/shelf/${item.id}`}>Add one</Link></>)
                          : got.problem === 'weigh' && l.unit === 'oz' ? <>"oz" means weight, and {item.name} is bought by volume. If you meant fluid ounces, <button type="button" className="link" onClick={() => set(l.key, { unit: 'floz' })}>switch to fl oz</button>. {item.id > 0 && <>Or <button type="button" className="link" onClick={() => setWeigh(item)}>say how much it weighs</button>.</>}</>
                            : got.problem === 'weigh' ? <>Benchtally won't guess how heavy {item.name} is. {item.id > 0 ? <button type="button" className="link" onClick={() => setWeigh(item)}>Say how much 1 {unitName(unit(l.unit).dim === 'volume' ? l.unit : 'tbsp', M)} weighs</button> : 'Save the recipe, then enter a weight.'}</>
                              : <>{item.name} is bought by {item.dim}. Use a unit of {item.dim} here.</>}
                      </p>)}
                  </div>);
              })}
            </div>
            <div><button type="button" className="btn plain small" onClick={() => setLines((all) => { const next = blankLine(s); return [...all, next.itemId === 'new' ? { ...next, ...lastUnits(all) } : next]; })}>Add a material</button></div>
          </section>
          <section className="sheet stack">
            <h2>Selling and waste</h2>
            <div className="fields">
              <SelectField label="Selling fees" value={fee} onChange={(v) => put({ fee: v })} hint={<Link to="/settings#fees">Change fee rates</Link>}><option value="">No fees</option>{s.fees.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</SelectField>
              <MoneyField currency={s.shop.currency} label="Postage you pay" value={postage} error={errors.postage} onChange={(v) => put({ postage: v })} hint="Only what the buyer doesn't cover" />
              <NumField label="Waste" after="%" value={waste} error={errors.waste} onChange={(v) => put({ waste: v })} hint="Extra wax, oil or chain that gets lost. Pieces such as jars are not affected" />
            </div>
            <TextField label="Note (optional)" value={note} onChange={(v) => put({ note: v })} />
          </section>
        </div>
        <div className="stack sticky">
          <section className="sheet stack" aria-label="Costs so far">
            <div className="between"><h2>Costs so far</h2><span className="hero-figure" style={{ fontSize: 30 }} data-testid="live-cost">{whole ? s.$(v.costing.each, true) : begun.length ? 'Not finished' : s.$(0)}</span></div>
            <p className="quiet small">{begun.length && !whole && !v.costing.batch ? 'A material or an amount still has no cost.' : begun.length ? <>One batch is <span className="num strong">{s.$(v.costing.batch)}</span>{v.recipe.makes ? ` for ${v.recipe.makes}` : ''}{whole ? '' : ' so far. A material or an amount still has no cost.'}</> : 'Add materials and the cost builds here.'}</p>
            {v.recipe.price !== null && v.costing.lines.length > 0 && <Tape data={{ ...v.tape, part: !whole }} />}
            {whole && v.pay?.perHour != null && <p>Pays <span className="strong num">{perHourText(v.pay.perHour, s.shop.currency)}</span></p>}
          </section>
          <SaveError error={save.error} />
          <div className="row"><button type="submit" className="btn" disabled={save.busy}>{save.busy ? 'Saving' : 'Save recipe'}</button>{copy && <button type="button" className="btn plain" disabled={save.busy} onClick={() => void submit(null, { again: true })}>Save and copy again</button>}<button type="button" className="btn plain" onClick={leave}>Cancel</button></div>
        </div>
      </form>
      {limit && <LimitDialog onClose={() => setLimit(false)} onPause={() => void submit(null, { paused: true })} busy={save.busy} />}
      {newer && <NewerDialog began={began} mine={form} newer={newer} onClose={() => setNewer(null)} onDrop={leave} onSave={(next) => { setNewer(null); setForm(next); void submit(null, { over: { form: next, mark: recipeMark(newer) } }); }} />}
      {weigh && <WeighDialog item={weigh} onClose={() => setWeigh(null)} />}
    </Page>
  );
}

const FIELD_NAMES: Record<keyof Form, string> = { name: 'Product name', makes: 'A batch makes', minutes: 'Minutes a batch takes', price: 'Selling price', waste: 'Waste', postage: 'Postage you pay', fee: 'Selling fees', note: 'Note', lines: 'What goes in it' };

/** The saved recipe is newer than the one that was opened here. Shows both, and lets the user pick. */
function NewerDialog({ began, mine, newer, onClose, onDrop, onSave }: { began: Form; mine: Form; newer: Recipe; onClose: () => void; onDrop: () => void; onSave: (f: Form) => void }) {
  const s = useShop();
  const theirs = formOf(s, newer);
  const typed = changedIn(began, mine); const saved = changedIn(began, theirs); const differ = changedIn(theirs, mine);
  const clash = typed.some((k) => saved.includes(k) && differ.includes(k));
  const both: Form = { ...theirs, ...Object.fromEntries(typed.map((k) => [k, mine[k]])) };
  const say = (f: Form, k: keyof Form): string => {
    if (k === 'lines') return f.lines.map((l) => `${l.itemId === 'new' ? l.name : s.byId.get(Number(l.itemId))?.name ?? 'No material'} ${l.amount} ${unitName(l.unit, inField(l.amount) ?? M)}`).join(', ');
    if (k === 'fee') return s.fees.find((x) => String(x.id) === f.fee)?.name ?? 'No fees';
    if (!f[k]) return 'Empty';
    return k === 'price' || k === 'postage' ? s.$(inField(f[k]) ?? 0) : k === 'waste' ? `${f[k]}%` : f[k];
  };
  return (
    <Dialog title="This recipe has changed" onClose={onClose} foot={<>{!clash && <button type="button" className="btn" onClick={() => onSave(both)}>Keep both changes</button>}<button type="button" className={clash ? 'btn' : 'btn plain'} onClick={() => onSave(mine)}>{clash ? 'Save mine' : 'Save only mine'}</button><button type="button" className="btn plain" onClick={onDrop}>Keep the saved one</button></>}>
      <p>It was saved in another tab or on another device after you opened it here. Nothing has been saved over it yet.</p>
      <table data-testid="newer"><thead><tr><th>What differs</th><th>Saved there</th><th>Yours</th></tr></thead><tbody>
        {differ.map((k) => <tr key={k}><th scope="row">{FIELD_NAMES[k]}</th><td className="wrap-any">{say(theirs, k)}</td><td className="wrap-any">{say(mine, k)}</td></tr>)}</tbody></table>
    </Dialog>
  );
}

export function LimitDialog({ onClose, onPause, busy }: { onClose: () => void; onPause: () => void; busy: boolean }) {
  const s = useShop();
  return (
    <Dialog title="Free keeps 3 recipes working" onClose={onClose} foot={<button type="button" className="btn plain" disabled={busy} onClick={onPause}>Save it paused</button>}>
      <p>This would be number four. Paused recipes stay readable and are never deleted. They just don't take materials off the shelf.</p>
      <ul className="ticks">
        {!s.plan.trialUsed && <li><Link to="/upgrade" className="strong">Try everything free for 14 days</Link><br /><span className="quiet small">No card, so it can't charge you. Save this one as paused first, and the trial wakes it.</span></li>}
        <li><Link to="/upgrade" className="strong">See plans</Link><br /><span className="quiet small">$19 a month or $149 a year for every recipe.</span></li>
      </ul>
    </Dialog>
  );
}

export function WeighDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const s = useShop();
  const save = useSave();
  const [w, setW] = useState(''); const [wu, setWu] = useState('g'); const [vol, setVol] = useState('tbsp');
  const { errors, refuse } = useErrors();
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const n = readNumber(w, 'the weight', { min: 1 });
    if (refuse(n.error ? { w: n.error } : {})) return;
    void save.run(async (key) => { await api.send('PATCH', `/materials/${item.id}`, { density: { weight: toBase(n.value!, wu), volume: toBase(M, vol) } }, key); await s.refresh(); onClose(); });
  };
  return (
    <Dialog title={`How heavy is ${item.name}?`} onClose={onClose} foot={<><button type="submit" form="weigh" className="btn" disabled={save.busy}>Save weight</button><button type="button" className="btn plain" onClick={onClose}>Cancel</button></>}>
      <form id="weigh" className="stack" onSubmit={go} noValidate>
        <p className="quiet">Weigh one spoonful or cup on your scale. Benchtally uses it wherever this material changes between volume and weight.</p>
        <div className="fields"><UnitSelect label="One of these" dims={['volume']} value={vol} onChange={setVol} /><NumField label="weighs" value={w} error={errors.w} onChange={setW} /><UnitSelect label="Unit" dims={['weight']} value={wu} onChange={setWu} /></div>
        <SaveError error={save.error} />
      </form>
    </Dialog>
  );
}
