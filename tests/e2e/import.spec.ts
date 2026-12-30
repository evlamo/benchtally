import { writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { account, answers, call, dialog, guest, phone, put, sheet } from './help.ts';

const FILES = ['1-soap-blocks.csv', '2-candle-long.csv', '3-jewelry-grid.csv', '4-balm-euro.csv', '5-body-butter-two-tables.csv'];
const paste = async (page: Page, text: string) => { await put(page.getByLabel('Paste cells'), text); await page.getByRole('button', { name: 'Read my sheet' }).click(); };
const seeSheet = async (page: Page) => { if (phone(page)) await page.getByRole('tab', { name: 'My sheet' }).click(); };

for (const file of FILES) {
  test(`S6: ${file} becomes working recipes in at most 8 taps`, async ({ page }) => {
    await account(page);
    await page.goto('/import');
    const began = Date.now();
    let taps = 0;
    const tap = async (l: Locator) => { taps++; await l.click(); };
    await page.getByLabel('Paste cells').fill(sheet(file));
    await tap(page.getByRole('button', { name: 'Read my sheet' }));
    if (file.startsWith('5')) {
      await expect(page.getByTestId('ask-same')).toHaveCount(2);
      await expect(page.getByTestId('ask-weigh')).toContainText('How much does 1 tbsp of Beeswax pellets weigh?');
      await tap(page.getByTestId('ask-same').first().getByRole('button', { name: 'Yes, the same' }));
      await tap(page.getByTestId('ask-same').first().getByRole('button', { name: 'Yes, the same' }));
      await tap(page.getByTestId('ask-weigh').getByLabel('Weight'));
      await page.keyboard.type('9');
      await tap(page.getByTestId('ask-weigh').getByRole('button', { name: 'Save' }));
    } else await expect(page.locator('.question')).toHaveCount(0);
    await tap(page.getByRole('button', { name: /Save \d+ recipes$/ }));
    await expect(page.getByText('What was added')).toBeVisible();
    expect(taps).toBeLessThanOrEqual(8);
    expect(Date.now() - began).toBeLessThan(300_000);

    const want = answers.sheets[file]!;
    const { body } = await call(page, 'GET', '/state');
    expect(body.recipes.map((r: { name: string }) => r.name).sort()).toEqual(want.map((r) => r.name).sort());
    // The cost shown on each recipe page, to the cent.
    for (const w of want) {
      const r = body.recipes.find((x: { name: string }) => x.name === w.name);
      expect(r.makes).toBe(w.makes); expect(r.status).toBe('working');
      await page.goto(`/recipes/${r.id}`);
      const shown = Number((await page.getByTestId('batch-cost').textContent())!.replace(/[^\d.]/g, ''));
      expect(Math.abs(shown - Number(w.batch_cost))).toBeLessThanOrEqual(0.0051);
    }
  });
}

test('S5: a CSV file works and an Excel file gets a kind explanation', async ({ page }, info) => {
  await guest(page);
  await page.goto('/import');
  const xlsx = info.outputPath('sheet.xlsx');
  writeFileSync(xlsx, Buffer.from([0x50, 0x4b, 3, 4, 20, 0, 6, 0, 8]));
  await page.locator('input[type=file]').setInputFiles(xlsx);
  await expect(page.getByText('That is an Excel file')).toBeVisible();
  await page.locator('input[type=file]').setInputFiles('tests/fixtures/3-jewelry-grid.csv');
  await expect(page.getByTestId('found')).toContainText('Dewdrop Necklace');
});

test('S5, S36: empty paste, too much, and odd text are refused or read safely', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  await expect(page.getByText('There is nothing in there yet.')).toBeVisible();
  await paste(page, Array.from({ length: 5002 }, (_, i) => `Bar ${i},Oil,1 oz,$1.00`).join('\n'));
  await expect(page.getByText('The limit is 5,000')).toBeVisible();
  await paste(page, 'Product,Material,Amount,Pack size,Pack price\n<img src=x onerror=alert(1)>,=1+1 wax,2 oz,1 lb,$8.00\n,Wick,1,100,$10.00');
  await expect(page.getByTestId('found')).toContainText('<img src=x onerror=alert(1)>');
});

test('S36: a 5,000 row sheet is read and shown', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  const rows = ['Product,Material,Amount,Pack size,Pack price'];
  for (let i = 0; rows.length < 5000; i++) rows.push(`Bar ${Math.floor(i / 5)},Oil ${i % 40},${1 + (i % 9)} oz,1 lb,$${(4 + (i % 40)).toFixed(2)}`);
  await put(page.getByLabel('Paste cells'), rows.join('\n'));
  const t = Date.now();
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  await expect(page.getByText('Found 1,000 recipes')).toBeVisible({ timeout: 15_000 });
  console.log(`  5,000 rows read and shown: ${Date.now() - t} ms`);
  expect(Date.now() - t).toBeLessThan(3000);
});

