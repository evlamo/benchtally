import { expect, test, type Page } from '@playwright/test';
import { axe, call, dialog, guest, noSideScroll } from './help.ts';

// Left-out rows of a sales file, locked years that are opened or unlocked, steps a calculator confirms, and questions before something goes.

const M = 1_000_000;
const ok = async (page: Page, method: string, path: string, body: unknown = {}) => { const r = await call(page, method, path, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const buy = (page: Page, date: string, itemId: number, size: number, cost: number) => ok(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId, packs: M, size: size * M, unit: 'each', cost: cost * M }] });
const recipe = (page: Page, name: string, itemId: number) => ok(page, 'POST', '/recipes', { name, makes: 1, minutes: null, price: 18 * M, waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId, amount: M, unit: 'each' }] });
const sell = (page: Page, date: string, itemId: number) => ok(page, 'POST', '/sales', { date, channel: '', orderNo: '', feeId: null, fee: null, postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, note: '', lines: [{ itemId, label: '', qty: 1, price: 18 * M }] });
const openFile = async (page: Page, name: string) => { await page.goto('/start'); await page.getByLabel('Backup file').setInputFiles(`tests/fixtures/${name}.json`); await expect(dialog(page)).toBeVisible(); };
const sum = (page: Page, row: string) => page.getByTestId('sum').getByRole('row', { name: row }).getByRole('cell');

test('a file shaped like Square\'s, with a minus on each discount, reads them as money off and says so', async ({ page }) => {
  await guest(page); await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill(`Date,Time,Category,Item,Qty,Gross Sales,Discounts,Net Sales,Tax,Transaction ID,Event Type
2026-06-02,10:05:00,Candles,Fig candle,1,$100.00,-$10.00,$90.00,$7.43,SQ1,Payment
2026-06-03,14:10:00,Candles,Fig candle,1,$80.00,$0.00,$80.00,$6.60,SQ2,Payment
2026-06-08,09:35:00,Candles,Fig candle,-1,-$20.00,$2.00,-$18.00,-$1.49,SQ3,Refund`);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $170.00.');
  await expect(page.getByTestId('how-counted')).toContainText('Discounts: taken off. Every discount on a sale in this file has a minus sign, so it lowers what the buyer paid, such as $10.00 on order SQ1.');
  await expect(page.locator('details').filter({ hasText: 'Left out' })).toContainText('Order SQ3. Rows: 4');
  await axe(page, 'minus discounts'); await noSideScroll(page, 'minus discounts');
  await page.getByRole('button', { name: 'Save 2 orders, 1 left out' }).click();
  await expect(page.getByRole('heading', { name: '2 sales added' }).locator('visible=true')).toBeVisible();
  const { sales } = (await call(page, 'GET', '/sales')).body;
  expect(sales.map((x: { total: number }) => x.total).sort((a: number, b: number) => a - b)).toEqual([80e6, 90e6]);
});

test('a refund row leaves its whole order out; clean orders still save exactly', async ({ page }) => {
  await guest(page); const jar = (await ok(page, 'POST', '/materials', { name: 'Jar', unit: 'each' })).id; await buy(page, '2026-05-01', jar, 10, 25); await recipe(page, 'Fig candle', jar);
  await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill(`Order Date,Order Number,Item,Quantity,Price,Shipping,Discount,Transaction Fee
2026-06-01,7001,Fig candle,2,18.00,6.50,3.00,2.75
2026-06-09,7001,Fig candle,-1,18.00,6.50,3.00,2.75
2026-06-02,7002,Fig candle,1,18.00,6.50,0.00,1.60
2026-06-10,7002,Fig candle,-1,18.00,6.50,0.00,0.45`);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByTestId('sales-totals')).toHaveText('Buyers paid $0.00. Fees $0.00.'); await expect(page.getByTestId('how-counted')).toHaveCount(0);
  const out = page.locator('details').filter({ hasText: 'Left out' }); await expect(out).toContainText('Order 7001. Rows: 2, 3'); await expect(out).toContainText('Order 7002. Rows: 4, 5');
  await expect(page.getByRole('button', { name: 'Save 0 orders, 2 left out' })).toBeDisabled(); expect((await call(page, 'GET', '/sales')).body.sales).toEqual([]);
  await axe(page, 'left out'); await noSideScroll(page, 'left out');
  await page.getByRole('button', { name: 'Use another file' }).click();
  await page.getByLabel('Paste your sales').fill(`Order Date,Order Number,Item,Quantity,Price,Shipping,Discount,Transaction Fee
2026-06-01,7001,Fig candle,2,18.00,6.50,3.00,2.75
2026-06-02,7002,Fig candle,1,18.00,6.50,0.00,1.60`);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByTestId('sales-totals')).toHaveText('Buyers paid $64.00. Fees $4.35.');
  await page.getByRole('button', { name: 'Save 2 orders' }).click(); await expect(page.getByRole('heading', { name: '2 sales added' }).locator('visible=true')).toBeVisible();
  const sale = (await call(page, 'GET', '/sales')).body.sales.find((s: { orderNo: string }) => s.orderNo === '7001');
  expect([sale.total, sale.fee, sale.cost, sale.kept]).toEqual([39.5 * M, 2.75 * M, 5 * M, 31.75 * M]);
  await page.goto('/sales'); await expect(page.getByTestId('sales-list')).toContainText('$31.75');
});

