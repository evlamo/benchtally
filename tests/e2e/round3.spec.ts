import { writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { SHOP, workbook } from '../xlsx.ts';
import { axe, call, day, dialog, guest, noSideScroll, phone, put, recipes, record, settled } from './help.ts';

// Everything the third independent review found, walked through the way a person would meet it.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');

/** The whole element is on screen and nothing, such as the bar with the buttons, lies over it. */
async function inSight(el: Locator, what: string) {
  await expect.poll(() => el.evaluate((e) => {
    const b = e.getBoundingClientRect(); const head = e.closest('dialog')?.querySelector('.dlg-head')?.getBoundingClientRect().bottom ?? 0; const foot = e.closest('dialog')?.querySelector('.dlg-foot')?.getBoundingClientRect().top ?? innerHeight;
    return b.height > 0 && b.top >= head - 1 && b.bottom <= Math.min(foot, innerHeight) + 1;
  }), { message: `${what} is in sight` }).toBe(true);
}

test('F1, F2, F3: "Per 10 lb", "Yield | 10 bars" and numbered columns are read as meant', async ({ page }) => {
  await guest(page);
  await paste(page, `Fig candle|makes 6|||
Material|Amount|Price|Per
Soy wax|3 lb|$32.00|10 lb
Fig scent|3 oz|$24.00|16 oz
Jar|6|$36.00|24`);
  await expect(page.locator('.question')).toHaveCount(0); await expect(found(page)).toContainText('$23.10 a batch');

  await paste(page, 'Rose Bar||\nYield|10 bars|\nOlive|16 oz|$4.00/lb\nLye|3 oz|$0.40/oz');
  await expect(found(page)).toContainText('Makes 10'); await expect(found(page)).toContainText('$5.20 a batch');

  await paste(page, `Name|Material 1|Qty 1|Cost 1|Material 2|Qty 2|Cost 2|Makes
Studs|Post|2|0.15|Stone|2|1.10|1
Hoops|Wire|3|0.50|Bead|4|0.25|1`);
  await expect(found(page).locator('.name')).toHaveText(['Studs', 'Hoops']);
  // The one thing it can't know is asked once, with the sheet's own line worked out each way.
  const ask = page.getByTestId('ask-costMeaning');
  await expect(ask).toContainText('Row 2 says Post, 2, $0.15.');
  await expect(ask.getByRole('button', { name: 'Cost of the amount used' })).toContainText('2 for $0.15'); await expect(ask.getByRole('button', { name: 'Price of one unit' })).toContainText('$0.15 each, so 2 for $0.30');
  await axe(page, 'what a cost means'); await noSideScroll(page, 'what a cost means');
  await ask.getByRole('button', { name: 'Price of one unit' }).click();
  await expect(found(page)).toContainText('$2.50 a batch'); await expect(page.locator('.question')).toHaveCount(0);
});

test('F4: a refused save in every record form goes to the first field that needs fixing', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']); await page.goto('/bench');
  const box = dialog(page);
  const refuse = async (what: string, field: Locator, words: string | RegExp, typed = true) => {
    await box.evaluate((d) => { d.scrollTop = d.scrollHeight; });
    await box.getByRole('button', { name: /^Save/ }).click();
    await expect(field, what).toBeFocused(); await expect(field).toHaveAttribute('aria-invalid', 'true');
    await inSight(field, what); await inSight(box.getByText(words).first(), `${what} message`);
    // Escape asks first once something was typed. In the last two forms nothing was typed, so they just close.
    await page.keyboard.press('Escape'); if (typed) await box.getByRole('button', { name: 'Throw it away' }).click(); await expect(box).toHaveCount(0);
  };
  await record(page, /Made a batch/); await box.getByLabel('Set out to make').fill('');
  await refuse('batch', box.getByLabel('Set out to make'), /Enter how many you set out to make/);

  await record(page, /Sold something/); await box.getByRole('button', { name: 'Postage, discount, fees' }).click(); await box.getByLabel('Price each').fill('');
  await refuse('sale', box.getByLabel('Price each'), 'Enter the price each.');
  // A fault in a part that is folded away opens it first.
  await record(page, /Sold something/); await box.getByRole('button', { name: 'Postage, discount, fees' }).click(); await box.getByLabel('Discount').fill('lots'); await box.getByRole('button', { name: 'Hide postage and fees' }).click();
  await refuse('hidden sale field', box.getByLabel('Discount'), /"lots" isn't a number/);

  await record(page, /Bought supplies/); await box.getByRole('button', { name: 'Add another line' }).click();
  await refuse('purchase', box.getByLabel('Total paid').first(), 'Enter what you paid.', false);

  await record(page, /Threw away/);
  await refuse('waste', box.getByLabel('Amount'), 'Enter the amount.', false);
});

for (const size of [null, { width: 320, height: 700 }]) {
  test(`F5: what a late purchase changes is in view and focused before "Save anyway"${size ? ' at 320 by 700' : ''}`, async ({ page }) => {
    test.skip(size !== null && !phone(page), 'small screens only');
    if (size) await page.setViewportSize(size);
    await guest(page); await recipes(page, ['Fig candle']);
    const s = (await call(page, 'GET', '/state')).body;
    await call(page, 'POST', '/sales', { date: await day(page, 1), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: s.recipes[0].productId, label: '', qty: 2, price: 18_000_000 }] });
    await page.goto('/bench'); const box = dialog(page);
    await record(page, /Bought supplies/);
    await box.getByLabel('What did you buy?').selectOption({ label: 'Soy wax' }); await box.getByLabel('Total paid').fill('60'); await box.getByLabel('In each pack').fill('10'); await box.getByLabel('Date').fill(await day(page, 7));
    await box.getByRole('button', { name: 'Save purchase' }).click();
    await expect(box.getByRole('button', { name: 'Save anyway' })).toBeVisible();
    const note = box.getByRole('group', { name: 'This changes numbers from before.' });
    await expect(note).toBeFocused(); await expect(note).toContainText('1 past sale will show a different cost'); await inSight(note, 'the warning');
    await settled(page); await axe(page, 'late purchase');
    // The next stop is the button it is about.
    await box.getByRole('button', { name: 'Save anyway' }).click(); await expect(page.getByText('Purchase saved.')).toBeVisible();
  });
}

