import { useState, type ReactNode } from 'react';
import { atRate, type Rate } from '../../shared/engine.ts';
import { M, plain } from '../../shared/money.ts';
import { fromBase, perOne, toBase, unitName, UNITS } from '../../shared/units.ts';
import { examplesOf, setColumn, TEMPLATE, type Example, type Layout } from '../../shared/import/confirm.ts';
import { KIND_NAMES, PERCENT, ROLE_NAMES, type Kind, type Role, type Section } from '../../shared/import/layout.ts';
import { resection, type Draft } from '../../shared/import/read.ts';
import { useShop } from '../store.tsx';
import { SelectField } from './ui.tsx';

const CHOICES: Record<Kind, Role[]> = {
  recipes: ['product', 'variant', 'makes', 'material', 'amount', 'more', 'unit', 'waste', 'packs', 'packSize', 'packUnit', 'packPrice', 'perUnit', 'delivery', 'unitPrice', 'lineCost', 'oneCost', 'yield', 'salePrice', 'minutes', 'stock', 'ignore'],
  grid: ['material', 'grid', 'unit', 'packSize', 'packUnit', 'packPrice', 'perUnit', 'unitPrice', 'lineCost', 'stock', 'ignore'],
  gridRows: ['product', 'variant', 'grid', 'lineCost', 'oneCost', 'makes', 'salePrice', 'minutes', 'ignore'],
  prices: ['material', 'packs', 'packSize', 'packUnit', 'packPrice', 'perUnit', 'delivery', 'unitPrice', 'stock', 'ignore'], ignore: [],
};
/** Columns whose figures can share one unit, set here when the heading does not say it. */
const WITH_UNIT: Role[] = ['amount', 'grid', 'more', 'packSize', 'unitPrice', 'stock'];
/** The column that gives the unit of another, where the sheet has one. */
const UNIT_OF: Partial<Record<Role, Role>> = { amount: 'unit', packSize: 'packUnit', unitPrice: 'perUnit' };
const roleName = (role: Role, kind: Kind): string => (role === 'ignore' ? 'Not used' : role === 'lineCost' && kind === 'gridRows' ? 'Cost, all together' : role !== 'grid' ? ROLE_NAMES[role] : kind === 'grid' ? 'A product' : 'A material');

export const placeName = (s: Section): string => `Rows ${s.start + 1} to ${s.end}${s.cols ? `, columns ${s.cols[0] + 1} to ${s.cols[1]}` : ''}`;
const listed = (names: string[], show = 4) => `${names.slice(0, show).join(', ')}${names.length > show ? ` and ${names.length - show} more` : ''}`;

/**
 * What every column was taken to mean, filled in, beside one line of the sheet worked out that way.
 * `asks` draws the questions about a part, since those are answered here too.
 */
export function Columns({ draft, layouts, kept, open, change, asks, setApart }: {
  draft: Draft; layouts: Layout[]; /** Prices the shop keeps, whatever the sheet says. */ kept: Map<string, Rate>;
  /** Columns only the maker can explain, such as "3,2" for column 2 of part 3. */ open: Set<string>; change: (sections: Section[]) => void; asks: (layout: Layout) => ReactNode; /** Shows parts laid out alike one by one. */ setApart: () => void;
}) {
  return (
    <ul className="rows">{layouts.map((layout) => {
      const [i] = layout.parts as [number]; const s = draft.sections[i]!; const name = placeName(s); const more = layout.parts.length - 1;
      const kind = (k: Kind) => change(draft.sections.map((x, n) => (layout.parts.includes(n) ? resection(draft.grid, x, k, draft.mark) : x)));
      return (
        <li key={i} className="layout" data-part={i}>
          {asks(layout)}
          <div className="layout-body">
            <fieldset className="stack-s"><legend className="sr">What the columns of {name.toLowerCase()} mean</legend>
              <SelectField label={`What ${name.toLowerCase()} are`} value={s.kind} onChange={(v) => kind(v as Kind)}>{(Object.keys(KIND_NAMES) as Kind[]).map((k) => <option key={k} value={k}>{KIND_NAMES[k]}</option>)}</SelectField>
              {more > 0 && <p className="small quiet">The same goes for {more === 1 ? 'one more part' : `${more} more parts`} laid out like this. <button type="button" className="link small" onClick={setApart}>Set each on its own</button></p>}
              {(s.kind === 'grid' || s.kind === 'gridRows') && <p className="between"><span className="wrap-any"><Grid draft={draft} layout={layout} /></span><button type="button" className="link small" onClick={() => kind(s.kind === 'grid' ? 'gridRows' : 'grid')}>It is the other way round</button></p>}
              {s.kind !== 'ignore' && <ul className="cols">{layout.columns.map((c) => <Column key={c} c={c} draft={draft} s={s} unclear={open.has(`${i},${c}`)} set={(x) => change(setColumn(draft.sections, layout, c, x))} />)}</ul>}
            </fieldset>
            <Worked draft={draft} layout={layout} kept={kept} unclear={layout.columns.some((c) => open.has(`${i},${c}`))} />
          </div>
        </li>);
    })}</ul>);
}

