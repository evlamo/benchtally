import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { CURRENCIES, parseMoney, parseNumber, plain, type Currency } from '../../shared/money.ts';
import { UNITS, unitsOf, type Dim } from '../../shared/units.ts';
import { ApiFail, newKey } from '../api.ts';

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <g stroke="#FFD02E" strokeWidth="3.2" fill="none"><path d="M6 27V6M13 27V11M20 27V6M27 27V11" /><path d="M2 23 31 9" /></g>
    </svg>
  );
}

// Fields

/** What is wrong with a field. One found on saving, by a form or by the records, goes away as soon as the field is changed. */
export type Problem = string | { message: string } | null | undefined;
/** The message to show now. Refusing the same value again brings the same words back. */
function useProblem(error: Problem, value: string): string | null {
  const [at, setAt] = useState({ error, value });
  if (at.error !== error) setAt({ error, value });
  if (!error || typeof error === 'string') return error || null;
  return at.error !== error || at.value === value ? error.message : null;
}

interface FieldProps { label: string; value: string; hint?: ReactNode; error?: Problem; children: (p: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => ReactNode; hideLabel?: boolean }
function Field({ label, value, hint, error: problem, children, hideLabel }: FieldProps) {
  const id = useId();
  const error = useProblem(problem, value);
  const describedby = [hint ? `${id}-h` : '', error ? `${id}-e` : ''].filter(Boolean).join(' ');
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr' : ''}>{label}</label>
      {children({ id, ...(error ? { 'aria-invalid': true as const } : {}), ...(describedby ? { 'aria-describedby': describedby } : {}) })}
      {hint && <div className="hint" id={`${id}-h`}>{hint}</div>}
      {error && <div className="err" id={`${id}-e`}>{error}</div>}
    </div>
  );
}

interface TextProps { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; error?: Problem; hideLabel?: boolean; type?: 'text' | 'email' | 'password' | 'date' | 'search'; autoComplete?: string; autoFocus?: boolean; max?: string; placeholder?: string; list?: string }
export function TextField({ label, value, onChange, hint, error, hideLabel, type = 'text', ...rest }: TextProps) {
  return <Field label={label} value={value} hint={hint} error={error} {...(hideLabel ? { hideLabel } : {})}>{(p) => <input {...p} type={type} value={value} onChange={(e) => onChange(e.target.value)} {...rest} />}</Field>;
}

