import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, phone, put, recipes } from './help.ts';

// Everything the second independent review found, walked through the way a person would meet it.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const tab = async (page: Page, name: string) => { if (phone(page)) await page.getByRole('tab', { name }).click(); };
const found = (page: Page) => page.getByTestId('found');
const year = async (page: Page) => (await day(page)).slice(0, 4);

const H = `Ingredient|Lavender Bar (oz)|Oatmeal Bar (oz)|Price per lb
Olive oil|16|14|$4.00
Coconut oil|8|8|$3.20
Lye|3|3|$6.40
Fragrance|1.5||$32.00
Oats||2|$1.60
Bars per batch|10|9|
Sells for|$7.00|$6.50|`;

test('F1: a unit in a heading counts, a missing one is asked for once, and a column can be given one', async ({ page }) => {
  await guest(page);
  await paste(page, H);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(found(page)).toContainText('$9.80 a batch'); await expect(found(page)).toContainText('$6.50 a batch');
  await expect(found(page).locator('.name')).toHaveText(['Lavender Bar', 'Oatmeal Bar']);

  await paste(page, H.replaceAll(' (oz)', ''));
  const ask = page.getByTestId('ask-amountUnit');
  await expect(ask).toContainText('have no unit, and the price is per lb'); await expect(found(page)).not.toContainText('$156.80');
  await axe(page, 'asking for a unit');
  await ask.getByRole('button', { name: 'oz', exact: true }).click();
  await expect(page.locator('.question')).toHaveCount(0); await expect(found(page)).toContainText('$9.80 a batch');
  // The same setting is in the layout controls, for a sheet where it was read wrongly.
  await tab(page, 'My sheet');
  await page.getByRole('button', { name: 'Change layout' }).click();
  await expect(page.getByLabel('Column 2 unit')).toHaveValue('oz');
  await page.getByLabel('Column 2 unit').selectOption('lb');
  await tab(page, 'Recipes');
  await expect(found(page)).toContainText('$156.80 a batch');
  await expect(page.getByText('Lavender Bar costs 15.68 each in materials and sells for 7.00')).toBeVisible();
});

test('F2: the count review says what the records will say, for a first count too', async ({ page }) => {
  for (const [typed, words, total] of [['8', '$6.00 used up', '$6.00'], ['10', 'None', '$0.00'], ['13', '3 lb on hand at the start', '$0.00']] as const) {
    await page.context().clearCookies();
    await guest(page);
    const wax = (await call(page, 'POST', '/materials', { name: 'Wax', unit: 'lb' })).body.id;
    await call(page, 'POST', '/purchases', { date: await day(page), supplier: '', delivery: 0, note: '', lines: [{ itemId: wax, packs: 1_000_000, size: 10_000_000, unit: 'lb', cost: 30_000_000 }] });
    await page.goto('/count');
    await page.getByLabel(/^Wax found/).fill(typed);
    await page.getByRole('button', { name: 'Check the count' }).click();
    await expect(page.getByTestId('count-review')).toContainText(words);
    await expect(page.getByTestId('count-total')).toHaveText(total);
    await expect(page.getByText("isn't a loss")).toHaveCount(typed === '13' ? 1 : 0);
    if (typed === '13') { await axe(page, 'count review'); await noSideScroll(page, 'count review'); }
    await page.getByRole('button', { name: 'Apply this count' }).click();
    await page.waitForURL('**/shelf');
    const { sum } = (await call(page, 'GET', `/records/${await year(page)}`)).body;
    expect([sum.other.countDiff, sum.cost]).toEqual(Array(2).fill(Number(total.slice(1)) * 1e6));
  }
});

