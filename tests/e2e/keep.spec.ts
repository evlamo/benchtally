import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { axe, call, dialog, guest, noSideScroll, recipes, record } from './help.ts';

// The shop lives in this browser. These check that it stays there, can be saved, can be brought back, and goes nowhere else.

const oldFile = () => gunzipSync(Buffer.from(readFileSync('tests/fixtures/old-paid-version.txt', 'utf8'), 'base64'));
const open = (page: Page, name: string, buffer: Buffer) => page.getByLabel('Backup file').setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
const names = async (page: Page) => (await call(page, 'GET', '/state')).body.recipes.map((r: { name: string }) => r.name);

test('a backup brings a deleted shop back exactly', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle', 'Pine candle']); await page.goto('/bench');
  await record(page, /Sold something/); await dialog(page).getByRole('button', { name: 'Save sale' }).click(); await expect(dialog(page)).toHaveCount(0);
  const before = (await call(page, 'GET', '/state')).body;
  await page.goto('/settings'); await expect(page.getByText('No backup saved yet.')).toBeVisible();
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a backup' }).click()]);
  expect(saved.suggestedFilename()).toMatch(/^benchtally-backup-\d{4}-\d\d-\d\d\.db$/); await expect(page.getByText(/^Backup made on .*Check that the file is there/)).toBeVisible();
  const bytes = readFileSync(await saved.path());
  await page.getByRole('button', { name: 'Delete shop' }).click(); await dialog(page).getByLabel('Shop name').fill('My shop'); await dialog(page).getByRole('button', { name: 'Delete everything' }).click();
  await page.waitForURL('**/start'); expect((await call(page, 'GET', '/state')).body).toEqual({ none: true });
  await open(page, 'mine.db', bytes); await expect(dialog(page)).toContainText('My shop has 2 recipes and 1 sale.'); await axe(page, 'open a backup');
  await dialog(page).getByRole('button', { name: 'Open' }).click(); await page.waitForURL('**/bench');
  // Everything is as it was, except the mark: a tab that still shows the shop from before must not write into this one.
  const after = (await call(page, 'GET', '/state')).body;
  expect(after).toEqual({ ...before, shop: { ...before.shop, mark: after.shop.mark } }); expect(after.shop.mark).not.toBe(before.shop.mark);
});

