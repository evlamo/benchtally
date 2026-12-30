import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { M, money } from '../../shared/money.ts';
import { splitText } from '../../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../../shared/import/read.ts';
import { payFor } from '../../shared/recipe.ts';
import { PAGES } from '../../shared/pages.ts';
import { MiniTape, Tape, tapeMath, type TapeData } from '../parts/tape.tsx';
import { PubFoot, PubHead, useEnter } from '../parts/pub.tsx';
import { inField, MoneyField, SaveError, useTitle } from '../parts/ui.tsx';
import { PasteBox } from '../parts/paste.tsx';
import { PlanCards } from './public.tsx';

/** A made-up sheet, read by the real reader when the page opens. */
const MESSY = `Lemon Sage Bar,,makes 9 bars,,
Olive oil,14 oz,$0.29/oz,$4.06,
coconut oil,7oz,$0.21/oz,$1.47,
Lye,3.9 oz,$0.31/oz,$1.21,wear gloves!!
Label,9,$0.11 ea,$0.99,
TOTAL,,,$7.73,
,,,,
Plain Oat Bar,,makes 12 bars,,
Olive oil ,18 oz,$0.29/oz,$5.22,
Coconut Oil,9 oz,$0.21/oz,$1.89,
Lye,5.1 oz,$0.31/oz,$1.58,
Label,12,$0.11 ea,$1.32,`;

const FEES = { pct: 95_000, perOrder: 250_000, perItem: 200_000 };
const CANDLE = 3_936_667;
const HOUR = 20 * M;

/** Three invented products, worked out with the app's own sums. */
const EXAMPLES = [
  { name: 'Fig candle', each: CANDLE, price: 18 * M, minutes: 45 * M, makes: 6 },
  { name: 'Lavender bar', each: 1_209_000, price: 8 * M, minutes: 60 * M, makes: 10 },
  { name: 'Beaded necklace', each: 7_400_000, price: 48 * M, minutes: 140 * M, makes: 1 },
].map((e) => {
  const pay = payFor(e.each, e.price, FEES, 0, e.minutes, e.makes, HOUR);
  const tape: TapeData = { price: e.price, materials: e.each, fees: pay.fees, time: pay.time, currency: 'USD' };
  return { ...e, pay, tape };
}).sort((a, b) => b.pay.perHour! - a.pay.perHour!);

