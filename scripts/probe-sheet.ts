// Shows how one sheet is read. Cells are parted by | and rows by a line break or \n. Run: node scripts/probe-sheet.ts 'Balm|makes 4\nWax|2 oz|$1.00'
import { splitText } from '../shared/import/grid.ts';
import { NO_FIXES, readSheet } from '../shared/import/read.ts';

const text = process.argv[2]!.replaceAll('\\n', '\n').replaceAll('|', '\t'); const s = splitText(text);
if (!s.ok) throw new Error(s.reason);
const d = readSheet(s.grid, NO_FIXES);
for (const r of d.recipes) console.log(`${r.name}, makes ${r.makes}, ${(r.batch / 1e6).toFixed(3)}${r.complete ? '' : ' (part missing)'}: ${r.lines.map((l) => `${l.material} ${l.amount / 1e6} ${l.unit} ${(l.cost / 1e6).toFixed(3)}`).join('; ')}`);
for (const x of d.sections) { console.log('part', x.start, x.end, x.kind, x.roles.join(' ')); for (const w of x.doubt ?? []) console.log('  or', w.join(' ')); }
for (const q of d.questions) console.log('?', q.kind, q.text);
for (const n of d.notices) console.log('!', n);
for (const u of d.unread) console.log('unread', u.text);
if (d.why) console.log('why', d.why);