test('a file from the old paid version opens, and its waiting sale can be settled', async ({ page }) => {
  await page.goto('/start'); await open(page, 'old.db', oldFile());
  await expect(dialog(page)).toContainText('5 recipes'); await dialog(page).getByRole('button', { name: 'Open' }).click(); await page.waitForURL('**/bench');
  expect(await names(page)).toHaveLength(5);
  const todo = page.getByRole('region', { name: 'Needs attention' }); await expect(todo).toContainText('with no cost'); await todo.getByRole('link', { name: /with no cost/ }).click();
  await expect(page.getByRole('button', { name: 'Take them off now' })).toBeVisible(); await axe(page, 'a recipe with a waiting sale'); await noSideScroll(page, 'a recipe with a waiting sale');
  await page.getByRole('button', { name: 'Take them off now' }).click(); await expect(page.getByText('Materials for those sales are off the shelf.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.recipes.every((r: { waiting: number }) => r.waiting === 0)).toBe(true);
  await page.goto('/settings'); await expect(page.getByText(/upgrade|trial|plan/i)).toHaveCount(0);
});

test('opening a backup never replaces a shop without asking, and a bad file changes nothing', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/settings');
  await open(page, 'notes.db', Buffer.from('hello')); await expect(page.getByRole('alert').filter({ hasText: 'Nothing was changed.' })).toContainText("That file isn't a Benchtally backup, or it is damaged. Nothing was changed.");
  await open(page, 'everything.json', readFileSync('tests/fixtures/old-paid-version.json')); await expect(dialog(page)).toContainText('It takes the place of My shop, with 1 recipe and 0 sales.');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click(); expect(await names(page)).toEqual(['Fig candle']);
  await open(page, 'everything.json', readFileSync('tests/fixtures/old-paid-version.json')); await dialog(page).getByRole('button', { name: 'Replace my shop' }).click(); await page.waitForURL('**/bench');
  expect(await names(page)).toHaveLength(5);
});

test('two tabs never undo each other', async ({ page, context }) => {
  await guest(page); await recipes(page, ['Fig candle']); const other = await context.newPage(); await other.goto('/bench'); await expect(other.locator('main').getByText('Fig candle').first()).toBeVisible();
  const add = (p: Page, name: string) => call(p, 'POST', '/materials', { name, unit: 'each' });
  await Promise.all([...Array.from({ length: 5 }, (_, i) => add(page, `Left ${i}`)), ...Array.from({ length: 5 }, (_, i) => add(other, `Right ${i}`))]);
  for (const p of [page, other]) expect((await call(p, 'GET', '/state')).body.items.filter((i: { name: string }) => /^(Left|Right)/.test(i.name))).toHaveLength(10);
  await other.close();
});

test('built for a folder, it runs there, survives a reload on any page, and asks nobody else for anything', async ({ page }) => {
  const at = 'http://127.0.0.1:4403/benchtally'; const asked: { url: string; method: string }[] = []; const faults: string[] = [];
  page.on('request', (r) => asked.push({ url: r.url(), method: r.method() })); page.on('pageerror', (e) => faults.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()); });
  await page.addInitScript(() => addEventListener('securitypolicyviolation', (e) => console.error('Blocked by the page policy:', e.violatedDirective, e.blockedURI)));
  await page.goto(`${at}/`); await page.getByRole('button', { name: 'Look around a sample shop' }).click(); await page.waitForURL(`${at}/bench`);
  await expect(page.getByTestId('best-pay')).toBeVisible(); await page.reload(); await expect(page.getByTestId('best-pay')).toBeVisible();
  for (const p of ['/recipes', '/shelf', '/sales', '/records', '/settings']) { await page.goto(at + p); await expect(page.getByText('Sample shop. Everything here is made up.')).toBeVisible(); }
  expect(faults).toEqual([]);
  // A recipe's own address is not a file. The host's 404 page is the app, so the page still opens.
  const { body } = await call(page, 'GET', '/state'); await page.goto(`${at}/recipes/${body.recipes[0].id}`); await expect(page.getByTestId('batch-cost')).toBeVisible();
  expect(asked.filter((r) => r.method !== 'GET' || !(r.url.startsWith(at) || /^(blob|data):/.test(r.url)))).toEqual([]);
});

/** Asks an address outside the app from inside the page, and says how many times that was asked for there and whether the page's own rules stopped it. */
async function send(page: Page): Promise<{ arrived: number; stopped: boolean }> {
  let arrived = 0; const other = createServer((_, res) => { arrived++; res.end('here'); }); await new Promise<void>((go) => other.listen(4402, '127.0.0.1', go));
  try {
    const stopped = await page.evaluate(async (url) => {
      let seen = false; addEventListener('securitypolicyviolation', (e) => { if (e.blockedURI.startsWith(url)) seen = true; });
      // An answer the page may not read would look just like a refusal, so only what arrives there counts.
      await fetch(url, { mode: 'no-cors' }).catch(() => {}); await new Promise((go) => setTimeout(go, 200)); return seen;
    }, `http://127.0.0.1:${(other.address() as AddressInfo).port}`);
    return { arrived, stopped };
  } finally { other.close(); }
}

test("even code that tried to send something would be stopped by the page's own rules", async ({ page }) => {
  for (const at of ['http://127.0.0.1:4403/benchtally/', '/']) { await page.goto(at); await expect(page.locator('h1')).toBeVisible(); expect(await send(page), at).toEqual({ arrived: 0, stopped: true }); }
  // A page without those rules does send it. Without this part nobody would know that the check above can fail. It comes from a
  // server of its own, because Chrome treats an answer that a test makes up as a page from the internet, and stops that one itself.
  const index = readFileSync('dist/index.html', 'utf8'); const bare = index.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, ''); expect(bare).not.toBe(index);
  const server = createServer((_, res) => { res.setHeader('content-type', 'text/html'); res.end(bare); }); await new Promise<void>((go) => server.listen(4402, '127.0.0.1', go));
  // Free this port before the receiver starts. The different host names keep the origins distinct.
  try { await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`); } finally { await new Promise<void>((done) => server.close(() => done())); }
  expect(await send(page)).toEqual({ arrived: 1, stopped: false });
});
