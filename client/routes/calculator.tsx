import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { full, M, money, mulDiv, plain } from '../../shared/money.ts';
import { nameKey } from '../../shared/import/names.ts';
import { costRecipe, listed, payFor, type MaterialLike } from '../../shared/recipe.ts';
import { isUnit, toBase, unit, unitName } from '../../shared/units.ts';
import { api, today } from '../api.ts';
import { Pub } from '../parts/pub.tsx';
import { Tape } from '../parts/tape.tsx';
import { Cross, inField, MathButton, MoneyField, NumField, ROUNDED, Said, SaveError, TextField, UnitSelect, useSave, useToast, type Step } from '../parts/ui.tsx';
import { keptWord, payWork, useStore } from '../store.tsx';
import { NotFound } from './public.tsx';

interface Line { name: string; amount: string; unit: string; cost: string; size: string; per: string }
interface Calc { name: string; makes: string; minutes: string; price: string; postage: string; pct: string; order: string; item: string; hourly: string; lines: Line[] }

const line = (name: string, amount: string, u: string, cost: string, size: string, per: string): Line => ({ name, amount, unit: u, cost, size, per });
// No fees are chosen for the maker, the same as in a recipe typed by hand: made-up rates would end up in their sales.
const base = { postage: '', pct: '', order: '', item: '', hourly: '20' };
/** What a new shop counts an hour for, until the maker says otherwise (backend/db.ts). */
const START_HOURLY = 20 * M;

const CRAFTS: Record<string, { title: string; intro: string; calc: Calc; story: [string, string][] }> = {
  '': {
    title: 'What does one batch really cost?',
    intro: 'Change the example to your own product. The cost and your pay per hour update as you type.',
    calc: { ...base, name: 'Lip balm', makes: '24', minutes: '90', price: '4.50', lines: [line('Beeswax', '60', 'g', '11.20', '1', 'lb'), line('Coconut oil', '4', 'oz', '12.00', '4', 'lb'), line('Sweet almond oil', '3', 'oz', '7.50', '8', 'oz'), line('Tubes', '24', 'each', '9.00', '50', 'each'), line('Labels', '24', 'each', '12.00', '100', 'each')] },
    story: [
      ['Put everything in', 'A batch cost is every material you use up, including the parts that are easy to forget: labels, tape, tissue, the tester you gave away. List them once and the cost of each piece is the batch total divided by the good ones you can sell.'],
      ['Buy in one unit, use in another', 'Enter what you paid for the whole pack, then the amount you used. A pound of beeswax and 60 grams in the pot work together without you converting anything.'],
      ['Then look at the hour', 'A product can cost little and still pay badly if it takes an afternoon. Pay per hour takes what is left after materials, fees and postage, and divides it by the time each piece took.'],
    ],
  },
  soap: {
    title: 'Soap batch cost calculator',
    intro: 'Oils by the pound, scent by the ounce, labels by the roll. Work out what one bar costs and what an hour of soaping pays.',
    calc: { ...base, name: 'Lavender bar', makes: '10', minutes: '60', price: '8.00', lines: [line('Olive oil', '16', 'oz', '18.00', '4', 'lb'), line('Coconut oil', '8', 'oz', '12.00', '4', 'lb'), line('Lye', '4.4', 'oz', '9.90', '2', 'lb'), line('Lavender oil', '1', 'oz', '11.60', '4', 'oz'), line('Labels', '10', 'each', '12.00', '100', 'each')] },
    story: [
      ['Count the bars you can sell', 'If a loaf cuts into eleven and one end is always ugly, a batch makes ten. The lost bar is a real cost, and dividing by ten puts it where it belongs.'],
      ['Scent moves the number most', 'In the example, one ounce of lavender oil costs more than half a pound of coconut oil. Try a different scent price and watch the tape. That is why each scent deserves its own recipe.'],
      ['Leave curing time out', 'Bars cure on their own. Count the time your hands are busy: weighing, mixing, cutting, wrapping and packing orders.'],
      ['The amounts are only an example', 'They show the sums. They are not a soap formula, and this page does not check lye. Use a lye calculator for that.'],
    ],
  },
  candles: {
    title: 'Candle batch cost calculator',
    intro: 'Wax by the pound, fragrance by the ounce, jars and wicks by the piece. See what one candle costs before it goes on the table.',
    calc: { ...base, name: 'Fig candle', makes: '6', minutes: '45', price: '18.00', lines: [line('Soy wax', '3', 'lb', '47.00', '15', 'lb'), line('Fragrance oil', '3', 'oz', '24.00', '16', 'oz'), line('Jars', '6', 'each', '36.00', '24', 'each'), line('Wicks', '6', 'each', '12.00', '100', 'each')] },
    story: [
      ['The jar is often the surprise', 'In the example, six jars cost nearly as much as three pounds of wax. If you want to bring a price down, compare a different jar here before you change the wax.'],
      ['Add delivery to the price of the pack', 'Wax and glass are heavy. If $28 of wax cost $4 to deliver, you paid $32 for it. Enter that, or the candle looks cheaper than it is.'],
      ['Include test burns', 'If you burn one candle from each batch to check it, a batch of six makes five you can sell. Set the batch size to five and the other five carry the cost.'],
    ],
  },
  jewelry: {
    title: 'Jewelry cost calculator',
    intro: 'Chain by the inch, findings by the piece. See what one piece costs, and whether the price covers your time at the bench.',
    calc: { ...base, name: 'Moon drop necklace', makes: '1', minutes: '25', price: '38.00', lines: [line('Chain', '18', 'in', '14.50', '10', 'ft'), line('Moon charm', '1', 'each', '22.00', '10', 'each'), line('Clasp', '1', 'each', '6.50', '25', 'each'), line('Jump rings', '3', 'each', '4.20', '100', 'each'), line('Gift box', '1', 'each', '18.00', '24', 'each')] },
    story: [
      ['Small parts still count', 'A jump ring costs a few cents, which is why it gets left out. Three rings, a clasp and a box add up, and they are in every piece you sell.'],
      ['Measure chain with its waste', 'If an 18 inch necklace takes 19 inches off the spool once you have trimmed it, enter 19.'],
      ['Time is usually the largest part', 'In the example, twenty five minutes of work costs more than all the materials. Work out the time for one honest piece, including finishing and packing, then see what the hour pays.'],
    ],
  },
};

