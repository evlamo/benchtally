import { expect, test, type Page } from '@playwright/test';
import { axe, call, day, dialog, guest, noSideScroll, phone, put, recipes, record, storage } from './help.ts';

// Everything the fourth independent review found, walked through the way a person would meet it.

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

test('F1: costs for one product are never divided again, and a sheet that disagrees is asked about', async ({ page }) => {
  await guest(page);
  await paste(page, 'Oat Bar|makes 10|\nMaterial|Cost per bar|Cost per batch\nOil|$0.40|$4.00\nLye|$0.35|$3.50\nWrap|$0.20|$2.00');
  await quiet(page); await expect(found(page)).toContainText('$9.50 a batch'); await expect(page.getByTestId('found-each')).toHaveText('$0.95');
  await paste(page, 'Product|Material|Pack cost|Yield per pack|Cost per item\nBath bomb|Baking soda|$12.00|40|$0.30\nBath bomb|Citric acid|$18.00|60|$0.30\nBath bomb|Wrap|$5.00|100|$0.05');
  await quiet(page); await expect(page.getByTestId('found-each')).toHaveText('$0.65');

  // The price is by the pound and the sheet's own cost says ounces were meant.
  const odd = 'Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00';
  await paste(page, odd);
  const ask = page.getByTestId('ask-differs');
  await expect(ask.getByRole('row', { name: /Oil/ })).toContainText('$4.00$64.00'); await expect(page.getByRole('button', { name: /Save 1 recipe/ })).toHaveCount(0);
  await axe(page, 'costs that differ'); await noSideScroll(page, 'costs that differ');
  await ask.getByRole('button', { name: 'Use the costs in my sheet' }).click();
  await quiet(page); await expect(page.getByTestId('found-each')).toHaveText('$1.50');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();
  await paste(page, odd); await ask.getByRole('button', { name: 'Keep what was worked out here' }).click(); await quiet(page);
  // The first import left oil at $0.25 a pound in the shop. Since review 5 that stays until the sheet's price is picked.
  await expect(page.getByTestId('found-each')).toHaveText('$1.50'); await page.getByTestId('prices').getByRole('radio', { name: /Use \$4\.00/ }).check();
  await expect(page.getByTestId('found-each')).toHaveText('$16.50');
});

test('F2, F3: a name with costs is a recipe, and headings are never products', async ({ page }) => {
  await guest(page);
  await paste(page, 'Rose Soap|makes 10|\nMaterial|Cost\nOlive oil|$4.00\nLye|$1.73\nOverhead|$2.00');
  await quiet(page); await expect(found(page)).toContainText('$5.73 a batch'); await expect(page.getByText(/Overhead of 2\.00 was left out/)).toBeVisible();
  await paste(page, 'Rose Soap|\nMaterial|Cost\nOlive oil|$4.00\nLye|$1.73');
  const ask = page.getByTestId('ask-list'); await expect(ask).toContainText('Is this a recipe or a price list?'); await expect(page.getByTestId('why')).toHaveCount(0);
  await axe(page, 'recipe or price list'); await noSideScroll(page, 'recipe or price list');
  await ask.getByRole('button', { name: /^A recipe/ }).click();
  // The next question, and its message goes as soon as an answer is typed.
  const makes = page.getByTestId('ask-makes'); const field = makes.getByLabel('One batch makes');
  await makes.getByRole('button', { name: 'Save' }).click(); await expect(field).toBeFocused(); await expect(field).toHaveAttribute('aria-invalid', 'true');
  await field.fill('10'); await expect(field).not.toHaveAttribute('aria-invalid', 'true'); await makes.getByRole('button', { name: 'Save' }).click();
  await quiet(page); await expect(found(page)).toContainText('$5.73 a batch');

  await paste(page, 'Soap|Oil oz|Oil $|Lye oz|Lye $|Scent oz|Scent $|Bars\nOat|16|$3.50|3|$1.20|1|$1.30|10\nMint|14|$3.00|2.5|$1.00|1|$1.00|8');
  await quiet(page); await expect(found(page).locator('.name')).toHaveText(['Oat', 'Mint']); await expect(found(page)).toContainText('$6.00 a batch'); await expect(found(page)).toContainText('$5.00 a batch');
});

