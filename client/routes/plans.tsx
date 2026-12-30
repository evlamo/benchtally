import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { FREE_RECIPES } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Page } from '../parts/shell.tsx';
import { count, dayText, LoadError, Loading, SaveError, useSave, useToast } from '../parts/ui.tsx';
import { eachText, useShop, viewRecipe } from '../store.tsx';

export const BACK_KEY = 'bt-back';
const backTo = (): string => { try { return sessionStorage.getItem(BACK_KEY) ?? '/bench'; } catch { return '/bench'; } };

/** Test mode strip, on every checkout step. */
const TestMode = () => <p className="strip" role="note" data-testid="test-mode">Local test mode. No card is charged.</p>;

export function Upgrade() {
  const s = useShop();
  const go = useNavigate();
  const save = useSave();
  const toast = useToast();
  const [interval, setInterval] = useState<'year' | 'month'>('year');
  const paused = s.recipes.filter((r) => r.status === 'paused').length;
  if (s.shop.sample) return <Page title="Plans" record={false}><div className="sheet stack measure"><p>This is the sample shop, where everything is switched on. Start your own shop to pick a plan.</p><div className="row"><Link className="btn" to="/start">Start my own shop</Link><Link className="link" to="/pricing">See the plans</Link></div></div></Page>;
  if (s.plan.tier === 'paid') return <Page title="Plans" record={false}><div className="sheet stack measure"><h2>You are on the paid plan</h2><p>Every recipe works, billed by the {s.plan.interval}. {s.plan.paidUntil && `Paid until ${dayText(s.plan.paidUntil)}.`}</p><div className="row"><Link className="btn" to={backTo()}>Back to my shop</Link><Link className="link" to="/settings#plan">Change or cancel</Link></div></div></Page>;
  const pay = () => save.run(async () => {
    const { id } = await api.send<{ id: string }>('POST', '/checkout', { interval });
    await go(`/checkout?id=${id}`);
  });
  const trial = () => save.run(async () => { await api.send('POST', '/trial'); await s.refresh(); toast('Your trial has started. Every recipe works.'); await go(backTo()); });
  return (
    <Page title="Plans" record={false}>
      <TestMode />
      {paused > 0 && <p className="measure">{count(paused, 'recipe is', 'recipes are')} paused. A plan wakes them all. Nothing you recorded has been lost.</p>}
      <div className="plans">
        <section className="sheet stack" aria-labelledby="free-h"><h2 id="free-h">Free</h2><p className="plan-price">$0</p>
          <ul className="ticks"><li>{FREE_RECIPES} working recipes</li><li>No order limit, automatic deduction included</li><li>Year-end records for what you track</li><li>Export and delete, always</li></ul>
          <p className="quiet">{s.plan.tier === 'trial' ? `You are on the free trial until ${dayText(s.plan.trialEnds!)}.` : 'You are on this plan now.'}</p></section>
        <section className="sheet stack" aria-labelledby="paid-h" style={{ borderColor: 'var(--mat)', borderWidth: 2 }}><h2 id="paid-h">Benchtally</h2>
          <fieldset className="choice"><legend className="sr">Pay by the year or the month</legend>
            <label><input type="radio" name="interval" checked={interval === 'year'} onChange={() => setInterval('year')} /><span><span className="plan-price">$149 a year</span><br /><span className="quiet">Works out to $12.42 a month</span></span></label>
            <label><input type="radio" name="interval" checked={interval === 'month'} onChange={() => setInterval('month')} /><span><span className="strong" style={{ fontSize: 20 }}>$19 a month</span></span></label></fieldset>
          <ul className="ticks"><li>Every recipe works</li><li>Still no order limit</li><li>Year-end records for everything</li><li>Full refund within 30 days of the first payment</li><li>Cancel in Settings and keep it until the paid time ends</li></ul>
          {s.user ? (
            <div className="row"><button type="button" className="btn" disabled={save.busy} onClick={pay}>Choose {interval === 'year' ? '$149 a year' : '$19 a month'}</button>
              {!s.plan.trialUsed && <button type="button" className="btn plain" disabled={save.busy} onClick={trial}>Try it free for 14 days</button>}</div>
          ) : (
            <div className="stack-s"><p>A plan needs an account to live in. Everything you have done so far comes with you.</p><div className="row"><Link className="btn" to="/signup?next=/upgrade">Create an account</Link><Link className="link" to="/login?next=/upgrade">Log in</Link></div></div>)}
          {!s.plan.trialUsed && <p className="small quiet">The trial takes no card, so it can't charge you. It works once. When it ends you go back to Free and choose which {FREE_RECIPES} recipes keep working.</p>}
          <SaveError error={save.error} />
        </section>
      </div>
      <div><Link to={backTo()} className="link">Back to where I was</Link></div>
    </Page>
  );
}

export function Checkout() {
  const s = useShop();
  const save = useSave();
  const [params] = useSearchParams();
  const id = params.get('id') ?? '';
  const [c, setC] = useState<{ interval: 'month' | 'year'; state: string } | null>(null);
  const [fail, setFail] = useState('');
  const [card, setCard] = useState<'paid' | 'declined'>('paid');
  const fetchIt = () => { setFail(''); api.get<{ interval: 'month' | 'year'; state: string }>(`/checkout/${id}`).then(setC, (e) => setFail(e.message)); };
  useEffect(fetchIt, [id]); // eslint-disable-line
  const pay = (e: React.FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      const r = await api.send<{ state: string }>('POST', `/checkout/${id}/complete`, { result: card });
      await s.refresh();
      setC((x) => (x ? { ...x, state: r.state } : x));
      window.scrollTo(0, 0);
    });
  };
  const price = c?.interval === 'month' ? '$19 a month' : '$149 a year';
  return (
    <Page title="Checkout" record={false}>
      <TestMode />
      {fail ? <div className="stack"><LoadError message={fail} retry={fetchIt} /><div><Link to="/upgrade" className="btn plain">Back to plans</Link></div></div> : !c ? <Loading rows={3} /> : c.state === 'paid' ? (
        <section className="sheet stack measure" data-testid="paid"><h2>Every recipe works now</h2><p>You are on Benchtally at {price}. This was a test, so no money moved and there is no receipt.</p>{s.plan.paidUntil && <p className="quiet">Runs until {dayText(s.plan.paidUntil)}. Cancel any time in Settings, and get a full refund within 30 days.</p>}<div className="row"><Link to={backTo()} className="btn">Back to where I was</Link><Link to="/settings#plan" className="link">See my plan</Link></div></section>
      ) : (
        <form className="sheet stack measure" onSubmit={pay}>
          <div className="between"><h2>Benchtally, every recipe</h2><span className="strong">{price}</span></div>
          {c.state === 'declined' && <p className="note bad" role="alert" data-testid="declined">The test card was declined. Nothing was charged and nothing in your shop changed. Try the other card, or go back.</p>}
          <fieldset className="choice"><legend className="label">Pick a pretend card</legend>
            <label><input type="radio" name="card" checked={card === 'paid'} onChange={() => setCard('paid')} /><span><span className="strong">Test card that works</span></span></label>
            <label><input type="radio" name="card" checked={card === 'declined'} onChange={() => setCard('declined')} /><span><span className="strong">Test card that is declined</span></span></label></fieldset>
          <p className="small quiet">There is no place to type a real card, because this build can't take one.</p>
          <SaveError error={save.error} />
          <div className="row"><button type="submit" className="btn" disabled={save.busy}>{save.busy ? 'Checking' : `Finish test payment`}</button><Link to="/upgrade" className="btn plain">Go back</Link></div>
        </form>)}
    </Page>
  );
}

