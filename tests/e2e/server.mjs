// Starts the real server on a fresh throwaway database for the browser tests.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'benchtally-e2e-'));
process.env.BENCHTALLY_DB = join(dir, 'test.db');
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
await import('../../server/index.ts');