test('F6: an old tab never undoes a newer change to a recipe', async ({ page, context }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']);
  const recipe = async () => (await call(page, 'GET', '/state')).body.recipes[0];
  const old = await context.newPage(); const price = old.getByRole('textbox', { name: 'Selling price' }); const open = async () => { await old.goto(`/recipes/${id}`); await old.getByRole('button', { name: 'Edit recipe' }).click(); await expect(price).not.toHaveValue(''); };
  const box = dialog(old); const save = old.getByRole('button', { name: 'Save recipe' });

  // Different fields: both changes can stand.
  await open(); await call(page, 'POST', `/recipes/${id}/price`, { price: 25_000_000 });
  await old.getByLabel('Minutes a batch takes').fill('60'); await save.click();
  await expect(box).toContainText('This recipe has changed'); await expect(old.getByTestId('newer')).toContainText('Selling price$25.00$18.00'); await expect(old.getByTestId('newer')).toContainText('Minutes a batch takes4560');
  expect((await recipe()).minutes).toBe(45_000_000);
  await axe(old, 'newer recipe'); await noSideScroll(old, 'newer recipe');
  await box.getByRole('button', { name: 'Keep both changes' }).click(); await expect(old.getByText('Recipe saved.')).toBeVisible();
  expect(await recipe()).toMatchObject({ price: 25_000_000, minutes: 60_000_000 });

  // The same field: one of the two has to go, and the user says which.
  await open(); await call(page, 'POST', `/recipes/${id}/price`, { price: 30_000_000 });
  await price.fill('20'); await save.click();
  await expect(box.getByRole('button', { name: 'Keep both changes' })).toHaveCount(0);
  await box.getByRole('button', { name: 'Save mine' }).click(); await expect(old.getByText('Recipe saved.').first()).toBeVisible();
  await expect.poll(async () => (await recipe()).price).toBe(20_000_000);

  await open(); await call(page, 'POST', `/recipes/${id}/price`, { price: 31_000_000 });
  await price.fill('21'); await save.click(); await box.getByRole('button', { name: 'Keep the saved one' }).click();
  await expect(old.getByRole('heading', { name: 'Fig candle', level: 1 }).locator('visible=true')).toBeVisible(); await expect(old.getByText('One sold at $31.00')).toBeVisible();
  expect((await recipe()).price).toBe(31_000_000);

  // With nothing changed elsewhere, nothing is asked.
  await open(); await price.fill('22'); await save.click(); await expect(box).toHaveCount(0); await expect.poll(async () => (await recipe()).price).toBe(22_000_000);
});