/** Opens the only sale for editing, from the list. */
async function editSale(p: Page) {
  const button = p.getByRole('button', { name: 'Edit or refund' }); const row = p.getByTestId('sales-list').getByRole('button', { name: /Fig candle/ });
  await expect(row).toBeVisible(); if (await row.getAttribute('aria-expanded') === 'false') await row.click();
  await button.click();
}
/** One sale of a candle at $18, and a second tab of the same browser with it open for editing. */
async function openTwice(page: Page) {
  await guest(page); await recipes(page, ['Fig candle']); const s = (await call(page, 'GET', '/state')).body;
  const sale = { date: await day(page, 1), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: s.recipes[0].productId, label: '', qty: 1, price: 18_000_000 }] };
  const { id } = (await call(page, 'POST', '/sales', sale)).body;
  const old = await page.context().newPage(); await old.goto('/sales'); await page.goto('/sales');
  for (const p of [old, page]) await expect(p.getByTestId('sales-list')).toBeVisible();
  const edit = async (p: Page) => { await editSale(p); await expect(dialog(p).getByLabel('Price each')).toHaveValue('18'); };
  const read = async () => (await call(page, 'GET', `/sales/${id}`)).body;
  return { old, edit, read };
}

test('F4: an old tab keeps a refund saved in a newer one', async ({ page }) => {
  const { old, edit, read } = await openTwice(page); const save = (p: Page) => dialog(p).getByRole('button', { name: 'Save sale' }).click();
  await edit(old); await edit(page);
  await dialog(page).getByLabel('Refund').fill('18'); await save(page); await expect(page.getByText('Sale updated.')).toBeVisible();
  await dialog(old).getByLabel('Where it sold').fill('Market'); await save(old);
  await expect(old.getByText('Sale updated. What you saved elsewhere was kept too: refund.')).toBeVisible();
  expect(await read()).toMatchObject({ refund: 18_000_000, channel: 'Market' });
});

test('F4: when both tabs changed the same thing, the maker sees both and picks', async ({ page }) => {
  const { old, edit, read } = await openTwice(page); const box = dialog(old); const save = (p: Page) => dialog(p).getByRole('button', { name: 'Save sale' }).click();
  for (const [button, refund] of [['Use mine', 5], ['Use the saved one', 18]] as const) {
    await old.goto('/sales'); await edit(old); await edit(page);
    await dialog(page).getByLabel('Refund').fill('18'); await dialog(page).getByLabel('Note').fill(`From ${button}`); await save(page); await expect(dialog(page)).toHaveCount(0);
    await box.getByLabel('Refund').fill('5'); await box.getByLabel('Where it sold').fill('Market'); await save(old);
    await expect(old.getByRole('group', { name: 'This was also changed somewhere else.' })).toBeFocused();
    await expect(old.getByTestId('clash').getByRole('row')).toHaveText(['Changed twiceSaved thereYours', 'Refund$18.00$5.00']);
    expect((await read()).refund).toBe(18_000_000);
    await axe(old, 'changed twice'); await noSideScroll(old, 'changed twice');
    await box.getByRole('button', { name: button }).click();
    // The form is back with the choice in it, and nothing typed is lost.
    await expect(box.getByRole('button', { name: 'Save sale' })).toBeFocused(); await expect(box.getByLabel('Refund')).toHaveValue(String(refund)); await expect(box.getByLabel('Where it sold')).toHaveValue('Market'); await expect(box.getByLabel('Note')).toHaveValue(`From ${button}`);
    await save(old); await expect(box).toHaveCount(0);
    await expect.poll(async () => (await read()).refund).toBe(refund * 1_000_000); expect(await read()).toMatchObject({ channel: 'Market', note: `From ${button}` });
    await page.reload();
    await edit(page); await dialog(page).getByLabel('Refund').fill(''); await dialog(page).getByLabel('Where it sold').fill(''); await save(page); await expect(dialog(page)).toHaveCount(0);
  }
});

