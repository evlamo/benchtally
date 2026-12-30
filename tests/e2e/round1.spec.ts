import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, phone, put, recipes, record, settled } from './help.ts';

// Everything the first independent review found, walked through the way a person would meet it.

const paste = async (page: Page, rows: string[]) => {
  await page.goto('/import');
  await put(page.getByLabel('Paste cells'), rows.map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const tab = async (page: Page, name: string) => { if (phone(page)) await page.getByRole('tab', { name }).click(); };
const cash = (text: string) => Number(text.replace(/[^\d.-]/g, ''));

/** Two candles sold in two places, with a different cut and a different label price. */
async function twoPlaces(page: Page) {
  await guest(page);
  const ids = await recipes(page, ['Fig candle', 'Pine candle']);
  const fair = (await call(page, 'POST', '/fees', { name: 'Craft fair', pct: 30_000, perOrder: 0, perItem: 0 })).body.id;
  const web = (await call(page, 'POST', '/fees', { name: 'Web shop', pct: 100_000, perOrder: 250_000, perItem: 0 })).body.id;
  const all = (await call(page, 'GET', '/state')).body.recipes;
  for (const [i, feeId, postage] of [[0, fair, 0], [1, web, 6_500_000]] as const) {
    const { name, makes, waste, minutes, price, note, lines } = all.find((r: { id: number }) => r.id === ids[i]);
    expect((await call(page, 'PATCH', `/recipes/${ids[i]}`, { name, makes, waste, minutes, price, note, postage, feeId, lines: lines.map((l: { itemId: number; amount: number; unit: string }) => ({ itemId: l.itemId, amount: l.amount, unit: l.unit })) })).status).toBe(200);
  }
  return { ids, fair, web };
}

test('F1: a sale keeps the same as its recipe says, for each product and for a mixed order', async ({ page }) => {
  const { ids, fair, web } = await twoPlaces(page);
  const kept: number[] = [];
  for (const id of ids) {
    await page.goto(`/recipes/${id}`);
    kept.push(cash(await page.locator('dl > div').filter({ hasText: 'Kept, before your time' }).locator('dd').first().innerText()));
  }
  // 18 less 3%, less $3 of materials. Then 18 less 10% and 25 cents, less $6.50 postage, less $3.
  expect(kept).toEqual([14.46, 6.45]);
  await page.goto('/bench');
  await record(page, /Sold something/);
  const sum = page.getByTestId('sale-sum');
  await expect(sum).toContainText('Craft fair'); await expect(sum).toContainText('$14.46');
  await dialog(page).getByLabel('What sold?').selectOption({ label: 'Pine candle' });
  await expect(sum).toContainText('Web shop'); await expect(sum).toContainText('-$6.50'); await expect(sum).toContainText('$6.45');
  await dialog(page).getByRole('button', { name: 'Postage, discount, fees' }).click();
  await expect(dialog(page).getByLabel('Postage paid')).toHaveValue('6.5');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(page.getByText('Kept $6.45.')).toBeVisible();

  // Fig first, then Pine: Fig's fees, Pine's postage, and the reason in words.
  await record(page, /Sold something/);
  await dialog(page).getByRole('button', { name: 'Add another item' }).click();
  await expect(sum).toContainText('uses the fees of the first product and the highest postage');
  await expect(sum).toContainText('Craft fair'); await expect(sum).toContainText('-$1.08'); await expect(sum).toContainText('-$6.50');
  // What a person picks stays picked, whatever they change after that.
  await sum.getByRole('button', { name: 'Change them' }).click();
  await dialog(page).getByLabel('Selling fees').selectOption({ label: 'No fees' });
  await dialog(page).getByLabel('Postage paid').fill('5');
  await dialog(page).getByLabel('What sold?').first().selectOption({ label: 'Pine candle' });
  await expect(dialog(page).getByLabel('Selling fees')).toHaveValue('none');
  await expect(dialog(page).getByLabel('Postage paid')).toHaveValue('5');
  await expect(sum).not.toContainText('the highest postage');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page)).toHaveCount(0);
  const { sales } = (await call(page, 'GET', '/sales')).body;
  expect(sales.map((x: { feeId: number | null; postagePaid: number }) => [x.feeId, x.postagePaid])).toEqual([[null, 5_000_000], [web, 6_500_000]]);
  void fair;
});