test('F2: a count in a locked year is refused on the review, before saving', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  const last = Number(await year(page)) - 1;
  const wax = (await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === 'Soy wax').id;
  await call(page, 'POST', '/counts', { date: `${last}-12-31`, lines: [{ itemId: wax, qty: 1_000_000_000 }] });
  expect((await call(page, 'POST', `/records/${last}/lock`)).status).toBe(200);
  await page.goto('/count');
  await page.getByLabel('Counted on').fill(`${last}-12-30`);
  await page.getByLabel(/^Soy wax found/).fill('1');
  await page.getByRole('button', { name: 'Check the count' }).click();
  await expect(page.getByText(`Your ${last} records are locked`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply this count' })).toBeDisabled();
});

test('F3: groups inside a recipe stay in it, and one tap marks a group the app did not know', async ({ page }) => {
  await guest(page);
  await paste(page, `CALENDULA SOAP||||
Makes 12 bars||||
Ingredient|Qty|Unit|Unit price|Cost
OILS||||
Olive oil|20|oz|$0.30|$6.00
Palm oil|8|oz|$0.15|$1.20
ADDITIVES||||
Calendula petals|0.5|oz|$2.00|$1.00
PACKAGING||||
Soap band|12|ea|$0.05|$0.60
TOTAL||||$8.80`);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(found(page).locator('.name')).toHaveText(['CALENDULA SOAP']);
  await expect(found(page)).toContainText('Makes 12'); await expect(found(page)).toContainText('$8.80 a batch');

  await paste(page, 'Rose Soap|makes 6|\nOil|10 oz|$0.30/oz\nSprinkle||\nMica|1 oz|$2.00/oz');
  await expect(found(page).locator('.name')).toHaveText(['Rose Soap', 'Sprinkle']);
  await found(page).getByRole('button', { name: /^Sprinkle/ }).click();
  await page.getByRole('button', { name: 'A group in Rose Soap, not a product' }).click();
  await expect(found(page).locator('.name')).toHaveText(['Rose Soap']); await expect(found(page)).toContainText('$5.00 a batch');
  // And back again, from the cell itself.
  await tab(page, 'My sheet');
  await page.getByRole('button', { name: /^Row 3, column 1/ }).click();
  await dialog(page).getByRole('button', { name: 'This is a product, not a group' }).click();
  await tab(page, 'Recipes');
  await expect(found(page).locator('.name')).toHaveText(['Rose Soap', 'Sprinkle']);
});

test('F4: stock in a sheet is never a recipe, and becomes a first count only when asked', async ({ page }) => {
  await guest(page);
  const S = `Material|On hand|Pack size|Pack cost|Supplier
Soy wax|22 lb|50 lb|$75.00|CandleSci
Jar|40|24|$30.00|Uline
||||
Rose candle||||
Makes|6|||
Soy wax|3 lb|||
Jar|6|||`;
  await paste(page, S.split('\n').slice(0, 3).join('\n'));
  await expect(page.getByTestId('why')).toContainText('price list'); await expect(page.getByTestId('stock')).toHaveCount(0);
  await paste(page, S);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(found(page).locator('.name')).toHaveText(['Rose candle']); await expect(found(page)).toContainText('$12.00 a batch');
  const stock = page.getByTestId('stock');
  await expect(stock).toContainText('how much of 2 materials you have'); await expect(stock).toContainText('not imported unless you tick this');
  await expect(stock.getByRole('checkbox')).not.toBeChecked();
  await stock.getByRole('checkbox').check();
  await page.reload(); await expect(stock.getByRole('checkbox')).toBeChecked();
  await axe(page, 'stock in a sheet');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
  await page.goto('/shelf');
  await expect(page.getByRole('link', { name: /Soy wax/ })).toContainText('22 lb'); await expect(page.getByRole('link', { name: /Jar/ })).toContainText('40 pieces');
  await page.goto('/import');
  await page.getByRole('button', { name: 'Undo that import' }).click();
  await expect(page.getByText('Import undone.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.items).toEqual([]);
});

test('F5: everyday headings are read, and "price of the pack" is an answer', async ({ page }) => {
  await guest(page);
  await paste(page, `Product|Material|Per candle|Unit|I paid|For|Unit
Amber candle 8oz|Soy wax|6.5|oz|$58.00|45|lb
|Fragrance oil|0.6|oz|$28.00|16|oz
|Amber jar|1|ea|$18.00|12|ea
|Wick|1|ea|$9.99|100|ea`);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(found(page).locator('.name')).toHaveText(['Amber candle 8oz']); await expect(page.getByTestId('found-each')).toHaveText('$3.17');

  await paste(page, 'Amber Candle, makes 2||\nItem|Used|Cost\nWax|8 oz|$16.00\nJar|2|$18.00');
  await page.getByTestId('ask-costMeaning').getByRole('button', { name: 'Price of the pack' }).click();
  // Now only the size is missing, so that is all it asks for.
  const wax = page.getByTestId('ask-price').filter({ hasText: 'How much Wax is in the pack?' });
  await expect(wax.getByLabel('You pay')).toHaveValue('16'); await expect(wax.getByLabel('For')).toHaveValue('');
  await wax.getByLabel('For').fill('64'); await wax.getByRole('button', { name: 'Save price' }).click();
  const jar = page.getByTestId('ask-price').filter({ hasText: 'How much Jar is in the pack?' });
  await jar.getByLabel('For').fill('12'); await jar.getByRole('button', { name: 'Save price' }).click();
  // 8 of 64 oz at $16, and 2 of 12 jars at $18.
  await expect(found(page)).toContainText('$5.00 a batch');
});

test('F6: line totals stay line totals, and the page says how repeated amounts were counted', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle', 'Pine candle']);
  const open = async (text: string) => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill(text); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  await open('Date,Order,Item,Qty,Amount\n2026-03-04,1,Fig candle,2,36.00\n2026-03-05,2,Pine candle,3,54.00');
  const ask = page.getByTestId('ask-price');
  await expect(ask).toContainText('Is "Amount" the price of one, or the total for the line?'); await expect(ask).toContainText('Row 2 has 2 of Fig candle and $36.00');
  await expect(page.getByRole('button', { name: /^Save/ })).toBeDisabled();
  await axe(page, 'line total question'); await noSideScroll(page, 'line total question');
  await ask.getByRole('button', { name: /^Total for the line/ }).click();
  await expect(page.getByLabel('Total for the line')).toHaveValue('4');
  await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $90.00');
  await page.getByRole('button', { name: 'Save 2 orders' }).click();
  await expect(page.getByRole('heading', { name: '2 sales added' }).locator('visible=true')).toBeVisible();
  const { sales } = (await call(page, 'GET', '/sales')).body;
  expect(sales.map((x: { total: number; lines: { qty: number; price: number }[] }) => [x.total, x.lines[0]!.qty, x.lines[0]!.price])).toEqual([[54e6, 3, 18e6], [36e6, 2, 18e6]]);

  await open('Date,Order,Item,Qty,Price,Discount\n2026-03-06,7,Fig candle,1,18.00,2.00\n2026-03-06,7,Pine candle,1,18.00,2.00');
  const how = page.getByTestId('how-counted');
  await expect(how).toContainText('Discounts: counted once for each order.'); await expect(how).toContainText('$2.00 on all 2 lines of order 7');
  await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $34.00');
  await how.getByRole('checkbox').check();
  await expect(how).toContainText('every line added up'); await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $32.00');
});

test('F7: a product sold but never made is named below zero everywhere', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await call(page, 'PATCH', '/shop', { autoMake: false });
  const { recipes: [r] } = (await call(page, 'GET', '/state')).body;
  const last = Number(await year(page)) - 1;
  await call(page, 'POST', '/sales', { date: `${last}-07-01`, orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: r.productId, label: '', qty: 2, price: 18_000_000 }] });
  await call(page, 'POST', `/records/${last}/lump`, { kind: 'opening', value: 0 });
  await page.goto('/bench');
  await expect(page.getByText('Fig candle is below zero')).toBeVisible();
  await page.goto('/shelf?show=below');
  await expect(page.getByRole('link', { name: /Fig candle/ })).toContainText('-2 pieces'); await expect(page.getByRole('link', { name: /Fig candle/ })).toContainText('Below zero');
  await page.goto(`/shelf/${r.productId}`);
  await expect(page.getByTestId('on-hand')).toHaveText('-2 pieces');
  await page.goto(`/recipes/${r.id}`);
  await expect(page.getByText('2 more went out than you made')).toBeVisible();
  await page.goto(`/records?year=${last}`);
  await expect(page.getByText('1 item below zero')).toBeVisible(); await expect(page.getByText('Ready.')).toHaveCount(0);
  // Deleting the recipe does not hide what is owed.
  await call(page, 'DELETE', `/recipes/${r.id}`);
  await page.goto('/shelf?show=below');
  await page.getByRole('link', { name: /Fig candle/ }).click();
  await expect(page.getByTestId('on-hand')).toHaveText('-2 pieces');
});

