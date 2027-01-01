import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, put, recipes, record } from './help.ts';

// From the full audit: what is said to be saved is saved, and nothing is thrown away or moved without a question.

const M = 1_000_000;
const lastYear = async (page: Page) => Number((await day(page)).slice(0, 4)) - 1;
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const ok = async (page: Page, method: string, path: string, body: unknown = {}) => { const r = await call(page, method, path, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const jar = (s: { items: { id: number; name: string }[] }) => s.items.find((i) => i.name === 'Jar')!;

test('BTXT1: a setting put back to what it was a moment ago is saved', async ({ page }) => {
  await guest(page); await page.goto('/settings');
  const hourly = page.getByLabel('Your time is worth, per hour'); const auto = page.getByLabel('Make what is missing when something sells'); const was = await hourly.inputValue();
  const save = async () => { await page.getByRole('button', { name: 'Save settings' }).click(); await expect(page.getByText('Settings saved.')).toBeVisible(); };
  await hourly.fill('35'); await auto.uncheck(); await save(); expect((await state(page)).shop).toMatchObject({ hourly: 35 * M, autoMake: false });
  await hourly.fill(was); await auto.check(); await save();
  await expect.poll(async () => { const { hourly: h, autoMake } = (await state(page)).shop; return { hourly: h, autoMake }; }).toEqual({ hourly: Number(was) * M, autoMake: true });
});

test('NEW2: a new low mark leaves a price with more decimals than the form shows alone', async ({ page }) => {
  await guest(page); const { id: wax } = await ok(page, 'POST', '/materials', { name: 'Wax', unit: 'each' }); const { id: jars } = await ok(page, 'POST', '/materials', { name: 'Jar', unit: 'each' });
  await ok(page, 'POST', '/purchases', { date: await day(page), supplier: '', note: '', delivery: M, lines: [{ itemId: wax, packs: M, size: M, unit: 'each', cost: 10 * M }, { itemId: jars, packs: M, size: M, unit: 'each', cost: 20 * M }] });
  const was = (await state(page)).items.find((i: { id: number }) => i.id === wax).price; expect(was.cost).toBe(10_333_333);
  await page.goto(`/shelf/${wax}`); await page.getByRole('button', { name: /^Edit/ }).first().click();
  await dialog(page).getByLabel(/Tell me when/).fill('3'); await dialog(page).getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Material saved.')).toBeVisible();
  const now = (await state(page)).items.find((i: { id: number }) => i.id === wax); expect(now.lowAt).toBe(3 * M); expect(now.price).toEqual(was);
});

test('BTT2: Escape, the cross and Cancel ask before they throw typing away', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench');
  await record(page, /Sold something/); const box = dialog(page); const many = box.getByLabel('How many');
  // Nothing typed yet, so there is nothing to ask about.
  await page.keyboard.press('Escape'); await expect(box).toHaveCount(0);
  await record(page, /Sold something/); await many.fill('7');
  const ways = [() => page.keyboard.press('Escape'), () => box.getByRole('button', { name: 'Close', exact: true }).click(), () => box.getByRole('button', { name: 'Cancel' }).click()];
  for (const way of ways) {
    await way(); await expect(box).toContainText('Close without saving what you typed?');
    await box.getByRole('button', { name: 'Keep typing' }).click(); await expect(many).toHaveValue('7');
  }
  // Again and again, without touching anything else: some browsers close a dialog on the second one by themselves.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  await expect(box).toBeVisible(); await expect(many).toHaveValue('7'); await axe(page, 'a dialog that asks');
  await box.getByRole('button', { name: 'Throw it away' }).click(); await expect(box).toHaveCount(0); expect((await state(page)).counts.sales).toBe(0);
});

test('BTT12: a sale dated last year shows what it does to that year before it is saved', async ({ page }) => {
  await guest(page); const y = await lastYear(page); await ok(page, 'PATCH', '/shop', { recordsStart: `${y}-01-01` }); await recipes(page, ['Fig candle']); await page.goto('/bench');
  await record(page, /Sold something/); const box = dialog(page); await box.getByLabel('Date').fill(`${y}-11-02`); await box.getByRole('button', { name: 'Save sale' }).click();
  await expect(box).toContainText(`Cost of goods for ${y} goes from $0.00 to $`); expect((await state(page)).counts.sales).toBe(0);
  await noSideScroll(page, 'an old sale'); await box.getByRole('button', { name: 'Save anyway' }).click(); await expect(box).toHaveCount(0); expect((await state(page)).counts.sales).toBe(1);
});

test('a first sale after a year with typed totals is compared with the cost Year end already shows', async ({ page }) => {
  await guest(page); const y = await lastYear(page); await ok(page, 'PATCH', '/shop', { recordsStart: `${y - 1}-01-01` }); await recipes(page, ['Fig candle']);
  await ok(page, 'POST', `/records/${y - 1}/lump`, { kind: 'purchases', value: 100 * M }); await ok(page, 'POST', `/records/${y - 1}/lump`, { kind: 'closing', value: 40 * M });
  await page.goto('/bench'); await record(page, /Sold something/); const box = dialog(page); await box.getByLabel('Date').fill(`${y}-11-02`); await box.getByRole('button', { name: 'Save sale' }).click();
  await expect(box).toContainText(`Cost of goods for ${y} goes from $40.00 to $`); await expect(box).not.toContainText('from $0.00');
});

test('BTT13: undoing an import of recipes says how many go and how many were changed since', async ({ page }) => {
  await guest(page); const [one] = await recipes(page, ['Fig candle', 'Pine candle', 'Rose candle']); await ok(page, 'POST', `/recipes/${one}/price`, { price: 20 * M });
  await page.goto('/import'); await page.getByRole('button', { name: 'Undo that import' }).click();
  await expect(dialog(page)).toContainText('3 recipes go'); await expect(dialog(page)).toContainText('You have changed 1 of them since then.'); await axe(page, 'undo an import');
  await dialog(page).getByRole('button', { name: 'Keep it' }).click(); expect((await state(page)).recipes).toHaveLength(3);
  await page.getByRole('button', { name: 'Undo that import' }).click(); await dialog(page).getByRole('button', { name: 'Undo the import' }).click(); await expect(page.getByText('Import undone.')).toBeVisible();
  expect((await state(page)).recipes).toEqual([]); await expect(page.getByTestId('last-import')).toHaveCount(0);
});

test('BTC1: an import of sales can be undone later, and is forgotten', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const today = await day(page);
  const paste = async () => { await page.goto('/sales/import'); await put(page.getByRole('textbox'), `Date\tProduct\tPrice\n${today}\tMystery tin\t18.00`); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  await paste(); await page.getByRole('button', { name: 'Save 1 order' }).click(); await page.getByRole('link', { name: 'See my sales' }).click(); expect((await state(page)).counts.sales).toBe(1);
  await page.goto('/sales/import'); await expect(page.getByTestId('last-import')).toContainText('Your last import added 1 sale'); await noSideScroll(page, 'the last import of sales');
  await page.getByRole('button', { name: 'Undo that import' }).click(); await dialog(page).getByRole('button', { name: 'Undo the import' }).click(); await expect(page.getByTestId('last-import')).toHaveCount(0);
  expect((await state(page)).counts.sales).toBe(0);
  await paste(); await expect(page.getByText('Nothing is saved yet.')).toBeVisible(); await expect(page.getByText('You have imported a file like this before')).toHaveCount(0);
});

test('NEW1: deleting a set of fees names the recipes that lose it, and can be refused', async ({ page }) => {
  await guest(page); const { id } = await ok(page, 'POST', '/fees', { name: 'Market stall', pct: 100_000, perOrder: 0, perItem: 0, isDefault: false });
  await recipes(page, ['Fig candle', 'Pine candle']); for (const r of (await state(page)).recipes) await ok(page, 'PATCH', `/recipes/${r.id}`, { name: r.name, makes: r.makes, minutes: r.minutes, price: r.price, waste: r.waste, postage: r.postage, note: r.note, feeId: id, lines: r.lines.map((l: Record<string, unknown>) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) });
  const open = async () => { await page.getByRole('button', { name: /^Market stall/ }).click(); await page.getByRole('button', { name: 'Delete this fee set' }).click(); await expect(dialog(page)).toContainText('Fig candle and Pine candle use these fees and would have none.'); };
  await page.goto('/settings'); await open(); await axe(page, 'delete fees'); await dialog(page).getByRole('button', { name: 'Keep it' }).click(); expect((await state(page)).recipes.map((r: { feeId: number }) => r.feeId)).toEqual([id, id]);
  await open(); await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click(); await expect(dialog(page)).toHaveCount(0); expect((await state(page)).recipes.map((r: { feeId: number | null }) => r.feeId)).toEqual([null, null]);
});

test('BTT11, BTXT18: locking an unfinished year asks, and unlocking names every year that opens', async ({ page }) => {
  await guest(page); const y = await lastYear(page); await ok(page, 'PATCH', '/shop', { recordsStart: `${y - 1}-01-01` });
  for (const at of [y - 1, y]) { await ok(page, 'POST', '/sales', { date: `${at}-05-01`, channel: '', orderNo: '', feeId: null, fee: null, postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, note: '', lines: [{ itemId: null, label: 'Tin', qty: 1, price: 5 * M }] }); }
  await page.goto(`/records?year=${y}`); const lock = page.getByRole('button', { name: `Lock ${y}` });
  // The sale has no recipe, so its line for the year says what is missing.
  await expect(page.getByRole('row', { name: /Tin/ })).toContainText('Cost missing');
  await lock.click(); await expect(dialog(page)).toContainText(`${y} is not finished:`); await axe(page, 'lock an unfinished year'); await noSideScroll(page, 'lock');
  await dialog(page).getByRole('button', { name: 'Not yet' }).click(); expect((await call(page, 'GET', `/records/${y}`)).body.locked).toBeNull();
  await ok(page, 'POST', `/records/${y - 1}/lock`); await page.reload(); await lock.click(); await dialog(page).getByRole('button', { name: 'Lock it anyway' }).click(); await expect(page.getByRole('heading', { name: `${y} is locked` })).toBeVisible();
  await page.goto(`/records?year=${y - 1}`); await page.getByRole('button', { name: `Unlock ${y - 1}`, exact: true }).click();
  await expect(dialog(page)).toContainText(`Unlock ${y - 1} and ${y}?`); expect((await call(page, 'GET', `/records/${y}`)).body.locked).not.toBeNull();
  await dialog(page).getByRole('button', { name: `Unlock ${y - 1} and ${y}` }).click(); await expect(page.getByText(`${y - 1} and ${y} are open for changes.`)).toBeVisible();
});

test('BTT14: opening a backup says how new each side is', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await ok(page, 'POST', '/purchases', { date: await day(page), supplier: '', note: '', delivery: 0, lines: [{ itemId: jar(await state(page)).id, packs: M, size: M, unit: 'each', cost: M }] });
  await page.goto('/settings'); await page.getByLabel('Backup file').setInputFiles({ name: 'everything.json', mimeType: 'application/json', buffer: readFileSync('tests/fixtures/old-paid-version.json') });
  await expect(dialog(page).getByText(/Its last entry is from [A-Z][a-z]{2} \d+, \d{4}/)).toHaveCount(2);
});