test('F4: an entry that cannot be opened is never saved over with an empty form', async ({ page }) => {
  await openTwice(page);
  await storage(page, 'off'); await editSale(page);
  const box = dialog(page); await expect(box.getByText(/can't be read from this browser/)).toBeVisible(); await expect(box.getByRole('button', { name: 'Save sale' })).toBeDisabled();
  await storage(page, 'works'); await box.getByRole('button', { name: 'Try again' }).click(); await expect(box.getByLabel('Price each')).toHaveValue('18');
});

test('F5: a cost that is not all there is never shown as the whole', async ({ page }) => {
  await guest(page); const G = 453.59237 * 1e6; const date = await day(page);
  const wax = (await call(page, 'POST', '/materials', { name: 'Soy wax', unit: 'lb', price: { cost: 30_000_000, qty: Math.round(10 * G) }, date })).body.id;
  await page.goto('/recipes/new');
  await page.getByLabel('Product name').fill('Tin candle'); await page.getByLabel('A batch makes').fill('6'); await page.getByLabel('Minutes a batch takes').fill('30'); await page.getByLabel('Selling price').fill('9');
  const line = page.getByRole('group', { name: 'Material 1' }); await line.getByLabel('Material', { exact: true }).selectOption(String(wax));
  await expect(page.getByTestId('live-cost')).toHaveText('Not finished'); // no amount yet
  await line.getByLabel('Unit').selectOption('tbsp'); await line.getByLabel('Amount').fill('2');
  const tape = page.getByTestId('tape').first(); const row = (name: RegExp) => tape.getByRole('row', { name });
  await expect(page.getByTestId('live-cost')).toHaveText('Not finished'); await expect(row(/^Materials/)).toContainText('Part missing'); await expect(row(/^Kept/)).toContainText('Not finished'); await expect(row(/^Kept/)).not.toContainText('%'); await expect(page.getByText('A material or an amount still has no cost.')).toBeVisible(); await expect(page.getByRole('region', { name: 'Materials for each' })).not.toContainText('Materials$0.00');
  await axe(page, 'unfinished editor'); await noSideScroll(page, 'unfinished editor');

  await page.getByRole('button', { name: 'Save recipe' }).click(); await expect(page.getByText('One sold at $9.00')).toBeVisible();
  await expect(row(/^Materials/)).toContainText('Part missing'); await expect(row(/^Kept/)).toContainText('Not finished');
  await expect(page.getByTestId('unfinished')).toHaveText('Say what 1 tbsp of Soy wax weighs to see what this costs and what a sale keeps. Edit the recipe');
  await expect(page.getByTestId('batch-cost')).toHaveText('Part missing'); await expect(page.getByTestId('cost-each')).toHaveText('Not finished'); await expect(page.getByTestId('pay-hour')).toHaveCount(0);
  await axe(page, 'unfinished recipe'); await noSideScroll(page, 'unfinished recipe');
  await page.getByRole('button', { name: /^Show the math: What a batch/ }).click(); await expect(dialog(page)).toContainText('$0.00 so far'); await expect(dialog(page).getByRole('row', { name: /^Materials for each/ })).toContainText('Not finished'); await page.keyboard.press('Escape');

  // The weight is all it takes.
  await call(page, 'PATCH', `/materials/${wax}`, { density: { weight: 9_000_000, volume: 14_786_765 } }); await page.reload();
  await expect(page.getByTestId('cost-each')).toHaveText('$0.0198'); await expect(row(/^Kept/)).toContainText('%'); await expect(page.getByTestId('unfinished')).toHaveCount(0);

  // The public calculator keeps to the same rule.
  await page.goto('/calculator/candles'); await page.getByLabel('Pack price').first().fill('');
  await expect(page.getByTestId('calc-each')).toHaveText('Not finished'); await expect(page.getByTestId('calc-hour')).toHaveText('Not finished'); await expect(row(/^Kept/)).toContainText('Not finished');
});

test('F6: a message goes as soon as its field is changed, and comes back if it is still wrong', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench'); const box = dialog(page);
  await record(page, /Sold something/); const price = box.getByLabel('Price each'); const qty = box.getByLabel('How many'); const save = box.getByRole('button', { name: 'Save sale' });
  await price.fill(''); await qty.fill('0'); await save.click();
  await expect(box.locator('.err')).toHaveCount(2);
  await price.fill('18'); await expect(price).not.toHaveAttribute('aria-invalid', 'true'); await expect(box.getByText('Enter the price each.')).toHaveCount(0);
  await expect(qty).toHaveAttribute('aria-invalid', 'true'); // the other one is still wrong
  await price.fill(''); await save.click(); await expect(price).toHaveAttribute('aria-invalid', 'true');
  // A product without a recipe needs a name, and the message sits on the name.
  await box.getByLabel('What sold?').selectOption({ label: 'Something without a recipe' }); await price.fill('4'); await qty.fill('1'); await save.click();
  const name = box.getByLabel('Name', { exact: true }); await expect(name).toBeFocused(); await expect(name).toHaveAttribute('aria-invalid', 'true');
  await name.fill('Gift wrap'); await expect(box.locator('.err')).toHaveCount(0); await save.click(); await expect(page.getByText('Sale saved.')).toBeVisible();

  await page.goto('/recipes/new'); await page.getByLabel('A batch makes').fill('0'); await page.getByRole('button', { name: 'Save recipe' }).click();
  const title = page.getByLabel('Product name'); const makes = page.getByLabel('A batch makes');
  await expect(title).toHaveAttribute('aria-invalid', 'true'); await title.fill('Balm'); await expect(title).not.toHaveAttribute('aria-invalid', 'true');
  await expect(makes).toHaveAttribute('aria-invalid', 'true'); await makes.fill('4'); await expect(page.locator('.err')).toHaveCount(0);
});

test('F7: Back closes a form, stays on the page, and asks before typing is lost', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/recipes'); await page.getByRole('link', { name: 'Shelf' }).locator('visible=true').first().click(); await expect(page).toHaveURL(/\/shelf$/);
  const box = dialog(page);
  // Nothing typed: it simply closes.
  await record(page, /Sold something/).catch(async () => { await page.goto('/bench'); await record(page, /Sold something/); });
  const here = page.url(); await page.goBack(); await expect(box).toHaveCount(0); expect(page.url()).toBe(here);

  await record(page, /Sold something/); await box.getByLabel('How many').fill('7'); await page.goBack();
  const ask = box.getByRole('group', { name: 'Close without saving what you typed?' }); await expect(ask).toBeVisible(); await expect(box.getByRole('button', { name: 'Keep typing' })).toBeFocused(); expect(page.url()).toBe(here);
  await axe(page, 'close without saving'); await noSideScroll(page, 'close without saving');
  await box.getByRole('button', { name: 'Keep typing' }).click(); await expect(box.getByLabel('How many')).toHaveValue('7'); await expect(box.getByRole('button', { name: 'Save sale' })).toBeVisible();
  // It asks again the next time too, and then lets go.
  await page.goBack(); await expect(ask).toBeVisible(); await box.getByRole('button', { name: 'Throw it away' }).click(); await expect(box).toHaveCount(0); expect(page.url()).toBe(here);

  // A form closed by its own button leaves nothing behind: one Back leaves the page.
  await record(page, /Sold something/); await page.keyboard.press('Escape'); await expect(box).toHaveCount(0);
  await page.goBack(); await expect.poll(() => page.url()).not.toBe(here);
  // And forward again, with links and Back working as ever.
  await page.goto('/recipes'); await page.getByRole('link', { name: /Fig candle/ }).click(); await expect(page.getByText('One sold at $18.00')).toBeVisible();
  await page.getByRole('button', { name: /^Show the math: What one/ }).click(); await expect(box).toBeVisible(); await page.goBack(); await expect(box).toHaveCount(0); await expect(page.getByText('One sold at $18.00')).toBeVisible();
  await page.goBack(); await expect(page).toHaveURL(/\/recipes$/);
});