export function Landing() {
  useTitle(PAGES['/']!.title);
  const enter = useEnter();
  const [price, setPrice] = useState('18.00');
  const p = inField(price);
  const pay = payFor(CANDLE, p ?? 0, FEES, 0, 45 * M, 6, HOUR);
  const read = useMemo(() => { const g = splitText(MESSY); return g.ok ? { grid: g.grid, draft: readSheet(g.grid, NO_FIXES) } : null; }, []);
  const max = Math.max(...EXAMPLES.map((e) => Math.max(tapeMath(e.tape).price, tapeMath(e.tape).spent)));
  return (
    <>
      <PubHead />
      <main id="main" tabIndex={-1}>
        <div className="mat">
          <div className="hero">
            <div className="stack">
              <h1>Know what every product really pays you.</h1>
              <p className="lede"><strong>No order limit, automatic deduction included.</strong> Every sale takes its materials off your shelf.</p>
              <div className="sheet"><PasteBox label="Paste your recipe spreadsheet" action="Paste my spreadsheet" onText={enter.paste} /><SaveError error={enter.save.error} /></div>
              <div><button type="button" className="link" disabled={enter.save.busy} onClick={enter.sample}>Look around a sample shop</button></div>
            </div>
            <section className="sheet stack" aria-labelledby="ex-h">
              <div className="between"><h2 id="ex-h">One fig candle</h2><span className="quiet small">Example numbers. Change the price</span></div>
              <div style={{ maxWidth: 180 }}><MoneyField currency="USD" label="Selling price" value={price} onChange={setPrice} error={p === null ? 'Type a price, like 18.' : null} /></div>
              <Tape data={{ price: p ?? 0, materials: CANDLE, fees: pay.fees, time: pay.time, currency: 'USD' }} pull />
              {p !== null && <p>An hour of making these pays <span className="strong num" data-testid="landing-pay">{money(pay.perHour!)}</span>.</p>}
            </section>
          </div>
        </div>

        <div className="pub" style={{ paddingTop: 0 }}>
          {read && (
            <section className="band" style={{ borderTop: 0 }} aria-labelledby="sheet-h">
              <div className="stack-s"><h2 id="sheet-h">Your messy sheet, checked before it is saved</h2><p className="measure">Headings in odd places, prices by the pound, totals in the middle, two spellings of coconut oil. Benchtally shows how it read each cell, asks about anything it can't work out, and saves nothing until you agree.</p></div>
              <div className="morph">
                <div className="sheet flush scroll" tabIndex={0} role="region" aria-label="An example messy sheet"><table className="grid-table"><tbody>{read.grid.map((row, r) => <tr key={r}>{row.map((t, c) => <td key={c} style={{ padding: '4px 8px', whiteSpace: 'nowrap' }}>{t}</td>)}</tr>)}</tbody></table></div>
                <svg width="40" height="24" viewBox="0 0 40 24" aria-hidden="true" className="desk-only"><path d="M0 12h34M26 4l9 8-9 8" fill="none" stroke="#0E4A3B" strokeWidth="3" /></svg>
                <div className="sheet flush"><ul className="rows">{read.draft.recipes.map((r) => <li key={r.key} style={{ padding: 16 }}><div className="between"><span className="strong">{r.name}</span><span className="num strong">{money(r.each)} each</span></div><p className="small quiet">Makes {r.makes}. {r.lines.map((l) => read.draft.materials.find((m) => m.key === l.material)!.name).join(', ')}</p></li>)}</ul></div>
              </div>
            </section>)}

          <section className="band side" aria-labelledby="hour-h">
            <div className="stack"><h2 id="hour-h">The highest price isn't always the best pay</h2><p>Add the minutes a batch takes and every product gets one honest number: what an hour of your work keeps after materials, fees and postage.</p><p className="quiet small">These three products are made up. The sums are real.</p></div>
            <div className="sheet flush"><ul className="rows">{EXAMPLES.map((e) => <li key={e.name} className="stack-s" style={{ padding: 16 }}><div className="between"><span className="strong">{e.name}, {money(e.price)}</span><span><span className="num strong">{money(e.pay.perHour!)}</span> <span className="quiet">an hour</span></span></div><MiniTape data={e.tape} max={max} /></li>)}</ul></div>
          </section>

          <section className="band side flip" aria-labelledby="catch-h">
            <div className="sheet"><table className="sum"><caption className="sr">Example of a year worked out from four totals</caption><tbody><tr><th scope="row">Stock at the start</th><td>$210.00</td></tr><tr><th scope="row">Plus purchases</th><td>$1,846.30</td></tr><tr><th scope="row">Less taken for personal use</th><td>-$35.00</td></tr><tr><th scope="row">Less stock at the end</th><td>-$388.75</td></tr><tr className="total"><th scope="row">Cost of goods</th><td>$1,632.55</td></tr></tbody></table></div>
            <div className="stack"><h2 id="catch-h">Didn't track this year? Four totals will do</h2><p>What you had, what you bought, what you kept for yourself and what is left. That is enough for a cost of goods figure, with the working shown. Count your shelf on your phone if you don't know the last one.</p><p className="quiet">Records, not tax advice.</p><div><button type="button" className="btn plain" disabled={enter.save.busy} onClick={() => enter.to('/records')}>Do my year-end sum</button></div></div>
          </section>

          <section className="band" aria-labelledby="plans-h"><div className="stack-s"><h2 id="plans-h">Free for 3 recipes, one price for the rest</h2><p className="measure">Neither plan limits your orders, and materials come off automatically on both. The free one only limits how many recipes work at once.</p></div><PlanCards /></section>

          <section className="band side" aria-labelledby="not-h">
            <div className="stack"><h2 id="not-h">What it doesn't do</h2><p>Better to know now than after an evening of typing.</p><Link to="/compare">See who does these things better</Link></div>
            <ul className="ticks">
              <li>It doesn't connect to Etsy, Shopify or any shop. You type sales in or import a file, and we haven't tested real Etsy or Shopify files yet.</li>
              <li>It doesn't give tax advice or fill in forms.</li>
              <li>It doesn't check lye amounts or labels. It counts cost, not chemistry.</li>
              <li>It has no reviews or customers to show you, because it is new. That is why every main number opens to show its math.</li>
              <li>It doesn't keep your data hostage. Export everything or delete it, on any plan, from Settings.</li>
            </ul>
          </section>

          <section className="band" aria-labelledby="calc-h"><h2 id="calc-h">Only want to cost one batch?</h2><p className="measure">The calculators are free and need no account. You can print the result or send it as a link.</p><div className="row"><Link className="btn plain" to="/calculator/soap">Soap</Link><Link className="btn plain" to="/calculator/candles">Candles</Link><Link className="btn plain" to="/calculator/jewelry">Jewelry</Link><Link className="btn plain" to="/calculator">Something else</Link></div></section>
        </div>
      </main>
      <PubFoot />
    </>
  );
}