function Column({ c, draft, s, unclear, set }: { c: number; draft: Draft; s: Section; unclear: boolean; set: (x: { role: Role } | { unit: string | null }) => void }) {
  const role = s.roles[c]!; const heading = s.header === null ? '' : draft.grid[s.header]![c]!;
  const values = draft.grid.slice(s.start, s.end).flatMap((row, r) => (row[c] && s.start + r !== s.header && (s.header === null || s.start + r > s.header) ? [row[c]] : [])).slice(0, 3).join(', ');
  const id = `col-${s.start}-${c}`; const value = CHOICES[s.kind].includes(role) ? role : 'ignore';
  const own = UNIT_OF[role]; const asks = WITH_UNIT.includes(role) && !unclear && (s.units[c] != null || !own || !s.roles.includes(own));
  return (
    <li className={unclear ? 'unclear' : value === 'ignore' ? 'unused' : ''}>
      <label htmlFor={id}><span className="sr">{`Column ${c + 1} means`} </span><span className="strong wrap-any">{heading || `Column ${c + 1}`}</span> <span className="under small quiet num">{values}</span></label>
      <span className="pick">
        <select id={id} value={unclear ? '' : value} onChange={(e) => set({ role: e.target.value as Role })}>{unclear && <option value="" disabled>Pick what it means</option>}{CHOICES[s.kind].map((x) => <option key={x} value={x}>{roleName(x, s.kind)}</option>)}</select>
        {asks && <select aria-label={`Column ${c + 1} unit`} value={s.units[c] ?? ''} onChange={(e) => set({ unit: e.target.value || null })}><option value="">As written</option>{role === 'amount' && <option value={PERCENT}>percent of the batch</option>}{UNITS.map((x) => <option key={x.id} value={x.id}>{role === 'unitPrice' ? perOne(x.id) : x.many}</option>)}</select>}
      </span>
    </li>);
}

/** "Wax" for "Wax for Rose", the name it gets when every product has a cost of its own. */
const shortName = (name: string, recipe: string) => (name.endsWith(` for ${recipe}`) ? name.slice(0, -recipe.length - 5) : name);

/** What is made, and out of what. In a grid the two are easily swapped. */
function Grid({ draft, layout }: { draft: Draft; layout: Layout }) {
  const mine = draft.recipes.filter((r) => r.lines.some((l) => layout.parts.includes(l.section))); const byKey = new Map(draft.materials.map((m) => [m.key, m.name]));
  if (!mine.length) return null;
  return <><span className="strong">You make</span> {listed(mine.map((r) => r.name))} <span className="strong">out of</span> {listed([...new Set(mine.flatMap((r) => r.lines.map((l) => shortName(byKey.get(l.material)!, r.name))))])}.</>;
}