test('F8: two lines of one product share what is on the shelf', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']);
  await call(page, 'POST', '/batches', { date: await day(page, 1), recipeId: id, planned: 2, made: 2, note: '' }); await page.goto('/bench'); const box = dialog(page);
  await record(page, /Sold something/); await box.getByLabel('How many').fill('2'); await expect(box.getByText('will be made for this sale')).toHaveCount(0);
  await box.getByRole('button', { name: 'Add another item' }).click();
  await box.getByLabel('What sold?').nth(1).selectOption({ label: 'Fig candle' }); await box.getByLabel('How many').nth(1).fill('2');
  await expect(box.getByText('2 will be made for this sale.')).toBeVisible(); await box.getByRole('button', { name: 'Save sale' }).click();
  await expect(page.getByText('2 made for this sale, materials taken off.')).toBeVisible();
  // Beside the pack, the cost of the line is a check and not something left over.
  await paste(page, 'Fig candle two|makes 6|||\nMaterial|Amount|Pack size|Pack price|Cost\nWax|3 lb|10 lb|$32.00|$9.60\nScent|3 oz|16 oz|$24.00|$4.50');
  await quiet(page); await expect(found(page)).toContainText('$14.10 a batch'); await expect(page.getByText('was not used in any cost')).toHaveCount(0);
});

