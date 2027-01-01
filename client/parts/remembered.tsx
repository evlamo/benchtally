import { useEffect, useState } from 'react';
import { Page } from './shell.tsx';

/** Each preview mounts once per file. Only its current attempt may apply choices. */
export function useRemembered(load: () => Promise<() => void>, back: () => void) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'reading' | 'failed' | 'ready'>('reading');
  useEffect(() => {
    let live = true;
    const fail = () => { if (live) setState('failed'); live = false; };
    const timer = setTimeout(fail, 15000);
    void load().then(apply => {
      if (!live) return;
      apply(); setState('ready');
    }).catch(fail).finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); };
  }, [attempt]); // eslint-disable-line
  if (state === 'ready') return null;
  return <Page title="Check your file" record={false}>
    <div className="sheet stack">
      {state === 'reading' ? <p role="status">Reading saved choices...</p> : <>
        <p role="alert">Could not read saved choices. Check this file before saving.</p>
        <div><button className="btn" type="button" onClick={() => { setState('reading'); setAttempt(n => n + 1); }}>Try again</button></div>
      </>}
      <div><button className="link" type="button" onClick={back}>Use another file</button></div>
    </div>
  </Page>;
}
