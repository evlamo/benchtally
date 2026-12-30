import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { axe, call, guest, noSideScroll, phone, put, recipes } from './help.ts';

// Everything the seventh independent review found, and the screen where the maker says what their columns mean.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.trim().split('\n').map((r) => r.split('|').join('\t')).join('\n'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
const worked = (page: Page) => page.getByTestId('worked');
const quiet = (page: Page) => expect(page.locator('.question')).toHaveCount(0);
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
const checked = async (page: Page, where: string) => { await axe(page, where); await noSideScroll(page, where); const size = page.viewportSize()!; await page.setViewportSize({ width: 320, height: 700 }); await noSideScroll(page, `${where} at 320`); await page.setViewportSize(size); };
/** Keeps a picture in test-results for a person to look at. */
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()!.width}.png`), fullPage: true });

const SOAP = 'Pine soap|makes 10\nMaterial|Pack price|Pack size|Used|Cost\nOlive oil|$12.00|16 oz|4 oz|$3.00\nLabel|$10.00|100|10|$1.00';

test('columns are filled in, one line is worked out in words, and a change shows at once', async ({ page }) => {
  await guest(page); await paste(page, SOAP); await quiet(page);
  const panel = page.getByTestId('columns'); await expect(panel.getByRole('heading', { name: 'Is this what your columns mean?' })).toBeVisible();
  await expect(worked(page)).toContainText('You paid $12.00 for 16 oz and used 4 oz, so $3.00.'); await expect(worked(page)).toContainText('Your sheet says $3.00 too.');
  await expect(worked(page)).toContainText('Pine soap: $4.00 for a batch of 10, so $0.40 each.');
  await expect(page.getByLabel('Column 2 means')).toHaveValue('packPrice'); await expect(page.getByLabel('Column 4 means')).toHaveValue('amount');
  // The example is on the first screen, before anything is scrolled.
  await expect(worked(page).getByText('You paid $12.00')).toBeInViewport();
  await checked(page, 'the columns'); await shot(page, 'columns');
  await worked(page).getByRole('button', { name: 'Show another line' }).click(); await expect(worked(page)).toContainText('You paid $10.00 for 100 and used 10, so $1.00.');
  await worked(page).getByRole('button', { name: 'Show another line' }).click();

  // Mixing up the two amounts swaps them, and the example says something that is plainly wrong.
  await page.getByLabel('Column 3 means').selectOption('amount'); await expect(page.getByLabel('Column 4 means')).toHaveValue('packSize');
  await expect(worked(page)).toContainText('You paid $12.00 for 4 oz and used 16 oz, so $48.00.'); await expect(worked(page)).toContainText('Your sheet says $3.00.');
  await page.getByRole('button', { name: 'Undo layout changes' }).click(); await expect(worked(page)).toContainText('so $3.00.');
  await page.getByRole('button', { name: "Yes, that's right. Save 1 recipe" }).click(); await expect(page.getByText('What was added')).toBeVisible();
});

test('an answer is remembered for the next sheet with the same headings, and forgotten with an undo', async ({ page }) => {
  await guest(page); const head = 'Stuff|Thing|Bits|Money';
  const next = `${head}\nMint soap|Olive oil|20 oz|$0.30\n|Mint oil|1 oz|$2.00`;
  await paste(page, `${head}\nHoney soap|Olive oil|10 oz|$0.30\n|Honey|1 oz|$0.90`);
  await page.getByLabel('What rows 1 to 3 are').selectOption('recipes');
  for (const [c, role] of [[1, 'product'], [2, 'material'], [3, 'amount'], [4, 'unitPrice']] as const) await page.getByLabel(`Column ${c} means`).selectOption(role);
  await page.getByTestId('ask-makes').getByLabel('One batch makes').fill('8'); await page.getByTestId('ask-makes').getByRole('button', { name: 'Save' }).click();
  await expect(found(page)).toContainText('$3.90 a batch'); await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible();

  await paste(page, next); await expect(page.getByText('Filled in as you confirmed last time.')).toBeVisible(); await expect(page.getByLabel('Column 4 means')).toHaveValue('unitPrice');
  await expect(found(page)).toContainText('$8.00 a batch'); await expect(worked(page)).toContainText('You paid $0.30 an oz and used 20 oz, so $6.00.'); await checked(page, 'columns from last time');
  // It can be read afresh, and stays that way after a reload.
  await page.getByRole('button', { name: 'Read it afresh' }).click(); await expect(page.getByText('Filled in as you confirmed last time.')).toHaveCount(0); await expect(found(page)).not.toContainText('$8.00 a batch');

  await page.getByRole('button', { name: 'Start over' }).click(); await page.getByRole('button', { name: 'Undo that import' }).click(); await expect(page.getByText('Import undone.')).toBeVisible();
  await paste(page, next); await page.waitForLoadState('networkidle'); await expect(page.getByText('Filled in as you confirmed last time.')).toHaveCount(0);
});

test('F1: the amount for the batch counts, and the page says the other column is not used', async ({ page }) => {
  await guest(page); await paste(page, 'Salt bar|makes 10\nIngredient|Total|Each|Unit price|Cost\nSalt|20|2|$0.10|$2.00\nOil|30|3|$0.20|$6.00');
  await quiet(page); await expect(found(page)).toContainText('$8.00 a batch'); await expect(page.getByLabel('Column 2 means')).toHaveValue('amount'); await expect(page.getByLabel('Column 3 means')).toHaveValue('ignore'); await shot(page, 'each');
});

test('F2: two heading rows keep the name, and any recipe can be named', async ({ page }) => {
  const block = (name: string, makes: number) => `${name}|makes ${makes}\n|Purchased|||Used\nIngredient|Qty|Unit|Price|Qty|Unit|Cost\nOlive oil|7|lb|$28.00|1|lb|$4.00\nOats|32|oz|$8.00|4|oz|$1.00`;
  await guest(page); await paste(page, `${block('Pine soap', 10)}\n\n${block('Oat soap', 8)}`); await quiet(page);
  await expect(found(page).locator('.name')).toHaveText(['Pine soap', 'Oat soap']); await expect(found(page)).toContainText('Makes 10'); await expect(found(page)).toContainText('Makes 8'); await shot(page, 'heads');

  await paste(page, 'Material|Amount|Price\nWax|2 lb|$5.00/lb\nWick|4|$0.25 each'); await expect(found(page)).toContainText('No name in your sheet. Open this to give it one.');
  await found(page).getByRole('button', { expanded: false }).first().click(); const name = found(page).getByLabel('Product name');
  await name.fill(''); await expect(found(page)).toContainText('Give it a name.'); await name.fill('Fig candle'); await expect(found(page).locator('.name')).toHaveText('Fig candle'); await expect(name).toBeFocused(); await checked(page, 'naming a recipe');
  await page.getByTestId('ask-makes').getByLabel('One batch makes').fill('4'); await page.getByTestId('ask-makes').getByRole('button', { name: 'Save' }).click(); await page.reload(); await expect(found(page).locator('.name')).toHaveText('Fig candle');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click(); await expect(page.getByText('What was added')).toBeVisible(); expect((await state(page)).recipes[0]).toMatchObject({ name: 'Fig candle', makes: 4 });
});

test('F3: waste is added, said in words, and can be picked', async ({ page }) => {
  await guest(page); await paste(page, 'Tote|makes 1\nMaterial|Price per yd|Yards|Waste %\nCanvas|$8.00|1|25%\nWebbing|$1.00|1|0%');
  await quiet(page); await expect(found(page)).toContainText('$11.00 a batch'); await expect(page.getByLabel('Column 4 means')).toHaveValue('waste'); await expect(worked(page)).toContainText('The 1.25 yd includes the waste.');
  await page.getByLabel('Column 4 means').selectOption('ignore'); await expect(found(page)).toContainText('$9.00 a batch');
  await page.getByLabel('Column 4 means').selectOption({ label: 'Waste, in percent' }); await expect(found(page)).toContainText('$11.00 a batch');
});

test('F4: what is made and what it is made of can be turned round', async ({ page }) => {
  await guest(page); await paste(page, 'Candle|Rose|Mint\nWax|$0.50|$1.00\nJar|$0.60|$0.90\nWick|$0.10|$0.10\nTotal|$1.20|$2.00');
  await expect(page.getByTestId('columns')).toContainText('You make Rose, Mint out of Wax, Jar, Wick.'); await expect(found(page).locator('.name')).toHaveText(['Rose', 'Mint']); await shot(page, 'grid');
  await page.getByRole('button', { name: 'It is the other way round' }).click(); await expect(page.getByTestId('columns')).toContainText('You make Wax, Jar, Wick out of Rose, Mint.');
  await page.getByRole('button', { name: 'It is the other way round' }).click(); await expect(found(page).locator('.name')).toHaveText(['Rose', 'Mint']);
});

test('F5: a wage or a price below zero is refused wherever one is tried', async ({ page }) => {
  await guest(page); const [id] = await recipes(page, ['Fig candle']);
  await page.goto('/recipes/prices'); const want = page.getByLabel('Pay I want per hour'); await want.fill('-5');
  await expect(want).toHaveAttribute('aria-invalid', 'true'); await expect(page.getByText("This can't be less than 0.")).toBeVisible(); await expect(page.getByText('pays at least')).toHaveCount(0); await expect(page.getByTestId('prices-low')).toHaveCount(0); await expect(page.getByTestId('prices-fine')).toHaveCount(0);
  await want.fill('5'); await expect(page.getByTestId('prices-fine')).toContainText('Fig candle');
  await page.goto(`/recipes/${id}`); await page.getByLabel('Pay I want per hour').fill('-5'); await expect(page.getByText("This can't be less than 0.")).toBeVisible(); await expect(page.getByTestId('found-price')).toHaveCount(0);
  await page.getByLabel('Pay I want per hour').fill('20'); await expect(page.getByTestId('found-price')).toBeVisible(); await page.getByLabel('Try a price').fill('-3'); await expect(page.getByText("This can't be less than 0.")).toBeVisible(); await expect(page.getByRole('button', { name: 'Use this price' })).toHaveCount(0);
  await page.goto('/'); await page.getByRole('textbox', { name: 'Selling price' }).fill('-3'); await expect(page.getByText('Type a price, like 18.')).toBeVisible(); await expect(page.getByTestId('landing-pay')).toHaveCount(0);
});

test('a sheet that is no recipe says so and offers the template, which reads with nothing to ask', async ({ page }) => {
  await guest(page); await paste(page, 'Dear diary\nToday I made soap\nIt was good');
  const why = page.getByTestId('why'); await expect(why.getByRole('link', { name: 'Type a recipe in instead' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Nothing to save yet' })).toBeDisabled(); await checked(page, 'nothing found');
  const got = page.waitForEvent('download'); await why.getByRole('link', { name: 'Download our template' }).click(); const file = await got; expect(file.suggestedFilename()).toBe('benchtally-recipes.csv');
  await page.getByRole('button', { name: 'Start over' }).click(); await expect(page.getByRole('link', { name: 'Download our template' })).toBeVisible();
  await put(page.getByLabel('Paste cells'), readFileSync(await file.path(), 'utf8')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await quiet(page); await expect(found(page)).toContainText('$23.10 a batch'); await expect(found(page)).toContainText('Example candle');
});

test('the questions about a column are asked with the columns, and one answer counts for every part like it', async ({ page }) => {
  await guest(page); const row = (r: string) => `${r}|||${r}`;
  await paste(page, ['Bar|makes 4||', 'Material|Amount|Qty|Price per oz', 'Oil|16 oz|21|$0.20', 'Clay|4 oz|7|$0.50'].map(row).join('\n').replace('|||Bar', '|||Block'));
  await expect(page.getByTestId('columns').getByTestId('ask-unused')).toHaveCount(1); await expect(worked(page)).toContainText('Answer the question about these columns');
  await expect(page.getByLabel('Column 3 means')).toHaveValue(''); await checked(page, 'a question with the columns'); await shot(page, 'column-question');
  await page.getByRole('button', { name: 'Answer 1 question' }).click(); await expect(page.getByTestId('ask-unused').getByRole('button').first()).toBeFocused();
  await page.getByRole('button', { name: 'Something else, leave it out' }).click(); await quiet(page); await expect(found(page).getByText('$5.20 a batch')).toHaveCount(2); await expect(worked(page)).toContainText('You paid $0.20 an oz and used 16 oz, so $3.20.');
  if (phone(page)) await page.getByRole('tab', { name: 'My sheet' }).click(); await page.getByRole('button', { name: 'Change layout' }).last().click(); await expect(page.getByLabel(/^What rows 1 to 4/)).toBeFocused();
});
