import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, call, dialog, file, guest, noSideScroll, recipes, record } from './help.ts';

// Two tabs of one browser. A change goes into the shop its tab shows, or nowhere.

const old = readFileSync('tests/fixtures/old-paid-version.json');
const give = (page: Page, buffer: Buffer = old) => page.getByLabel('Backup file').setInputFiles({ name: 'everything.json', mimeType: 'application/json', buffer });
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const names = async (page: Page): Promise<string[]> => (await state(page)).recipes.map((r: { name: string }) => r.name);
const moved = (page: Page) => page.getByRole('region', { name: 'Shop changed' });
async function addMaterial(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add a material' }).first().click();
  await dialog(page).getByLabel('Name').fill(name); await dialog(page).getByLabel('Kept in').selectOption('lb');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
}

test('a first page left open knows about a shop made since, and asks before a backup takes its place', async ({ page, context }) => {
  await page.goto('/'); await expect(page.getByText('Look around a sample shop')).toBeVisible();
  const other = await context.newPage(); await guest(other); await recipes(other, ['Fig candle', 'Pine candle']);
  await give(page);
  await expect(dialog(page)).toContainText('It takes the place of My shop, with 2 recipes and 0 sales.');
  await axe(page, 'the question before a shop is replaced'); await noSideScroll(page, 'the question before a shop is replaced');
  await expect(dialog(page).getByRole('button', { name: 'Open', exact: true })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  expect(await names(other)).toEqual(['Fig candle', 'Pine candle']);
});

test('the question is asked again when the shop changes while it is being answered', async ({ page, context }) => {
  await page.goto('/'); await expect(page.getByText('Look around a sample shop')).toBeVisible();
  await give(page); await expect(dialog(page).getByRole('button', { name: 'Open', exact: true })).toBeVisible();
  const other = await context.newPage(); await guest(other); await recipes(other, ['Fig candle']);
  await dialog(page).getByRole('button', { name: 'Open', exact: true }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('Your shop changed just now, so nothing was replaced.');
  await expect(dialog(page)).toContainText('It takes the place of My shop, with 1 recipe and 0 sales.'); expect(await names(other)).toEqual(['Fig candle']);
  await recipes(other, ['Pine candle']);
  await dialog(page).getByRole('button', { name: 'Replace my shop' }).click();
  await expect(dialog(page)).toContainText('with 2 recipes and 0 sales.'); expect(await names(other)).toEqual(['Fig candle', 'Pine candle']);
  await dialog(page).getByRole('button', { name: 'Replace my shop' }).click(); await page.waitForURL('**/bench');
  expect(await names(page)).toHaveLength(5);
});

test('real work stays in the real shop while another tab looks at the sample, and outlives it', async ({ page, context }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/shelf');
  const other = await context.newPage(); await other.goto('/start'); await other.getByRole('button', { name: 'Look around a sample shop' }).click(); await other.waitForURL('**/bench');
  await expect(other.getByText('Sample shop. Everything here is made up.')).toBeVisible();
  await addMaterial(page, 'Lost wax'); await expect(page.locator('main').getByText('Lost wax').first()).toBeVisible();
  await expect(page.getByText('Sample shop. Everything here is made up.')).toHaveCount(0);
  await other.goto('/shelf'); await expect(other.getByText('Soy wax flakes').first()).toBeVisible(); await expect(other.getByText('Lost wax')).toHaveCount(0);
  // A reload keeps each tab in the shop it shows, and a new tab opens the maker's own.
  await page.reload(); await expect(page.locator('main').getByText('Lost wax').first()).toBeVisible();
  const third = await context.newPage(); await third.goto('/shelf'); await expect(third.locator('main').getByText('Lost wax').first()).toBeVisible();
  await other.getByRole('button', { name: 'Back to my shop' }).click(); await other.waitForURL('**/bench');
  await other.goto('/shelf'); await expect(other.locator('main').getByText('Lost wax').first()).toBeVisible();
});

test('a sale typed for one shop is not saved in the shop that took its place', async ({ page, context, browser }) => {
  // The other shop is made the same way in another browser, so its product has the same number in it.
  const away = await browser.newContext(); const there = await away.newPage(); await there.goto(new URL('/start', test.info().project.use.baseURL).href);
  await guest(there); await recipes(there, ['Pine candle']); const pine = Buffer.from((await file(there, '/export/everything.json')).text); await away.close();
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench');
  await record(page, /Sold something/); await dialog(page).getByRole('button', { name: 'Postage, discount, fees' }).click(); await dialog(page).getByLabel('Order number').fill('MINE-1');
  const other = await context.newPage(); await other.goto('/settings'); await give(other, pine);
  await dialog(other).getByRole('button', { name: 'Replace my shop' }).click(); await other.waitForURL('**/bench');
  const before = await state(other); expect(before.recipes.map((r: { name: string }) => r.name)).toEqual(['Pine candle']);
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('This shop was replaced in another tab. Nothing was saved. What you typed is still here.');
  await expect(dialog(page).getByLabel('Order number')).toHaveValue('MINE-1'); expect(await state(other)).toEqual(before);
  await axe(page, 'a sale for a shop that is gone'); await noSideScroll(page, 'a sale for a shop that is gone');
  await dialog(page).getByRole('button', { name: 'Show my shop' }).click();
  await expect(dialog(page)).toHaveCount(0); expect(await names(page)).toEqual(before.recipes.map((r: { name: string }) => r.name));
  await expect(moved(page)).toHaveCount(0);
});

test('a tab says early that its shop is gone, and offers the way on', async ({ page, context }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/recipes');
  const other = await context.newPage(); await other.goto('/settings'); await give(other);
  await dialog(other).getByRole('button', { name: 'Replace my shop' }).click(); await other.waitForURL('**/bench');
  await expect(moved(page)).toContainText('This shop was replaced in another tab.'); await axe(page, 'a shop that is gone'); await noSideScroll(page, 'a shop that is gone');
  await expect(page.locator('main').getByText('Fig candle').first()).toBeVisible();
  await moved(page).getByRole('button', { name: 'Show my shop' }).click();
  await expect(moved(page)).toHaveCount(0); await expect(page.locator('main').getByText('Fig candle')).toHaveCount(0);
  await other.goto('/settings'); await other.getByRole('button', { name: 'Delete shop' }).click();
  const name = (await state(other)).shop.name; await dialog(other).getByLabel('Shop name').fill(name); await dialog(other).getByRole('button', { name: 'Delete everything' }).click(); await other.waitForURL('**/start');
  await expect(moved(page)).toContainText('This shop was deleted in another tab.');
  await moved(page).getByRole('button', { name: 'Go to the first page' }).click(); await page.waitForURL('**/start');
});

test('a tab shows what another tab saved in the same shop, without being asked', async ({ page, context }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/shelf');
  const other = await context.newPage(); await other.goto('/shelf'); await addMaterial(other, 'Beeswax');
  await expect(page.locator('main').getByText('Beeswax').first()).toBeVisible();
});
