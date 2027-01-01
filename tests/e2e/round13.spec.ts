import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, recipes, record } from './help.ts';

// From the full audit: the words on screen say what a number is, and what it is not.

const M = 1_000_000;
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const LB = 453_592_370;
const item = async (page: Page, name: string): Promise<number> => (await state(page)).items.find((i: { name: string }) => i.name === name).id;
const buy = async (page: Page, itemId: number, pounds: number, cost: number) => ok(page, 'POST', '/purchases', { date: await day(page), supplier: '', note: '', delivery: 0, lines: [{ itemId, packs: M, size: pounds * M, unit: 'lb', cost: cost * M }] });
const ok = async (page: Page, method: string, path: string, body: unknown = {}) => { const r = await call(page, method, path, body); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };

test('BTM1: the first page says it is about what an hour pays, without scrolling', async ({ page }) => {
  await page.goto('/start'); const line = page.getByText('See which product pays you best for an hour of work.');
  await expect(line).toBeInViewport(); await expect(page.getByText(/ranked by what an hour pays/)).toBeVisible();
  await noSideScroll(page, 'the first page'); await axe(page, 'the first page');
});

test('BTU1: the best number says which hours it counts', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench');
  await expect(page.getByTestId('best-pay')).toContainText('/hr');
  await expect(page.getByText(/For the time spent making Fig candle, after materials\. .*Time spent selling is not counted\./)).toBeVisible();
});

test('BTU4, BTU7: the calculator shows its fees and hourly rate beside the result, and starts where a typed recipe starts', async ({ page }) => {
  await page.goto('/calculator/candles'); const said = page.getByTestId('calc-fees'); const typed = page.getByLabel('Percent of the price');
  await expect(said).toContainText('No selling fees are counted.'); await expect(said).toContainText('Your time counts at $20.00 an hour.'); await expect(typed).toBeHidden();
  const alone = await page.getByTestId('calc-hour').innerText(); await expect(page.locator('dt', { hasText: 'Materials for each' })).toBeVisible();
  await said.getByRole('button', { name: 'Change these' }).click(); await expect(typed).toBeFocused();
  await typed.fill('9.5'); await page.getByLabel('For each order').fill('0.25'); await page.getByLabel('For each item').fill('0.20');
  await expect(said).toContainText('Selling fees: 9.5% of the price, $0.25 an order and $0.20 an item.'); await expect(page.getByTestId('calc-hour')).toHaveText('$95.23');
  await noSideScroll(page, 'the calculator'); await axe(page, 'the calculator');
  // The other door: the same candle typed as a first recipe, with nothing chosen for the maker.
  await guest(page); for (const [name, unit, cost, qty] of [['Soy wax', 'lb', 47, 15 * LB], ['Fragrance oil', 'oz', 24, LB], ['Jars', 'each', 36, 24 * M], ['Wicks', 'each', 12, 100 * M]]) await ok(page, 'POST', '/materials', { name, unit, price: { cost: Number(cost) * M, qty }, date: await day(page) });
  await page.goto('/recipes/new'); await page.getByRole('textbox', { name: 'Product name' }).fill('Fig candle'); await page.getByLabel('A batch makes').fill('6'); await page.getByLabel('Minutes a batch takes').fill('45'); await page.getByRole('textbox', { name: 'Selling price' }).fill('18');
  await expect(page.getByLabel('Selling fees')).toHaveValue('');
  const items = (await state(page)).items as { id: number; name: string }[]; const id = (n: string) => items.find((i) => i.name === n)!.id;
  const { id: made } = await ok(page, 'POST', '/recipes', { name: 'Fig candle', makes: 6, minutes: 45 * M, price: 18 * M, waste: 0, postage: 0, note: '', feeId: null, lines: [['Soy wax', 3, 'lb'], ['Fragrance oil', 3, 'oz'], ['Jars', 6, 'each'], ['Wicks', 6, 'each']].map(([n, a, unit]) => ({ itemId: id(String(n)), amount: Number(a) * M, unit })) });
  await page.goto(`/recipes/${made}`); await expect(page.locator('main')).toContainText(alone);
});