test('unlocking one year asks first, with the locked cost of goods and what it becomes', async ({ page }) => {
  await guest(page); await ok(page, 'PATCH', '/shop', { recordsStart: '2025-01-01' });
  const jar = (await ok(page, 'POST', '/materials', { name: 'Jar', unit: 'each' })).id; const { productId } = (await recipe(page, 'Fig candle', jar), (await state(page)).recipes[0]);
  await sell(page, '2025-06-01', productId); await ok(page, 'POST', '/records/2025/lock'); await buy(page, '2026-02-01', jar, 10, 25);
  await page.goto('/records?year=2025'); const unlock = page.getByRole('button', { name: 'Unlock 2025', exact: true }); await unlock.click();
  await expect(dialog(page)).toContainText('Unlock 2025?'); await expect(dialog(page)).toContainText('Cost of goods for 2025 is locked at $0.00. Worked out again from your entries, it becomes $2.50.');
  await axe(page, 'unlock a year'); await noSideScroll(page, 'unlock a year');
  await dialog(page).getByRole('button', { name: 'Keep it locked' }).click(); await expect(dialog(page)).toHaveCount(0);
  await page.reload(); await expect(page.getByTestId('year-status')).toContainText('Locked.'); await expect(sum(page, 'Cost of goods')).toHaveText('$0.00');
  await unlock.click(); await dialog(page).getByRole('button', { name: 'Unlock 2025' }).click();
  await expect(page.getByText('2025 is open for changes.')).toBeVisible(); await expect(sum(page, 'Cost of goods')).toHaveText('$2.50');
  // Locked as it is now, it comes out the same.
  await ok(page, 'POST', '/records/2025/lock'); await page.reload(); await unlock.click(); await expect(dialog(page)).toContainText('locked at $2.50. Worked out again from your entries, it stays the same.');
});

test('a JSON file from 1.0.1 with a locked year says that its figures were worked out again', async ({ page }) => {
  const words = 'did not hold the locked figures of 2025. They were worked out again and can differ from what you locked. A .db backup from back then has them.';
  await openFile(page, 'version-1-0-1-locked'); await expect(dialog(page)).toContainText(words); await axe(page, 'open an older file'); await noSideScroll(page, 'open an older file');
  await dialog(page).getByRole('button', { name: /^Open/ }).click(); await expect(dialog(page)).toHaveCount(0); await expect(page.getByText('Backup opened.')).toBeVisible();
  await page.goto('/records?year=2025');
  for (let i = 0; i < 2; i++) {
    await expect(page.getByTestId('year-status')).toContainText('Locked.'); await expect(page.getByTestId('reworked')).toContainText(words); await expect(page.locator('main')).not.toContainText('the day you locked it');
    await expect(sum(page, 'Cost of goods')).toHaveText('$3.03'); await axe(page, 'an older locked year'); await noSideScroll(page, 'an older locked year'); await page.reload();
  }
});

test('a shelf counted after the lock: a JSON file from 1.0.1 shows one and the same start before and after a reload', async ({ page }) => {
  await openFile(page, 'version-1-0-1-counted'); await dialog(page).getByRole('button', { name: /^Open/ }).click(); await expect(page.getByText('Backup opened.')).toBeVisible();
  // By the link, as a new address would load the saved file again.
  await page.getByRole('link', { name: 'Year-end records' }).filter({ visible: true }).first().click(); await page.getByLabel('Year', { exact: true }).selectOption('2026');
  const first = await page.getByTestId('sum').innerText(); await page.goto('/records?year=2026'); await expect(page.getByTestId('sum')).toBeVisible();
  expect(await page.getByTestId('sum').innerText()).toBe(first); await expect(sum(page, 'Stock at the start')).toHaveText('$138.10');
});

