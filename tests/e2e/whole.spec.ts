import { expect, test } from '@playwright/test';
import { call, guest, noSideScroll, recipes } from './help.ts';

test('see every order and all omissions before saving', async ({ page }) => {
  await guest(page); await page.goto('/sales/import');
  const rows = Array.from({ length: 32 }, (_, i) => `2026-06-01,${100 + i},Jar,${i < 8 ? 1 : -1},18`);
  await page.getByLabel('Paste your sales').fill(['Date,Order,Item,Qty,Price', ...rows].join('\n'));
  await page.getByRole('button', { name: 'Read my sales' }).click();
  const show = page.getByRole('button', { name: /Show all/ }); await expect(show).toBeVisible(); await show.click();
  await expect(page.getByTestId('sales-preview').locator('tbody tr')).toHaveCount(8);
  const left = page.locator('details').filter({ hasText: 'Left out' });
  await expect(left).toContainText('131'); await expect(left).toContainText('1 or more'); await expect(left).toContainText('by hand');
  await expect(page.getByRole('button', { name: /Save 8 orders.*24 left out/ })).toBeEnabled(); await noSideScroll(page, 'whole orders');
});

test('a count keeps its day through a locked refusal and a reload', async ({ page }) => {
  await guest(page); await call(page, 'POST', '/materials', { name: 'Wax', unit: 'lb' });
  await call(page, 'POST', '/records/2025/lump', { kind: 'opening', value: 1000000 }); await call(page, 'POST', '/records/2025/lock', {});
  await page.goto('/count'); const date = page.getByLabel('Counted on'); const wax = page.getByLabel(/Wax found/);
  await date.fill('2025-12-31'); await wax.fill('11.25'); await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(page.locator('main')).toContainText('locked'); await page.getByRole('button', { name: 'Go back' }).click(); await page.reload();
  await expect(wax).toHaveValue('11.25'); await expect(date).toHaveValue('2025-12-31');
  await page.goto('/records?year=2025'); await expect(page.getByTestId('year-status')).toContainText('Unlock');
  await expect(page.getByTestId('checklist')).toHaveCount(0); await expect(page.locator('#catch-up')).toHaveCount(0);
});

test('the pay unit is visible on the Bench', async ({ page }) => {
  await guest(page); await recipes(page, ['Candle']); await page.goto('/bench');
  const rate = page.locator('.payrow .pay').first(); await expect(rate).toBeVisible();
  expect(await rate.evaluate(el => el.querySelector('.sr') === null && /hour|hr/.test(el.textContent!))).toBe(true);
});
