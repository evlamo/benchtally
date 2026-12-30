import { expect, test, type Page } from '@playwright/test';
import { axe, call, guest, noSideScroll, put, settled } from './help.ts';

// Everything the ninth independent review found, in the browser, at both sizes.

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
const checked = async (page: Page, where: string) => { await axe(page, where); await noSideScroll(page, where); const size = page.viewportSize()!; await page.setViewportSize({ width: 320, height: 700 }); await noSideScroll(page, `${where} at 320`); await page.setViewportSize(size); };
/** Keeps a picture in test-results for a person to look at. */
const shot = async (page: Page, name: string) => { await settled(page); await page.screenshot({ path: test.info().outputPath(`${name}-${page.viewportSize()!.width}.png`), fullPage: true }); };
const save = async (page: Page, many: string) => { await page.getByRole('button', { name: new RegExp(`Save ${many}`) }).click(); await expect(page.getByText('What was added')).toBeVisible(); };
/** The materials that were saved. What a recipe makes is an item too. */
const kept = (s: { items: { name: string }[]; recipes: { name: string }[] }) => s.items.map((m) => m.name).filter((n) => !s.recipes.some((r) => r.name === n)).sort();

const STUDS = 'Clay studs|makes 1||\nMaterial|Qty|Each|Cost\nClay|1|$1.00|$1.00\nPosts|2|$0.25|$0.50';

