import { expect, test, type Page } from '@playwright/test';
import { call, day, dialog, guest, record } from './help.ts';

const M = 1_000_000;
const waste = (itemId: number, date: string, g: number) => ({ type: 'waste', date, itemId, qty: g * M, note: '' });
const cost = async (page: Page, year: string) => (await call(page, 'GET', `/records/${year}`)).body.sum.cost;

/** 1,000 g of wax worth $20, and a warning about throwing 100 g away last year. */
async function warned(page: Page) {
  await guest(page); const y = String(Number((await day(page)).slice(0, 4)) - 1);
  await call(page, 'PATCH', '/shop', { recordsStart: `${y}-01-01` });
  const wax = (await call(page, 'POST', '/materials', { name: 'Wax', unit: 'g' })).body.id as number;
  await call(page, 'POST', '/openings', { itemId: wax, qty: 1000 * M, value: 20 * M });
  await page.goto('/bench'); await record(page, /Threw away or took home/); const box = dialog(page);
  await box.getByLabel('Amount').fill('100'); await box.getByLabel('Date').fill(`${y}-06-01`);
  await box.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(box).toContainText(`Cost of goods for ${y} goes from $0.00 to $2.00.`);
  return { y, wax, box };
}

test('F20: changing the unit after a warning shows the new effect before saving', async ({ page }) => {
  const { y, box } = await warned(page);
  await box.getByLabel('Unit').selectOption('kg');
  await box.locator('button[form="record-form"]').click();
  await expect(box).toContainText(`Cost of goods for ${y} goes from $0.00 to $2,000.00.`);
  expect(await cost(page, y)).toBe(0);
});

test('F20: a change made elsewhere after a warning is shown before saving', async ({ page }) => {
  const { y, wax, box } = await warned(page);
  await call(page, 'POST', '/moves', waste(wax, `${y}-05-01`, 500));
  await box.getByRole('button', { name: 'Save anyway' }).click();
  await expect(box).toContainText(`Cost of goods for ${y} goes from $10.00 to $12.00.`);
  expect(await cost(page, y)).toBe(10 * M);
  await box.getByRole('button', { name: 'Save anyway' }).click(); await expect(box).toHaveCount(0);
  expect(await cost(page, y)).toBe(12 * M);
});

test('F20: a count reviewed before a change elsewhere is reviewed again', async ({ page }) => {
  await guest(page); const today = await day(page);
  const wax = (await call(page, 'POST', '/materials', { name: 'Wax', unit: 'g' })).body.id as number;
  await call(page, 'POST', '/openings', { itemId: wax, qty: 1000 * M, value: 20 * M });
  await page.goto('/count'); await page.getByLabel(/Wax found/).fill('900'); await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(page.getByTestId('count-total')).toHaveText('$2.00');
  await call(page, 'POST', '/moves', waste(wax, today, 500));
  await page.getByRole('button', { name: 'Apply this count' }).click();
  await expect(page.getByTestId('count-review')).toContainText('$8.00 more than expected');
  expect(await cost(page, today.slice(0, 4))).toBe(10 * M);
  await page.getByRole('button', { name: 'Apply this count' }).click(); await page.waitForURL('**/shelf');
  expect(await cost(page, today.slice(0, 4))).toBe(2 * M);
});
