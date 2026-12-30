// Runs the server on 4310 and the page builder on 4311 together. Open http://127.0.0.1:4311
import { spawn } from 'node:child_process';

const run = (cmd, args, env = {}) => spawn(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });
const kids = [
  run('node', ['--watch', 'server/index.ts'], { BENCHTALLY_MODE: 'local', PORT: '4310' }),
  run('npx', ['vite']),
];
const stop = () => { for (const k of kids) k.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const k of kids) k.on('exit', stop);
