import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource-variable/atkinson-hyperlegible-mono/index.css';
import './styles.css';
import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { BackKeeper, LoadingPage, ToastProvider } from './parts/ui.tsx';
import { StoreProvider } from './store.tsx';
import { Login, Mail, Reset, Signup } from './routes/account.tsx';
import { Calculator } from './routes/calculator.tsx';
import { Landing } from './routes/landing.tsx';
import { Compare, Pricing, Privacy, Terms } from './routes/public.tsx';
import { Start } from './routes/start.tsx';

const Inside = lazy(() => import('./routes/inside.tsx'));

class Guard extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  override render() {
    if (!this.state.broken) return this.props.children;
    return <main className="pub narrow stack"><h1>This page stopped working</h1><p>Everything you saved is safe. Reload to carry on.</p><div><button type="button" className="btn" onClick={() => location.reload()}>Reload</button></div></main>;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Guard>
      <BrowserRouter>
        <BackKeeper />
        <StoreProvider><ToastProvider>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/calculator" element={<Calculator />} />
            <Route path="/calculator/:craft" element={<Calculator />} />
            <Route path="/compare" element={<Compare />} />
            <Route path="/pricing" element={<Pricing />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/login" element={<Login />} />
            <Route path="/reset" element={<Reset />} />
            <Route path="/local-mail" element={<Mail />} />
            <Route path="/start" element={<Start />} />
            <Route path="*" element={<Suspense fallback={<LoadingPage />}><Inside /></Suspense>} />
          </Routes>
        </ToastProvider></StoreProvider>
      </BrowserRouter>
    </Guard>
  </StrictMode>,
);