test('F1: opening an old sale shows what was saved, not what the recipe says now', async ({ page }) => {
  const { ids } = await twoPlaces(page);
  const { body } = await call(page, 'GET', '/state');
  const product = body.recipes.find((r: { id: number }) => r.id === ids[1]).productId;
  await call(page, 'POST', '/sales', { date: await day(page), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: product, label: '', qty: 1, price: 18_000_000 }] });
  await page.goto('/sales');
  await page.getByTestId('sales-list').getByRole('button', { name: /Pine candle/ }).click();
  await page.getByRole('button', { name: 'Edit or refund' }).click();
  await expect(dialog(page).getByLabel('Selling fees')).toHaveValue('none');
  await expect(dialog(page).getByLabel('Postage paid')).toHaveValue('0');
  await dialog(page).getByLabel('Note').fill('Handed over in person');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect((await call(page, 'GET', '/sales')).body.sales[0]).toMatchObject({ fee: 0, postagePaid: 0, note: 'Handed over in person' });
});

const SUPPLIES = ['Item|Bought|Paid', 'Olive|8 lb|$32.00', 'Lye|2 lb|$12.80', '||', 'Rose Soap||', 'Yield: 8 bars||', 'Olive|20 oz|', 'Lye|4 oz|', '||', 'Plain Soap||', 'Yield: 10 bars||', 'Olive|24 oz|', 'Lye|4 oz|'];

test('F2: recipes under a supply list are read, and a missed one can be pointed at', async ({ page }) => {
  await guest(page);
  await paste(page, SUPPLIES);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(page.getByTestId('found')).toContainText('Rose Soap'); await expect(page.getByTestId('found')).toContainText('$6.60 a batch');
  await expect(page.getByTestId('found')).toContainText('Plain Soap'); await expect(page.getByTestId('found')).toContainText('$7.60 a batch');

  // Priced lines under a name could be a group of supplies, so nothing is guessed.
  await page.getByRole('button', { name: 'Start over' }).click();
  await paste(page, ['Item|Bought|Paid', 'Olive|8 lb|$32.00', 'Castle Bar||', 'Rose petals|2 oz|$3.00', 'Tin|4|$2.00']);
  await expect(page.getByTestId('why')).toContainText('list of what you buy');
  await tab(page, 'My sheet');
  await page.getByRole('button', { name: /Row 3, column 1/ }).click();
  await dialog(page).getByRole('button', { name: 'A new part starts at row 3' }).click();
  await expect(page.getByText('Rows 3 to 5', { exact: true })).toBeVisible();
  await expect(page.getByTestId('ask-makes')).toContainText('Castle Bar');
  await page.getByRole('button', { name: 'Undo layout changes' }).click();
  await expect(page.getByTestId('why')).toBeVisible();
});