const FIELDS = ['name', 'makes', 'minutes', 'price', 'postage', 'pct', 'order', 'item', 'hourly'] as const;
const pack = (c: Calc): string => {
  const bytes = new TextEncoder().encode(JSON.stringify([...FIELDS.map((f) => c[f]), ...c.lines.map((l) => [l.name, l.amount, l.unit, l.cost, l.size, l.per])]));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
/** Reads a shared link. Anything odd gives null, and the page falls back to its example. */
function unpack(text: string | null): Calc | null {
  if (!text || text.length > 12_000) return null;
  try {
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)))) as unknown[];
    if (!Array.isArray(raw) || raw.length < 10 || raw.length > 90) return null;
    const words = raw.slice(0, 9).map((x) => String(x).slice(0, 80));
    const lines = raw.slice(9).map((x) => { const l = (x as unknown[]).map((y) => String(y).slice(0, 80)); if (l.length !== 6 || !isUnit(l[2]!) || !isUnit(l[5]!)) throw new Error('line'); return line(l[0]!, l[1]!, l[2]!, l[3]!, l[4]!, l[5]!); });
    return { ...(Object.fromEntries(FIELDS.map((f, i) => [f, words[i]!])) as unknown as Omit<Calc, 'lines'>), lines };
  } catch { return null; }
}

export function Calculator() {
  const { craft = '' } = useParams();
  if (!(craft in CRAFTS)) return <NotFound />;
  return <Sheet key={craft} craft={craft} />;
}