test('F1: costs of selling are asked about once, in one list, and never become materials', async ({ page }) => {
  await guest(page); await paste(page, `${STUDS}\nGift wrap|||$0.40\nEtsy listing fee|||$0.20\nPayPal|||$0.85\nTotal|||$2.95`);
  const ask = page.getByTestId('ask-selling'); await expect(page.locator('.question')).toHaveCount(1); await expect(ask).toContainText('Material or cost of selling?');
  const of = (name: string) => ask.getByRole('group', { name: new RegExp(`^${name}`) });
  await expect(of('Gift wrap').getByRole('radio', { name: 'Material' })).toBeChecked(); await expect(of('PayPal').getByRole('radio', { name: 'Cost of selling' })).toBeChecked();
  for (const label of await ask.locator('label').all()) expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await checked(page, 'the question about costs of selling'); await shot(page, 'selling');
  await expect(page.getByRole('button', { name: /^Yes, that's right/ })).toHaveCount(0);
  await ask.getByRole('button', { name: 'Save these answers' }).click(); await quiet(page); await expect(found(page)).toContainText('$1.90 a batch');
  // Changed their mind: it comes back as a material, and can go again.
  await found(page).getByRole('button', { expanded: false }).first().click(); await expect(page.getByTestId('left-out')).toContainText('Etsy listing fee'); await shot(page, 'left-out');
  await page.getByRole('button', { name: 'Bring back Etsy listing fee' }).click(); await expect(found(page)).toContainText('$2.10 a batch');
  await found(page).getByRole('button', { name: 'Leave out Etsy listing fee' }).click(); await expect(found(page)).toContainText('$1.90 a batch');
  await page.reload(); await expect(found(page)).toContainText('$1.90 a batch');
  await save(page, '1 recipe'); const s = await state(page); expect(s.recipes[0].lines).toHaveLength(3); expect(kept(s)).toEqual(['Clay', 'Gift wrap', 'Posts']);
});

test('F1: one tap says a line is a material after all', async ({ page }) => {
  await guest(page); await paste(page, `${STUDS}\nWixel charges|||$0.85`); const ask = page.getByTestId('ask-selling'); await expect(found(page)).toContainText('$1.50 a batch');
  await ask.getByText('Material', { exact: true }).click(); await ask.getByRole('button', { name: 'Save this answer' }).click(); await quiet(page); await expect(found(page)).toContainText('$2.35 a batch');
});

test('F2: one product a row, with how many a batch makes the only question', async ({ page }) => {
  await guest(page); await paste(page, 'Tote size|Fabric|Strap|Label|Total cost|Price|Profit\nSmall|$2.00|$0.75|$0.25|$3.00|$24.00|$21.00\nLarge|$3.50|$1.25|$0.25|$5.00|$34.00|$29.00');
  await expect(found(page).locator('.name')).toHaveText(['Small', 'Large']); await expect(page.locator('.question')).toHaveCount(2); await expect(page.getByTestId('ask-makes')).toHaveCount(2); await shot(page, 'product-a-row');
  for (const left of [1, 0]) { const ask = page.getByTestId('ask-makes').first(); await ask.getByLabel('One batch makes').fill('1'); await ask.getByRole('button', { name: 'Save' }).click(); await expect(page.getByTestId('ask-makes')).toHaveCount(left); }
  await quiet(page); await save(page, '2 recipes'); const s = await state(page); expect(s.recipes.map((r: { name: string }) => r.name).sort()).toEqual(['Large', 'Small']); expect(kept(s).join()).not.toMatch(/profit|price|total/i);
});

test('F2: a sheet that could be read both ways is turned by one tap', async ({ page }) => {
  await guest(page); await paste(page, '|Clutch|Satchel\nZorb|$2.00|$1.00\nPlim|$1.00|$1.00'); const ask = page.getByTestId('ask-either'); await expect(ask).toContainText('Which of these do you make?'); await expect(page.locator('.question')).toHaveCount(1); await checked(page, 'the question about which way round'); await shot(page, 'either');
  await ask.getByRole('button', { name: /Zorb, Plim/ }).click(); await expect(ask).toHaveCount(0); await expect(found(page).locator('.name')).toHaveText(['Zorb', 'Plim']);
  await page.getByRole('button', { name: 'Undo layout changes' }).click(); await ask.getByRole('button', { name: /Clutch, Satchel/ }).click(); await expect(found(page).locator('.name')).toHaveText(['Clutch', 'Satchel']); await expect(found(page)).toContainText('$3.00 a batch');
});

test('F3 and F4: every recipe keeps its lines, and groups stay inside theirs', async ({ page }) => {
  await guest(page); await paste(page, 'Ash candle|makes 6||\nMaterial|Qty|Each|Cost\nWax|3|$2.00|$6.00\nTotal|||$6.00\nBay candle|makes 6||\nWax|3|$2.00|$6.00\nJar|6|$0.50|$3.00\nTotal|||$9.00'); await quiet(page);
  await expect(found(page).locator('.name')).toHaveText(['Ash candle', 'Bay candle']); await expect(found(page)).toContainText('$9.00 a batch'); await shot(page, 'stacked');
  await paste(page, 'Gift box|makes 6||\nItem|Qty|Price|Total\nFabric|||\nTin|2|$2.00|$4.00\nSoap|1|$3.00|$3.00\nSubtotal|||$7.00\nNotions|||\nBox|1|$2.50|$2.50\nRibbon|3|$0.50|$1.50\nSubtotal|||$4.00\nTOTAL|||$11.00'); await quiet(page);
  await expect(found(page).locator('.name')).toHaveText(['Gift box']); await expect(found(page)).toContainText('$11.00 a batch'); await expect(found(page)).toContainText('Makes 6');
});

test('F5: how many it makes is read from more words, and from the title', async ({ page }) => {
  await guest(page); await paste(page, 'Lime bar\nIngredient|Amount|Cost per unit|Cost\nOils|2 lb|$2.00|$4.00\nLye|5 oz|$0.40|$2.00\nTotal|||$6.00\n# of bars|9||'); await quiet(page); await expect(found(page)).toContainText('Makes 9');
  await paste(page, 'Key fob (set of 6)|||\nMaterial|Needed|Each|Cost\nWebbing|6|$1.00|$6.00\nHardware|6|$0.50|$3.00'); const ask = page.getByTestId('ask-makes'); await expect(ask.getByLabel('One batch makes')).toHaveValue('6'); await expect(ask).toContainText('6 is in the name'); await shot(page, 'from-title');
  await ask.getByRole('button', { name: 'Save' }).click(); await quiet(page); await expect(found(page)).toContainText('$1.50'); await expect(found(page)).toContainText('Makes 6');
});