export function Choose() {
  const s = useShop();
  const go = useNavigate();
  const save = useSave();
  const toast = useToast();
  const [ids, setIds] = useState<number[]>(() => s.recipes.filter((r) => r.status === 'working').slice(0, FREE_RECIPES).map((r) => r.id));
  if (s.plan.tier !== 'free') return <Page title="Working recipes" record={false}><p>Every recipe works on your plan, so there is nothing to choose.</p><div><Link className="btn" to="/recipes">See my recipes</Link></div></Page>;
  const go2 = () => save.run(async (key) => { await api.send('POST', '/recipes/choose', { ids }, key); await s.refresh(); toast('Saved. The rest are paused and stay readable.'); await go('/recipes'); });
  return (
    <Page title={`Choose ${FREE_RECIPES} recipes`} record={false}>
      <p className="measure">{s.plan.ended ? `Your ${s.plan.ended === 'trial' ? 'free trial' : 'plan'} has ended. For now the ones you sell most are working. ` : ''}Pick the {FREE_RECIPES} that should keep taking materials off the shelf. The rest pause. You can change this whenever you like, and all your history stays readable and exportable.</p>
      <fieldset className="sheet flush"><legend className="sr">Recipes</legend><ul className="rows">
        {s.recipes.map((r) => { const on = ids.includes(r.id); return <li key={r.id}><label className="check" style={{ padding: '14px 16px' }}><input type="checkbox" checked={on} disabled={!on && ids.length >= FREE_RECIPES} onChange={() => setIds(on ? ids.filter((x) => x !== r.id) : [...ids, r.id])} /><span className="between" style={{ flex: 1 }}><span className="strong wrap-any">{r.name}</span><span className="small quiet">{count(s.sold[r.productId] ?? 0, 'sold', 'sold')}, {eachText(viewRecipe(r, s, s.byId), s.$)}{viewRecipe(r, s, s.byId).costing.complete && ' each'}</span></span></label></li>; })}
      </ul></fieldset>
      <SaveError error={save.error} />
      <div className="savebar"><span className="strong" role="status">{ids.length} of {FREE_RECIPES} chosen</span><div className="row"><Link to="/upgrade" className="link">Keep them all with a plan</Link><button type="button" className="btn" disabled={save.busy} onClick={go2}>Keep these working</button></div></div>
    </Page>
  );
}