function Sheet({ craft }: { craft: string }) {
  const { title, intro, calc, story } = CRAFTS[craft]!;
  const [params] = useSearchParams();
  const { hash } = useLocation();
  // After the #, a browser keeps the numbers to itself. Older links had them after the ?, where the website could see them.
  const sent = new URLSearchParams(hash.slice(1)).get('b') ?? params.get('b');
  const [c, setC] = useState<Calc>(() => unpack(sent) ?? calc);
  const [link, setLink] = useState('');
  const shared = useMemo(() => !!unpack(sent), [sent]);
  // Another link opened in the same tab changes only the part after the #, which loads no new page.
  useEffect(() => { const next = unpack(sent); if (next) setC(next); }, [sent]);
  const { mine, refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  const toast = useToast();
  const set = (change: Partial<Calc>) => { setC({ ...c, ...change }); setLink(''); };
  const setLine = (i: number, change: Partial<Line>) => set({ lines: c.lines.map((l, n) => (n === i ? { ...l, ...change } : l)) });

  const out = useMemo(() => {
    const materials = new Map<number, MaterialLike>();
    const lines = c.lines.flatMap((l, i) => {
      const cost = inField(l.cost); const size = inField(l.size); const amount = inField(l.amount);
      materials.set(i, { id: i, name: l.name, dim: unit(l.per).dim, density: null, price: cost !== null && size ? { cost, qty: toBase(size, l.per) } : null });
      return amount ? [{ itemId: i, amount, unit: l.unit }] : [];
    });
    const makes = Math.floor((inField(c.makes) ?? 0) / M);
    const recipe = { lines, makes, waste: 0, minutes: inField(c.minutes), price: inField(c.price), postage: inField(c.postage) ?? 0 };
    const costing = costRecipe(recipe, materials);
    const fee = { pct: mulDiv(Math.min(inField(c.pct) ?? 0, 90 * M), 1, 100), perOrder: inField(c.order) ?? 0, perItem: inField(c.item) ?? 0 };
    const hourly = inField(c.hourly) ?? 0;
    const sums = recipe.price === null ? null : payFor(costing.each, recipe.price, fee, recipe.postage, recipe.minutes, Math.max(1, makes), hourly);
    return { recipe, costing, fee, sums, pay: costing.complete ? sums : null, materials, hourly };
  }, [c]);
  const problem = (i: number): string | null => {
    const l = c.lines[i]!;
    if (unit(l.unit).dim !== unit(l.per).dim) return `Bought by ${unit(l.per).dim} but used by ${unit(l.unit).dim}. Use the same kind of unit for both.`;
    if ((l.amount && inField(l.amount) === null) || (l.cost && inField(l.cost) === null) || (l.size && inField(l.size) === null)) return 'Use plain numbers of 0 or more, like 12.50.';
    return null;
  };
  const badMakes = !inField(c.makes) || inField(c.makes)! < M ? 'A batch has to make at least 1.' : inField(c.makes)! % M ? 'Use a whole number.' : null;
  // A part of the cost is never shown as if it were all of it.
  const part = out.costing.lines.some((l) => l.problem) || c.lines.some((l) => l.name.trim() && !inField(l.amount));
  const batch = part ? 'Part missing' : money(out.costing.batch); const each = part ? 'Not finished' : badMakes ? '?' : money(out.costing.each, 'USD', { fine: true });
  const steps: Step[] = [
    ...out.costing.lines.map((l) => { const m = c.lines[l.line.itemId]!; return { label: m.name || 'Material', work: `${m.amount} ${unitName(m.unit)} x $${m.cost || 0} / ${m.size || 0} ${unitName(m.per)}`, value: l.problem ? '?' : full(l.cost) }; }),
    { label: 'One batch', value: batch, strong: true }, { label: 'Materials for each', work: `${part ? batch : full(out.costing.batch)} / ${out.recipe.makes || '?'}`, value: each, strong: true },
    ...(out.pay ? [{ label: 'Selling fees', work: `${c.pct || 0}% of ${money(out.recipe.price!)} + $${c.order || 0} + $${c.item || 0}`, value: money(out.pay.fees) }, { label: `${keptWord(out.pay.kept)}, before your time`, work: `${[out.recipe.price!, out.pay.materials, out.pay.fees].map((n) => money(n)).join(' - ')}${out.pay.postage ? ` - ${money(out.pay.postage)} postage` : ''}`, value: money(Math.abs(out.pay.kept)), strong: true }] : []),
    ...(out.pay?.perHour != null ? [{ label: 'Pay per hour', work: `${payWork(out.pay, 'USD')} each`, value: money(out.pay.perHour), strong: true }] : []),
  ];
  const fees = [out.fee.pct && `${plain(out.fee.pct * 100, 4)}% of the price`, out.fee.perOrder && `${money(out.fee.perOrder)} an order`, out.fee.perItem && `${money(out.fee.perItem)} an item`].filter((x) => typeof x === 'string');
  const share = async () => {
    const b = pack(c); const url = `${location.origin}${import.meta.env.BASE_URL}calculator${craft ? `/${craft}` : ''}#b=${b}`;
    history.replaceState(history.state, '', url); setLink(url);
    try { await navigator.clipboard.writeText(url); toast('Link copied. The numbers travel inside it, and nothing is stored.'); } catch { toast('Copy the link below.'); }
  };
  const keep = () => save.run(async (key) => {
    const s = await mine();
    // A rate the maker chose in Settings stays. The one every shop starts with gives way to the one typed here.
    const mineRate = s.shop.hourly !== START_HOURLY || s.recipes.length > 0; const other = out.hourly !== s.shop.hourly;
    if (!mineRate && other) await api.send('PATCH', '/shop', { hourly: out.hourly });
    const time = !other ? '' : mineRate ? ` Your time counts at ${money(s.shop.hourly, s.shop.currency)} an hour, as in Settings.` : ` Your time now counts at ${money(out.hourly, s.shop.currency)} an hour in Settings.`;
    const mats = new Map<string, { key: string; name: string; unit: string; price: { cost: number; qty: number } | null; density: null }>();
    const lines = c.lines.flatMap((l, i) => {
      const amount = inField(l.amount); if (!amount) return [];
      const name = l.name.trim() || `Material ${i + 1}`; const k = nameKey(name);
      if (!mats.has(k)) mats.set(k, { key: k, name, unit: l.per, price: out.materials.get(i)!.price, density: null });
      return [{ key: k, amount, unit: l.unit }];
    });
    const r = await api.send<{ recipes: number[]; kept: string[] }>('POST', '/imports/recipes', { date: today(), materials: [...mats.values()], recipes: [{ name: c.name.trim() || 'My product', makes: Math.max(1, out.recipe.makes), minutes: out.recipe.minutes, price: out.recipe.price, postage: out.recipe.postage, ...(fees.length ? { fee: { name: 'From the calculator', ...out.fee } } : {}), lines }] }, key);
    await refresh();
    const usual = fees.length ? undefined : s.fees.find((f) => f.isDefault); const taken = usual ? ` It uses your usual fees, ${usual.name}.` : '';
    const own = r.kept.length ? ` It uses the price your shop already had for ${r.kept.slice(0, 3).join(', ')}${r.kept.length > 3 ? ' and more' : ''}.` : '';
    await go(`/recipes/${r.recipes[0]}`);
    toast(`Recipe saved.${time}${taken}${own}`);
  });
  // The rates stand beside the result, not only behind a fold: they are part of the number.
  const rates = useRef<HTMLDetailsElement>(null);
  const change = () => { rates.current!.open = true; rates.current!.querySelector('input')!.focus(); };
  const usable = out.costing.lines.length > 0 && !badMakes;
  return (
    <Pub><div className="stack-l">
      <div className="stack-s"><h1 className="bigh">{title}</h1><p className="measure">{shared ? 'These numbers came with the link you opened. Change anything you like.' : intro}</p>
        <nav className="row no-print" aria-label="Calculators">{[['', 'Any craft'], ['soap', 'Soap'], ['candles', 'Candles'], ['jewelry', 'Jewelry']].map(([k, n]) => (k === craft ? <span key={k} className="strong" aria-current="page">{n}</span> : <Link key={k} className="link" to={`/calculator${k ? `/${k}` : ''}`}>{n}</Link>))}</nav></div>
      <div className="split">
        <div className="stack-l">
          <section className="sheet stack" aria-label="The product"><div className="fields"><TextField label="Product" value={c.name} onChange={(v) => set({ name: v })} /><NumField label="A batch makes" value={c.makes} error={badMakes} onChange={(v) => set({ makes: v })} hint="Good ones you can sell" /><NumField label="Minutes a batch takes" value={c.minutes} onChange={(v) => set({ minutes: v })} error={c.minutes && inField(c.minutes) === null ? 'Use a number of minutes.' : null} /><MoneyField currency="USD" label="Selling price" value={c.price} onChange={(v) => set({ price: v })} error={c.price && inField(c.price) === null ? 'Use a price of 0 or more.' : null} /></div></section>
          <section className="sheet stack" aria-labelledby="mats"><h2 id="mats">Materials in one batch</h2>
            {c.lines.map((l, i) => (
              <fieldset key={i} className="stack-s" style={{ borderBottom: '1px solid var(--rule)', paddingBottom: 16 }}><legend className="sr">Material {i + 1}</legend>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 44px', gap: 8, alignItems: 'end' }}><TextField label="Material" value={l.name} onChange={(v) => setLine(i, { name: v })} /><button type="button" className="iconbtn no-print" aria-label={`Remove ${l.name || `material ${i + 1}`}`} disabled={c.lines.length < 2} onClick={() => set({ lines: c.lines.filter((_, n) => n !== i) })}><Cross /></button></div>
                <div className="calc-line"><NumField label="Used" value={l.amount} onChange={(v) => setLine(i, { amount: v })} /><UnitSelect label="Unit" value={l.unit} onChange={(v) => setLine(i, { unit: v })} /><MoneyField currency="USD" label="Pack price" value={l.cost} onChange={(v) => setLine(i, { cost: v })} /><NumField label="Pack holds" value={l.size} onChange={(v) => setLine(i, { size: v })} /><UnitSelect label="Pack unit" value={l.per} onChange={(v) => setLine(i, { per: v })} /></div>
                {problem(i) && <p className="note small" role="alert">{problem(i)}</p>}
              </fieldset>))}
            <div className="no-print"><button type="button" className="btn plain small" disabled={c.lines.length >= 60} onClick={() => set({ lines: [...c.lines, line('', '', c.lines.at(-1)?.unit ?? 'oz', '', '', c.lines.at(-1)?.per ?? 'lb')] })}>Add a material</button></div>
          </section>
          <details className="sheet" ref={rates}><summary className="strong" style={{ cursor: 'pointer', minHeight: 44, padding: '8px 0' }}>Fees, postage and your hourly rate</summary><div className="fields" style={{ marginTop: 16 }}><NumField label="Percent of the price" after="%" value={c.pct} onChange={(v) => set({ pct: v })} hint="What the place you sell takes" /><MoneyField currency="USD" label="For each order" value={c.order} onChange={(v) => set({ order: v })} /><MoneyField currency="USD" label="For each item" value={c.item} onChange={(v) => set({ item: v })} /><MoneyField currency="USD" label="Postage you pay" value={c.postage} onChange={(v) => set({ postage: v })} /><MoneyField currency="USD" label="Your time, per hour" value={c.hourly} onChange={(v) => set({ hourly: v })} /></div></details>
        </div>
        <div className="stack sticky">
          <section className="sheet stack" aria-labelledby="res"><div className="between"><h2 id="res" className="wrap-any">{c.name || 'My product'}</h2><MathButton title="How this was worked out" steps={steps} note={ROUNDED} text="Show the math" /></div>
            <dl className="stats"><div><dt>One batch</dt><dd data-testid="calc-batch">{batch}</dd></div><div><dt>Materials for each</dt><dd data-testid="calc-each">{each}</dd></div><div><dt>Pay per hour</dt><dd className={out.pay?.perHour != null && out.pay.perHour < 0 ? 'loss' : ''} data-testid="calc-hour">{part ? 'Not finished' : out.pay?.perHour != null && !badMakes ? money(out.pay.perHour) : 'Add your time'}</dd></div></dl>
            {part && <p className="note small">{out.costing.batch > 0 ? `${money(out.costing.batch)} for one batch so far. ` : ''}A material still needs an amount, a pack price or a pack size.</p>}
            {!badMakes && <Tape data={{ price: out.recipe.price, materials: out.costing.each, part, fees: (out.sums?.fees ?? 0) + out.recipe.postage, time: out.sums?.time ?? null, hourly: out.hourly, currency: 'USD' }} />}
            <p className="small" data-testid="calc-fees">{fees.length ? `Selling fees: ${listed(fees)}.` : 'No selling fees are counted.'}{out.recipe.postage ? ` Postage: ${money(out.recipe.postage)}.` : ''} Your time counts at {money(out.hourly)} an hour. <button type="button" className="link no-print" onClick={change}>Change these</button></p>
          </section>
          <div className="row no-print"><button type="button" className="btn" disabled={save.busy || !usable} onClick={keep}>Save as a recipe</button><button type="button" className="btn plain" onClick={share}>Copy a link</button><button type="button" className="btn plain" onClick={() => window.print()}>Print</button></div>
          <Said />
          {link && <TextField label="Link to these numbers" value={link} onChange={() => {}} />}
          <p className="print-only">Worked out with Benchtally.</p>
          <SaveError error={save.error} />
        </div>
      </div>
      <section className="stack no-print" aria-label="How to use it" style={{ maxWidth: 760 }}>{story.map(([h, t]) => <div key={h} className="stack-s"><h2>{h}</h2><p className="measure">{t}</p></div>)}</section>
    </div></Pub>
  );
}