test('F6: typing kept from before a newer change is not saved over it either', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']);
  await page.goto(`/recipes/${id}?edit=1`); await page.getByLabel('Minutes a batch takes').fill('50');
  await call(page, 'POST', `/recipes/${id}/price`, { price: 26_000_000 }); await page.reload();
  await expect(page.getByText('this recipe has been saved differently since')).toBeVisible(); await expect(page.getByLabel('Minutes a batch takes')).toHaveValue('50');
  await page.getByRole('button', { name: 'Save recipe' }).click(); await dialog(page).getByRole('button', { name: 'Keep both changes' }).click();
  await expect(page.getByText('Recipe saved.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.recipes[0]).toMatchObject({ price: 26_000_000, minutes: 50_000_000 });
});

test('F7: a repeated file says so before saving, and the bar names what is still open', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle']);
  const open = async (text: string) => { await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill(text); await page.getByRole('button', { name: 'Read my sales' }).click(); };
  const bar = page.locator('.savebar'); const save = bar.getByRole('button', { name: /^Save/ }); const show = bar.getByRole('button', { name: 'Show me' });
  const file = 'Date,Order,Item,Qty,Price\n2026-03-14,1,Fig candle,1,18.00\n2026-03-15,2,Fig candle,2,18.00';
  await open(file); await expect(bar).toContainText('2 orders'); await save.click(); await expect(page.getByText('Finished goods and materials')).toBeVisible();

  await open(file);
  await expect(bar).toContainText('Nothing new in this file'); await expect(save).toBeDisabled(); await expect(save).toHaveText('Save 0 orders, 2 left out');
  await expect(page.getByTestId('repeats')).toContainText('2 orders are already here, so they are left out'); await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $0.00'); await expect(page.getByText('Already here', { exact: true })).toHaveCount(2);
  await axe(page, 'repeated file'); await noSideScroll(page, 'repeated file');

  await open(`${file}\n2026-03-16,3,Fig candle,1,18.00`);
  await expect(save).toHaveText('Save 1 order, 2 left out'); await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $18.00'); await save.click();
  // 2026 is over and already had a cost, so adding to it is shown first, as for a sale typed by hand.
  await expect(page.locator('main')).toContainText('Cost of goods for 2026 goes from'); await expect(save).toHaveText('Save anyway: 1 order, 2 left out'); await save.click();
  await expect(page.getByRole('heading', { name: '1 sale added' }).locator('visible=true')).toBeVisible();
  // One that was deleted can be brought in again.
  const { sales } = (await call(page, 'GET', '/sales')).body; await call(page, 'DELETE', `/entries/sale/${sales[0].id}`);
  await open(`${file}\n2026-03-16,3,Fig candle,1,18.00`); await expect(save).toHaveText('Save 1 order, 2 left out');

  await open('Date,Order,Item,Qty,Price\n03/04/2026,8,Fig candle,1,18.00');
  await expect(bar).toContainText('One question about the dates'); await expect(page.getByText('Is 03/04/2026 month first or day first?')).toBeVisible();
  // There is nothing to save yet, and one press goes to the question.
  await expect(save).toBeDisabled(); await show.click(); await expect(page.getByLabel('Month first')).toBeFocused(); await expect(page.getByLabel('Month first')).toBeInViewport();
  await page.getByLabel('Month first').check(); await expect(save).toHaveText('Save 1 order, 0 left out'); await expect(show).toHaveCount(0);
  await open('When,Order,Thing,Qty,Price\n2026-03-04,8,Fig candle,1,18.00'); await expect(bar).toContainText('Pick the date and product columns'); await show.click(); await expect(page.getByLabel('Date', { exact: true })).toBeFocused();
});