test('A page left open in another tab only saves what was changed on it', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const jar = (await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === 'Jar');
  await page.goto(`/shelf/${jar.id}`); await page.getByRole('button', { name: /^Edit/ }).first().click(); const box = dialog(page); await expect(box.getByLabel('Name')).toHaveValue('Jar');
  await call(page, 'PATCH', `/materials/${jar.id}`, { name: 'Glass jar', lowAt: 5_000_000 });
  await box.getByLabel('You pay').fill('40'); await box.getByRole('button', { name: 'Save' }).click(); await expect(page.getByText('Material saved.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.items.find((i: { id: number }) => i.id === jar.id)).toMatchObject({ name: 'Glass jar', lowAt: 5_000_000, price: { cost: 40_000_000 } });
  await page.goto('/settings'); await expect(page.getByLabel('Your time is worth, per hour')).not.toHaveValue(''); await call(page, 'PATCH', '/shop', { hourly: 33_000_000 });
  await page.getByLabel('Shop name').first().fill('Fig and Pine'); await page.getByRole('button', { name: 'Save settings' }).click(); await expect(page.getByText('Settings saved.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.shop).toMatchObject({ name: 'Fig and Pine', hourly: 33_000_000 });
});

test('Every new screen fits a 320 pixel phone', async ({ page }) => {
  test.skip(!phone(page), 'small screens only'); await page.setViewportSize({ width: 320, height: 700 });
  const { old, edit } = await openTwice(page); await old.setViewportSize({ width: 320, height: 700 });
  await edit(old); await edit(page); const save = (p: Page) => dialog(p).getByRole('button', { name: 'Save sale' }).click();
  await dialog(page).getByLabel('Note').fill('A very long note that was typed on the other phone while this one was open'); await save(page); await expect(dialog(page)).toHaveCount(0);
  await dialog(old).getByLabel('Note').fill('Another long note, typed here'); await save(old); await expect(old.getByTestId('clash')).toBeVisible();
  expect(await dialog(old).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(0); await noSideScroll(old, 'changed twice at 320');
  await paste(page, 'Rose Bar|makes 4|||\nItem|Qty|Unit|Price per lb|Cost\nOil|16|lb|$4.00|$4.00\nClay|1|lb|$2.00|$2.00'); await expect(page.getByTestId('ask-differs')).toBeVisible(); await noSideScroll(page, 'costs that differ at 320');
  // The words that stand in for a cost are not cut off either.
  const wax = (await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === 'Soy wax').id;
  const { id } = (await call(page, 'POST', '/recipes', { name: 'Tin candle', makes: 6, waste: 0, minutes: null, price: 9_000_000, postage: 0, feeId: null, note: '', lines: [{ itemId: wax, amount: 2_000_000, unit: 'tbsp' }] })).body;
  await page.goto(`/recipes/${id}`); await expect(page.getByTestId('batch-cost')).toHaveText('Part missing');
  expect(await page.getByRole('region', { name: 'What goes in a batch', exact: true }).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test('Find a price also says what a shop paying half would leave', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']); await page.goto(`/recipes/${id}`);
  // Half of $18 is $9, less $3 of materials, for 7.5 minutes of work: $48 an hour.
  const trade = page.getByTestId('wholesale'); await expect(trade).toContainText('At half that price, $9.00, it pays $48.00 an hour.');
  await page.getByLabel('Try a price').fill('5'); await expect(trade).toContainText('At half that price, $2.50, you lose $0.50 on each one.');
  await axe(page, 'wholesale'); await noSideScroll(page, 'wholesale');
});

test('What to buy counts whole packs when it knows how they are sold', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); const s = (await call(page, 'GET', '/state')).body; const id = (name: string) => s.items.find((i: { name: string }) => i.name === name).id;
  await page.goto('/shelf/plan'); await page.getByLabel('Fig candle').fill('4');
  // 12 lb of wax at $3 and 24 jars at $1.50. No pack is known yet, so none is made up.
  await expect(page.getByTestId('plan-total')).toHaveText('$72.00'); await expect(page.getByTestId('plan-packs')).toHaveCount(0);
  // Two packs of 5 lb for $30: the pack is 5 lb, not 10. That stock is then counted back to nothing.
  await call(page, 'POST', '/purchases', { date: await day(page, 1), supplier: '', delivery: 0, note: '', lines: [{ itemId: id('Soy wax'), packs: 2_000_000, size: 5_000_000, unit: 'lb', cost: 30_000_000 }] });
  await call(page, 'POST', '/counts', { date: await day(page), lines: [{ itemId: id('Soy wax'), qty: 0 }] }); await page.reload();
  const wax = page.getByTestId('needs').getByRole('listitem').filter({ hasText: 'Soy wax' }); await expect(wax).toContainText('3 packs of 5 lb'); await expect(wax).toContainText('$45.00');
  await expect(page.getByTestId('plan-total')).toHaveText('$72.00'); await expect(page.getByTestId('plan-packs')).toHaveText('$81.00');
  await axe(page, 'whole packs'); await noSideScroll(page, 'whole packs');
});
