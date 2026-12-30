// Reads extra sheets and compares them with costs worked out by hand. Run: node scripts/probe-import.ts
import { splitText } from '../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../shared/import/read.ts';
import { SHEETS as FIRST } from '../tests/unit/more-sheets.ts';
import { SHEETS as SECOND } from '../tests/unit/more-sheets-3.ts';

const only = process.argv[2];
// The second set is written with bars between its cells.
const list = [...Object.entries(FIRST), ...Object.entries(SECOND).map(([name, x]) => [name, { ...x, text: x.text.replaceAll('|', '\t') }] as const)];
for (const [name, { want, text }] of list) {
  if (only && !name.includes(only)) continue;
  const s = splitText(text);
  if (!s.ok) { console.log(name, s.reason); continue; }
  const d = readSheet(s.grid, NO_FIXES);
  console.log(`\n== ${name}\n  want ${want.map((w) => w.join(' ')).join(', ')}`);
  for (const r of d.recipes) console.log(`  got  ${r.name} makes ${r.makes} batch ${(r.batch / 1e6).toFixed(2)}${r.complete ? '' : ' (not complete)'}${r.price ? ` sells ${r.price / 1e6}` : ''}`);
  if (only) for (const r of d.recipes) console.log(`       ${r.lines.map((l) => `${l.material} ${l.amount / 1e6}${l.unit} ${(l.cost / 1e6).toFixed(3)}`).join('; ')}`);
  if (only) for (const x of d.sections) console.log('  part', x.start, x.end, x.kind, x.roles.join(' '), x.units.join(' '));
  if (d.why) console.log('  why ', d.why);
  for (const u of d.unread) console.log('  unread', u.text);
  for (const q of d.questions) console.log('  ?', q.kind, q.text);
  for (const n of d.notices) console.log('  !', n);
  if (only) for (const i of d.ignored) console.log('  -', i.row + 1, i.text, '|', i.reason);
}