/** A number typed as text, so a phone shows its number pad and nothing is changed while typing. */
export function NumField({ label, value, onChange, hint, error, hideLabel, before, after, big }: { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; error?: Problem; hideLabel?: boolean; before?: string; after?: string; big?: boolean }) {
  return (
    <Field label={label} value={value} hint={hint} error={error} {...(hideLabel ? { hideLabel } : {})}>
      {(p) => {
        const input = <input {...p} type="text" inputMode="decimal" autoComplete="off" className={`num${big ? ' big' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()} />;
        return before || after ? <div className={`affix${after ? ' end' : ''}${before && before.length > 1 ? ' wide' : ''}`}>{before && <span aria-hidden="true">{before}</span>}{input}{after && <span className="after" aria-hidden="true">{after}</span>}</div> : input;
      }}
    </Field>
  );
}
export const MoneyField = ({ currency, ...p }: Parameters<typeof NumField>[0] & { currency: Currency }) => <NumField {...p} before={CURRENCIES[currency]} />;

export function SelectField({ label, value, onChange, hint, error, hideLabel, children }: { label: string; value: string; onChange: (v: string) => void; hint?: ReactNode; error?: Problem; hideLabel?: boolean; children: ReactNode }) {
  return <Field label={label} value={value} hint={hint} error={error} {...(hideLabel ? { hideLabel } : {})}>{(p) => <select {...p} value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>}</Field>;
}

/** The cross on every button that removes a line or closes something. */
export const Cross = ({ size = 14 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden="true"><path d="M2 2l14 14M16 2 2 16" stroke="currentColor" strokeWidth="2.4" /></svg>;

const DIM_TITLE: Record<Dim, string> = { weight: 'Weight', volume: 'Volume', length: 'Length', count: 'Pieces' };
export function UnitSelect({ label, value, onChange, dims, hideLabel, error }: { label: string; value: string; onChange: (v: string) => void; dims?: Dim[]; hideLabel?: boolean; error?: Problem }) {
  const kinds = dims ?? (['weight', 'volume', 'length', 'count'] as Dim[]);
  return (
    <SelectField label={label} value={value} onChange={onChange} error={error} {...(hideLabel ? { hideLabel } : {})}>
      {!UNITS.some((x) => x.id === value) && <option value="">Pick a unit</option>}
      {kinds.map((d) => <optgroup key={d} label={DIM_TITLE[d]}>{unitsOf(d).map((x) => <option key={x.id} value={x.id}>{x.id === 'each' ? 'pieces' : x.many}</option>)}</optgroup>)}
    </SelectField>
  );
}

/** What a field holds while it is being typed in. A figure below zero counts as nothing, so no sum is ever shown with it. */
export const inField = (text: string): number | null => { const n = parseMoney(text); return n !== null && n >= 0 ? n : null; };

/** Reads a typed number, or explains what is wrong with it. An empty field gives `blank`. */
export function readNumber(text: string, what: string, opts: { blank?: number | null; min?: number; whole?: boolean; money?: boolean } = {}): { value: number | null; error: string | null } {
  if (!text.trim()) return opts.blank !== undefined ? { value: opts.blank, error: null } : { value: null, error: `Enter ${what}.` };
  const n = opts.money ? parseMoney(text) : parseNumber(text);
  if (n === null && /^\s*\d{10,}\s*$/.test(text)) return { value: null, error: 'That number is too large.' };
  if (n === null) return { value: null, error: `"${text.slice(0, 20)}" isn't a number. Use digits, like 12.50.` };
  if (n < 0) return { value: null, error: "This can't be less than 0." };
  if (opts.min !== undefined && n < opts.min) return { value: null, error: `This needs to be ${opts.min === 1 ? 'more than 0' : `at least ${plain(opts.min)}`}.` };
  if (opts.whole && n % 1_000_000 !== 0) return { value: null, error: 'Use a whole number.' };
  if (n > 9_000_000_000_000) return { value: null, error: 'That number is too large.' };
  return { value: opts.whole ? n / 1_000_000 : n, error: null };
}

/** Goes to the first field that needs fixing, in the open dialog when there is one. */
export function toFirstError(form?: Element) {
  const root = form ?? [...document.querySelectorAll('dialog[open]')].at(-1) ?? document;
  const el = root.querySelector<HTMLElement>('[aria-invalid]');
  el?.focus({ preventScroll: true });
  (el?.closest('.field') ?? el)?.scrollIntoView({ block: 'center' });
}
/** The messages beside the fields of one form. `refuse` shows them, goes to the first, and is true when there were any. */
export function useErrors() {
  const [errors, setErrors] = useState<Record<string, { message: string }>>({});
  const refuse = useCallback((bad: Record<string, string>, form?: Element): boolean => {
    setErrors(Object.fromEntries(Object.entries(bad).map(([k, message]) => [k, { message }])));
    if (!Object.keys(bad).length) return false;
    // After the fields have been drawn again, some of them for the first time.
    setTimeout(() => toFirstError(form), 0);
    return true;
  }, []);
  return { errors, refuse };
}

// Dialogs

/**
 * On a phone, Back is a natural way to close a sheet. An open dialog therefore has an entry of its own in the
 * browser's history: Back uses that one up, and the page behind stays where it is.
 */
const openDialogs: { back: () => void }[] = [];
const spot = () => history.state as { key?: string; dialog?: true } | null;
let here = spot();
const addSpot = () => { if (!spot()?.dialog) history.pushState({ ...spot(), dialog: true }, ''); here = spot(); };
addEventListener('popstate', () => {
  const left = here; here = spot();
  const top = openDialogs.at(-1);
  if (top) { if (!here?.dialog) { top.back(); setTimeout(() => { if (openDialogs.length) addSpot(); }, 0); } return; }
  // A dialog closed by its own buttons leaves its entry behind. Going back from there should not take a second press.
  if (left?.dialog && !here?.dialog && left.key === here?.key) history.back();
});
/** Keeps track of where the browser is when a link or a save moves on. */
export function BackKeeper() { const at = useLocation(); useEffect(() => { here = spot(); }, [at]); return null; }

export function Dialog({ title, onClose, children, foot, wide }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const id = useId();
  const typed = useRef(false); const [asking, setAsking] = useState(false); const stay = useRef<HTMLButtonElement>(null);
  const back = useRef(() => {});
  useEffect(() => { back.current = () => { if (typed.current) setAsking(true); else onClose(); }; });
  useEffect(() => { if (asking) stay.current?.focus(); }, [asking]);
  useEffect(() => {
    const me = { back: () => back.current() };
    openDialogs.push(me); addSpot();
    return () => { openDialogs.splice(openDialogs.indexOf(me), 1); };
  }, []);
  // A tap beside a dialog closes it, unless it has fields: a slip must never throw typing away.
  // A press that starts inside and ends outside also arrives as a click on the dialog, so both ends are checked.
  const beside = (e: React.MouseEvent) => { if (e.target === ref.current && outside.current && !ref.current.querySelector('input, select, textarea')) onClose(); };
  useEffect(() => {
    const el = ref.current!;
    const from = document.activeElement as HTMLElement | null;
    if (!el.open) el.showModal();
    return () => { el.close(); if (from?.isConnected) from.focus(); };
  }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onInput={() => { typed.current = true; }} onCancel={(e) => { e.preventDefault(); onClose(); }} onPointerDown={(e) => { outside.current = e.target === ref.current; }} onClick={beside}>
      <div className="dlg">
        <div className="dlg-head"><h2 id={id} tabIndex={-1}>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Cross size={18} /></button></div>
        {children}
        {asking
          ? <div key="ask" className="dlg-foot" role="group" aria-labelledby={`${id}-ask`}><p className="strong" id={`${id}-ask`} style={{ flexBasis: '100%' }}>Close without saving what you typed?</p><button type="button" className="btn" ref={stay} aria-describedby={`${id}-ask`} onClick={() => { setAsking(false); setTimeout(() => ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus(), 0); }}>Keep typing</button><button type="button" className="btn plain" onClick={onClose}>Throw it away</button></div>
          : foot && <div className="dlg-foot">{foot}</div>}
      </div>
    </dialog>
  );
}

export interface Step { label: string; work?: string; value?: string; strong?: boolean }
/** "Show the math": the inputs and steps behind one number. */
export function MathButton({ title, steps, intro, text = 'Show the math' }: { title: string; steps: Step[]; intro?: string; text?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link small" onClick={() => setOpen(true)} aria-label={text === 'Show the math' ? `Show the math: ${title}` : text}>{text}</button>
      {open && (
        <Dialog title={title} onClose={() => setOpen(false)}>
          {intro && <p className="quiet">{intro}</p>}
          <table><thead className="sr"><tr><th>Step</th><th>Amount</th></tr></thead><tbody>
            {steps.map((s, i) => (
              <tr key={i}><th scope="row" className={s.strong ? 'strong' : ''}>{s.label}{s.work && <div className="small quiet num wrap-any">{s.work}</div>}</th><td className={`right num nowrap${s.strong ? ' strong' : ''}`}>{s.value}</td></tr>))}
          </tbody></table>
        </Dialog>)}
    </>
  );
}

// Confirmations

interface ToastItem { id: number; text: ReactNode; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(text: ReactNode, action?: ToastItem['action']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastItem[]>([]);
  const drop = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const add = useCallback((text: ReactNode, action?: ToastItem['action']) => {
    const id = Date.now() + Math.random();
    // The same message again takes the place of the first. One with an action stays, since each undoes its own thing.
    setList((l) => [...l.filter((t) => t.action || t.text !== text).slice(-1), { id, text, ...(action ? { action } : {}) }]);
    setTimeout(() => drop(id), action ? 14000 : 7000);
  }, [drop]);
  return (
    <ToastCtx.Provider value={add}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {list.map((t) => (
          <div className="toast" key={t.id}>
            <svg width="22" height="24" viewBox="0 0 22 24" aria-hidden="true"><path d="M5 21V4M11 21V4M17 21V4" stroke="#FFD02E" strokeWidth="3" fill="none" /></svg>
            <div className="grow">{t.text}</div>
            {t.action && <button type="button" className="link" onClick={() => { t.action!.run(); drop(t.id); }}>{t.action.label}</button>}
            <button type="button" className="iconbtn" aria-label="Dismiss" onClick={() => drop(t.id)}><Cross /></button>
          </div>))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Runs one save at a time, keeps the same one-time key until it works, and turns a failure into a sentence. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiFail | null>(null);
  const running = useRef(false);
  const key = useRef(newKey());
  const run = useCallback(async <T,>(fn: (key: string) => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true; setBusy(true); setError(null);
    try { const out = await fn(key.current); key.current = newKey(); return out; }
    catch (e) { setError(e instanceof ApiFail ? e : new ApiFail('client', "That didn't work. Your numbers are still here. Try again.")); return undefined; }
    finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

export function SaveError({ error }: { error: ApiFail | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) ref.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  return <div role="alert" className="alert" ref={ref}>{error && <p className="note bad">{error.message}</p>}</div>;
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty mat"><p>{children}</p>{action}</div>;
}

export const LoadingPage = () => <main className="pub narrow"><h1 className="sr">Loading</h1><Loading /></main>;
export const Loading = ({ rows = 5 }: { rows?: number }) => <div className="sheet flush" role="status" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div className="skeleton" key={i} />)}</div>;

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div className="note bad stack-s" role="alert"><p>{message}</p><div><button type="button" className="btn plain small" onClick={retry}>Try again</button></div></div>;
}

export function useTitle(title: string) {
  useEffect(() => { document.title = title.includes('Benchtally') ? title : `${title} | Benchtally`; }, [title]);
}

const LONG = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayText = (d: string, short = false): string => (short && d.slice(0, 4) === String(new Date().getFullYear()) ? SHORT : LONG).format(new Date(`${d}T00:00:00Z`));
export const monthText = (m: string): string => MONTH.format(new Date(`${m}-01T00:00:00Z`));
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