test('BTT16: saving from the calculator never changes an hourly rate the maker chose', async ({ page }) => {
  await guest(page); await ok(page, 'PATCH', '/shop', { hourly: 35 * M });
  await page.goto('/calculator/candles'); await page.getByRole('button', { name: 'Save as a recipe' }).click(); await page.waitForURL('**/recipes/*');
  expect((await state(page)).shop.hourly).toBe(35 * M); await expect(page.getByText('Your time counts at $35.00 an hour, as in Settings.')).toBeVisible();
});

test('BTT16: a rate typed in the calculator becomes the shop\'s when none was chosen, and it says so', async ({ page }) => {
  await guest(page); await page.goto('/calculator/candles'); await page.getByRole('button', { name: 'Change these' }).click(); await page.getByLabel('Your time, per hour').fill('30');
  await page.getByRole('button', { name: 'Save as a recipe' }).click(); await page.waitForURL('**/recipes/*');
  expect((await state(page)).shop.hourly).toBe(30 * M); await expect(page.getByText('Your time now counts at $30.00 an hour in Settings.')).toBeVisible();
});

test('BTT4, BTT6: a backup is only said to be made, and Bench says so while there is none', async ({ page }) => {
  await guest(page); await page.goto('/bench'); const hint = page.getByText('No backup of this shop has been made yet.'); await expect(hint).toHaveCount(0);
  await recipes(page, ['Fig candle']); await page.goto('/bench'); await expect(hint).toBeVisible(); await noSideScroll(page, 'Bench without a backup'); await axe(page, 'Bench without a backup');
  await page.getByRole('link', { name: 'Save a backup' }).click(); await page.waitForURL('**/settings#data');
  await expect(page.locator('#data')).toContainText("Some browsers also clear a site's data by themselves when it hasn't been opened for a while, or when the disk is nearly full.");
  await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save a backup' }).click()]);
  await expect(page.getByText(/^Backup made on [A-Z][a-z]{2} \d+, \d{4}\. Check that the file is there\.$/)).toBeVisible();
  await page.goto('/bench'); await expect(page.getByTestId('best-pay')).toBeVisible(); await expect(hint).toHaveCount(0);
});

test('BTT7: the privacy page says that other pages on the same domain could read the shop', async ({ page }) => {
  await page.goto('/privacy'); await expect(page.locator('main')).toContainText('Browsers keep saved work per domain, not per folder.');
});

test('BTU3: a price changed by Edit shows the same list as a purchase', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const wax = (await state(page)).items.find((i: { name: string }) => i.name === 'Soy wax').id;
  await page.goto(`/shelf/${wax}`); await page.getByRole('button', { name: /^Edit/ }).first().click(); await dialog(page).getByLabel('You pay').fill('60');
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog(page)).toContainText('What the new price changes'); await expect(dialog(page)).toContainText('Fig candle'); await expect(dialog(page).getByRole('columnheader', { name: 'Materials for each' })).toBeVisible(); await axe(page, 'what a new price changes'); await noSideScroll(page, 'what a new price changes');
  // BTU5: the way on leads to the page that has the suggested prices.
  await dialog(page).getByRole('button', { name: 'Look at my prices' }).click(); await page.waitForURL('**/recipes/prices');
});

test('BTU8: a material that was bought but never counted is not called low', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const wax = await item(page, 'Soy wax');
  await buy(page, wax, 1, 15); await page.goto('/bench'); await expect(page.getByTestId('best-pay')).toBeVisible(); await expect(page.getByText('Soy wax is low')).toHaveCount(0);
  await page.goto(`/shelf/${wax}`); await expect(page.getByText('Bought, but never counted.')).toBeVisible(); await page.goto('/bench');
  // Counted, it is known, and then it is said.
  await ok(page, 'POST', '/counts', { date: await day(page), lines: [{ itemId: wax, qty: LB }] }); await page.reload(); await expect(page.getByText('Soy wax is low')).toBeVisible();
});

test('BTT3: a count that this browser cannot keep says so', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/count');
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.getByRole('textbox', { name: /Soy wax/ }).first().fill('4'); await expect(page.getByText("This browser can't keep what you type here. Finish the count before you close the page.")).toBeVisible();
});

