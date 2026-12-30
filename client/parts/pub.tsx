import type { ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PAGES } from '../../shared/pages.ts';
import { api } from '../api.ts';
import { PASTE_KEY } from './paste.tsx';
import { useStore } from '../store.tsx';
import { Mark, useSave, useTitle } from './ui.tsx';

export function PubHead() {
  const { load } = useStore();
  const has = load.status === 'ready';
  return (
    <header className="mat"><a href="#main" className="sr">Skip to the page</a><div className="pub-head">
      <Link to="/" className="logo"><Mark />Benchtally</Link>
      <nav aria-label="Site"><Link to="/calculator">Calculator</Link><Link to="/pricing">Plans</Link><Link to="/compare">Compare</Link>{has ? <Link to="/bench">{load.state.shop.sample ? 'Open the sample' : 'Open my shop'}</Link> : <Link to="/login">Log in</Link>}</nav>
    </div></header>
  );
}

export function PubFoot() {
  return (
    <footer className="mat pub-foot no-print"><div>
      <nav aria-label="More pages"><Link to="/calculator/soap">Soap calculator</Link><Link to="/calculator/candles">Candle calculator</Link><Link to="/calculator/jewelry">Jewelry calculator</Link><Link to="/compare">Compare</Link><Link to="/pricing">Plans</Link><Link to="/privacy">Privacy draft</Link><Link to="/terms">Terms draft</Link></nav>
      <p className="small" style={{ color: 'var(--mat-text)' }}>Benchtally is new and has no customers yet. It keeps records. It does not give tax advice.</p>
    </div></footer>
  );
}

export function Pub({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const { pathname } = useLocation();
  useTitle(PAGES[pathname]?.title ?? 'Benchtally');
  return <><PubHead /><main id="main" tabIndex={-1} className={`pub${narrow ? ' narrow' : ''}`}>{children}</main><PubFoot /></>;
}

/** The two ways into the app without an account. */
export function useEnter() {
  const { mine, ensure, refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  return {
    save,
    paste: (text: string) => save.run(async () => {
      await mine();
      try { localStorage.setItem(PASTE_KEY, text); } catch { /* storage is off, so the paste box opens empty */ }
      await go('/import');
    }),
    sample: () => save.run(async () => { await api.send('POST', '/sample'); await refresh(); await go('/bench'); }),
    to: (path: string) => save.run(async () => { await mine(); await go(path); }),
    ensure,
  };
}
