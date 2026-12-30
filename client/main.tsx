import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import '@fontsource-variable/atkinson-hyperlegible-mono/index.css';
import './styles.css';
import { Component, lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { BackKeeper, LoadingPage, ToastProvider } from './parts/ui.tsx';
import { StoreProvider } from './store.tsx';
import { Calculator } from './routes/calculator.tsx';
import { Privacy } from './routes/public.tsx';
import { Home, Start } from './routes/start.tsx';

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
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <BackKeeper />
        <StoreProvider><ToastProvider>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/calculator" element={<Calculator />} />
            <Route path="/calculator/:craft" element={<Calculator />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/start" element={<Start />} />
            <Route path="*" element={<Suspense fallback={<LoadingPage />}><Inside /></Suspense>} />
          </Routes>
        </ToastProvider></StoreProvider>
      </BrowserRouter>
    </Guard>
  </StrictMode>,
);