test('F8: a recipe being typed survives a reload and leaving, until it is saved or thrown away', async ({ page }) => {
  await guest(page);
  const [id] = await recipes(page, ['Fig candle']);
  await page.goto('/recipes/new');
  await page.getByLabel('Product name').fill('Rose candle');
  await page.getByLabel('A batch makes').fill('8');
  const line = page.getByRole('group', { name: 'Material 1' });
  await line.getByLabel('Material', { exact: true }).selectOption({ label: 'Soy wax' }); await line.getByLabel('Amount').fill('24');
  await page.reload();
  await expect(page.getByText('What you typed last time is back.')).toBeVisible();
  await expect(page.getByLabel('Product name')).toHaveValue('Rose candle'); await expect(line.getByLabel('Amount')).toHaveValue('24');
  await axe(page, 'a restored recipe');
  await page.goto('/shelf'); await page.goto('/recipes');
  await expect(page.getByText("You started Rose candle and haven't saved it.")).toBeVisible();
  await page.getByRole('link', { name: 'Carry on' }).click();
  await expect(page.getByLabel('A batch makes')).toHaveValue('8');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByText('Rose candle saved.')).toBeVisible();
  await page.goto('/recipes/new');
  await expect(page.getByLabel('Product name')).toHaveValue('');

  // An edit comes back to the form after a reload, waits on the recipe page, and Cancel throws it away.
  await page.goto(`/recipes/${id}`);
  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await page.getByLabel('Selling price', { exact: true }).fill('21');
  await page.reload();
  await expect(page.getByLabel('Selling price', { exact: true })).toHaveValue('21');
  await page.goto(`/recipes/${id}`);
  await expect(page.getByText("You changed this recipe and didn't save it.")).toBeVisible();
  await page.getByRole('button', { name: 'Carry on' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Edit recipe' })).toBeVisible(); await expect(page.getByText("didn't save it")).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit recipe' }).click();
  await expect(page.getByLabel('Selling price', { exact: true })).toHaveValue('18');
});

test('F9: a recipe can be copied, several times in a row, up to the free limit', async ({ page }) => {
  await guest(page);
  const [id] = await recipes(page, ['Fig candle']);
  await page.goto(`/recipes/${id}`);
  await page.getByRole('link', { name: 'Copy this recipe' }).click();
  const name = page.getByLabel('Product name');
  await expect(name).toHaveValue('');
  await expect(page.getByLabel('A batch makes')).toHaveValue('6'); await expect(page.getByTestId('live-cost')).toHaveText('$3.00');
  await axe(page, 'a copied recipe'); await noSideScroll(page, 'a copied recipe');
  // A copy cannot quietly take the first one's name.
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByText('Give the product a name.')).toBeVisible();
  await name.fill('Pine candle');
  await page.getByRole('button', { name: 'Save and copy again' }).click();
  await expect(page.getByRole('heading', { name: 'Copy of Pine candle' }).locator('visible=true')).toBeVisible();
  await expect(name).toHaveValue('');
  await name.fill('Rose candle'); await page.getByLabel('Selling price', { exact: true }).fill('20');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(page.getByTestId('cost-each')).toHaveText('$3.00');
  const state = (await call(page, 'GET', '/state')).body;
  expect(state.recipes.map((r: { name: string; price: number; lines: unknown[] }) => [r.name, r.price, r.lines.length])).toEqual([['Fig candle', 18e6, 2], ['Pine candle', 18e6, 2], ['Rose candle', 20e6, 2]]);
  // Number four meets the same limit as any other recipe.
  await page.getByRole('link', { name: 'Copy this recipe' }).click();
  await name.fill('Mint candle');
  await page.getByRole('button', { name: 'Save recipe', exact: true }).click();
  await expect(dialog(page)).toContainText('Free keeps 3 recipes working');
  await dialog(page).getByRole('button', { name: 'Save it paused' }).click();
  await expect(page.getByText('Paused on Free.')).toBeVisible();
});

