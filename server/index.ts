import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp, purgeGuests } from './app.ts';
import { Db } from './db.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT ?? 4310);
const local = process.env.BENCHTALLY_MODE === 'local';
const file = process.env.BENCHTALLY_DB ?? join(root, 'data', 'benchtally.db');
const dist = join(root, 'dist');
const built = existsSync(join(dist, 'index.html'));

const db = new Db(file);
purgeGuests(db);
setInterval(() => purgeGuests(db), 3_600_000).unref();

const app = createApp({ db, local, noLimits: process.env.BENCHTALLY_LIMITS === 'off', ...(built ? { dist } : {}) });
const server = serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`Benchtally is on http://127.0.0.1:${port}${local ? ' (local test mode, no real payments or email)' : ''}`);
  if (!built) console.log('No built pages found. Run "npm run build" first, or use "npm run dev".');
});

const stop = () => { server.close(); db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