test('BTE3: a batch of a deleted recipe still says which one, and its note can be changed', async ({ page }) => {
  await guest(page); const [, pine] = await recipes(page, ['Fig candle', 'Pine candle']); await ok(page, 'POST', '/batches', { date: await day(page), recipeId: pine, planned: 6, made: 6, note: '' }); await ok(page, 'DELETE', `/recipes/${pine}`);
  await page.goto('/history?type=batch'); await page.getByRole('button', { name: /^Edit/ }).first().click(); const box = dialog(page);
  await expect(box.getByLabel('What did you make?').locator('option:checked')).toHaveText('Pine candle (deleted)'); await box.getByLabel('Note').fill('Second pour'); await box.getByRole('button', { name: /^Save/ }).click(); await expect(box).toHaveCount(0);
});

test('BTE3: a sale of a deleted product names it too', async ({ page }) => {
  await guest(page); const [, pine] = await recipes(page, ['Fig candle', 'Pine candle']); const product = (await state(page)).recipes.find((r: { id: number }) => r.id === pine).productId;
  await ok(page, 'POST', '/sales', { date: await day(page), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: product, label: '', qty: 1, price: 18 * M }] }); await ok(page, 'DELETE', `/recipes/${pine}`);
  await page.goto('/history?type=sale'); await page.getByRole('button', { name: /^Edit/ }).first().click();
  await expect(dialog(page).getByLabel('What sold?').locator('option:checked')).toHaveText('Pine candle (deleted)');
});

test('BTXT6: a price that is raised today asks before it moves a sale of today', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const s = await state(page); const product = s.recipes[0].productId; const wax = await item(page, 'Soy wax');
  await ok(page, 'POST', '/sales', { date: await day(page), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: product, label: '', qty: 1, price: 18 * M }] });
  await page.goto(`/shelf/${wax}`); await page.getByRole('button', { name: /^Edit/ }).first().click(); const box = dialog(page);
  await box.getByLabel('You pay').fill('60'); await expect(box).toContainText("Counts from today, so the cost of today's sales can change too.");
  await box.getByRole('button', { name: 'Save', exact: true }).click(); await expect(box).toContainText('1 past sale will show a different cost.');
  expect((await state(page)).items.find((i: { id: number }) => i.id === wax).price.cost).not.toBe(60 * M);
  await box.getByRole('button', { name: 'Save anyway' }).click(); await expect(box).toContainText('What the new price changes');
});

test('BTXT6: so does a purchase dated today', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const s = await state(page); const product = s.recipes[0].productId; const wax = await item(page, 'Soy wax');
  await ok(page, 'POST', '/sales', { date: await day(page), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: product, label: '', qty: 1, price: 18 * M }] });
  await page.goto(`/shelf/${wax}`); await record(page, /Bought supplies/); const box = dialog(page);
  await box.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' }); await box.getByLabel('In each pack').fill('5'); await box.getByLabel('Total paid').fill('300');
  await box.getByRole('button', { name: 'Save purchase' }).click(); await expect(box).toContainText('1 past sale will show a different cost.');
});

test('BTT15, BTXT13: deleting says what a backup keeps, and History says what can be changed there', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await buy(page, await item(page, 'Soy wax'), 1, 15);
  await page.goto('/history'); await expect(page.locator('main')).toContainText('Batches, sales, purchases and shelf entries can be changed here.'); await noSideScroll(page, 'History');
  await page.getByRole('button', { name: /^Delete/ }).first().click(); await expect(dialog(page)).toContainText('A .db backup still holds what was deleted. The JSON file does not.');
});

test('BTXT19: without a connection it says so', async ({ page, context }) => {
  await guest(page); await page.goto('/settings'); await expect(page.getByRole('button', { name: 'Open a backup' })).toBeVisible();
  const file = await page.evaluate(async () => (await (window as unknown as { benchtally: { ask: (p: string) => Promise<Response> } }).benchtally.ask('/export/everything.json')).text());
  // The part that reads backups is only fetched when it is needed.
  await context.setOffline(true); await page.route('**/*', (r) => r.abort());
  await page.getByLabel('Backup file').setInputFiles({ name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  await expect(page.locator('main')).toContainText('You are offline.');
});
