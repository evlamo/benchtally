import { expect, test, type Page } from '@playwright/test';
import { call, file, guest, recipes } from './help.ts';

const paste = async (page: Page, text: string) => { await page.getByLabel('Paste your sales').fill(text); await page.getByRole('button', { name: 'Read my sales' }).click(); };

const CSV = `Sale Date,Order ID,Buyer Name,Buyer Email,Item Name,Quantity,Price,Order Shipping,Discount Amount,Status,Ship City
11/03/2026,9001,Pat Example,pat@example.com,"Fig Candle, handmade soy candle gift",2,18.00,5.00,1.00,Paid,Troy
,9001,,,Pine candle,1,17.00,,,,
11/14/2026,9002,Sam Example,sam@example.com,Mystery tin,1,9.00,4.00,0,Paid,Reno
11/15/2026,9003,Lee Example,lee@example.com,Pine candle,1,17.00,0,0,Canceled,Bath`;

test('S23, S24, S25: import a file, match names once, nothing twice, nobody\'s details saved', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle', 'Pine candle', 'E']);
  await page.goto('/sales/import');
  await paste(page, CSV);
  await expect(page.getByTestId('honest')).toHaveText('Check the dates and amounts below against your own file.');
  const options = await page.locator('select option').allTextContents();
  expect(options.some((o) => /Buyer|Ship City|Pat Example/.test(o))).toBe(false);
  await expect(page.getByTestId('sales-preview').getByRole('row')).toHaveCount(3);
  await expect(page.getByText('1 canceled order: 9003')).toBeVisible();
  await expect(page.getByLabel(/^Fig Candle, handmade/)).toHaveValue(/\d+/);
  await expect(page.getByLabel('Mystery tin')).toHaveValue('');
  // What the page hands to the shop. Only the app's own files may be fetched meanwhile.
  await page.evaluate(() => { const w = window as unknown as { sent: string[] }; w.sent = []; const make = Request; window.Request = class extends make { constructor(...a: ConstructorParameters<typeof Request>) { super(...a); if (typeof a[1]?.body === 'string') w.sent.push(a[1].body); } } as typeof Request; });
  const asked: string[] = []; page.on('request', (r) => { if (r.method() !== 'GET' || !new URL(r.url()).pathname.startsWith('/assets/')) asked.push(r.url()); });
  await page.getByRole('button', { name: 'Save 2 orders' }).click();
  await expect(page.getByRole('heading', { name: '2 sales added' }).locator('visible=true')).toBeVisible();
  const sent = await page.evaluate(() => (window as unknown as { sent: string[] }).sent); expect(asked).toEqual([]);
  expect(sent.join('')).not.toMatch(/Pat|example\.com|Troy/);
  const saved = sent.find((b) => b.includes('"fingerprint"')); expect(saved).toBeTruthy();
  const { body } = await call(page, 'GET', '/sales');
  const first = body.sales.find((s: { orderNo: string }) => s.orderNo === '9001');
  expect(first.lines).toHaveLength(2); expect(first.postageCharged).toBe(5_000_000); expect(first.discount).toBe(1_000_000); expect(first.missing).toBe(false);
  expect(body.sales.find((s: { orderNo: string }) => s.orderNo === '9002').missing).toBe(true);
  const everything = (await file(page, '/export/everything.json')).text;
  expect(everything).not.toMatch(/Pat Example|pat@example|Troy/);

  // The same file again
  await page.getByRole('button', { name: 'Import another file' }).click();
  await paste(page, CSV);
  await expect(page.getByText('You have imported a file like this before')).toBeVisible();
  // It says so before anything is saved, and leaves nothing to save.
  await expect(page.getByTestId('repeats')).toContainText('2 orders are already here'); await expect(page.getByRole('button', { name: 'Save 0 orders' })).toBeDisabled();
  // Sent again anyway, as a second tab could, it still adds nothing.
  const again = await call(page, 'POST', '/imports/sales', JSON.parse(saved!)); expect(again.body).toMatchObject({ added: 0, repeats: 2 });
  expect((await call(page, 'GET', '/state')).body.counts.sales).toBe(2);

  // Missing, never $0, until matched
  await page.goto('/sales');
  await expect(page.getByTestId('sales-list')).toContainText('Cost missing');
  await page.getByLabel('Mystery tin').selectOption({ label: 'Pine candle' });
  await expect(page.getByText('1 sold item matched to Pine candle.')).toBeVisible();
  await expect(page.getByTestId('sales-list')).not.toContainText('Cost missing');
});

test('S23: dates that could be read two ways are asked about', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/sales/import');
  await paste(page, 'Date,Item,Price\n03/04/2026,Fig candle,18.00\n05/06/2026,Fig candle,18.00');
  await expect(page.getByText('month first or day first?')).toBeVisible();
  await page.getByLabel('Day first').check();
  await expect(page.getByTestId('sales-preview')).toContainText('Apr 3, 2026');
});

test('S17: edit a sale, add a refund, delete it and undo', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/sales');
  await page.locator('main').getByRole('button', { name: 'Record a sale' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save sale' }).click();
  await page.getByTestId('sales-list').getByRole('button', { name: /Fig candle/ }).click();
  await page.getByRole('button', { name: 'Edit or refund' }).click();
  await page.getByRole('dialog').getByLabel('Refund').fill('5');
  await page.getByRole('dialog').getByRole('button', { name: 'Save sale' }).click();
  await expect(page.getByText('Sale updated.')).toBeVisible();
  expect((await call(page, 'GET', '/sales')).body.sales[0].refund).toBe(5_000_000);
  await page.getByTestId('sale-detail').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No sales yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('sales-list')).toContainText('Fig candle');
});
