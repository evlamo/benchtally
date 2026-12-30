import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, put, recipes, record } from './help.ts';

// An entry from before the first day of records leaves the starting stock out of its cost, so it is asked about first.

const M = 1_000_000; const LB = 453_592_370;
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const ok = async (page: Page, method: string, path: string, body: unknown = {}) => { const r = await call(page, method, path, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const long = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** 5 lb of wax at the start for $5, and today's price of $3 a pound. The records start today. */
async function shop(page: Page) {
  await guest(page); const today = await day(page); await ok(page, 'PATCH', '/shop', { recordsStart: today }); const [id] = await recipes(page, ['Fig candle']);
  const items = (await state(page)).items as { id: number; name: string }[]; const of = (n: string) => items.find((i) => i.name === n)!.id;
  await ok(page, 'POST', '/openings', { itemId: of('Soy wax'), qty: 5 * LB, value: 5 * M }); await ok(page, 'POST', '/openings', { itemId: of('Jar'), qty: 24 * M, value: 24 * M });
  return { id: id!, today, before: await day(page, 20), asks: `Your records start on ${long(today)}. Start them earlier?` };
}
const asked = (page: Page) => page.getByTestId('early');

test('a batch and a sale from before the first day ask, and a yes counts the starting stock', async ({ page }) => {
  const { before, asks } = await shop(page); await page.goto('/bench');
  await record(page, /Made a batch/); const box = dialog(page); await box.getByLabel('Date').fill(before); await box.getByRole('button', { name: 'Save batch' }).click();
  await expect(asked(page)).toContainText(asks); await expect(asked(page)).toContainText(`This goes back to ${long(before)}.`); await expect(asked(page)).toBeFocused();
  await axe(page, 'an early batch'); await noSideScroll(page, 'an early batch'); expect((await state(page)).counts.batches).toBe(0);
  // Another day in the form takes the question back.
  await box.getByLabel('Date').fill(await day(page)); await expect(asked(page)).toHaveCount(0); await box.getByLabel('Date').fill(before); await box.getByRole('button', { name: 'Save batch' }).click();
  await box.getByRole('button', { name: /^(Start earlier and save|Save anyway)$/ }).click(); await expect(async () => { const go = box.getByRole('button', { name: 'Save anyway' }); if (await go.count()) await go.click(); await expect(box).toHaveCount(0, { timeout: 500 }); }).toPass();
  expect((await state(page)).shop.recordsStart).toBe(before);
  // Six candles took 3 lb at $1 and 6 jars at $1: $9 for the batch, $1.50 each. Without the starting stock it was $3.00 each.
  await record(page, /Sold something/); await box.getByLabel('Date').fill(await day(page, 19)); await box.getByRole('button', { name: 'Save sale' }).click();
  await expect(async () => { const go = box.getByRole('button', { name: 'Save anyway' }); if (await go.count()) await go.click(); await expect(box).toHaveCount(0, { timeout: 500 }); }).toPass();
  const [sale] = (await call(page, 'GET', '/sales?limit=5')).body.sales; expect(sale).toMatchObject({ cost: 1_500_000, missing: false });
});

test('a sales file with older rows asks once, and a no saves nothing', async ({ page }) => {
  const { before, asks } = await shop(page); await page.goto('/sales/import');
  await put(page.getByRole('textbox'), `Date\tProduct\tPrice\n${before}\tFig candle\t18.00\n${await day(page)}\tFig candle\t18.00`); await page.getByRole('button', { name: 'Read my sales' }).click();
  await page.getByRole('button', { name: 'Save 2 orders' }).click(); await expect(asked(page)).toContainText(asks); expect((await state(page)).counts.sales).toBe(0);
  // The bar with the button stays in view, so the question has to stand above it, not behind it.
  const under = () => page.evaluate(() => document.querySelector('[data-testid=early]')!.getBoundingClientRect().bottom - document.querySelector('.savebar')!.getBoundingClientRect().top);
  await expect.poll(under).toBeLessThanOrEqual(0);
  await axe(page, 'an early file'); await noSideScroll(page, 'an early file');
  await page.getByRole('button', { name: 'Start earlier and save 2 orders' }).click(); await expect(page.getByRole('link', { name: 'See my sales' })).toBeVisible();
  const s = await state(page); expect(s.counts.sales).toBe(2); expect(s.shop.recordsStart).toBe(before);
});

test('counting the shelf on an earlier day asks before it compares', async ({ page }) => {
  const { before, asks } = await shop(page); await page.goto('/count');
  await page.getByLabel('Counted on').fill(before); await page.getByRole('textbox', { name: /Soy wax/ }).first().fill('4'); await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(asked(page)).toContainText(asks); await axe(page, 'an early count'); await noSideScroll(page, 'an early count');
  await page.getByRole('button', { name: 'Start earlier', exact: true }).click(); await expect(asked(page)).toHaveCount(0); expect((await state(page)).shop.recordsStart).toBe(await day(page));
});

test('an early entry never opens a locked year', async ({ page }) => {
  const { today } = await shop(page); const y = Number(today.slice(0, 4)) - 1;
  // A year with nothing in it can't be locked, so it gets its four totals first.
  await ok(page, 'POST', `/records/${y}/lump`, { kind: 'closing', value: 5 * M, extraOk: false }); await ok(page, 'POST', `/records/${y}/lock`); await page.goto('/bench'); await record(page, /Sold something/); const box = dialog(page);
  await box.getByLabel('Date').fill(`${y}-11-02`); await box.getByRole('button', { name: 'Save sale' }).click();
  await expect(box).toContainText('locked'); await expect(asked(page)).toHaveCount(0); expect((await state(page)).shop.recordsStart).toBe(today);
});

test('BTU2: Find a price has a line for each set of fees, by name', async ({ page }) => {
  await guest(page); for (const f of (await state(page)).fees) await ok(page, 'DELETE', `/fees/${f.id}`, { recipes: 0 });
  await ok(page, 'POST', '/fees', { name: 'Market stall', pct: 0, perOrder: 0, perItem: M, isDefault: false }); await ok(page, 'POST', '/fees', { name: 'Online', pct: 100_000, perOrder: M / 4, perItem: M / 4, isDefault: false });
  const [id] = await recipes(page, ['Fig candle']); await page.goto(`/recipes/${id}`); await page.getByLabel('Pay I want per hour').fill('20');
  // Each costs $3.00 and takes 7.5 minutes, $2.50 at $20 an hour: $5.50. The stall adds $1.00: $6.50. Online: (5.50 + 0.50) / 0.9 = $6.67.
  const rows = page.getByTestId('price-by-fee').getByRole('listitem'); await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('No fees'); await expect(rows.nth(0)).toContainText('$5.50'); await expect(rows.nth(0)).toContainText('This recipe uses these');
  await expect(rows.nth(1)).toContainText('Market stall'); await expect(rows.nth(1)).toContainText('$6.50'); await expect(rows.nth(2)).toContainText('Online'); await expect(rows.nth(2)).toContainText('$6.67');
  await axe(page, 'a price for each set of fees'); await noSideScroll(page, 'a price for each set of fees');
});
