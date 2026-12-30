import { expect, test, type Locator, type Page } from '@playwright/test';
import { axe, call, guest, noSideScroll, put, recipes, settled } from './help.ts';

// Everything the eleventh independent review found, in the browser, at both sizes.

const paste = async (page: Page, rows: string) => {
  await page.goto('/import');
  const over = page.getByRole('button', { name: 'Start over' });
  await expect(over.or(page.getByLabel('Paste cells'))).toBeVisible();
  if (await over.isVisible()) await over.click();
  await put(page.getByLabel('Paste cells'), rows.split('|').join('\t'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
};
const found = (page: Page) => page.getByTestId('found');
/** The names of the recipes that were found. */
const names = (page: Page) => found(page).locator('.rowlink > .name');
const tab = async (page: Page, name: string) => { if (page.viewportSize()!.width < 1024) await page.getByRole('tab', { name }).click(); };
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
const box = async (x: Locator) => (await x.boundingBox())!;

const MUG = 'Mug blank|$24.00|6|$4.00\nInk set|$50.00|100|$0.50\nPaper|$10.00|100|$0.10';

test('F1: a pack, its uses and the cost of one use is one use in each product', async ({ page }) => {
  await guest(page); await paste(page, `Sublimation mug|makes 1||\nSupply|Pack price|Uses|Cost per use\n${MUG}`); await quiet(page);
  await expect(found(page)).toContainText('$4.60'); await expect(found(page)).not.toContainText('$84.00'); await shot(page, 'uses');
  await save(page, '1 recipe'); const s = await state(page);
  // A pack of 6 mug blanks for $24.00 is on the shelf's price list, and one of them goes into a mug.
  expect(s.items.find((i: { name: string }) => i.name === 'Mug blank').price).toMatchObject({ cost: 24_000_000, qty: 6_000_000 }); expect(s.recipes[0].lines[0]).toMatchObject({ amount: 1_000_000 });
});

test('F1: when the words could mean a pack or what was used, one line of the sheet is shown both ways', async ({ page }) => {
  await guest(page); await paste(page, `Sublimation mug|makes 1||\nSupply|Total cost|Qty|Cost each\n${MUG}`);
  const ask = page.getByTestId('ask-reading'); await expect(page.locator('.question')).toHaveCount(1); await expect(ask).toContainText('Which is right for Mug blank?');
  const one = ask.getByRole('button', { name: /I use 1, which costs \$4\.00/ }); const six = ask.getByRole('button', { name: /I use 6, which costs \$24\.00/ });
  await expect(one).toContainText('I pay $24.00 for 6'); await expect(six).toContainText('I pay $4.00 for 1');
  await axe(page, 'the question'); await sizes(page, (w) => noSideScroll(page, `the question at ${w}`)); await shot(page, 'pack-or-used');
  await one.click(); await quiet(page); await expect(found(page)).toContainText('$4.60');
  await paste(page, `Sublimation mug|makes 1||\nSupply|Total cost|Qty|Cost each\n${MUG}`); await page.getByTestId('ask-reading').getByRole('button', { name: /I use 6, which costs/ }).click(); await quiet(page); await expect(found(page)).toContainText('$84.00');
});

const OAT = 'Olive oil|16 oz|$0.25|$4.00\nLye|4 oz|$0.50|$2.00'; const PACK = 'Box|10|$0.15|$1.50\nLabel|10|$0.05|$0.50';

test('F2: packaging under a heading row of its own goes on with the recipe, and one tap parts them', async ({ page }) => {
  await guest(page); await paste(page, `Oat bar|makes 10||\nIngredients|Amount|Unit cost|Cost\n${OAT}\nPackaging|Amount|Unit cost|Cost\n${PACK}\nTotal|||$8.00`); await quiet(page);
  await expect(names(page)).toHaveText(['Oat bar']); await expect(found(page)).toContainText('$8.00'); await expect(found(page)).toContainText('$0.80'); await shot(page, 'packaging');
  // The heading that was read as a group says so when it is opened, and can be made a product again.
  await tab(page, 'My sheet'); await page.getByRole('button', { name: /Row 5, column 1: Packaging/ }).click(); await page.getByRole('dialog').getByRole('button', { name: 'This is a product, not a group' }).click();
  await tab(page, 'Recipes'); await expect(names(page)).toHaveCount(2);
});

test('F2: after a gap under two recipes it stands alone, and one tap joins it to the recipe above', async ({ page }) => {
  await guest(page); await paste(page, `Oat bar|makes 10||\nIngredient|Amount|Unit cost|Cost\n${OAT}\n\nFig bar|makes 8||\nThing|Amount|Each|Cost\nFigs|6|$0.50|$3.00\n\nPackaging|Amount|Unit cost|Cost\n${PACK}`);
  await expect(names(page)).toHaveCount(3); await expect(found(page).getByRole('button', { name: 'A group in Fig bar, not a product' })).toBeVisible(); await shot(page, 'far-part');
  // The question about the part with no name offers the same, where the maker is looking.
  await page.getByTestId('ask-makes').getByRole('button', { name: 'These lines are part of Fig bar' }).click();
  await quiet(page); await expect(names(page)).toHaveText(['Oat bar', 'Fig bar']); await expect(found(page)).toContainText('$5.00');
});

test('F3: products with their totals beside their names are products, with the batch sizes filled in', async ({ page }) => {
  await guest(page); await paste(page, 'Item|Qty|Each|Cost\nSol candle|6||$9.00\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00\nFern candle|4||$5.00\nWax|2|$2.00|$4.00\nJar|2|$0.50|$1.00');
  await expect(names(page)).toHaveText(['Sol candle', 'Fern candle']); await expect(found(page)).not.toContainText('$28.00');
  const asks = page.getByTestId('ask-makes'); await expect(asks).toHaveCount(2); await expect(page.locator('.question')).toHaveCount(2);
  await expect(asks.first().getByLabel('One batch makes')).toHaveValue('6'); await expect(asks.first()).toContainText('6 is written beside the name. Check it, then save.'); await expect(asks.last().getByLabel('One batch makes')).toHaveValue('4');
  await axe(page, 'the batch sizes'); await sizes(page, (w) => noSideScroll(page, `the batch sizes at ${w}`)); await shot(page, 'product-rows');
  await asks.first().getByRole('button', { name: 'Save' }).click(); await asks.first().getByRole('button', { name: 'Save' }).click(); await quiet(page);
  await expect(found(page)).toContainText('$1.50'); await expect(found(page)).toContainText('$1.25');
  await save(page, '2 recipes'); expect((await state(page)).recipes.map((r: { name: string; makes: number }) => [r.name, r.makes])).toEqual(expect.arrayContaining([['Sol candle', 6], ['Fern candle', 4]]));
});

test('F4: labels around the title keep the name, and a number beside it is offered', async ({ page }) => {
  await guest(page); await paste(page, 'Resin coasters|set of 4||\nMaterial|Qty|Each|Cost\nResin|12 oz|$0.40|$4.80\nFelt|4|$0.30|$1.20');
  await expect(names(page)).toHaveText(['Resin coasters']); const ask = page.getByTestId('ask-makes'); await expect(page.locator('.question')).toHaveCount(1);
  await expect(ask.getByLabel('One batch makes')).toHaveValue('4'); await shot(page, 'set-of');
  await ask.getByRole('button', { name: 'Save' }).click(); await quiet(page); await expect(found(page)).toContainText('$1.50');
  await paste(page, 'Sol candle|makes 6||\nSKU|SOL-1||\nSize|8 oz||\nRetail|$18.00||\nNotes|pour at 135||\nMaterial|Qty|Each|Cost\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00'); await quiet(page);
  await expect(names(page)).toHaveText(['Sol candle']); await expect(found(page)).toContainText('$1.50'); await shot(page, 'labels');
  await paste(page, 'Ash candle|||\nQuantity produced: 6|||\nMaterial|Qty|Each|Cost\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00'); await quiet(page); await expect(names(page)).toHaveText(['Ash candle']);
});

test('F5: a grid of costs with no money sign, added up by its own total, asks for no prices', async ({ page }) => {
  await guest(page); await paste(page, 'Item|Ash candle|Elm candle\nWax|6.00|4.00\nJar|3.00|1.00\nTotal cost|9.00|5.00\nMakes|6|4'); await quiet(page);
  await expect(names(page)).toHaveText(['Ash candle', 'Elm candle']); await expect(found(page)).toContainText('$9.00'); await expect(found(page)).toContainText('$1.25'); await shot(page, 'plain-grid');
});

test('F6: the cross ends the line of its material, and a new material starts with no unit', async ({ page }) => {
  await guest(page); await recipes(page, ['Sol candle']); await page.goto('/recipes/new');
  const line = (n: number) => page.getByRole('group', { name: `Material ${n}` });
  await line(1).getByLabel('Material', { exact: true }).selectOption({ label: 'Add a new material' });
  await expect(line(1).getByLabel('Unit')).toHaveValue(''); await expect(line(1).getByLabel('Bought by')).toHaveValue('');
  await sizes(page, async (width) => {
    const pick = await box(line(1).getByLabel('Material', { exact: true })); const cross = await box(line(1).getByRole('button', { name: 'Remove material 1' })); const all = await box(line(1));
    // On the row of the material it removes, at its right end, and nothing beside or under it belongs to another line.
    expect(cross.y + cross.height / 2, `cross on the material's row at ${width}`).toBeGreaterThan(pick.y); expect(cross.y + cross.height / 2).toBeLessThan(pick.y + pick.height);
    expect(Math.abs(cross.x + cross.width - (all.x + all.width)), `cross at the right end at ${width}`).toBeLessThanOrEqual(1); expect(cross.x).toBeGreaterThanOrEqual(pick.x + pick.width);
    expect(cross.width).toBeGreaterThanOrEqual(44); expect(cross.height).toBeGreaterThanOrEqual(44);
    await noSideScroll(page, `the new recipe at ${width}`);
  });
  await page.getByLabel('Product name').fill('Sea earrings'); await page.getByLabel('A batch makes').fill('1');
  await line(1).getByLabel('Name').fill('Glass beads'); await line(1).getByLabel('Amount').fill('2');
  // Nothing is guessed: saving without a unit says so.
  await page.getByRole('button', { name: 'Save recipe' }).click(); await expect(line(1)).toContainText('Pick a unit.');
  await line(1).getByLabel('Unit').selectOption({ label: 'pieces' }); await expect(line(1).getByLabel('Bought by')).toHaveValue('each');
  await line(1).getByLabel('You pay').fill('5'); await line(1).getByLabel('For how much').fill('100'); await expect(line(1).locator('.cost')).toHaveText('$0.10');
  await axe(page, 'a new material'); await shot(page, 'new-material');
  // The next new material starts with what was used last.
  await page.getByRole('button', { name: 'Add a material' }).click(); await line(2).getByLabel('Material', { exact: true }).selectOption({ label: 'Add a new material' });
  await expect(line(2).getByLabel('Unit')).toHaveValue('each'); await expect(line(2).getByLabel('Bought by')).toHaveValue('each');
  await sizes(page, async (width) => { const pick = await box(line(2).getByLabel('Material', { exact: true })); const cross = await box(line(2).getByRole('button', { name: 'Remove material 2' })); expect(cross.y + cross.height / 2, `second cross at ${width}`).toBeGreaterThan(pick.y); expect(cross.y + cross.height / 2).toBeLessThan(pick.y + pick.height); });
  await line(2).getByRole('button', { name: 'Remove material 2' }).click(); await expect(line(2)).toHaveCount(0);
  await page.getByRole('button', { name: 'Save recipe' }).click(); await expect(page.getByText('Sea earrings saved.')).toBeVisible();
  const s = await state(page); expect(s.items.find((i: { name: string }) => i.name === 'Glass beads')).toMatchObject({ unit: 'each' }); expect(s.recipes.find((r: { name: string }) => r.name === 'Sea earrings').lines[0]).toMatchObject({ amount: 2_000_000, unit: 'each' });
});

test('F6: a material picked from the shelf still brings its own unit, and one added on the shelf or bought new starts with none', async ({ page }) => {
  await guest(page); await recipes(page, ['Sol candle']); await page.goto('/recipes/new');
  const line = page.getByRole('group', { name: 'Material 1' }); await expect(line.getByLabel('Unit')).toHaveValue('');
  await line.getByLabel('Material', { exact: true }).selectOption({ label: 'Soy wax' }); await expect(line.getByLabel('Unit')).toHaveValue('oz');
  await line.getByLabel('Material', { exact: true }).selectOption({ label: 'Jar' }); await expect(line.getByLabel('Unit')).toHaveValue('each');
  await page.goto('/shelf'); await page.getByRole('button', { name: 'Add a material' }).first().click(); const dlg = page.getByRole('dialog');
  await expect(dlg.getByLabel('Kept in')).toHaveValue(''); await dlg.getByLabel('Name').fill('Ear wires'); await dlg.getByRole('button', { name: 'Save' }).click(); await expect(dlg).toContainText('Pick a unit.');
  await dlg.getByLabel('Kept in').selectOption({ label: 'pieces' }); await expect(dlg.getByLabel('For this many pieces')).toBeVisible(); await dlg.getByRole('button', { name: 'Save' }).click(); await expect(page.getByText('Ear wires added.')).toBeVisible();
});
