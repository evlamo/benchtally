import { useEffect, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { PAGES } from '../../shared/pages.ts';
import { api } from '../api.ts';
import { PASTE_KEY, PASTE_NUMERIC } from './paste.tsx';
import type { Numeric } from '../../shared/import/grid.ts';
import { useStore } from '../store.tsx';
import { Mark, useSave, useTitle } from './ui.tsx';

export function PubHead() {
  const { load, gone, moveOn } = useStore();
  // Nothing on these pages belongs to one shop, so there is nothing to explain.
  useEffect(() => { if (gone) void moveOn(); }, [gone, moveOn]);
  return (
    <header className="mat"><a href="#main" className="sr">Skip to the page</a><div className="pub-head">
      <Link to="/" className="logo"><Mark />Benchtally</Link>
      <nav aria-label="Site"><Link to="/calculator">Calculator</Link>{load.status === 'ready' && <Link to="/bench">{load.state.shop.sample ? 'Sample shop' : 'My shop'}</Link>}</nav>
    </div></header>
  );
}

export function PubFoot() {
  return (
    <footer className="mat pub-foot no-print"><div>
      <nav aria-label="More pages"><Link to="/calculator/soap">Soap calculator</Link><Link to="/calculator/candles">Candle calculator</Link><Link to="/calculator/jewelry">Jewelry calculator</Link><Link to="/privacy">Privacy</Link><a href="https://github.com/evlamo/benchtally">Source code</a></nav>
      <p className="small" style={{ color: 'var(--mat-text)' }}>Free and open source. For records, not tax advice.</p>
    </div></footer>
  );
}

export function Pub({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  const { pathname } = useLocation();
  useTitle(PAGES[pathname.replace(/(.)\/$/, '$1')]?.title ?? 'Benchtally');
  return <><PubHead /><main id="main" tabIndex={-1} className={`pub${narrow ? ' narrow' : ''}`}>{children}</main><PubFoot /></>;
}

/** The ways into the app from the pages in front of it. */
export function useEnter() {
  const { mine, refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  return {
    save,
    paste: (text: string, numeric?: Numeric) => save.run(async () => {
      await mine();
      try { sessionStorage.removeItem(PASTE_NUMERIC); sessionStorage.setItem(PASTE_KEY, text); if (numeric) sessionStorage.setItem(PASTE_NUMERIC, JSON.stringify(numeric)); } catch { /* storage is off, so the paste box opens empty */ }
      await go('/import');
    }),
    sample: () => save.run(async () => { await api.send('POST', '/sample'); await refresh(); await go('/bench'); }),
    to: (path: string) => save.run(async () => { await mine(); await go(path); }),
  };
}
