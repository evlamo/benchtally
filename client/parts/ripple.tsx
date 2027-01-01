import { useNavigate } from 'react-router';
import { priceFor } from '../../shared/recipe.ts';
import type { State } from '../../shared/types.ts';
import { perHourText, viewRecipe, type Shop, type View } from '../store.tsx';
import { count, Dialog } from './ui.tsx';

export interface NewCost { name: string; before: string; after: string; payBefore: string; payAfter: string; charge: string | null }

/** Every recipe as it stands, to compare with after a price has changed. */
export const costsNow = (s: Shop): Map<number, View> => new Map(s.recipes.map((r) => [r.id, viewRecipe(r, s, s.byId)]));

/** The recipes that cost something else since then, whichever way the price came in. */
export const newCosts = (before: Map<number, View>, next: State, s: Shop): NewCost[] => next.recipes.flatMap((r) => {
  const b = before.get(r.id); const a = viewRecipe(r, next);
  // A higher cost can be earned back. This is the price that pays the same an hour as before.
  const same = b?.pay?.perHour != null && a.pay?.batchMinutes && a.pay.perHour! < b.pay.perHour && b.pay.perHour > 0 ? priceFor(a.costing.each, a.fee, r.postage, a.pay.batchMinutes, b.pay.perHour, r.makes)?.price ?? null : null;
  return b && b.costing.complete && a.costing.complete && s.$(b.costing.each, true) !== s.$(a.costing.each, true)
    ? [{ name: r.name, before: s.$(b.costing.each, true), after: s.$(a.costing.each, true), payBefore: b.pay ? perHourText(b.pay.perHour, s.shop.currency) : '', payAfter: a.pay ? perHourText(a.pay.perHour, s.shop.currency) : '', charge: same !== null && same > r.price! ? `Sells for ${s.$(r.price!)}. Charge ${s.$(same)} to earn what you did before.` : null }] : [];
});

export function Ripple({ list, onClose }: { list: NewCost[]; onClose: () => void }) {
  const go = useNavigate();
  return (
    <Dialog key="after" title="What the new price changes" onClose={onClose} foot={<><button type="button" className="btn" onClick={onClose}>Done</button><button type="button" className="btn plain" onClick={() => { onClose(); void go('/recipes/prices'); }}>Look at my prices</button></>}>
      <p>{count(list.length, 'recipe costs', 'recipes cost')} something different to make now.</p>
      <table data-testid="ripple"><thead><tr><th>Recipe</th><th className="right">Materials for each</th><th className="right">Pay per hour</th></tr></thead><tbody>
        {list.map((r) => <tr key={r.name}><th scope="row" className="wrap-any">{r.name}{r.charge && <><br /><span className="small quiet" style={{ fontWeight: 400 }}>{r.charge}</span></>}</th><td className="right num"><span className="quiet">{r.before}</span> to <span className="strong">{r.after}</span></td><td className="right num"><span className="quiet">{r.payBefore.replace(' an hour', '')}</span>{r.payBefore && ' to '}<span className="strong">{r.payAfter.replace(' an hour', '')}</span></td></tr>)}
      </tbody></table>
    </Dialog>
  );
}
