import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { longDay } from '../../shared/edit.ts';
import { CURRENCIES, parseMoney, parseNumber, plain, type Currency } from '../../shared/money.ts';
import { UNITS, unitsOf, type Dim } from '../../shared/units.ts';
import { ApiFail, isGone, newKey, type Side } from '../api.ts';
import { showing } from '../desk.ts';
import { useStore } from '../store.tsx';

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

const BackOut = createContext<() => void>(() => {});
/** The way out of a dialog with fields. Like Escape, the cross and Back, it asks first when something was typed. */
export const Cancel = () => <button type="button" className="btn plain" onClick={useContext(BackOut)}>Cancel</button>;

/** `loose` is for a dialog whose fields hold nothing worth keeping: it closes without asking. */
export function Dialog({ title, onClose, children, foot, wide, loose }: { title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean; loose?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const outside = useRef(false);
  const id = useId();
  const typed = useRef(false); const [asking, setAsking] = useState(false); const stay = useRef<HTMLButtonElement>(null);
  const back = useRef(() => {});
  const out = () => { if (typed.current && !loose) setAsking(true); else onClose(); };
  useEffect(() => { back.current = out; });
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
  // A browser may close a dialog on a second Escape whatever the page says. It is opened again: only `onClose` of the caller ends it.
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onInput={() => { typed.current = true; }} onCancel={(e) => { e.preventDefault(); out(); }} onClose={() => { if (!ref.current!.open) ref.current!.showModal(); }} onPointerDown={(e) => { outside.current = e.target === ref.current; }} onClick={beside}>
      <div className="dlg">
        <div className="dlg-head"><h2 id={id} tabIndex={-1}>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={out}><Cross size={18} /></button></div>
        {children}
        {asking
          ? <div key="ask" className="dlg-foot" role="group" aria-labelledby={`${id}-ask`}><p className="strong" id={`${id}-ask`} style={{ flexBasis: '100%' }}>Close without saving what you typed?</p><button type="button" className="btn" ref={stay} aria-describedby={`${id}-ask`} onClick={() => { setAsking(false); setTimeout(() => ref.current?.querySelector<HTMLElement>('input, select, textarea')?.focus(), 0); }}>Keep typing</button><button type="button" className="btn plain" onClick={onClose}>Throw it away</button></div>
          : foot && <BackOut value={out}><div className="dlg-foot">{foot}</div></BackOut>}
      </div>
    </dialog>
  );
}

export interface Step { label: string; work?: string; value?: string; strong?: boolean }
export const ROUNDED = 'The steps are shown rounded. The results are worked out from the full numbers.';
/** "Show the math": the inputs and steps behind one number. */
export function MathButton({ title, steps, intro, note, text = 'Show the math' }: { title: string; steps: Step[]; intro?: string; note?: string; text?: string }) {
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
          {note && <p className="small quiet">{note}</p>}
        </Dialog>)}
    </>
  );
}

// Confirmations

/** `path` and `shop` are where it was said. Anywhere else it is not shown, and what it offers to undo cannot be pressed. */
interface Message { id: number; text: ReactNode; action?: { label: string; run: () => void } | undefined; path: string; shop: string | undefined }
const SayCtx = createContext<(text: ReactNode, action?: Message['action']) => void>(() => {});
const SaidCtx = createContext<{ message: Message | null; drop: () => void }>({ message: null, drop: () => {} });
/** Says that something is done, on this page only and for a few seconds. Go to another page first, then say it. */
export const useToast = () => useContext(SayCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [last, setLast] = useState<Message | null>(null);
  useLocation(); useStore(); // drawn again when the page or the shop changes
  const drop = useCallback(() => setLast(null), []);
  const say = useCallback((text: ReactNode, action?: Message['action']) => setLast({ id: Math.random(), text, action, path: location.pathname, shop: showing() }), []);
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(drop, last.action ? 14_000 : 7_000);
    return () => clearTimeout(t);
  }, [last, drop]);
  const message = last && last.path === location.pathname && last.shop === showing() ? last : null;
  return <SayCtx.Provider value={say}><SaidCtx.Provider value={{ message, drop }}>{children}</SaidCtx.Provider></SayCtx.Provider>;
}
/** The place where the last message is read. It has room of its own, so it never lies over a button or a number. */
export function Said() {
  const { message, drop } = useContext(SaidCtx);
  return (
    <div className="said" role="status">
      {message && <p key={message.id}>{message.text}{message.action && <> <button type="button" className="link" onClick={() => { message.action!.run(); drop(); }}>{message.action.label}</button></>}</p>}
    </div>
  );
}
const WIDE = '(min-width: 1024px)';
export const useWide = (): boolean => useSyncExternalStore((fn) => { const m = matchMedia(WIDE); m.addEventListener('change', fn); return () => m.removeEventListener('change', fn); }, () => matchMedia(WIDE).matches);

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
    catch (e) { setError(e instanceof ApiFail ? e : new ApiFail('client', navigator.onLine ? "That didn't work. Your numbers are still here. Try again." : 'You are offline. Your numbers are still here. Connect to the internet, then try again.')); return undefined; }
    finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

