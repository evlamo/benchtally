// Serves the built files on this computer only. node scripts/serve.mjs [port] [folder] [base]
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const [port = '4381', folder = 'dist', base = '/'] = process.argv.slice(2);
const root = resolve(folder);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.csv': 'text/csv; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const isFile = (p) => existsSync(p) && statSync(p).isFile();

/** The same rules a plain file host follows: the file, the file with .html, or 404.html. */
function find(url) {
  let path;
  try { path = decodeURIComponent(new URL(url, 'http://x').pathname); } catch { return null; }
  if (!path.startsWith(base)) return null;
  const file = join(root, path.slice(base.length));
  if (file !== root && !file.startsWith(root + sep)) return null;
  return [file, `${file.replace(/[\\/]$/, '')}.html`, join(file, 'index.html')].find(isFile) ?? null;
}

if (!isFile(join(root, 'index.html'))) { console.error(`There is nothing in ${folder} yet. Run npm run build first.`); process.exit(1); }
const server = createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  const file = find(req.url ?? '/');
  const send = file ?? join(root, '404.html');
  res.writeHead(file ? 200 : 404, { 'Content-Type': TYPES[extname(send)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
  if (req.method === 'HEAD') res.end(); else createReadStream(send).pipe(res);
});
// Always the same port: a browser keeps a separate shop for every address.
server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Benchtally may already be running: open http://127.0.0.1:${port}${base}` : e.message); process.exit(1); });
server.listen(Number(port), '127.0.0.1', () => console.log(`Benchtally is ready at http://127.0.0.1:${port}${base}\nPress Ctrl+C to stop. Your records stay in your browser.`));