test('F10: a whole line in one cell is split and said so', async ({ page }) => {
  await guest(page);
  await paste(page, `Recipe: Mint Bar|Batch: 8|Price: $6.50
Olive oil - 16 oz @ $0.25/oz||
Lye - 3 oz @ $0.40/oz||
Mint oil - 0.5 oz @ $1.00/oz||
||
Recipe: Clay Bar|Batch: 8|Price: $6.00
Olive oil - 14 oz @ $0.25/oz||
Lye - 3 oz @ $0.40/oz||
Clay - 1 oz @ $0.30/oz||`);
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(found(page)).toContainText('$5.70 a batch'); await expect(found(page)).toContainText('$5.00 a batch');
  await expect(page.getByText('6 cells held a whole line')).toBeVisible();
  await paste(page, 'Lip Balm (10 tubes)||\nBeeswax|50g|£12.00 per kg\nCoconut oil|75 g|£6.00/kg\nPeppermint oil|2ml|£4.50 for 10ml\nTubes|10|£2.50 per 10');
  await expect(page.getByTestId('ask-price')).toHaveCount(0); await expect(found(page)).toContainText('$4.45 a batch');
});

test('a recipe in percent asks for the weight of a batch, once', async ({ page }) => {
  await guest(page);
  await paste(page, 'Shea Balm||\nMakes|10|\nIngredient|%|Price per kg\nShea butter|60%|$14.00\nSunflower oil|30%|$10.00\nBeeswax|10%|$20.00');
  const ask = page.getByTestId('ask-weight');
  await expect(ask).toContainText('written in percent');
  await ask.getByLabel('A batch weighs').fill('500'); await ask.getByLabel('Unit').selectOption('g'); await ask.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.question')).toHaveCount(0); await expect(found(page)).toContainText('$6.70 a batch');
});
