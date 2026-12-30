import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, put, recipes, record } from './help.ts';

// Everything the fifth independent review found, walked through the way a person would meet it.

const M = 1_000_000; const OZ = 28_349_523.125;
const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
const quiet = (page: Page) => expect(page.locator('.question')).toHaveCount(0);
const checked = async (page: Page, where: string) => { await axe(page, where); await noSideScroll(page, where); const size = page.viewportSize()!; await page.setViewportSize({ width: 320, height: 700 }); await noSideScroll(page, `${where} at 320`); await page.setViewportSize(size); };
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;

const SOAP = (head: string) => `Lavender Soap|makes 9|||\n${head}\nOlive oil|$24.00|128 oz|16 oz|$3.00\nCoconut oil|$18.00|54 oz|12 oz|$4.00\nLye|$8.00|32 oz|4.2 oz|$1.05\nBoxes|$20.00|180|9|$1.00`;

test('F1, F2: what was bought and what was used are told apart, and a batch takes what was used', async ({ page }) => {
  await guest(page);
  for (const head of ['Material|Cost|Qty|Qty used|', 'Material|Price|Quantity|Quantity used|Cost', 'Material|Total cost|Total qty|Qty used|Cost for batch']) {
    await paste(page, SOAP(head)); await quiet(page); await expect(found(page)).toContainText('$9.05 a batch');
  }
  // The sheet from the review whose own answer used to save 128 oz.
  await paste(page, SOAP('Material|Price paid|Amount|Amount used|Total')); await quiet(page); await expect(found(page)).toContainText('$9.05 a batch');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();
  let s = await state(page); const oil = s.items.find((i: { name: string }) => i.name === 'Olive oil').id; const date = await day(page);
  expect((await call(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: oil, packs: M, size: 128 * M, unit: 'oz', cost: 24 * M }] })).status).toBe(200);
  expect((await call(page, 'POST', '/batches', { date, recipeId: s.recipes[0].id, planned: 9, made: 9, note: '' })).status).toBe(200);
  s = await state(page); expect(Math.round(s.items.find((i: { id: number }) => i.id === oil).onHand / OZ)).toBe(112);
  await page.goto(`/recipes/${s.recipes[0].id}`); await expect(page.getByText('$9.05').first()).toBeVisible();
});

test('F1, F2: a leftover amount is asked about, and a question shows what each line uses', async ({ page }) => {
  await guest(page);
  await paste(page, 'Bar|makes 4|||\nMaterial|Amount|Qty|Price per oz\nOil|16 oz|21|$0.20\nLye|4 oz|7|$0.50');
  const left = page.getByTestId('ask-unused'); await expect(left).toContainText('What does the "Qty" column mean?'); await expect(left).toContainText('Oil, 21'); await expect(page.getByRole('button', { name: /Save 1/ })).toHaveCount(0);
  await checked(page, 'a column left over'); await left.getByRole('button', { name: 'Something else, leave it out' }).click(); await quiet(page); await expect(found(page)).toContainText('$5.20 a batch');

  await paste(page, 'Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00');
  const ask = page.getByTestId('ask-differs'); await expect(ask.getByRole('row', { name: /Oil/ })).toContainText('16 lb'); await expect(ask).toContainText('They come off your shelf with every batch');
  await checked(page, 'amounts in the question');
  // The way to the columns opens them, wherever the sheet is.
  await ask.getByRole('button', { name: 'Check the columns' }).click(); await expect(page.getByLabel('Column 2 means')).toBeVisible();
  await expect(page.getByLabel('What rows 1 to 4 are')).toBeFocused();
});

test('F3, F4: sizes and codes stay what they are, and a total that is far off has to be answered', async ({ page }) => {
  await guest(page);
  await paste(page, 'Oat soap|Small|Large|Price\nMakes|10|20|\nOil|16 oz|32 oz|$0.25/oz\nLye|4 oz|8 oz|$0.25/oz');
  await quiet(page); await expect(found(page).locator('.name')).toHaveText(['Oat soap, small', 'Oat soap, large']); await expect(found(page)).toContainText('$10.00 a batch');
  await paste(page, 'Mug Rug|makes 1|\nFabric|0.25 yd|$5.00/yd\nBatting|0.25 yd|$2.40/yd\nLabel|1|$0.75 each\nMaterials total||$2.60\nHourly rate||$18.00');
  await quiet(page); await expect(found(page)).toContainText('$2.60 a batch');

  const off = 'Rose soap|makes 10|\nMaterial|Amount|Price\nOil|16 oz|$0.20/oz\nLye|4 oz|$0.50/oz\nTotal||$9.00';
  await paste(page, off);
  const ask = page.getByTestId('ask-total'); await expect(ask).toContainText("your sheet's total is 9.00 and the lines here add up to 5.20"); await expect(ask.getByRole('row', { name: /Oil/ })).toContainText('16 oz$3.20');
  await expect(page.getByRole('button', { name: /Save 1/ })).toHaveCount(0); await checked(page, 'a total that is far off');
  await ask.getByRole('button', { name: 'Keep what was worked out here' }).click(); await quiet(page); await expect(page.getByRole('button', { name: 'Save 1 recipe' })).toBeVisible();
});

