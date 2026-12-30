import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router';
import { OpenBackup } from '../parts/backup.tsx';
import { PubFoot, PubHead, useEnter } from '../parts/pub.tsx';
import { count, LoadingPage, Said, SaveError, useTitle } from '../parts/ui.tsx';
import { useStore } from '../store.tsx';
import { PasteBox } from '../parts/paste.tsx';

/** The address people keep. It opens their shop, or the first page when there is none. */
export function Home() {
  const { load } = useStore();
  // Once shown, the first page stays put: it makes the shop itself, then goes where the person asked.
  const [first, setFirst] = useState(load.status === 'none');
  useEffect(() => { if (load.status === 'none') setFirst(true); }, [load.status]);
  if (first || load.status === 'none') return <Start />;
  return load.status === 'loading' ? <LoadingPage /> : <Navigate to="/bench" replace />;
}

export function Start() {
  useTitle('Benchtally: know what every product really pays you');
  const { load } = useStore();
  const enter = useEnter();
  const s = load.status === 'ready' ? load.state : null;
  const mine = s && !s.shop.sample ? s.recipes.length : 0;
  return (
    <>
      <PubHead />
      <main id="main" tabIndex={-1} className="pub stack-l" style={{ maxWidth: 980 }}>
        <div className="stack-s"><h1>Know what every product really pays you</h1><p className="measure strong">See which product pays you best for an hour of work.</p><p className="measure">For people who make things in small batches and sell them. Paste your recipe spreadsheet, even a messy one, and check everything before it is saved. It all stays in this browser.</p>
          {mine > 0 && <p><Link to="/bench">Go back to my shop</Link>, with {count(mine, 'recipe')}.</p>}</div>
        <section className="sheet"><PasteBox onText={enter.paste} /></section>
        <SaveError error={enter.save.error} /><Said />
        <ul className="rows sheet flush ways">
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={enter.sample}><span className="name">Look around a sample shop</span><span className="small quiet">Five made-up products, ranked by what an hour pays, with three months of made-up sales</span></button></li>
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={() => enter.to('/recipes/new')}><span className="name">Type one recipe</span><span className="small quiet">If you have no spreadsheet</span></button></li>
          <li><button type="button" className="rowlink" disabled={enter.save.busy} onClick={() => enter.to('/records')}><span className="name">I only need my year-end number</span><span className="small quiet">Cost of goods from four totals, no recipes</span></button></li>
          <li><OpenBackup row /></li>
        </ul>
      </main>
      <PubFoot />
    </>
  );
}
