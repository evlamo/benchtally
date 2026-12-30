// Starts the app the way a person would, checks that it answers, then stops it.
// node scripts/smoke.mjs start   or   node scripts/smoke.mjs dev
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mode = process.argv[2] === 'dev' ? 'dev' : 'start';
const page = mode === 'dev' ? 'http://127.0.0.1:4311' : 'http://127.0.0.1:4310';
const dir = mkdtempSync(join(tmpdir(), 'benchtally-smoke-'));
const app = spawn('npm', ['run', mode], { env: { ...process.env, BENCHTALLY_DB: join(dir, 'smoke.db') }, stdio: 'inherit', detached: true });
let ok = false;
try {
  for (let i = 0; i < 60 && !ok; i++) {
    await new Promise((r) => setTimeout(r, 250));
    ok = await fetch(`${page}/api/health`).then((r) => r.ok, () => false);
  }
  for (const path of ['/', '/calculator/soap', '/bench']) {
    const r = await fetch(page + path);
    const html = await r.text();
    console.log(`${mode} ${path} ${r.status} ${/<title>(.*?)<\/title>/.exec(html)?.[1]}`);
    ok &&= r.ok;
  }
} finally {
  try { process.kill(-app.pid, 'SIGTERM'); } catch { /* already stopped */ }
  await new Promise((r) => setTimeout(r, 800));
  rmSync(dir, { recursive: true, force: true });
}
console.log(ok ? 'OK' : 'FAILED');
process.exit(ok ? 0 : 1);