/** One line of the sheet in plain words, and what the whole recipe comes to. */
function Worked({ draft, layout, kept, unclear }: { draft: Draft; layout: Layout; kept: Map<string, Rate>; unclear: boolean }) {
  const s = useShop(); const [turn, setTurn] = useState(0);
  const list = examplesOf(draft, layout, kept); const x = list[turn % Math.max(1, list.length)]; const { kind } = draft.sections[layout.parts[0]!]!;
  const amount = (qty: number, unit: string) => `${plain(qty, 4)}${unit && unit !== 'each' ? ` ${unitName(unit, qty)}` : ''}`;
  const pack = (rate: Rate, unit: string) => { const n = fromBase(rate.qty, unit); return n === M ? `${s.$(rate.cost, true)} ${perOne(unit)}` : `${s.$(rate.cost, true)} for ${amount(n, unit)}`; };
  const priced = kind === 'prices' ? draft.materials.find((m) => m.price && m.row !== null && layout.parts.some((i) => m.row! >= draft.sections[i]!.start && m.row! < draft.sections[i]!.end)) : undefined;
  const say = ({ line, material, rate, recipe, flat }: Example) => {
    const used = amount(line.amount, line.unit); const cost = <span className="strong num">{s.$(line.cost, true)}</span>;
    if (flat) return <>{shortName(material.name, recipe.name)} costs {cost} in {recipe.makes > 1 ? 'one batch of ' : ''}{recipe.name}.</>;
    if (material.fromLine && !kept.has(material.key)) return <>You used {used}, which cost {cost}.</>;
    return <>You paid {pack(rate, material.unit)} and used {used}, so {cost}.</>;
  };
  /** How many a batch makes is still being asked, so there is no cost for one. */
  const each = ({ recipe: r }: Example) => (!r.complete ? <>the whole cost is not known yet. Something is still missing below.</>
    : draft.questions.some((q) => q.kind === 'makes' && q.key === r.key) ? <>{s.$(r.batch)} a batch. How many that makes is asked below.</>
    : <>{r.makes > 1 && `${s.$(r.batch)} for a batch of ${r.makes}, so `}<span className="strong"><span className="num">{s.$(r.each, true)}</span> each</span>.</>);
  if (kind === 'ignore') return <p className="quiet">Nothing here is read. If it holds materials or prices, say what it is.</p>;
  return (
    <div className="worked stack-s" aria-live="polite" data-testid="worked">
      <h3>One line of your sheet, worked out</h3>
      {unclear ? <p>Answer the question about these columns, and a line is worked out here.</p> : x ? <>
        <p className="small quiet wrap-any">Row {x.line.row + 1}, {shortName(x.material.name, x.recipe.name)}</p>
        <p className="lead">{say(x)}</p>
        {x.line.of === 'one' && x.recipe.makes > 1 && <p className="small quiet">That is {amount(x.line.amount / x.recipe.makes, x.line.unit)} in each of {x.recipe.makes}.</p>}
        {x.line.of === 'waste' && <p className="small quiet">The {amount(x.line.amount, x.line.unit)} includes the waste.</p>}
        {kept.has(x.material.key) && <p className="small quiet">That is the price in your shop, not the one in the sheet.</p>}
        {x.line.says !== null && !x.material.fromLine && (Math.abs(x.line.says - x.line.cost) <= Math.max(10_000, x.line.says / 50)
          ? <p className="small ok">Your sheet says {s.$(x.line.says, true)} too.</p> : <p className="small loss strong">Your sheet says {s.$(x.line.says, true)}.</p>)}
        <p className="sum wrap-any"><span className="strong">{x.recipe.name}</span>: {each(x)}</p>
        {x.recipe.complete && x.recipe.lines.length > 1 && <p className="small quiet wrap-any" data-testid="made-of">Made up of {listed(x.recipe.lines.map((l) => `${shortName(draft.materials.find((m) => m.key === l.material)!.name, x.recipe.name)} ${s.$(l.cost, true)}`), 8)}.</p>}
        {list.length > 1 && <div><button type="button" className="link small" onClick={() => setTurn(turn + 1)}>Show another line</button></div>}
      </> : priced ? <>
        <p className="small quiet wrap-any">Row {priced.row! + 1}, {priced.name}</p>
        <p className="lead">You paid {pack(priced.price!, priced.unit)}{priced.price!.qty === toBase(M, priced.unit) ? '' : <>, so <span className="strong num">{s.$(atRate(toBase(M, priced.unit), priced.price!), true)} {perOne(priced.unit)}</span></>}.</p>
      </> : <p>Nothing comes out of these columns yet. Say which one holds the material, the amount used and the price.</p>}
    </div>);
}

const templateFile = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE.map((r) => r.join(',')).join('\r\n'))}`;
/** For a sheet that can't be read, or no sheet at all. */
export const TemplateLink = () => <a href={templateFile} download="benchtally-recipes.csv">Download our template</a>;
