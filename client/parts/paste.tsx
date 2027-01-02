import { useEffect, useRef, useState, type ReactNode } from 'react';
import { splitText, MAX_BYTES, type Numeric } from '../../shared/import/grid.ts';
import { isZip, readXlsx, tabsSheet, MAX_TABS, type Book, type Tab } from '../../shared/import/xlsx.ts';
import { listed } from '../../shared/recipe.ts';
import { count } from './ui.tsx';

export const PASTE_KEY = 'bt-paste';
/** Which cells of that text a workbook stored as numbers. */
export const PASTE_NUMERIC = 'bt-paste-numeric';
/** A workbook can carry pictures, so it may be larger than the text in it. */
const MAX_WORKBOOK = 15_000_000;
/** The text of a file, or the sheets of a workbook. Files saved by older spreadsheets are not always UTF-8, so those are read a second way. */
async function readFile(file: File): Promise<string | Book> {
  if (file.size > MAX_WORKBOOK) throw new Error('That file is over 15 MB. Copy the cells you need and paste them instead.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isZip(bytes)) return readXlsx(bytes);
  if (file.size > MAX_BYTES) throw new Error('That file is over 2 MB. Save just the sheet you need, or paste the cells.');
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function PasteBox({ start = '', error, onText, label = 'Paste cells from your spreadsheet', action = 'Read my sheet', oneSheet = false, secondary }: { start?: string; error?: string | undefined; onText: (text: string, numeric?: Numeric) => void; label?: string; action?: string; /** Only one sheet of a workbook can be read at a time. */ oneSheet?: boolean; secondary?: ReactNode }) {
  const [text, setText] = useState(start);
  const [problem, setProblem] = useState(error ?? '');
  const [tabs, setTabs] = useState<{ list: Tab[]; closed: string[]; on: number[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null); const pick = useRef<HTMLFieldSetElement>(null);
  useEffect(() => { if (error) setProblem(error); }, [error]);
  const go = (value: string, numeric?: Numeric) => {
    const r = splitText(value, numeric);
    if (!r.ok) { setProblem(r.reason); return; }
    setProblem(''); onText(value, numeric);
  };
  const useText = (t: string, numeric?: Numeric) => { setTabs(null); setText(t); go(t, numeric); };
  const useTabs = (list: Tab[]) => { const { text: t, numeric } = tabsSheet(list); useText(t, numeric); };
  const choose = async (f: File) => {
    setBusy(true); setTabs(null); setProblem('');
    try {
      const r = await readFile(f);
      if (typeof r === 'string') useText(r);
      else if (r.tabs.length === 1 && !r.closed.length) useTabs(r.tabs);
      else { setTabs({ list: r.tabs, closed: r.closed, on: oneSheet ? [0] : r.tabs.map((_, i) => i) }); setTimeout(() => pick.current?.focus(), 0); }
    } catch (e) { setProblem((e as Error).message); } finally { setBusy(false); }
  };
  const id = `paste-${label.length}`;
  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); go(text); }}>
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea disabled={busy} id={id} value={text} spellCheck={false} onChange={(e) => { setText(e.target.value); setProblem(''); }} aria-describedby={`${id}-h ${id}-e`} {...(problem ? { 'aria-invalid': true } : {})} style={{ fontFamily: 'var(--num)', fontSize: 16, whiteSpace: 'pre', overflowX: 'auto' }} />
        <div className="hint" id={`${id}-h`}>Select the cells in Excel, Numbers or Google Sheets, copy, and paste. Or choose a CSV or Excel file. The file is opened on your device, not uploaded.</div>
        <div className="err" id={`${id}-e`} role="alert">{problem}</div>
      </div>
      <div className="row">
        <button type="submit" disabled={busy} className="btn yellow">{action}</button>
        <button type="button" className="btn plain" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Opening' : 'Choose a file'}</button>
        <input ref={file} disabled={busy} type="file" accept=".csv,.tsv,.txt,.xlsx,.xlsm,.xls,text/csv,text/plain" hidden aria-label="CSV or Excel file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void choose(f); }} />
        {secondary}
      </div>
      {tabs && (
        <fieldset className="note stack-s" ref={pick} tabIndex={-1} data-testid="tabs"><legend className="sr">Sheets in that file</legend>
          <p className="strong">That file has {count(tabs.list.length + tabs.closed.length, 'sheet')}. {oneSheet ? 'Which one has your sales?' : 'Which ones have recipes or prices?'}</p>
          {tabs.closed.length > 0 && <p className="wrap-any" data-testid="closed-sheets">Only the first {MAX_TABS} are read. Not read: {listed(tabs.closed)}. Copy their cells and paste them here, or save them as a file of their own.</p>}
          {tabs.list.map((t, i) => <label className="check" key={i}><input type={oneSheet ? 'radio' : 'checkbox'} name={`${id}-tab`} checked={tabs.on.includes(i)} onChange={(e) => setTabs({ ...tabs, on: oneSheet ? [i] : e.target.checked ? [...tabs.on, i].sort((a, b) => a - b) : tabs.on.filter((x) => x !== i) })} /><span className="wrap-any">{t.name} <span className="small quiet">{count(t.rows.length, 'row')}</span></span></label>)}
          <div><button type="button" className="btn" disabled={!tabs.on.length} onClick={() => useTabs(tabs.on.map((i) => tabs.list[i]!))}>{tabs.on.length === 1 ? 'Read this sheet' : `Read these ${tabs.on.length} sheets`}</button></div>
        </fieldset>)}
    </form>
  );
}
