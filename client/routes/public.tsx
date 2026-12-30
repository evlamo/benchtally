import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Pub, useEnter } from '../parts/pub.tsx';
import { SaveError, useTitle } from '../parts/ui.tsx';

const Out = ({ href, children }: { href: string; children: ReactNode }) => <a href={href} rel="noreferrer" target="_blank">{children}<span className="sr"> (opens another site)</span></a>;

export function PlanCards({ as: H = 'h3' }: { as?: 'h2' | 'h3' }) {
  const enter = useEnter();
  return (
    <>
      <div className="plans">
        <section className="sheet stack" aria-label="Free plan"><H>Free</H><p className="plan-price">$0</p><ul className="ticks"><li>3 working recipes. Each size or scent is its own recipe if its materials differ</li><li>No limit on orders, batches or purchases</li><li>Materials come off automatically</li><li>Import reads your whole sheet</li><li>Year-end records for what you track</li></ul><div><button type="button" className="btn plain" disabled={enter.save.busy} onClick={() => enter.to('/start')}>Start free, no account</button></div></section>
        <section className="sheet stack" aria-label="Benchtally plan" style={{ borderColor: 'var(--mat)', borderWidth: 2 }}><H>Benchtally</H><div><p className="plan-price">$149 a year</p><p className="quiet">Works out to $12.42 a month. Or pay $19 month by month.</p></div><ul className="ticks"><li>Every recipe works</li><li>Still no limit on orders, batches or purchases</li><li>Year-end records for everything</li><li>Full refund within 30 days of the first payment</li><li>14-day trial with no card, when you want it</li></ul><div><button type="button" className="btn" disabled={enter.save.busy} onClick={() => enter.to('/upgrade')}>See the yearly plan</button></div></section>
      </div>
      <SaveError error={enter.save.error} />
    </>
  );
}

const QUESTIONS: [string, string][] = [
  ['What counts as a recipe?', 'One product with its own list of materials. A 4 oz and an 8 oz candle are two recipes. Two labels on the same candle can be one.'],
  ['What happens when the trial or plan ends?', 'You go back to Free and choose which 3 recipes keep working. The others pause. You can still open, read and export all of them, and nothing is deleted.'],
  ['Does a busy month cost more?', 'No. There is no order limit and no charge by order on either plan.'],
  ['How do I cancel?', 'Settings, then Cancel plan, then confirm. Everything works until the time you paid for ends.'],
  ['Can I get my money back?', 'Yes, in full, within 30 days of your first payment. The button is in Settings.'],
  ['Can I take my records with me?', 'Yes, on any plan. You get a spreadsheet file for each kind of record and one file with everything.'],
];

export function Pricing() {
  return (
    <Pub><div className="stack-l">
      <div className="stack-s"><h1 className="bigh">One plan, and a free one that keeps working</h1><p className="measure">Free for 3 recipes. $19 a month or $149 a year for all of them. No order limit on either.</p></div>
      <PlanCards as="h2" />
      <p className="note">This copy runs in local test mode. No card is charged, and there is nowhere to type one.</p>
      <section className="stack" aria-labelledby="qa"><h2 id="qa">Questions</h2><dl className="rows">{QUESTIONS.map(([q, a]) => <div key={q} style={{ padding: '14px 0' }}><dt className="strong">{q}</dt><dd className="measure">{a}</dd></div>)}</dl></section>
      <p><Link to="/compare">Compare with Stocksmith, Ardent Seller and Inventora</Link></p>
    </div></Pub>
  );
}

/** A table on a desk. On a phone each tool is a block of its own, with every heading beside what it is about. The roles keep it a table for screen readers there. */
const Compared = ({ heads, rows }: { heads: string[]; rows: ReactNode[][] }) => (
  <div className="sheet flush"><table className="compare-table" role="table"><thead role="rowgroup"><tr role="row">{heads.map((h) => <th key={h} role="columnheader" scope="col">{h}</th>)}</tr></thead><tbody role="rowgroup">
    {rows.map(([tool, ...cells], i) => <tr key={i} role="row"><th role="rowheader" scope="row" className="strong">{tool}</th>{cells.map((x, c) => <td key={c} role="cell"><span className="compare-head small quiet" aria-hidden="true">{heads[c + 1]}</span>{x}</td>)}</tr>)}
  </tbody></table></div>);