test('F3: side by side recipes are both read, and a column nobody read says so with a way in', async ({ page }) => {
  await guest(page);
  await paste(page, ['Lavender Bomb (makes 12)||||Citrus Bomb (makes 12)||', 'Baking soda|2 lb|$1.20/lb||Baking soda|2 lb|$1.20/lb', 'Citric acid|1 lb|$2.80/lb||Citric acid|1 lb|$2.80/lb', 'Lavender EO|1 oz|$1.50/oz||Orange EO|1 oz|$1.20/oz']);
  await expect(page.getByTestId('found')).toContainText('$6.70 a batch'); await expect(page.getByTestId('found')).toContainText('$6.40 a batch');
  await tab(page, 'My sheet');
  await expect(page.getByText('Rows 1 to 4, columns 1 to 4', { exact: true })).toBeVisible(); await expect(page.getByText('Rows 1 to 4, columns 5 to 7', { exact: true })).toBeVisible();
  // The control for each part has to be on screen without scrolling the sheet sideways.
  const layout = page.getByRole('button', { name: 'Change layout' });
  const view = (await page.getByRole('region', { name: 'Rows of your sheet' }).boundingBox())!;
  for (const b of await layout.all()) { const x = (await b.boundingBox())!; expect(x.x + x.width).toBeLessThanOrEqual(view.x + view.width); }
  await layout.last().click();
  // Both sides are laid out alike, so one answer counts for both until they are set apart.
  await expect(page.getByLabel('What rows 1 to 4, columns 1 to 4 are')).toBeFocused(); await expect(page.getByLabel('Column 5 means')).toHaveCount(0);
  await page.getByRole('button', { name: 'Set each on its own' }).click(); await layout.last().click();
  await expect(page.getByLabel('What rows 1 to 4, columns 5 to 7 are')).toBeFocused(); await expect(page.getByLabel('Column 5 means')).toBeVisible();
  await axe(page, 'side by side sheet');
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByText('What was added')).toBeVisible();

  await paste(page, ['Mint Balm||', 'Wax|2 oz|$0.50/oz||Clay|3 oz', 'Mint oil|1 oz|$2.00/oz||Dye|1 oz', 'Makes|6||||']);
  await expect(page.getByTestId('unread')).toContainText('names and amounts that were not read, such as "Clay, 3 oz"');
  await page.getByRole('button', { name: 'Read them as their own part' }).click();
  await expect(page.getByTestId('unread')).toHaveCount(0);
  await expect(page.getByTestId('found').getByRole('listitem')).toHaveCount(2);
});

test('F4, F5, F9: details above the table, codes, a count in the title, and a list of finished products', async ({ page }) => {
  await guest(page);
  await paste(page, ['Item:|Lavender Lotion Bar|||', 'Batch size:|15|||', '||||', 'Ingredient|Amount (g)|Cost per kg|Cost|', 'Beeswax|200|$22.00|$4.40|', 'Shea|200|$14.00|$2.80|', 'Tin|15||$9.75|', 'Labour|||$15.00|1 hr', 'Total|||$31.95|', 'Per bar|||$2.13|']);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(page.getByTestId('found')).toContainText('Lavender Lotion Bar'); await expect(page.getByTestId('found')).toContainText('Makes 15'); await expect(page.getByTestId('found')).toContainText('$16.95 a batch');
  await expect(page.getByText('counts 15.00 for your time')).toBeVisible();

  await page.getByRole('button', { name: 'Start over' }).click();
  await paste(page, ['SKU|Product Name|Batch Qty|Ingredient|Qty Used|UOM|Unit Cost', 'CN-01|Linen 9oz|12|Wax|6|lb|3.25', 'CN-01|Linen 9oz|12|Jar|12|ea|1.42']);
  await expect(page.getByTestId('found')).toContainText('Linen 9oz'); await expect(page.getByTestId('found')).not.toContainText('CN-01');

  await page.getByRole('button', { name: 'Start over' }).click();
  await paste(page, ['Tallow Balm - 6 jars||', 'Tallow|4 oz|$1.00/oz', 'Jar|6|$0.50/each']);
  const ask = page.getByTestId('ask-makes');
  await expect(ask.getByLabel('One batch makes')).toHaveValue('6'); await expect(ask).toContainText('6 is in the name');
  await ask.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('found').locator('.name')).toHaveText('Tallow Balm');

  await page.getByRole('button', { name: 'Start over' }).click();
  await paste(page, ['Item|Materials cost|Labor (hrs)|Price', 'Moonstone studs|$4.20|0.5|$28', 'Twist ring|$6.10|1|$45']);
  await expect(page.getByTestId('why')).toContainText('needs what goes into each product');
  await expect(page.getByTestId('why').getByRole('link', { name: 'Type a recipe in instead' })).toHaveAttribute('href', '/recipes/new');
  await axe(page, 'nothing to import');
  await noSideScroll(page, 'nothing to import');
});

test('F6: a batch where nothing came out takes materials off and counts as thrown away', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Made a batch/);
  await dialog(page).getByLabel('How many came out').fill('0');
  await expect(dialog(page)).toContainText('Nothing came out. The materials still come off');
  await dialog(page).getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Lost batch of Fig candle recorded' })).toBeVisible();
  await page.goto('/history');
  await expect(page.getByTestId('history-list')).toContainText('None came out, counted as thrown away');
  await page.goto(`/records?year=${(await day(page)).slice(0, 4)}`);
  await expect(page.getByRole('row', { name: /Thrown away/ })).toContainText('$18.00');
  await expect(page.getByTestId('cogs')).toHaveText((await page.getByTestId('cogs-2').textContent())!);
});

