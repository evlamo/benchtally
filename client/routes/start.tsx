import { Link } from 'react-router';
import { PubFoot, PubHead, useEnter } from '../parts/pub.tsx';
import { count, SaveError, useTitle } from '../parts/ui.tsx';
import { useStore } from '../store.tsx';
import { PasteBox } from '../parts/paste.tsx';

export function Start() {
  useTitle('Start');
  const { load } = useStore();
  const enter = useEnter();
  const s = load.status === 'ready' ? load.state : null;
  const mine = s && !s.shop.sample ? s.recipes.length : 0;
  return (
    <>
      <PubHead />
      <main id="main" tabIndex={-1} className="pub stack-l" style={{ maxWidth: 980 }}>
        <div className="stack-s"><h1>Start with what you already have</h1><p className="measure">{s?.user ? '' : 'No account needed yet. '}Paste the sheet you use now, even if it is a mess. You check everything before it is saved.</p>
          {mine > 0 && <p><Link to="/bench">Go back to my shop</Link>, with {count(mine, 'recipe')}.</p>}{s?.shop.sample && <p className="quiet">Starting your own shop clears the sample.</p>}</div>
        <section className="sheet"><PasteBox onText={enter.paste} /></section>
        <SaveError error={enter.save.error} />
        <ul className="rows sheet flush">
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={() => enter.to('/recipes/new')}><span className="name">Type one recipe</span><span className="small quiet">Best if you have only a few products, or no spreadsheet</span></button></li>
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={enter.sample}><span className="name">Look around a sample shop</span><span className="small quiet">Five made-up products and three months of made-up sales</span></button></li>
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={() => enter.to('/records')}><span className="name">I only need my year-end number</span><span className="small quiet">Works from four totals, without any recipes</span></button></li>
        </ul>
      </main>
      <PubFoot />
    </>
  );
}
