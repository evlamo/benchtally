import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { forgetTyping } from '../drafts.ts';
import { ShopProvider, useShop, useStore } from '../store.tsx';
import { RecordProvider, useRecord } from './record.tsx';
import { LoadError, LoadingPage, Mark, MoveOn, Said, useSave, useTitle, useWide } from './ui.tsx';

const NAV = [['/bench', 'Bench'], ['/recipes', 'Recipes'], ['/shelf', 'Shelf'], ['/sales', 'Sales'], ['/history', 'History'], ['/records', 'Year-end records']] as const;

const TitleCtx = createContext<(t: string) => void>(() => {});

/** Page heading and actions. On a phone the title moves into the green bar at the top. */
export function Page({ title, actions, children, record = true }: { title: string; actions?: ReactNode; children: ReactNode; record?: boolean }) {
  const set = useContext(TitleCtx);
  const open = useRecord();
  useTitle(title);
  useEffect(() => { set(title); }, [set, title]);
  return (
    <main className="main" id="main" tabIndex={-1}>
      <div className="pagehead">
        <h1 className="wrap-any">{title}</h1>
        <div className="row">{actions}{record && <button type="button" className="btn yellow" onClick={() => open.menu()}>Record</button>}</div>
      </div>
      {actions && <div className="phone-only row">{actions}</div>}
      {children}
    </main>
  );
}

function SampleStrip() {
  const { mine, shop } = useShop();
  const { refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  const clear = () => save.run(async () => { await api.send('POST', '/sample/clear'); forgetTyping(shop.mark); await go('/bench'); await refresh(); });
  return <aside className="strip" aria-label="Sample shop"><span>Sample shop. Everything here is made up.</span><button type="button" className="link" disabled={save.busy} onClick={clear}>{mine ? 'Back to my shop' : 'Start my own shop'}</button></aside>;
}

/** Another tab replaced, deleted or closed the shop on this page. What is on the page stays until the maker moves on. */
function GoneStrip() {
  const { gone } = useStore();
  return gone && <section className="strip" aria-label="Shop changed"><span>{gone.message}</span><MoveOn /></section>;
}

function ShopMenu() {
  const s = useShop();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="shopmenu" ref={box}>
      <button type="button" className="iconbtn" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}><svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true"><path d="M0 2h22M0 8h22M0 14h22" stroke="currentColor" strokeWidth="2.4" /></svg></button>
      {open && (
        <div className="menu" onClick={() => setOpen(false)}>
          <div className="small quiet wrap-any" style={{ padding: '4px 12px' }}>{s.shop.name}</div>
          <Link to="/records">Year-end records</Link><Link to="/history">History</Link><Link to="/import">Import a spreadsheet</Link><Link to="/settings">Settings</Link>
        </div>)}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const s = useShop();
  const loc = useLocation();
  const open = useRecord();
  const { gone } = useStore();
  const wide = useWide();
  const [title, setTitle] = useState('');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [loc.pathname]);
  return (
    <TitleCtx.Provider value={setTitle}>
      <a href="#main" className="sr">Skip to the page</a>
      <div className="app">
        {gone ? <GoneStrip /> : s.shop.sample ? <SampleStrip /> : <span hidden />}
        <header className="topbar mat"><Link to="/bench" aria-label="Benchtally, go to Bench" className="logo"><Mark size={24} /></Link><div className="titlebox"><h1 className={title.length > 28 ? 'long' : undefined}>{title}</h1>{!wide && <Said />}</div><ShopMenu /></header>
        <header className="rail mat">
          <Link to="/bench" className="logo"><Mark />Benchtally</Link>
          <nav aria-label="Main">{NAV.map(([to, name]) => <NavLink key={to} to={to}>{name}</NavLink>)}</nav>
          {wide && <Said />}
          <div className="foot">
            <NavLink to="/settings">Settings</NavLink>
          </div>
        </header>
        {children}
      </div>
      <nav className="bottom" aria-label="Main">
        <NavLink to="/bench">Bench</NavLink><NavLink to="/recipes">Recipes</NavLink>
        <button type="button" className="rec" onClick={() => open.menu()}>Record</button>
        <NavLink to="/shelf">Shelf</NavLink><NavLink to="/sales">Sales</NavLink>
      </nav>
    </TitleCtx.Provider>
  );
}

/** Wraps every page that needs a shop. A visitor with no shop is sent to the first page. */
export function Inner({ children }: { children: ReactNode }) {
  const { load, refresh } = useStore();
  const go = useNavigate();
  useEffect(() => { if (load.status === 'none') void go('/start', { replace: true }); }, [load.status, go]);
  if (load.status === 'error') return <main className="pub narrow stack"><Link to="/" className="logo">Benchtally</Link><LoadError message={load.message} retry={() => void refresh()} /></main>;
  if (load.status !== 'ready') return <LoadingPage />;
  // A form that was open for one shop never stays open for another.
  return <ShopProvider key={load.state.shop.mark} state={load.state}><RecordProvider><Frame>{children}</Frame></RecordProvider></ShopProvider>;
}