test('An Excel file opens on the device, with one recipe on each sheet and prices on another', async ({ page }, info) => {
  await guest(page); await page.goto('/import');
  const path = info.outputPath('my recipes.xlsx'); writeFileSync(path, workbook(SHOP));
  const sent: string[] = []; page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  await page.locator('input[type=file]').setInputFiles(path);
  const tabs = page.getByTestId('tabs');
  await expect(tabs).toContainText('That file has 3 sheets'); await expect(tabs).not.toContainText('Old'); await axe(page, 'sheets in a file'); await noSideScroll(page, 'sheets in a file');
  await tabs.getByRole('button', { name: 'Read these 3 sheets' }).click();
  await expect(page.locator('.question')).toHaveCount(0); await expect(found(page).locator('.name')).toHaveText(['Fig candle', 'Mint & lime balm']);
  await expect(found(page)).toContainText('$23.10 a batch'); await expect(found(page)).toContainText('$19.00 a batch'); expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Save 2 recipes' }).click(); await expect(page.getByText('What was added')).toBeVisible();

  // Sales come from one sheet at a time.
  const sales = info.outputPath('sales.xlsx');
  writeFileSync(sales, workbook([{ name: 'About', rows: [['My shop']] }, { name: 'Orders', rows: [['Date', 'Order', 'Item', 'Qty', 'Price'], [{ n: 46095, format: 'm/d/yy' }, 1, 'Fig candle', 2, { n: 18, format: '"$"0.00' }]] }]));
  await page.goto('/sales/import'); await page.locator('input[type=file]').setInputFiles(sales);
  await page.getByTestId('tabs').getByLabel(/Orders/).check(); await page.getByRole('button', { name: 'Read this sheet' }).click();
  await expect(page.getByTestId('sales-totals')).toContainText('Buyers paid $36.00'); await expect(page.getByTestId('sales-preview')).toContainText('Mar 14, 2026');
});

test('What to buy: planned batches, less what is on the shelf', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await guest(page); await recipes(page, ['Fig candle', 'Pine candle']); const s = (await call(page, 'GET', '/state')).body;
  const id = (name: string) => s.items.find((i: { name: string }) => i.name === name).id;
  await page.goto('/shelf'); await page.getByRole('link', { name: 'What to buy' }).click();
  await page.getByLabel('Fig candle').fill('2'); await page.getByLabel('Pine candle').fill('1');
  // 3 batches of 3 lb at $3.00 and 6 jars at $1.50. Nothing is counted, so all of it is listed.
  const needs = page.getByTestId('needs'); await expect(needs).toContainText('9 lb'); await expect(needs).toContainText('$27.00'); await expect(page.getByTestId('plan-total')).toHaveText('$54.00');
  await expect(page.getByText('2 materials have never been counted')).toBeVisible(); await axe(page, 'what to buy'); await noSideScroll(page, 'what to buy');
  // Every figure is on the screen without scrolling sideways.
  expect(await needs.evaluate((el) => [...el.querySelectorAll('.num')].every((x) => x.getBoundingClientRect().right <= Math.min(el.getBoundingClientRect().right + 1, innerWidth)))).toBe(true);
  const G = 453.59237 * 1e6;
  await call(page, 'POST', '/counts', { date: await day(page), lines: [{ itemId: id('Soy wax'), qty: Math.round(5 * G) }, { itemId: id('Jar'), qty: 40_000_000 }] });
  await page.reload();
  // 4 lb short at $3.00, and jars to spare.
  await expect(page.getByLabel('Fig candle')).toHaveValue('2'); await expect(page.getByTestId('plan-total')).toHaveText('$12.00'); await expect(needs.getByRole('listitem').filter({ hasText: 'Jar' })).toContainText('Enough');
  await page.getByRole('button', { name: 'Copy the list' }).click(); await expect(page.getByText('Shopping list copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('Soy wax: 4 lb');
  await page.getByLabel('Pine candle').fill('1.5'); await expect(page.getByText('Use a whole number up to 1,000.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.items.find((i: { name: string }) => i.name === 'Jar').onHand).toBe(40_000_000);
});

test('F6: a tab that was left open shows what changed when it is opened again', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']); await page.goto(`/recipes/${id}`); await expect(page.getByText('One sold at $18.00')).toBeVisible();
  const show = (state: string) => page.evaluate((v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, state);
  await show('hidden'); await call(page, 'POST', `/recipes/${id}/price`, { price: 25_000_000 }); await page.waitForTimeout(3200); await show('visible');
  await expect(page.getByText('One sold at $25.00')).toBeVisible();
});