test('F7: the save button and the space under it stay on screen in every record form', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle', 'Pine candle']);
  const forms: [RegExp, string][] = [[/Sold something/, 'Save sale'], [/Made a batch/, 'Save batch'], [/Bought supplies/, 'Save purchase'], [/Threw away or took home/, 'Save']];
  const sizes = phone(page) ? [[390, 844], [320, 700]] : [[1440, 900], [1024, 600]];
  for (const [width, height] of sizes as [number, number][]) {
    await page.setViewportSize({ width, height });
    await page.goto('/bench');
    for (const [what, label] of forms) {
      await record(page, what);
      await settled(page);
      const button = dialog(page).getByRole('button', { name: label, exact: true });
      for (const where of ['top', 'bottom'] as const) {
        await dialog(page).evaluate((d, end) => { d.scrollTop = end ? d.scrollHeight : 0; }, where === 'bottom');
        const b = (await button.boundingBox())!; const foot = (await dialog(page).locator('.dlg-foot').boundingBox())!;
        const say = `${label} at ${width}x${height}, scrolled to the ${where}`;
        expect(foot.y + foot.height, `${say}: foot`).toBeLessThanOrEqual(height + 0.5);
        expect(height - (b.y + b.height), `${say}: space below`).toBeGreaterThanOrEqual(8);
        expect(b.height, say).toBeGreaterThanOrEqual(44);
      }
      await noSideScroll(page, label);
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toHaveCount(0);
    }
  }
});

test('F8: a sales file takes no fee nobody chose, and shows fees and postage as money', async ({ page }) => {
  const { fair } = await twoPlaces(page);
  const file = 'Date,Order,Item,Price\n2026-03-04,1,Fig candle,18.00\n2026-03-05,2,Pine candle,18.00';
  const open = async () => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill(file); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  await open();
  const fee = page.getByLabel('Selling fees to use'); const rows = page.getByTestId('sales-preview').getByRole('row');
  await expect(fee).toHaveValue('');
  await expect(rows.nth(1).getByRole('cell').nth(4)).toHaveText('$0.00');
  await expect(rows.nth(2).getByRole('cell').nth(5)).toHaveText('$6.50');
  await expect(page.getByTestId('sales-totals')).toHaveText('Buyers paid $36.00. Fees $0.00. Postage you pay $6.50.');
  await fee.selectOption({ label: 'The fees set on each recipe' });
  await expect(page.getByTestId('sales-totals')).toContainText('Fees $2.59.');
  await expect(rows.nth(1).getByRole('cell').nth(4)).toHaveText('$0.54');
  await expect(rows.nth(2).getByRole('cell').nth(4)).toHaveText('$2.05');
  await page.getByRole('button', { name: 'Save 2 orders' }).click();
  await expect(page.getByRole('heading', { name: '2 sales added' }).locator('visible=true')).toBeVisible();
  const { sales } = (await call(page, 'GET', '/sales')).body;
  expect(sales.map((s: { fee: number; postagePaid: number }) => [s.fee, s.postagePaid])).toEqual([[2_050_000, 6_500_000], [540_000, 0]]);

  // Only a default the person set is filled in for them.
  const set = await call(page, 'PATCH', `/fees/${fair}`, { name: 'Craft fair', pct: 30_000, perOrder: 0, perItem: 0, isDefault: true });
  expect(set.status, JSON.stringify(set.body)).toBe(200);
  await open();
  await expect(fee).toHaveValue(String(fair));
});

test('F10: a paused recipe says so in the ranking', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await recipes(page, ['Best candle'], { working: false, price: 40_000_000 });
  await page.goto('/bench');
  const rows = page.locator('.payrow');
  await expect(rows.nth(0)).toContainText('Best candle'); await expect(rows.nth(0).getByText('Paused', { exact: true })).toBeVisible();
  await expect(page.getByText('an hour for Best candle (paused)')).toBeVisible();
  await expect(rows.nth(1)).not.toContainText('Paused');
});
