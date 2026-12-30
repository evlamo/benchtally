import { expect, test, type Page } from '@playwright/test';
import { axe, call, guest, noSideScroll, put, recipes, settled } from './help.ts';

// Everything the tenth independent review found, in the browser, at both sizes.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.split('|').join('\t'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
const quiet = (page: Page) => expect(page.locator('.question')).toHaveCount(0);
const state = async (page: Page) => (await call(page, 'GET', '/state')).body;
/** Keeps a picture in test-results for a person to look at. */
const shot = async (page: Page, name: string) => { await settled(page); await page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()!.width}.png`), fullPage: true }); };
const save = async (page: Page, many: string) => { await page.getByRole('button', { name: new RegExp(`Save ${many}`) }).click(); await expect(page.getByText('What was added')).toBeVisible(); };
/** Runs a check at this size, and on a phone at 390 and 320 wide. */
const sizes = async (page: Page, check: (width: number) => Promise<void>) => {
  const size = page.viewportSize()!; await check(size.width); if (size.width >= 1024) return;
  await page.setViewportSize({ width: 320, height: 700 }); await check(320); await page.setViewportSize(size);
};
/** Tables of figures fit their box, so nothing has to be found by scrolling sideways. The maker's own sheet is the exception. */
const inView = (page: Page, where: string) => sizes(page, async (width) => {
  await noSideScroll(page, `${where} at ${width}`);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('.scroll')].filter((x) => !x.querySelector('.grid-table') && x.scrollWidth > x.clientWidth + 1).map((x) => `${x.getAttribute('aria-label') ?? x.className}: ${x.scrollWidth} in ${x.clientWidth}`)), { message: `${where} at ${width}`, timeout: 3000 }).toEqual([]);
});

const BODY = 'Material|Qty|Each|Cost\nOats|3|$2.00|$6.00\nWrap|6|$0.50|$3.00\nTotal|||$9.00';

test('F1, F3: a dozen is twelve and a pair is one, with nothing to answer', async ({ page }) => {
  await guest(page); await paste(page, `Oat bar|makes 2 dozen||\n${BODY}`); await quiet(page); await expect(found(page)).toContainText('24'); await expect(found(page)).toContainText('$0.38'); await shot(page, 'dozen');
  await save(page, '1 recipe'); expect((await state(page)).recipes[0]).toMatchObject({ name: 'Oat bar', makes: 24 });
  await paste(page, `Moon earrings|||\nBatch size|5 pairs||\n${BODY}`); await quiet(page); await expect(found(page)).toContainText('$1.80');
});

test('F2: a plain list with postage and a listing in it asks once, with the guesses filled in', async ({ page }) => {
  await guest(page); await paste(page, 'Spring wreath|makes 1\nFrame|$4.00\nFlowers|$12.00\nPriority mail|$9.00\nZelle|$0.20');
  const ask = page.getByTestId('ask-selling'); await expect(page.locator('.question')).toHaveCount(1); const of = (name: string) => ask.getByRole('group', { name: new RegExp(`^${name}`) });
  await expect(of('Priority mail').getByRole('radio', { name: 'Cost of selling' })).toBeChecked(); await expect(of('Zelle').getByRole('radio', { name: 'Material' })).toBeChecked(); await expect(ask).not.toContainText('Flowers');
  await axe(page, 'the question'); await inView(page, 'the question'); await shot(page, 'selling');
  await of('Zelle').getByText('Cost of selling').click(); await ask.getByRole('button', { name: 'Save these answers' }).click(); await quiet(page); await expect(found(page)).toContainText('$16.00');
});

test('F4: "Qty made" is offered as the batch size, and one tap takes the column', async ({ page }) => {
  await guest(page); const text = 'Product|Fabric|Zipper|Total cost|Price|Qty made\nTote|$7.00|$2.00|$9.00|$38.00|4\nPouch|$3.00|$1.00|$4.00|$18.00|10'; await paste(page, text);
  const asks = page.getByTestId('ask-makes'); await expect(asks).toHaveCount(2); await expect(asks.first().getByLabel('One batch makes')).toHaveValue('4'); await expect(asks.first()).toContainText('4 is in the "Qty made" column. If that is one batch, save it.');
  await axe(page, 'the batch sizes'); await inView(page, 'the batch sizes'); await shot(page, 'made');
  // All that was made this year, so one batch is one.
  await asks.first().getByLabel('One batch makes').fill('1'); await asks.first().getByRole('button', { name: 'Save' }).click(); await expect(asks).toHaveCount(1); await expect(asks.getByRole('button', { name: /is one batch for/ })).toHaveCount(0);
  await paste(page, text); await page.getByRole('button', { name: '"Qty made" is one batch for both products' }).click(); await quiet(page); await expect(found(page)).toContainText('$2.25');
  await save(page, '2 recipes'); const s = await state(page); expect(s.recipes.map((r: { makes: number }) => r.makes).sort()).toEqual([10, 4]); expect(s.items.map((i: { name: string }) => i.name).join()).not.toMatch(/made/i);
});

test('F4: plain numbers beside prices are asked about, and can be a cost after all', async ({ page }) => {
  await guest(page); await paste(page, 'Product|Fabric|Zipper|Patch\nTote|$7.00|$2.00|3\nPouch|$3.00|$1.00|1'); const ask = page.getByTestId('ask-unused'); await expect(ask).toContainText('What does the "Patch" column mean?'); await shot(page, 'patch');
  await ask.getByRole('button', { name: 'What a material costs in each product' }).click(); await expect(ask).toHaveCount(0); await expect(found(page)).toContainText('$12.00');
});

test('F6: the number under "Bars" is filled in, and the warning about the price waits', async ({ page }) => {
  await guest(page); await paste(page, 'Soap|Oils|Lye|Scent|Batch cost|Bars|Cost per bar|Retail\nRose|$12.00|$4.00|$8.00|$24.00|24|$1.00|$7.00\nMint|$5.00|$2.00|$2.00|$9.00|12|$0.75|$6.00');
  const asks = page.getByTestId('ask-makes'); await expect(asks.first().getByLabel('One batch makes')).toHaveValue('24'); await expect(asks.nth(1).getByLabel('One batch makes')).toHaveValue('12'); await expect(page.getByText(/and sells for/)).toHaveCount(0); await shot(page, 'bars');
  await asks.first().getByRole('button', { name: 'Save' }).click(); await expect(asks).toHaveCount(1); await asks.first().getByRole('button', { name: 'Save' }).click(); await quiet(page); await expect(found(page)).toContainText('$1.00'); await expect(page.getByText(/and sells for/)).toHaveCount(0);
});

const SALES = `Sale Date,Order ID,Item Name,Quantity,Price,Order Shipping,Fees
03/14/2026,3120004455,"Fig candle, handmade soy wax jar for the kitchen",12,1118.00,5.00,111.95
03/15/2026,3120004456,Pine candle,1,17.00,0,1.60
03/16/2026,3120004457,Pine candle,2,17.00,4.50,2.95`;
test('F5: every order in the sales preview can be read without scrolling sideways', async ({ page }) => {
  await guest(page); await recipes(page, ['Fig candle', 'Pine candle'], { postage: 4_500_000 }); await page.goto('/sales/import');
  await page.getByLabel('Paste your sales').fill(SALES); await page.getByRole('button', { name: 'Read my sales' }).click();
  const table = page.getByTestId('sales-preview'); await expect(table).toBeVisible(); await axe(page, 'the sales preview'); await inView(page, 'the sales preview');
  await sizes(page, async (width) => {
    await table.scrollIntoViewIfNeeded(); await settled(page);
    for (const text of [/^Mar 14, 2026/, /3120004455/, /^12 x Fig candle/, /^\$13,421\.00/, /111\.95$/]) {
      const cell = table.getByText(text).locator('visible=true').first(); await expect(cell, `${text} at ${width}`).toBeVisible(); const box = (await cell.boundingBox())!; expect(box.x, `${text} at ${width}`).toBeGreaterThanOrEqual(0); expect(box.x + box.width, `${text} at ${width}`).toBeLessThanOrEqual(width);
    }
    await shot(page, 'sales-preview');
  });
  // Saved, and pasted again: the orders are marked as known in the same place.
  await page.getByRole('button', { name: 'Save 3 orders' }).click(); await page.getByRole('button', { name: 'Import another file' }).click();
  await page.getByLabel('Paste your sales').fill(SALES); await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(table.getByText('Already here').locator('visible=true')).toHaveCount(3); await inView(page, 'orders already here');
  await page.goto(`/records?year=2026`); await expect(page.getByRole('heading', { name: 'Sold in 2026' })).toBeVisible(); await inView(page, 'what was sold'); await shot(page, 'records');
});

test('F5 elsewhere: no other table of figures hides a column', async ({ page }) => {
  await page.goto('/compare'); await expect(page.locator('.compare-table').first()).toBeVisible(); await axe(page, 'compare'); await inView(page, 'compare'); await shot(page, 'compare');
  await guest(page); const [id] = await recipes(page, ['Fig candle with a long name for a small phone']); await page.goto(`/recipes/${id}`); await expect(page.getByTestId('recipe-lines')).toBeVisible(); await inView(page, 'a recipe');
  await paste(page, `Oat bar|makes 6||\n${BODY.replace('$9.00', '$1,219.00')}`); await expect(page.getByTestId('ask-total')).toBeVisible(); await inView(page, 'a total that differs'); await shot(page, 'total');
  await paste(page, 'Oat bar|makes 6|||\nMaterial|Qty|Unit|Price per lb|Cost\nColloidal oatmeal, extra fine|1,600|lb|$4.00|$4.00\nWrap|1|lb|$2.00|$2.00'); await expect(page.getByTestId('ask-differs')).toBeVisible(); await inView(page, 'costs that differ'); await shot(page, 'differs');
});