export function SaveError({ error }: { error: ApiFail | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) ref.current?.scrollIntoView({ block: 'nearest' }); }, [error]);
  return <div role="alert" className="alert" ref={ref}>{error && (isGone(error) ? <div className="note stack-s"><p>{error.message}</p><div><MoveOn /></div></div> : <p className="note bad">{error.message}</p>)}</div>;
}
/** Asks before an entry from before the first day of records is saved. The answer comes from `Service.fromStart`, with the day to move to in `field`. */
export function EarlyNote({ early }: { early: ApiFail }) {
  const ref = useRef<HTMLDivElement>(null); const id = useId(); const day = dayText(early.field!);
  useLayoutEffect(() => { ref.current!.scrollIntoView({ block: 'nearest' }); ref.current!.focus({ preventScroll: true }); }, [early]);
  return (
    <div className="note stack-s early" ref={ref} role="group" tabIndex={-1} aria-labelledby={`${id}-h`} aria-describedby={`${id}-p`} data-testid="early">
      <p className="strong" id={`${id}-h`}>{early.message}</p>
      <p id={`${id}-p`}>This goes back to {day}. Starting stock counts from the first day of your records, so without an earlier start the cost would be worked out as if that stock was not there. Starting earlier moves the first day, and your starting stock with it, to {day}.</p>
    </div>
  );
}
/** Asks whether an entry happened before or after a count on the same day. The answer comes from `Service`, with that day in `field`. */
export function SideNote({ ask, side, pick, many = false }: { ask: ApiFail; side: Side | null; pick: (side: Side) => void; many?: boolean }) {
  const ref = useRef<HTMLDivElement>(null); const id = useId();
  useLayoutEffect(() => { ref.current!.scrollIntoView({ block: 'nearest' }); ref.current!.focus({ preventScroll: true }); }, [ask]);
  return (
    <div className="note stack-s" ref={ref} role="group" tabIndex={-1} aria-labelledby={`${id}-h`} data-testid="side">
      <p className="strong wrap-any" id={`${id}-h`}>{ask.message}</p>
      <p>Before: the count already includes {many ? 'them' : 'it'}, so what you counted stays. After: {many ? 'they change' : 'it changes'} what is on the shelf now.</p>
      <div className="row">{(['after', 'before'] as const).map((k) => <button key={k} type="button" aria-pressed={side === k} className={side === k ? 'btn' : 'btn plain'} onClick={() => pick(k)}>{k === 'after' ? 'After the count' : 'Before the count'}</button>)}</div>
    </div>
  );
}
/** The way on from a shop that was replaced, deleted or closed in another tab. */
export function MoveOn() {
  const { gone, moveOn } = useStore();
  return <button type="button" className="btn plain small" onClick={() => void moveOn()}>{gone?.code === 'no_shop' ? 'Go to the first page' : 'Show my shop'}</button>;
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

const SHORT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
export const dayText = (d: string, short = false): string => (short && d.slice(0, 4) === String(new Date().getFullYear()) ? SHORT.format(new Date(`${d}T00:00:00Z`)) : longDay(d));
export const monthText = (m: string): string => MONTH.format(new Date(`${m}-01T00:00:00Z`));
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