test('F5: an import never changes a price in the shop without being asked', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const s = await state(page); const wax = s.items.find((i: { name: string }) => i.name === 'Soy wax');
  const date = await day(page); await call(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: wax.id, packs: M, size: 10 * M, unit: 'lb', cost: 30 * M }] });
  const sheet = 'Pine candle|makes 4|\nMaterial|Amount|Price\nSoy wax|2 lb|$5.00/lb\nWick|4|$0.25 each\nJar|4|';
  const cost = async () => { await page.goto('/recipes'); return page.getByTestId('recipe-list').getByRole('link', { name: /Fig candle/ }); };

  await paste(page, sheet);
  const box = page.getByTestId('prices'); await expect(box.getByRole('radio', { name: /Keep \$3\.00/ })).toBeChecked(); await expect(box).toContainText('Changes the cost of Fig candle from $3.00 to $4.00');
  await expect(page.getByTestId('filled')).toContainText('Your sheet has no price for Jar.');
  // 2 lb at $3.00, four wicks and four jars at the shop's $1.50.
  await quiet(page); await expect(found(page)).toContainText('$13.00 a batch'); await checked(page, 'prices you already have');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();
  await expect(await cost()).toContainText('$3.00');

  await paste(page, sheet.replace('Pine', 'Cedar')); await box.getByRole('radio', { name: /Use \$5\.00/ }).check(); await expect(found(page)).toContainText('$17.00 a batch');
  // The choice is still there after the page is opened again.
  await page.reload(); await expect(box.getByRole('radio', { name: /Use \$5\.00/ })).toBeChecked();
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();
  await expect(await cost()).toContainText('$4.00');
});

test('F6: a log of batches is one recipe from the latest batch', async ({ page }) => {
  await guest(page);
  await paste(page, 'Date|Product|Batch size|Material|Used|Cost\n1/3/2026|Cedar|10|Wax|3 lb|$6.00\n1/3/2026|Cedar|10|Wick|10|$1.00\n2/9/2026|Cedar|10|Wax|3 lb|$6.00\n2/9/2026|Cedar|10|Wick|10|$1.00');
  await page.getByTestId('ask-costMeaning').getByRole('button', { name: /^Cost of the amount used/ }).click();
  await quiet(page); await expect(found(page)).toContainText('$7.00 a batch'); await expect(page.getByText(/The recipe was taken from the latest one, 2\/9\/2026/)).toBeVisible();
  await page.getByText('3 rows left out').click(); await expect(page.getByTestId('ignored')).toContainText('An earlier batch of Cedar');
});

test('F7: a canceled purchase leaves nothing behind, and a sale with no price is no loss', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle'], { price: null }); const s = await state(page);
  await call(page, 'POST', '/sales', { date: await day(page, 1), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: s.recipes[0].productId, label: '', qty: 1, price: 18 * M }] });
  await page.goto('/bench'); await record(page, /Bought supplies/); const box = dialog(page);
  await box.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' }); await box.getByLabel('Total paid').fill('60'); await box.getByLabel('In each pack').fill('10');
  await box.getByRole('button', { name: 'Add another line' }).click(); const second = box.getByRole('group', { name: 'Line 2' });
  await second.getByLabel('What did you buy?').selectOption('new'); await second.getByLabel('Name of the material').fill('Gold leaf'); await second.getByLabel('Total paid').fill('12'); await second.getByLabel('In each pack').fill('25'); await second.getByLabel('Unit').selectOption('each');
  await box.getByLabel('Date').fill(await day(page, 5)); await box.getByRole('button', { name: 'Save purchase' }).click();
  await expect(box.getByRole('button', { name: 'Save anyway' })).toBeVisible();
  const names = async () => (await state(page)).items.map((i: { name: string }) => i.name);
  expect(await names()).not.toContain('Gold leaf');
  await box.getByRole('button', { name: 'Cancel' }).click(); await box.getByRole('button', { name: 'Throw it away' }).click(); await expect(box).toHaveCount(0); expect(await names()).not.toContain('Gold leaf');

  await record(page, /Sold something/); const sum = page.getByTestId('sale-sum');
  await expect(sum).toContainText('Add a price'); await expect(sum).not.toContainText('before your time-');
  await box.getByLabel('Price each').fill('18'); await expect(sum).toContainText('$15.00'); await expect(sum).not.toContainText('Add a price');
});

test('F7: rounded lines on the year-end page add up by hand, with the odd cent on a line of its own', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const s = await state(page); const date = await day(page); const id = (name: string) => s.items.find((i: { name: string }) => i.name === name).id;
  // $3.9444 thrown away and $7.5144 given away: $3.94 and $7.51 stand over $11.46.
  await call(page, 'POST', '/purchases', { date, supplier: '', delivery: 0, note: '', lines: [{ itemId: id('Jar'), packs: M, size: 10 * M, unit: 'each', cost: 39_444_000 }, { itemId: id('Soy wax'), packs: M, size: 10 * M, unit: 'lb', cost: 75_144_000 }] });
  await call(page, 'POST', '/moves', { date, type: 'waste', itemId: id('Jar'), qty: M, note: '' }); await call(page, 'POST', '/moves', { date, type: 'gift', itemId: id('Soy wax'), qty: 453_592_370, note: '' });
  await page.goto(`/records?year=${date.slice(0, 4)}`); await expect(page.getByTestId('cogs')).toHaveText('$11.46');
  await expect(page.getByRole('row', { name: 'Rounding each line to the cent $0.01' })).toBeVisible(); await expect(page.getByText(/The two totals match to the cent\./)).toBeVisible();
});

test('a dearer purchase says what to charge to earn the same', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench'); await record(page, /Bought supplies/); const box = dialog(page);
  await box.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' }); await box.getByLabel('Total paid').fill('50'); await box.getByLabel('In each pack').fill('10'); await box.getByRole('button', { name: 'Save purchase' }).click();
  // $1.00 more in wax, and no fees, so $1.00 more on the price.
  await expect(page.getByTestId('ripple')).toContainText('Sells for $18.00. Charge $19.00 to earn what you did before.');
  await checked(page, 'what the new price changes');
});
