// Reads thousands of made-up sheets with known answers and says how many came out right, asked, or wrong with no question.
// Run: node scripts/probe-made.ts [from] [how many] [show: wrong or asks] [how many to show] [words: first, fresh or later]
import { judge, makeSheet, type Words } from '../tests/unit/sheet-maker.ts';

const [from = '1', many = '4000', show = 'wrong', most = '12', words = 'first'] = process.argv.slice(2);
const tally = { right: 0, asks: 0, wrong: 0 }; const why = new Map<string, number>(); let shown = 0;
for (let seed = Number(from); seed < Number(from) + Number(many); seed++) {
  const made = makeSheet(seed, words as Words); const { verdict, draft } = judge(made); tally[verdict]++;
  if (verdict === 'asks') { const k = [...new Set(draft.questions.map((q) => q.kind))].sort().join(' + '); why.set(k, (why.get(k) ?? 0) + 1); }
  if (verdict !== show || shown++ >= Number(most)) continue;
  console.log(`\n#${seed} ${made.about}: want ${made.batch.toFixed(2)}, got ${draft.recipes.map((r) => `${r.name} makes ${r.makes} at ${(r.batch / 1e6).toFixed(2)}`).join('; ') || 'nothing'}\n${made.text}`);
  for (const s of draft.sections) console.log('  ', s.kind, s.roles.join(' '));
  for (const q of draft.questions) console.log('   ?', q.kind, q.text);
}
console.log(tally, Object.fromEntries([...why].sort((a, b) => b[1] - a[1])));