test('S7: cells are marked, a line lights up its cells, left-out rows give a reason', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, sheet('1-soap-blocks.csv'));
  await page.getByTestId('found').getByRole('button', { name: /Charcoal Bar/ }).click();
  await page.getByRole('button', { name: /Activated charcoal.* show where/i }).click();
  if (phone(page)) await page.getByRole('button', { name: 'See these cells in my sheet' }).click();
  await expect(page.locator('.cell.hot')).toHaveCount(4);
  await expect(page.locator('.cell.hot').first()).toContainText('Activated charcoal');
  await expect(page.locator('[data-row="4"]')).toContainText('Material');
  await expect(page.locator('[data-row="4"]')).toContainText('Amount');
  if (phone(page)) await page.getByRole('tab', { name: 'Recipes' }).click();
  await page.getByText(/rows left out/).click();
  await expect(page.getByTestId('ignored')).toContainText('JUNIPER LANE SOAP');
  await expect(page.getByTestId('ignored')).toContainText('Title or note');
  await expect(page.getByTestId('ignored')).toContainText('A total. Used to check the reading');
});

test('S8: edit a cell, merge and separate materials, leave a recipe out, survive a reload', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, sheet('1-soap-blocks.csv'));
  await seeSheet(page);
  await page.getByRole('button', { name: /Row 5, column 2: 16 oz/ }).click();
  await dialog(page).getByLabel('What it should say').fill('32 oz');
  await dialog(page).getByRole('button', { name: 'Save cell' }).click();
  if (phone(page)) await page.getByRole('tab', { name: 'Recipes' }).click();
  await expect(page.getByTestId('found')).toContainText('$16.57 a batch');
  const mats = page.getByTestId('found-materials');
  await mats.getByRole('button', { name: /Lavender EO/ }).click();
  await dialog(page).getByLabel('Is it the same as another material?').selectOption({ label: 'Yes, Olive oil' });
  await expect(mats).toContainText('Also written "Lavender EO"');
  await mats.getByRole('button', { name: /Olive oil/ }).click();
  await dialog(page).getByRole('button', { name: 'Separate it' }).click();
  await expect(mats).not.toContainText('Also written');
  await page.getByTestId('found').getByRole('button', { name: /Charcoal Bar/ }).click();
  await page.getByRole('button', { name: 'Leave this recipe out' }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save 1 recipe' })).toBeVisible();
  await expect(page.getByTestId('found')).toContainText('$16.57 a batch');
});

// Three shapes the reader was not tuned on.

test('S8: extra sheet A, whose columns have misleading headings, is fixed by hand', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, 'Stuff,Thing,Bits,Money\nHoney Soap,Olive oil,10 oz,$0.30\n,Honey,1 oz,$0.90\n,Label,8,$0.10');
  await seeSheet(page);
  await page.getByRole('button', { name: 'Change layout' }).first().click();
  await expect(page.getByLabel('What rows 1 to 4 are')).toBeFocused();
  await page.getByLabel('What rows 1 to 4 are').selectOption('recipes');
  await page.getByLabel('Column 1 means').selectOption('product');
  await page.getByLabel('Column 2 means').selectOption('material');
  await page.getByLabel('Column 3 means').selectOption('amount');
  await page.getByLabel('Column 4 means').selectOption('unitPrice');
  await page.getByTestId('ask-makes').getByLabel('One batch makes').fill('8');
  await page.getByTestId('ask-makes').getByRole('button', { name: 'Save' }).click();
  if (phone(page)) await page.getByRole('tab', { name: 'Recipes' }).click();
  await expect(page.getByTestId('found')).toContainText('$4.70 a batch');
  await page.getByRole('button', { name: 'Save 1 recipe' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
});

test('S8: extra sheet B, a grid with products down the side, is finished', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, 'Product\tMakes\tClay (oz)\tGlaze (oz)\tBox\nMug\t4\t48\t6\t4\nPlate\t2\t40\t5\t2\nCost\t\t0.05\t0.60\t0.75');
  await expect(page.getByTestId('found')).toContainText('Mug');
  await expect(page.locator('.question')).toHaveCount(0);
  await expect(page.getByTestId('found')).toContainText('$9.00 a batch'); // 48 x .05 + 6 x .60 + 4 x .75
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
});

test('S8: extra sheet C, prices that could mean two things and no batch size, is finished by answering', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, 'Peach Candle\nWax;2 lb;4,50\nPeach oil;3 oz;1,80\nJar;4;1,20');
  await expect(page.locator('.question').first()).toBeVisible();
  await page.getByRole('button', { name: 'Price of one unit' }).click();
  await page.getByTestId('ask-makes').getByLabel('One batch makes').fill('4');
  await page.getByTestId('ask-makes').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('found')).toContainText('$19.20 a batch'); // 9.00 + 5.40 + 4.80
  await page.getByRole('button', { name: 'Save 1 recipe' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
});

