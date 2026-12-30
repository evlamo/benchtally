import { expect, test } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, recipes, record } from './help.ts';

// Faults found by the last review of the app, walked through the way a person would meet them.

const M = 1_000_000;

test('the skip link is seen when the keyboard reaches it', async ({ page }) => {
  await guest(page); await page.goto('/bench'); await expect(page.getByRole('heading', { name: 'Bench', level: 1 }).locator('visible=true')).toBeVisible();
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to the page' });
  await expect(skip).toBeFocused(); expect((await skip.boundingBox())!.height).toBeGreaterThanOrEqual(24);
  await page.keyboard.press('Enter'); await expect(page.locator('#main')).toBeFocused();
});

test('the sale form shows what the saved sale will say', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']);
  const wax = (await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === 'Soy wax').id;
  await call(page, 'POST', '/purchases', { date: await day(page, 3), supplier: '', delivery: 3.33 * M, note: '', lines: [{ itemId: wax, packs: M, size: 7 * M, unit: 'lb', cost: 47.77 * M }] });
  await page.goto('/sales'); await record(page, /Sold something/);
  await dialog(page).getByLabel('How many').fill('7');
  const sum = page.getByTestId('sale-sum');
  await expect(sum).not.toContainText('about');
  await axe(page, 'a sale being typed');
  const kept = (await sum.innerText()).match(/Kept before your time\s*(-?\$[\d.,]+)/)![1]!;
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(page.getByText(`Sale saved. Kept ${kept}.`)).toBeVisible();
});

test('an edited batch says how it moves the year before it is saved', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']);
  const s = (await call(page, 'GET', '/state')).body;
  await call(page, 'POST', '/batches', { date: await day(page, 2), recipeId: id, planned: 6, made: 6, note: '' });
  await call(page, 'POST', '/sales', { date: await day(page, 2), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: s.recipes[0].productId, label: '', qty: 2, price: 18 * M }] });
  await page.goto('/history'); await page.getByRole('button', { name: /^Edit Made Fig candle/ }).click();
  await dialog(page).getByLabel('How many came out').fill('3');
  await dialog(page).getByRole('button', { name: /^Save/ }).click();
  await expect(dialog(page).getByText(/changes numbers from before/)).toBeVisible();
  await axe(page, 'an edit that moves the year'); await noSideScroll(page, 'an edit that moves the year');
  await dialog(page).getByRole('button', { name: /^Save/ }).click();
  await expect(dialog(page)).toHaveCount(0);
});

test('a new material bought and used by different kinds of unit can be put right', async ({ page }) => {
  await guest(page); await page.goto('/recipes/new');
  const line = page.getByRole('group', { name: 'Material 1' });
  await line.getByLabel('Name').fill('Fragrance oil'); await line.getByLabel('Amount').fill('3');
  await line.getByLabel('Unit').selectOption({ label: 'pieces' });
  // Until "Bought by" is picked by hand it follows the unit.
  await line.getByLabel('Unit').selectOption('oz'); await expect(line.getByLabel('Bought by')).toHaveValue('oz');
  await line.getByLabel('Bought by').selectOption('each'); await expect(line.getByLabel('Unit')).toHaveValue('each');
  await line.getByLabel('Unit').selectOption('oz');
  await expect(line).toContainText('You buy Fragrance oil by count and use it by weight.');
});

test('the order of dates is asked once for the same kind of file', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle', 'Pine candle']);
  const read = async (rows: string) => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill(`Sale Date,Order ID,Item Name,Quantity,Price\n${rows}`); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  await read('03/04/2026,1,Fig candle,1,18.00'); await page.getByLabel('Day first').check();
  await page.getByRole('button', { name: 'Save 1 order' }).click(); await expect(page.getByRole('heading', { name: '1 sale added' }).locator('visible=true')).toBeVisible();
  await read('05/06/2026,2,Fig candle,1,18.00'); await expect(page.getByLabel('Day first')).toBeChecked();
});
