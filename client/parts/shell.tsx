import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { api } from '../api.ts';
import { ShopProvider, useShop, useStore } from '../store.tsx';
import { RecordProvider, useRecord } from './record.tsx';
import { count, dayText, LoadError, LoadingPage, Mark, useSave, useTitle } from './ui.tsx';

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
  const { refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  const clear = () => save.run(async () => { await api.send('POST', '/sample/clear'); await refresh(); await go('/start'); });
  return <aside className="strip" aria-label="Sample shop"><span>Sample shop. Nothing here is real or yours.</span><button type="button" className="link" disabled={save.busy} onClick={clear}>Clear sample and start mine</button></aside>;
}

function PlanStrip() {
  const s = useShop();
  const paused = s.recipes.filter((r) => r.status === 'paused').length;
  if (s.shop.sample) return null;
  if (s.plan.ended) {
    return <aside className="strip" aria-label="Your plan"><span>{s.plan.ended === 'trial' ? 'Your free trial has ended.' : 'Your plan has ended.'} {paused ? `${count(paused, 'recipe is', 'recipes are')} paused. Nothing was deleted.` : 'You are on Free, and everything still works.'}</span><Link to="/choose" className="link">{paused ? 'Choose which 3 keep working' : 'See what changed'}</Link></aside>;
  }
  if (s.plan.tier === 'trial') return <aside className="strip calm" aria-label="Your plan"><span>Free trial until {dayText(s.plan.trialEnds!)}. No card on file, so it can't charge you.</span><Link to="/upgrade" className="link">See plans</Link></aside>;
  return null;
}

function ShopMenu() {
  const s = useShop();
  const { refresh } = useStore();
  const go = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const out = async () => { await api.send('POST', '/logout'); await go('/'); await refresh(); };
  return (
    <div className="shopmenu" ref={box}>
      <button type="button" className="iconbtn" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}><svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true"><path d="M0 2h22M0 8h22M0 14h22" stroke="currentColor" strokeWidth="2.4" /></svg></button>
      {open && (
        <div className="menu" onClick={() => setOpen(false)}>
          <div className="small quiet wrap-any" style={{ padding: '4px 12px' }}>{s.shop.name}{s.user ? `, ${s.user.email}` : ', not signed in'}</div>
          <Link to="/records">Year-end records</Link><Link to="/history">History</Link><Link to="/import">Import a spreadsheet</Link><Link to="/settings">Settings</Link>
          {s.user ? <button type="button" onClick={out}>Log out</button> : <><Link to="/signup">Create an account</Link><Link to="/login">Log in</Link></>}
        </div>)}
    </div>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const s = useShop();
  const { refresh } = useStore();
  const go = useNavigate();
  const loc = useLocation();
  const open = useRecord();
  const [title, setTitle] = useState('');
  const first = useRef(true);
  useEffect(() => {
    if (!/^\/(upgrade|checkout|choose)/.test(loc.pathname)) try { sessionStorage.setItem('bt-back', loc.pathname + loc.search); } catch { /* storage is off */ }
  }, [loc.pathname, loc.search]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [loc.pathname]);
  const out = async () => { await api.send('POST', '/logout'); await go('/'); await refresh(); };
  return (
    <TitleCtx.Provider value={setTitle}>
      <a href="#main" className="sr">Skip to the page</a>
      <div className="app">
        {s.shop.sample ? <SampleStrip /> : s.plan.ended || s.plan.tier === 'trial' ? <PlanStrip /> : <span hidden />}
        <header className="topbar mat"><Link to="/bench" aria-label="Benchtally, go to Bench" className="logo"><Mark size={24} /></Link><h1 className={title.length > 28 ? 'long' : undefined}>{title}</h1><ShopMenu /></header>
        <header className="rail mat">
          <Link to="/bench" className="logo"><Mark />Benchtally</Link>
          <nav aria-label="Main">{NAV.map(([to, name]) => <NavLink key={to} to={to}>{name}</NavLink>)}</nav>
          <div className="foot">
            <NavLink to="/settings" className="link">Settings</NavLink>
            {s.user ? <button type="button" className="link" onClick={out}>Log out</button> : <Link to="/signup" className="link">{s.shop.sample ? 'Create an account' : 'Save my work to an account'}</Link>}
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

/** Wraps every page that needs a shop. A visitor with no shop is sent to the first-run page. */
export function Signed({ children }: { children: ReactNode }) {
  const { load, refresh } = useStore();
  const go = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    if (load.status !== 'none') return;
    let had = false;
    try { had = localStorage.getItem('bt-account') === '1'; } catch { /* storage is off */ }
    void go(had ? `/login?next=${encodeURIComponent(loc.pathname + loc.search)}` : '/start', { replace: true });
  }, [load.status, go, loc.pathname, loc.search]);
  useEffect(() => {
    if (load.status === 'ready' && load.state.user) try { localStorage.setItem('bt-account', '1'); } catch { /* storage is off */ }
  }, [load]);
  if (load.status === 'error') return <main className="pub narrow stack"><Link to="/" className="logo">Benchtally</Link><LoadError message={load.message} retry={() => void refresh()} /></main>;
  if (load.status !== 'ready') return <LoadingPage />;
  return <ShopProvider state={load.state}><RecordProvider><Frame>{children}</Frame></RecordProvider></ShopProvider>;
}