test('S9: undo removes only the import, and is refused once something uses it', async ({ page }) => {
  await guest(page);
  await call(page, 'POST', '/materials', { name: 'Kept from before', unit: 'g' });
  await page.goto('/import');
  await paste(page, sheet('2-candle-long.csv'));
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await page.getByRole('button', { name: 'Undo this import' }).click();
  await expect(page.getByTestId('found')).toContainText('Fig & Cedar 8oz');
  let { body } = await call(page, 'GET', '/state');
  expect(body.recipes).toEqual([]); expect(body.items.map((i: { name: string }) => i.name)).toEqual(['Kept from before']);

  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
  body = (await call(page, 'GET', '/state')).body;
  const d = new Date().toISOString().slice(0, 10);
  const sale = await call(page, 'POST', '/sales', { date: d < '2000' ? d : await page.evaluate(() => { const x = new Date(); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; }), orderNo: '', channel: '', note: '', postageCharged: 0, postagePaid: 0, discount: 0, refund: 0, feeId: null, fee: null, lines: [{ itemId: body.recipes[0].productId, label: '', qty: 1, price: 18_000_000 }] });
  expect(sale.status).toBe(200);
  await page.goto('/import');
  await page.getByRole('button', { name: 'Undo that import' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /./ })).toContainText("can't be undone because 1 sale");
  expect((await call(page, 'GET', '/state')).body.recipes).toHaveLength(2);
});

const SEVEN = `Product,Makes,Material,Amount,Pack size,Pack price\n${Array.from({ length: 7 }, (_, i) => `Bar ${i + 1},10,Oil,${10 + i} oz,1 lb,$4.00`).join('\n')}`;

test('S10: seven recipes on Free. All costs show, 3 are chosen, 4 are paused and readable', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, SEVEN);
  await expect(page.getByTestId('found-each')).toHaveCount(7);
  await expect(page.getByTestId('found-each').last()).toHaveText('$0.40');
  const over = page.getByTestId('over');
  await expect(over).toContainText('Free keeps 3 working');
  await over.getByLabel('Bar 1').uncheck();
  await over.getByLabel('Bar 7').check();
  await expect(over.getByLabel('Bar 4')).toBeDisabled();
  await page.getByRole('button', { name: 'Save 7 recipes' }).click();
  await expect(page.getByText('4 recipes are paused')).toBeVisible();
  const { body } = await call(page, 'GET', '/state');
  expect(body.recipes.filter((r: { status: string }) => r.status === 'working').map((r: { name: string }) => r.name).sort()).toEqual(['Bar 2', 'Bar 3', 'Bar 7']);
  await page.goto(`/recipes/${body.recipes.find((r: { name: string }) => r.name === 'Bar 1').id}`);
  await expect(page.getByText('You can read everything here.')).toBeVisible();
  await expect(page.getByTestId('batch-cost')).toHaveText('$2.50');
});

test('S10: seven recipes with the trial chosen all work, with no card asked', async ({ page }) => {
  await account(page);
  await page.goto('/import');
  await paste(page, SEVEN);
  await page.getByTestId('over').getByLabel(/Start the 14-day trial/).check();
  await page.getByRole('button', { name: 'Save 7 recipes' }).click();
  await expect(page.getByText('What was added')).toBeVisible();
  const { body } = await call(page, 'GET', '/state');
  expect(body.plan.tier).toBe('trial');
  expect(body.recipes.every((r: { status: string }) => r.status === 'working')).toBe(true);
});

test('a euro sheet offers euros instead of quietly showing dollars', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, sheet('4-balm-euro.csv'));
  await page.getByRole('button', { name: 'Use € in my shop' }).click();
  await expect(page.getByTestId('found-each').first()).toHaveText('€0.75');
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-list')).toContainText('€0.75');
});

test('after an import, prices, minutes and fees go in together and Bench ranks them', async ({ page }) => {
  await guest(page);
  await page.goto('/import');
  await paste(page, sheet('1-soap-blocks.csv'));
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  const bar = page.getByRole('group', { name: 'Lavender Oat Bar' }); const coal = page.getByRole('group', { name: 'Charcoal Bar' });
  await bar.getByLabel('Sells for').fill('8'); await bar.getByLabel('Minutes for 10').fill('50');
  await coal.getByLabel('Sells for').fill('9'); await coal.getByLabel('Minutes for 8').fill('90');
  await page.getByLabel('Selling fees on these').selectOption({ label: 'Online shop (example, check your own)' });
  await page.getByRole('button', { name: 'Show me what pays best' }).click();
  await page.waitForURL('**/bench');
  await expect(page.getByText('an hour for Lavender Oat Bar, after materials, fees and postage')).toBeVisible();
  const { body } = await call(page, 'GET', '/state');
  expect(body.recipes.every((r: { feeId: number | null; price: number }) => r.feeId !== null && r.price > 0)).toBe(true);
});
