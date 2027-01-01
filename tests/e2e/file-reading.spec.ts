import { expect, test, type Page } from '@playwright/test';
import { call, guest, noSideScroll } from './help.ts';

const file = 'Date,Web Ref,Order ID,Item,Price\n2026-04-10,A1,I1,Fig,10';
const open = async (page: Page, rows: string, column: string) => {
  await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill(rows);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  const pick = page.getByTestId('choose-order');
  await expect(pick).toContainText('Web Ref: A1'); await expect(pick).toContainText('Order ID: I1');
  await expect(save(page)).toBeDisabled();
  await pick.getByRole('button', { name: new RegExp(column) }).click();
};
const save = (page: Page) => page.locator('.savebar .btn');
const total = async (page: Page) => (await call(page, 'GET', '/sales')).body.sales.reduce((sum: number, s: { total: number }) => sum + s.total, 0);

test('a quantity choice shows the first differing row and saves only the chosen amounts', async ({ page }) => {
  await guest(page); await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill('Date,Order ID,Item,Price,Qty,Units\n2026-04-10,A1,Fig,10,1,1\n2026-04-11,B2,Pot,5,2,3');
  await page.getByRole('button', { name: 'Read my sales' }).click();
  const pick = page.getByTestId('choose-qty');
  await expect(pick).toContainText('Which column tells us how many sold? The quantities on row 3 disagree.');
  await expect(pick).toContainText('Qty: 2'); await expect(save(page)).toBeDisabled();
  await pick.getByRole('button', { name: /Units: 3/ }).click();
  await expect(page.locator('main')).toContainText('Buyers paid $25.00');
  await save(page).click(); await expect(page.getByRole('heading', { name: '2 sales added' })).toBeVisible();
  expect(await total(page)).toBe(25e6);
});

test('a partial file can leave out the overlap without removing an earlier order', async ({ page }) => {
  await guest(page); await open(page, file + '\n2026-04-11,B2,I2,Pot,20', 'Web Ref');
  await save(page).click(); await expect(page.getByRole('heading', { name: '2 sales added' })).toBeVisible();
  await open(page, file + '\n2026-04-12,C3,I3,Tin,8', 'Order ID');
  const note = page.getByTestId('again');
  await expect(note).toContainText('Row 2 in this file: 2026-04-10, I1'); await expect(note).not.toContainText(/undo/i);
  await expect(save(page)).toBeDisabled(); await noSideScroll(page, 'overlap');
  await note.getByRole('button', { name: "Yes, it's the same sale. Skip it." }).click();
  await save(page).click(); await expect(page.getByRole('heading', { name: '1 sale added' })).toBeVisible();
  expect(await total(page)).toBe(38e6);
});

test('a second tab must check again, and a failed check has a way back', async ({ page }) => {
  await guest(page); await open(page, file, 'Web Ref');
  const other = await page.context().newPage(); await open(other, file, 'Order ID');
  await expect(save(other)).toBeEnabled(); await save(page).click();
  await expect(page.getByRole('heading', { name: '1 sale added' })).toBeVisible();
  await save(other).click(); const retry = other.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible(); await expect(save(other)).toBeDisabled();
  await other.evaluate(() => {
    const text = Request.prototype.text;
    Request.prototype.text = async function () {
      if (this.url.endsWith('/sales/check')) { Request.prototype.text = text; throw Error('Check interrupted'); }
      return text.call(this);
    };
  });
  await retry.click(); await expect(other.locator('.savebar')).toContainText('Check failed. Nothing saved.');
  await expect(save(other)).toBeDisabled(); await retry.click(); await expect(other.getByTestId('again')).toBeVisible();
  await expect(save(other)).toBeDisabled(); expect(await total(page)).toBe(10e6); await other.close();
});