test('undoing an import straight away and deleting a material ask first', async ({ page }) => {
  await guest(page); await page.goto('/import');
  await page.getByLabel(/Paste/).first().fill('Fig candle\nmakes 6\nWax, 3 lb, $30 for 10 lb\nJar, 6, $36 for 24'); await page.getByRole('button', { name: 'Read my sheet' }).click();
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await page.getByRole('button', { name: 'Undo this import' }).click();
  await expect(dialog(page)).toContainText('1 recipe goes, and the materials that came with it.'); await axe(page, 'undo this import'); await noSideScroll(page, 'undo this import');
  await dialog(page).getByRole('button', { name: 'Keep it' }).click(); expect((await state(page)).recipes).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo this import' }).click(); await dialog(page).getByRole('button', { name: 'Undo the import' }).click(); await expect(dialog(page)).toHaveCount(0); expect((await state(page)).recipes).toHaveLength(0);

  const { id } = await ok(page, 'POST', '/materials', { name: 'Ribbon', unit: 'm' }); await page.goto(`/shelf/${id}`);
  await page.getByRole('button', { name: 'Delete material' }).click(); await expect(dialog(page)).toContainText('Delete Ribbon?'); await axe(page, 'delete a material'); await noSideScroll(page, 'delete a material');
  await dialog(page).getByRole('button', { name: 'Keep it' }).click(); expect((await state(page)).items).toMatchObject([{ name: 'Ribbon', archived: false }]);
  await page.getByRole('button', { name: 'Delete material' }).click(); await dialog(page).getByRole('button', { name: 'Delete', exact: true }).click(); await page.waitForURL('**/shelf'); expect((await state(page)).items).toMatchObject([{ name: 'Ribbon', archived: true }]);
});

test('the steps of what the shelf is worth add up to its total when something is below zero', async ({ page }) => {
  await guest(page); const jar = (await ok(page, 'POST', '/materials', { name: 'Jar', unit: 'each' })).id; const wick = (await ok(page, 'POST', '/materials', { name: 'Wick', unit: 'each' })).id;
  await buy(page, '2026-05-01', jar, 1, 2); await buy(page, '2026-05-01', wick, 10, 5); await recipe(page, 'Fig candle', jar); const { productId } = (await state(page)).recipes[0];
  for (let i = 0; i < 3; i++) await sell(page, '2026-06-01', productId);
  await page.goto('/shelf'); await expect(page.getByTestId('stock-value')).toHaveText('$5.00'); await page.getByRole('button', { name: /^Show the math/ }).click();
  const shown = (await dialog(page).getByRole('row').getByRole('cell').allInnerTexts()).map((t) => Number(t.replace('$', ''))); const total = shown.pop();
  expect(shown.reduce((a, n) => a + n, 0)).toBe(total); expect(total).toBe(5);
});

test('a calculator confirms the pay per hour that "Show the math" prints, in a recipe and in the calculator', async ({ page }) => {
  const confirmed = async () => {
    const row = dialog(page).getByRole('row', { name: /^Pay per hour/ }); const [, kept, makes, minutes, pay] = /\$([\d.,]+) x (\d+) x 60 \/ ([\d.]+) minutes[^$]*\$([\d.,]+)/.exec((await row.innerText()).replace(/\s+/g, ' '))!;
    expect((Number(kept) * Number(makes) * 60 / Number(minutes)).toFixed(2)).toBe(pay!.replace(',', '')); await expect(dialog(page)).toContainText('The steps are shown rounded. The results are worked out from the full numbers.');
  };
  await guest(page); const tube = (await ok(page, 'POST', '/materials', { name: 'Tube', unit: 'each' })).id; await buy(page, '2026-05-01', tube, 100, 23.99);
  const { id } = await ok(page, 'POST', '/recipes', { name: 'Lip balm', makes: 120, minutes: 50 * M, price: 4 * M, waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId: tube, amount: 120 * M, unit: 'each' }] });
  await page.goto(`/recipes/${id}`); await page.getByRole('button', { name: /^Show the math: What one/ }).click(); await confirmed(); await axe(page, 'the math'); await noSideScroll(page, 'the math');
  await page.goto('/calculator/candles'); await page.getByRole('button', { name: /^Show the math/ }).click(); await confirmed();
});
