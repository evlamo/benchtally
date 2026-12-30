import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { api } from '../api.ts';
import { LoadError, Loading, Mark, SaveError, TextField, useSave, useTitle, useToast } from '../parts/ui.tsx';
import { useStore } from '../store.tsx';

function Auth({ title, children, wide }: { title: string; children: ReactNode; wide?: boolean }) {
  useTitle(title);
  return <main className="auth mat"><Link to="/" className="logo"><Mark />Benchtally</Link><div className="sheet stack" style={wide ? { maxWidth: 720 } : {}}><h1>{title}</h1>{children}</div></main>;
}

/** Only ever goes to a page inside the app. */
const nextOf = (p: URLSearchParams): string => { const n = p.get('next') ?? ''; return /^\/[a-z]/i.test(n) ? n : '/bench'; };
const keep = (p: URLSearchParams): string => (p.get('next') ? `?next=${encodeURIComponent(p.get('next')!)}` : '');

export function Signup() {
  const { load, refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  const toast = useToast();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const state = load.status === 'ready' ? load.state : null;
  if (state?.user) return <Auth title="You are logged in"><p>This browser is already using an account.</p><div><Link className="btn" to={nextOf(params)}>Open my shop</Link></div></Auth>;
  const n = state && !state.shop.sample ? state.recipes.length : 0;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void save.run(async () => {
      await api.send('POST', '/signup', { email, password });
      const s = await refresh();
      if (n) toast('Account created. Everything you made is in it.');
      await go(params.get('next') ? nextOf(params) : s?.recipes.length ? '/bench' : '/start', { replace: true });
    });
  };
  const f = save.error?.field;
  return (
    <Auth title="Create an account">
      <p className="quiet">{n ? `Your ${n === 1 ? 'recipe comes' : `${n} recipes come`} with you.` : state?.shop.sample ? 'You start with an empty shop. The sample stays behind.' : 'Free for 3 recipes, with no order limit. No card.'}</p>
      <form className="stack" onSubmit={submit} noValidate>
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={f === 'email' ? save.error : null} />
        <TextField label="Password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint="At least 8 characters" error={f === 'password' ? save.error : null} />
        {f !== 'email' && f !== 'password' && <SaveError error={save.error} />}
        <button type="submit" className="btn" disabled={save.busy}>{save.busy ? 'Creating' : 'Create account'}</button>
      </form>
      <p className="small quiet">You can export everything or delete the account in Settings at any time, on any plan. See the <Link to="/privacy">privacy draft</Link> and <Link to="/terms">terms draft</Link>.</p>
      <p>Already have one? <Link to={`/login${keep(params)}`}>Log in</Link></p>
    </Auth>
  );
}

export function Login() {
  const { load, refresh } = useStore();
  const go = useNavigate();
  const save = useSave();
  const [params] = useSearchParams();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const state = load.status === 'ready' ? load.state : null;
  if (state?.user) return <Auth title="You are logged in"><p>This browser is already using an account.</p><div><Link className="btn" to={nextOf(params)}>Open my shop</Link></div></Auth>;
  const guest = state && !state.shop.sample && state.items.length > 0;
  const submit = (e: React.FormEvent) => { e.preventDefault(); void save.run(async () => { await api.send('POST', '/login', { email, password }); await refresh(); await go(nextOf(params), { replace: true }); }); };
  return (
    <Auth title="Log in">
      {guest && <p className="note">You have {state.recipes.length} recipe{state.recipes.length === 1 ? '' : 's'} here that no account holds yet. Logging in moves them over only if your account is still empty. If it isn't, they are left behind. To keep them, <a href="/api/export/recipes.csv" download>download them</a> or <Link to="/signup">create a new account</Link>.</p>}
      <form className="stack" onSubmit={submit} noValidate>
        <TextField label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} />
        <TextField label="Password" type="password" autoComplete="current-password" value={password} onChange={setPassword} />
        <SaveError error={save.error} />
        <button type="submit" className="btn" disabled={save.busy}>{save.busy ? 'Checking' : 'Log in'}</button>
      </form>
      <div className="between"><Link to="/reset">Forgot your password?</Link><Link to={`/signup${keep(params)}`}>Create an account</Link></div>
    </Auth>
  );
}

export function Reset() {
  const { load, refresh } = useStore();
  const [params] = useSearchParams();
  const token = params.get('token');
  const save = useSave();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [done, setDone] = useState(false);
  const local = load.status === 'none' ? load.local : load.status === 'ready' ? load.state.local : false;
  useEffect(() => { setDone(false); save.setError(null); }, [token]); // eslint-disable-line
  if (token) {
    return (
      <Auth title="Choose a new password">
        {done ? <><p>Your password is changed. You have been logged out everywhere.</p><div><Link to="/login" className="btn">Log in</Link></div></> : (
          <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void save.run(async () => { await api.send('POST', '/reset/confirm', { token, password }); await refresh(); setDone(true); }); }}>
            <TextField label="New password" type="password" autoComplete="new-password" value={password} onChange={setPassword} hint="At least 8 characters" />
            <SaveError error={save.error} />{save.error?.code === 'token' && <Link to="/reset">Ask for a new link</Link>}
            <button type="submit" className="btn" disabled={save.busy}>Save password</button></form>)}
      </Auth>);
  }
  return (
    <Auth title="Reset your password">
      {done ? <><p>If that email has an account, a link is on its way. It works for one hour.</p>{local && <p className="note">Local test mode sends no real email. <Link to="/local-mail">Open the local test mail</Link></p>}</> : (
        <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); void save.run(async () => { await api.send('POST', '/reset', { email }); setDone(true); }); }}>
          <TextField label="Email" type="email" autoComplete="email" value={email} onChange={setEmail} error={save.error?.field === 'email' || save.error?.field === '' ? save.error : null} />
          {save.error && save.error.field !== 'email' && save.error.field !== '' && <SaveError error={save.error} />}
          <button type="submit" className="btn" disabled={save.busy}>Send me a link</button></form>)}
      <Link to="/login">Back to log in</Link>
    </Auth>
  );
}

export function Mail() {
  const [mail, setMail] = useState<{ id: number; address: string; subject: string; body: string; link: string; created: number }[] | null>(null);
  const [fail, setFail] = useState('');
  const get = () => { setFail(''); api.get<{ mail: NonNullable<typeof mail> }>('/local/mail').then((r) => setMail(r.mail), (e) => setFail(e.message)); };
  useEffect(get, []);
  return (
    <Auth title="Local test mail" wide>
      <p className="note">This page exists only in local test mode. Nothing here was sent to anyone.</p>
      {fail ? <LoadError message={fail} retry={get} /> : !mail ? <Loading rows={2} /> : !mail.length ? <p>No mail yet. Ask for a password reset to see one here.</p> : (
        <ul className="rows">{mail.map((m) => <li key={m.id} className="stack-s" style={{ padding: '16px 0' }}><p className="strong">{m.subject}</p><p className="small quiet wrap-any">To {m.address}</p><p>{m.body}</p><p><Link to={m.link}>Choose a new password</Link></p></li>)}</ul>)}
    </Auth>
  );
}
