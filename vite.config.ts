import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { INNER, PAGES } from './shared/pages.ts';

// Where the files will be served from. GitHub Pages puts them under /benchtally/.
const base = process.env.BENCHTALLY_BASE ?? '/';
const outDir = resolve(process.env.BENCHTALLY_OUT ?? 'dist');

// The page may load its own files and run its own code, and may not send anything anywhere else.
const POLICY = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'";

const safe = (s: string) => s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

/** One HTML file for each address that is known ahead, so a plain file host can answer them. 404.html opens the rest. */
const pages: Plugin = {
  name: 'pages',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: POLICY }, injectTo: 'head-prepend' }],
  closeBundle() {
    const html = readFileSync(join(outDir, 'index.html'), 'utf8');
    const put = (path: string, page: { title: string; description: string }) => {
      const file = join(outDir, path === '/' ? 'index.html' : `${path}.html`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, html.replace(/<title>.*?<\/title>/, () => `<title>${safe(page.title)}</title>`).replace(/(<meta name="description" content=")[^"]*/, (_, start: string) => start + safe(page.description)));
    };
    for (const [path, page] of Object.entries(PAGES)) put(path, page);
    for (const path of INNER) put(path, { title: 'Benchtally', description: PAGES['/']!.description });
    copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html'));
    writeFileSync(join(outDir, '.nojekyll'), '');
  },
};

/** The license of every package that ended up in the built files, in one text file. A package without one stops the build. */
const licenses: Plugin = {
  name: 'licenses',
  apply: 'build',
  generateBundle(_, bundle) {
    const found = new Set<string>();
    for (const id of [...this.getModuleIds(), ...Object.values(bundle).flatMap((f) => (f.type === 'asset' ? f.originalFileNames : []))]) {
      const name = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replaceAll('\\', '/'))?.[1];
      if (name) found.add(name);
    }
    const texts = [...found].sort().map((name) => {
      const folder = resolve('node_modules', name);
      const { version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string; license: string };
      const file = readdirSync(folder).find((f) => /^licen[cs]e/i.test(f));
      if (!file) throw new Error(`${name} has no license file`);
      return `${name} ${version} (${license})\n\n${readFileSync(join(folder, file), 'utf8').trim()}`;
    });
    this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: `Benchtally\n\n${readFileSync(resolve('LICENSE'), 'utf8').trim()}\n\n${'-'.repeat(72)}\n\n${texts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n` });
  },
};

export default defineConfig({
  root: 'client',
  base,
  plugins: [react(), pages, licenses],
  // Small files stay as files: the content security policy allows nothing inline.
  build: { outDir, emptyOutDir: true, assetsInlineLimit: 0 },
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  // Not the port `npm start` uses, so trying things out never touches a real shop.
  server: { host: '127.0.0.1', port: 4383, strictPort: true },
});
