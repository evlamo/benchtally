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

test('a repeated Name cannot quietly split an order or reveal a buyer', async ({ page }) => {
  await guest(page);
  for (const shopify of [false, true]) {
    await page.goto('/sales/import');
    const text = shopify ? `Name,Financial Status,Created at,Lineitem quantity,Lineitem name,Lineitem price
Private text,paid,2026-02-01,1,Jar,99
SOAP1001,paid,2026-02-01,2,Jar,18
SOAP1001,,2026-02-01,1,Tin,19` : `Name,Date,Item,Price
Private text,2026-02-01,Jar,18
Private text,2026-02-01,Tin,19`;
    await page.getByLabel('Paste your sales').fill(text); await page.getByRole('button', { name: 'Read my sales' }).click();
    const save = page.getByRole('button', { name: /^Save \d+ order/ });
    await expect(page.locator('main')).not.toContainText('Private text');
    if (shopify) {
      await expect(page.getByTestId('sales-totals')).toContainText('$55.00'); await expect(save).toBeEnabled();
      await expect(page.getByTestId('sales-preview')).toContainText('SOAP1001');
      await expect(page.locator('details').filter({ hasText: 'Left out' })).toContainText('Rows: 2');
      await page.getByLabel('Order number (optional)').selectOption('');
    }
    await expect(page.locator('main')).toContainText('Orders may be split'); await expect(save).toBeDisabled();
    await page.getByLabel('Each row is a separate order').check(); await expect(save).toBeEnabled();
    await noSideScroll(page, 'split orders');
  }
});

test('an order column with another heading asks first, and picking it gives the right total', async ({ page }) => {
  for (const heading of ['order_number', 'Invoice number', 'Receipt']) {
    await guest(page); await page.goto('/sales/import');
    await page.getByLabel('Paste your sales').fill(`Date,${heading},Item,Qty,Price,Shipping\n2026-02-01,A1,Fig,1,10,5\n2026-02-01,A1,Pot,2,10,5\n2026-02-03,B2,Fig,1,10,5`);
    await page.getByRole('button', { name: 'Read my sales' }).click();
    const save = page.getByRole('button', { name: /^Save \d+ order/ });
    await expect(page.locator('main')).toContainText(`The same value appears more than once in ${heading}`); await expect(save).toBeDisabled();
    await page.getByLabel('Order number (optional)').selectOption('1');
    await expect(page.locator('main')).not.toContainText('Orders may be split');
    await expect(page.getByTestId('sales-totals')).toContainText('$50.00'); await expect(save).toBeEnabled(); await expect(save).toContainText('2 orders');
  }
});

test('correcting an earlier split import warns before the same sales count twice', async ({ page }) => {
  await guest(page);
  const open = async () => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill('Date,order_number,Item,Qty,Price,Shipping\n2026-02-01,FOX,Fig,1,10,5\n2026-02-01,FOX,Pot,2,10,5\n2026-02-03,BEE,Fig,1,10,5'); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  const save = page.getByRole('button', { name: /^Save \d+ order/ }); const again = page.getByTestId('again'); const pick = page.getByLabel('Order number (optional)');
  await open(); await page.getByLabel('Each row is a separate order').check(); await save.click(); await expect(page.getByRole('heading', { name: '3 sales added' })).toBeVisible();
  await open(); await expect(page.getByTestId('repeats')).toContainText('3 sales match saved entries and are left out'); await expect(save).toBeDisabled(); await expect(again).toHaveCount(0);
  await pick.selectOption('1'); await expect(again).toContainText('Are all 2 of these orders already recorded?'); await expect(save).toBeDisabled(); await noSideScroll(page, 'sales already here');
  const different = again.getByRole('button', { name: 'No, these are different sales. Add them.' }); await different.click(); await expect(save).toBeEnabled(); await different.click(); await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Use another file' }).click(); await page.getByRole('button', { name: 'Undo that import' }).click(); await page.getByRole('button', { name: 'Undo the import' }).click(); await expect(page.getByTestId('last-import')).toHaveCount(0);
  await open(); await pick.selectOption('1'); await expect(save).toBeEnabled(); await expect(again).toHaveCount(0); await expect(page.getByTestId('sales-totals')).toContainText('$50.00');
  await save.click(); await expect(page.getByRole('heading', { name: '2 sales added' })).toBeVisible();
  // The other way round: saved with numbers, then read without them.
  await open(); await expect(page.getByTestId('repeats')).toContainText('2 orders are already here'); await pick.selectOption(''); await expect(again).toContainText('Are all 3 of these orders already recorded?'); await expect(save).toBeDisabled();
});

test('a file with earlier sales says what it does to later ones before it saves', async ({ page }) => {
  await guest(page); const ok = async (path: string, body: unknown) => { const r = await call(page, 'POST', path, body); expect(r.status, path).toBe(200); return r.body; };
  const { id: jar } = await ok('/materials', { name: 'Jar', unit: 'each' });
  await ok('/recipes', { name: 'Fig', makes: 1, waste: 0, minutes: null, price: 10e6, postage: 0, feeId: null, note: '', lines: [{ itemId: jar, amount: 1e6, unit: 'each' }] });
  const buy = (date: string, cost: number) => ok('/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: jar, packs: 1e6, size: 1e6, unit: 'each', cost: cost * 1e6 }] });
  await buy('2026-01-05', 2); await buy('2026-10-05', 6);
  const open = async (date: string) => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill(`Date,Item,Price\n${date},Fig,10`); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  const save = page.getByRole('button', { name: /^Save \d+ order/ }); const done = page.getByRole('heading', { name: '1 sale added' });
  await open('2026-12-01'); await save.click(); await expect(done).toBeVisible();
  await open('2026-02-01'); await save.click();
  await expect(page.locator('main')).toContainText('1 past sale will show a different cost.');
  await expect(page.locator('main')).toContainText('cost $4.00 to $6.00, kept $6.00 to $4.00');
  await expect(page.locator('main')).toContainText('Cost of goods for 2026 goes from $4.00 to $8.00.'); await expect(done).toHaveCount(0); await noSideScroll(page, 'earlier sales');
  await page.getByRole('button', { name: /^Save anyway: 1 order/ }).click(); await expect(done).toBeVisible();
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
