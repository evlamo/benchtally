import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { M, money, plain, type Currency } from '../../shared/money.ts';

export interface TapeData {
  price: number | null;
  materials: number;
  /** Some material has no cost yet, so what is kept is not known. */
  part?: boolean;
  /** Fees and postage together. */
  fees: number;
  /** null when no minutes have been entered. */
  time: number | null;
  /** What an hour of it counts for. */
  hourly?: number;
  currency: Currency;
}

const STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000];

export function tapeMath(d: TapeData) {
  const spent = d.materials + d.fees + (d.time ?? 0);
  const price = d.price ?? 0;
  const kept = price - spent;
  return { spent, price, kept, scale: Math.max(price, spent, 1) };
}

/** Costs, your time included, come to more than the price. */
export const isLoss = (d: TapeData) => d.price !== null && !d.part && tapeMath(d).kept < 0;

const share = (n: number, of: number): string => (of > 0 ? `${Math.round((n / of) * 100)}%` : '');

/** The measuring tape. Each mark is part of a dollar, from nothing to the selling price. */
export function Tape({ data, pull = false, onAddTime, onAddPrice, tight = false }: { data: TapeData; pull?: boolean; onAddTime?: ReactNode; onAddPrice?: ReactNode; tight?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(Math.max(120, el.clientWidth));
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { price, kept, scale, spent } = tapeMath(data);
  const m = (n: number) => money(n, data.currency);
  const parts = [
    { id: 'materials', name: 'Materials', amount: data.materials },
    { id: 'fees', name: 'Fees and postage', amount: data.fees },
    { id: 'time', name: data.time && data.hourly ? `Your time, at ${m(data.hourly)} an hour` : 'Your time', amount: data.time ?? 0 },
    { id: 'kept', name: data.time === null ? 'Kept, before your time' : 'Kept', amount: data.part ? 0 : Math.max(0, kept) },
  ];
  let at = 0;
  const placed = parts.map((p) => { const start = at; at += Math.max(0, p.amount); return { ...p, start: start / scale, size: Math.max(0, p.amount) / scale }; });
  const top = scale / M;
  const step = STEPS.find((s) => (width * s) / top >= 40) ?? top;
  const ticks: { x: number; h: number; label: string | null }[] = [];
  const small = step / 10;
  const dense = (width * small) / top >= 3.4;
  const each = dense ? small : step / 2;
  for (let i = 0; i * each <= top + 1e-9 && i < 2000; i++) {
    const value = i * each;
    const per = dense ? 10 : 2;
    const main = i % per === 0; const half = i % (per / 2) === 0;
    const x = (value / top) * width;
    ticks.push({ x, h: main ? 14 : half ? 10 : 6, label: main && x < width - 14 ? plain(Math.round(value * M), 2) : null });
  }
  const loss = isLoss(data);
  // The marker of the price stands on the ruler, so a number under it gives way. The price is written beside it.
  const flag = loss ? (price / scale) * width : null;
  const hidden = (t: { x: number; label: string | null }) => { if (flag === null || t.label === null) return false; const w = t.label.length * 9 + 4; const from = t.x === 0 ? 0 : t.x - w / 2; return from < flag + 3 && from + w > flag; };
  // How much of what is kept will go to time nobody has entered yet. The figure stands clear of it, or on it when there is no room beside it.
  const left = Math.max(0, kept) / scale; const wide = (n: number) => m(n).length * 8.5 + 8;
  const beside = !data.part && (left - 0.22) * width > wide(kept);
  const open = data.price === null || kept <= 0 || (!data.part && data.time !== null) ? 0 : beside ? 0.22 : left;
  const names = (p: (typeof placed)[number]) => `${p.name} ${m(p.amount)}${data.part && p.id === 'materials' ? ' so far, part missing' : price > 0 ? `, ${share(p.amount, price)} of the price` : ''}`;
  return (
    <figure className="stack" data-testid="tape">
      <div className={`tape${pull ? ' pull' : ''}`}>
        <div className="tape-hook" aria-hidden="true" />
        <div className="tape-body" ref={box}>
          <div className="tape-band" aria-hidden="true">
            {placed.map((p) => <div key={p.id} className={`tape-part c-${p.id}`} style={{ transform: `translateX(${p.start * 100}%) scaleX(${p.size})` }} />)}
            {loss && <div className="tape-part c-loss" style={{ transformOrigin: '0 50%', clipPath: `inset(0 0 0 ${(price / scale) * 100}%)` }} />}
            {placed.slice(1).map((p) => (p.size > 0 ? <div key={p.id} className="tape-gap" style={{ transform: `translateX(${p.start * 100}%)` }} /> : null))}
          </div>
          {open > 0 && <div className="tape-missing" aria-hidden="true" style={{ left: `${(spent / scale) * 100}%`, width: `${open * 100}%` }} />}
          <ul className="tape-labels" aria-label="Where the selling price goes">
            {placed.map((p) => (p.size > 0 ? (
              <li key={p.id} tabIndex={0} className={`t-${p.id}${p.id === 'kept' && open > 0 && !beside ? ' on-missing' : ''}`} style={{ left: `${p.start * 100}%`, width: `${p.size * 100}%`, ...(p.id === 'kept' && open > 0 && beside ? { paddingLeft: `${open * width}px` } : {}) }} aria-label={names(p)}>
                {p.size * width > wide(p.amount) && !(loss && (p.start + p.size) > price / scale + 0.001) ? <span aria-hidden="true">{m(p.amount)}</span> : null}
              </li>) : null))}
          </ul>
          <svg className="tape-ticks" width={width} height={42} aria-hidden="true">
            {ticks.map((t) => <line key={t.x} x1={t.x} x2={t.x} y1={42} y2={42 - t.h} stroke="#13211D" strokeWidth={t.h > 10 ? 1.6 : 1} />)}
            {ticks.map((t) => (t.label !== null && !hidden(t) ? <text key={`t${t.x}`} x={t.x === 0 ? 3 : t.x} y={22} textAnchor={t.x === 0 ? 'start' : 'middle'}>{t.label}</text> : null))}
          </svg>
          {loss && <div className="tape-flag" aria-hidden="true" style={{ left: `${(price / scale) * 100}%` }} />}
        </div>
      </div>
      {loss && (
        <p className="loss strong" data-testid="tape-loss">
          {price < data.materials + data.fees
            ? `Sells for ${m(price)}, costs ${m(data.materials + data.fees)}. You lose ${m(data.materials + data.fees - price)}${data.time ? ', before counting your time' : ''}.`
            : `Sells for ${m(price)} and leaves ${m(price - data.materials - data.fees)} for your time, which is worth ${m(data.time ?? 0)}. You are ${m(-kept)} short.`}
        </p>)}
      {!tight && (
        <table className="tape-key">
          <caption className="sr">Where the selling price goes</caption>
          <thead className="sr"><tr><th scope="col">Part</th><th scope="col">Amount</th><th scope="col">Share of the price</th></tr></thead>
          <tbody>
            {parts.map((p) => {
              const isKept = p.id === 'kept';
              const value = isKept ? Math.abs(kept) : p.amount;
              // In words where there is no true figure to show.
              const words = p.id === 'materials' && data.part ? 'Part missing' : p.id === 'time' && data.time === null ? onAddTime ?? 'Not entered'
                : isKept && data.price === null ? onAddPrice ?? 'Add a price' : isKept && data.part ? 'Not finished' : null;
              return (
                <tr key={p.id}>
                  <th scope="row"><span className={`swatch c-${isKept && loss ? 'loss' : p.id}`} aria-hidden="true" />{isKept && loss ? p.name.replace('Kept', 'Lost') : p.name}</th>
                  <td className={words !== null ? 'right nowrap' : `right num${isKept && loss ? ' loss' : ''}`}>{words ?? m(value)}</td>
                  <td className="right num quiet">{words !== null || price === 0 ? '' : `${Math.round((value / price) * 100)}%`}</td>
                </tr>);
            })}
          </tbody>
        </table>)}
    </figure>
  );
}

/** Says what the colors of the small bars mean. The stripes only when a bar has them. */
export const BarKey = ({ loss }: { loss: boolean }) => (
  <p className="small quiet barkey" data-testid="bar-key"><span>Where each price goes:</span>{[['materials', 'materials'], ['fees', 'fees and postage'], ['time', 'your time'], ['kept', 'kept'], ...(loss ? [['loss', 'costs above the price']] : [])].map(([id, name]) => <span key={id}><i className={`c-${id}`} aria-hidden="true" />{name}</span>)}</p>
);

/** One bar as long as the number beside it. Nothing earned is no bar. */
export const Bar = ({ value, max }: { value: number; max: number }) => (
  <div className="minitape" aria-hidden="true"><i className="c-kept" style={{ left: 0, width: `${(Math.max(0, value) / Math.max(max, 1)) * 100}%` }} /></div>
);

/** Eight pixels of the tape for lists. Each bar is one whole price, so it shows how that price is split and not which product is dearer. */
export function MiniTape({ data }: { data: TapeData }) {
  const { price, spent, kept, scale: top } = tapeMath(data);
  const parts: [string, number][] = [['materials', data.materials], ['fees', data.fees], ['time', data.time ?? 0], ['kept', data.part ? 0 : Math.max(0, kept)]];
  let at = 0;
  return (
    <div className="minitape" aria-hidden="true">
      {parts.map(([id, n]) => { const left = at; at += Math.max(0, n); return <i key={id} className={`c-${id}`} style={{ left: `${(left / top) * 100}%`, width: `${(Math.max(0, n) / top) * 100}%` }} />; })}
      {isLoss(data) && <i className="c-loss" style={{ left: `${(price / top) * 100}%`, width: `${((spent - price) / top) * 100}%` }} />}
    </div>
  );
}