export function Compare() {
  return (
    <Pub><div className="stack-l">
      <div className="stack-s"><h1 className="bigh">Benchtally next to the others</h1><p className="measure">Taken from each company's own pages on December 21, 2026. Prices change, so follow the links before you decide. We have not tested these products.</p></div>
      <Compared heads={['Tool', 'Price', 'Limit that matters', 'Free option']} rows={[
        ['Benchtally', '$19 a month or $149 a year', 'No order limit. 3 working recipes on Free', 'Free plan, 3 recipes'],
        [<><Out href="https://stocksmith.io/pricing">Stocksmith</Out><br /><span className="small quiet">Formerly Craftybase</span></>, 'Pro $24, Studio $49 or Indie $99 a month', 'Studio 250 order lines a month, Indie 1,000', '14-day trial'],
        [<Out href="https://ardentseller.app/pricing">Ardent Seller</Out>, 'Maker $180, Artisan $480 or Workshop $888 a year. By our math, $19, $49 and $89 billed monthly', '150, 500 or 1,500 transactions a month. Pay As You Go has no cap and charges by use', 'Free plan, 50 transactions a month'],
        [<Out href="https://inventora.com/pricing-plans/">Inventora</Out>, '$23, $48 or $120 a month', '500, 2,000 or 10,000 materials. Sales are unlimited', '7-day trial'],
        [<Out href="https://craft-margin.com/">CraftMargin</Out>, '$10 a month, planned', 'Not on sale yet. It says it launches in January 2027', 'Free plan planned'],
      ]} />
      <section className="split even">
        <div className="stack"><h2>Where the others are better</h2><ul className="ticks"><li>Stocksmith, Ardent Seller and Inventora connect to your shop directly. Benchtally imports files.</li><li>Ardent Seller reads photos of receipts, and says it will move your data for free.</li><li>All three are on sale today. Benchtally is new and has no customers yet.</li><li>If you record 50 transactions a month or fewer, Ardent Seller's free plan may cost you nothing.</li></ul><p className="strong">If you need live syncing with your shop, buy one of those.</p></div>
        <div className="stack"><h2>Where Benchtally may suit you</h2><ul className="ticks"><li>You have a spreadsheet and want to move it yourself, without waiting for anyone.</li><li>You want to know what an hour of work pays, product by product.</li><li>You tracked nothing this year and need a cost of goods figure from a few totals.</li><li>You don't want a bill that grows with your order count.</li></ul></div>
      </section>
      <section className="stack"><h2>The same busy shop, four bills</h2><p className="measure">200 typed orders a month, plus 10 purchases and 10 batches. This is our own math from published rules, counting one product per order for Stocksmith.</p>
        <Compared heads={['Tool', 'What gets counted', 'Plan', 'Billed monthly']} rows={[['Benchtally', 'Nothing', 'Paid', '$19'], ['Ardent Seller', '230 transactions', 'Pay As You Go, its cheapest here', '$39.60'], ['Stocksmith', '200 order lines', 'Studio', '$49'], ['Inventora', 'Nothing', 'Starter', '$23']]} />
        <p className="measure">At 100 orders a month, Ardent Seller's $19 plan covers the same shop, and below about 113 transactions its Pay As You Go plan costs less than ours. We don't win on price for small or seasonal shops.</p></section>
    </div></Pub>
  );
}

const Draft = () => <p className="note strong">Draft, needs review before launch.</p>;

export function Privacy() {
  return (
    <Pub narrow><div className="stack"><h1 className="bigh">Privacy</h1><Draft />
      <h2>What is stored</h2><p>Your email address, a scrambled form of your password that can't be turned back into the password, and what you record: recipes, materials, purchases, batches, sales and counts.</p>
      <h2>What is never stored</h2><p>Names, emails or addresses of your buyers. When you import a sales file, those columns are left out before anything leaves your browser. Notes are saved as you type them, so please keep buyer details out of them.</p>
      <h2>Cookies</h2><p>One cookie keeps you logged in. There is no advertising and no tracking. Unfinished imports and counts are kept in your own browser until you save or clear them.</p>
      <h2>Working without an account</h2><p>Your work is tied to a cookie in this browser. It is removed after 14 days without a visit. Create an account to keep it.</p>
      <h2>Taking it out and deleting it</h2><p>Settings has a download for each kind of record and one file with everything. Delete account removes your login and all your records right away.</p>
      <h2>Still to settle before launch</h2><p>Who runs the service, where it is hosted, how long backups last, and who to write to with a question.</p></div></Pub>
  );
}

export function Terms() {
  return (
    <Pub narrow><div className="stack"><h1 className="bigh">Terms</h1><Draft />
      <h2>What Benchtally is</h2><p>A tool for keeping records of what you make and sell, and for working out costs from them. The results depend on what you enter.</p>
      <h2>What it isn't</h2><p>Tax, legal or safety advice. The year-end page uses average cost. Whether that suits your tax return is a question for whoever prepares it. Benchtally doesn't check whether a recipe is safe to make or sell.</p>
      <h2>Paying</h2><p>$19 a month or $149 a year. You can cancel at any time and keep what you paid for until it ends. You can have the full amount back within 30 days of your first payment.</p>
      <h2>Your records</h2><p>They are yours. You can export or delete them on any plan. When a plan ends, extra recipes pause and nothing is deleted.</p>
      <h2>Still to settle before launch</h2><p>The company behind it, which country's law applies, and limits on liability.</p></div></Pub>
  );
}

export function NotFound() {
  useTitle('Page not found');
  return <Pub narrow><div className="stack"><h1 className="bigh">That page isn't here</h1><p>The address may be old or mistyped. Your records are not affected.</p><div className="row"><Link className="btn" to="/bench">Open my shop</Link><Link className="btn plain" to="/">Home page</Link></div></div></Pub>;
}
