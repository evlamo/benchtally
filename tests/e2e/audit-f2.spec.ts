import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, put, record } from './help.ts';

const M = 1_000_000;
const ok = async (page: Page, method: string, path: string, body?: unknown) => { const r = await call(page, method, path, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const state = (page: Page) => ok(page, 'GET', '/state');

/** 100 jars worth $200. A batch of 10 candles takes 10. */
async function shop(page: Page) {
  await guest(page); const today = await day(page);
  const jar = (await ok(page, 'POST', '/materials', { name: 'Jar', unit: 'each' })).id as number;
  await ok(page, 'POST', '/openings', { itemId: jar, qty: 100 * M, value: 200 * M });
  const recipe = (await ok(page, 'POST', '/recipes', { name: 'Fig candle', makes: 10, minutes: null, price: 18 * M, waste: 0, postage: 0, feeId: null, note: '', lines: [{ itemId: jar, amount: 10 * M, unit: 'each' }] })).id as number;
  const product = (await state(page)).recipes[0].productId as number;
  const on = async (id: number) => (await state(page)).items.find((i: { id: number }) => i.id === id).onHand / M;
  const count = (itemId: number, qty: number, date = today) => ok(page, 'POST', '/counts', { date, lines: [{ itemId, qty: qty * M }] });
  return { today, jar, recipe, product, on, count };
}
const left = (page: Page) => dialog(page).getByRole('row', { name: /Jar/ }).getByRole('cell').last();

test('F2: a batch after a count on the same day asks, then comes off the shelf', async ({ page }) => {
  const { jar, on, count } = await shop(page); await count(jar, 100);
  await page.goto('/bench'); await record(page, /Made a batch/); const box = dialog(page);
  await expect(left(page)).toHaveText('90 pieces');
  await box.getByRole('button', { name: 'Save batch' }).click();
  await expect(box.getByTestId('side')).toContainText('You counted Jar on'); expect((await state(page)).counts.batches).toBe(0);
  await axe(page, 'before or after a count'); await noSideScroll(page, 'before or after a count');
  await box.getByRole('button', { name: 'After the count' }).click(); await expect(box).toHaveCount(0);
  expect(await on(jar)).toBe(90);
});

test('F2: an entry said to be before the count leaves the counted amount', async ({ page }) => {
  const { jar, on, count } = await shop(page); await count(jar, 100);
  await page.goto('/bench'); await record(page, /Threw away or took home/); const box = dialog(page);
  await box.getByLabel('What was it?').selectOption({ label: 'Jar' }); await box.getByLabel('Amount').fill('5');
  await box.getByRole('button', { name: 'Save', exact: true }).click();
  await box.getByRole('button', { name: 'Before the count' }).click(); await expect(box).toHaveCount(0);
  await expect(page.getByText('Already in your count.')).toBeVisible();
  expect(await on(jar)).toBe(100);
  expect((await ok(page, 'GET', `/records/${(await day(page)).slice(0, 4)}`)).sum.cost).toBe(0);
});

test('F2: "Left after" knows that a later count already saw the batch', async ({ page }) => {
  const { jar, count } = await shop(page); await count(jar, 100);
  await page.goto('/bench'); await record(page, /Made a batch/);
  await expect(left(page)).toHaveText('90 pieces');
  await dialog(page).getByLabel('Date').fill(await day(page, 3));
  await expect(left(page)).toHaveText('100 pieces');
});

test('F2: a file of sales from a counted day asks once', async ({ page }) => {
  const { today, jar, on, count } = await shop(page); await count(jar, 100);
  await page.goto('/sales/import');
  await put(page.getByRole('textbox'), `Date\tOrder ID\tProduct\tPrice\n${today}\tA1\tFig candle\t18.00\n${today}\tA2\tFig candle\t18.00`);
  await page.getByRole('button', { name: 'Read my sales' }).click();
  await page.getByRole('button', { name: 'Save 2 orders' }).click();
  await expect(page.getByTestId('side')).toContainText('You counted Jar on'); expect((await state(page)).counts.sales).toBe(0);
  await page.getByRole('button', { name: 'After the count' }).click();
  await expect(page.getByRole('link', { name: 'See my sales' })).toBeVisible();
  expect(await on(jar)).toBe(98);
});

test('F2: a count can be taken as made before what was recorded that day', async ({ page }) => {
  const { today, jar, recipe, on } = await shop(page);
  await ok(page, 'POST', '/batches', { date: today, recipeId: recipe, planned: 10, made: 10, note: '' });
  await page.goto('/count'); await page.getByLabel(/Jar found/).fill('100'); await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(page.getByTestId('count-total')).toHaveText('$20.00');
  await page.getByLabel(/Before what I recorded/).check();
  await expect(page.getByTestId('count-total')).toHaveText('$0.00');
  await page.getByRole('button', { name: 'Apply this count' }).click(); await page.waitForURL('**/shelf');
  expect(await on(jar)).toBe(90);
});
