import { expect, test } from '@playwright/test';
import { answers, call, cash, guest, sheet } from './help.ts';

test('S1: from the first page to a costed recipe, still there after a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Know what every product really pays you');
  await page.getByLabel('Paste cells').fill(sheet('1-soap-blocks.csv'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByRole('heading', { name: 'What do they pay you?' })).toBeVisible();
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-list')).toContainText('Lavender Oat Bar');
  await expect(page.getByTestId('recipe-list')).toContainText(cash(Number(answers.sheets['1-soap-blocks.csv']![0]!.unit_cost)));
  await page.goto('/');
  await page.waitForURL('**/bench');
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-list')).toContainText('Lavender Oat Bar');
});

test('S2: calculator matches the worked example, keeps the recipe and shares by link', async ({ page, context }) => {
  await page.goto('/calculator/candles');
  await expect(page.getByTestId('calc-batch')).toHaveText('$23.62');
  await expect(page.getByTestId('calc-each')).toHaveText('$3.94');
  // No fees are chosen for the maker any more: ($18.00 - $3.94) for 7.5 minutes. With the fees of the worked example it is $95.23.
  await expect(page.getByTestId('calc-hour')).toHaveText('$112.51'); await page.getByRole('button', { name: 'Change these' }).click();
  await page.getByLabel('Percent of the price').fill('9.5'); await page.getByLabel('For each order').fill('0.25'); await page.getByLabel('For each item').fill('0.20');
  await expect(page.getByTestId('calc-hour')).toHaveText('$95.23');
  await page.getByRole('textbox', { name: 'Product' }).fill('Cedar candle');
  await page.getByRole('textbox', { name: 'Selling price' }).fill('20');
  const hour = await page.getByTestId('calc-hour').textContent();
  await page.getByRole('button', { name: 'Copy a link' }).click();
  const link = await page.getByLabel('Link to these numbers').inputValue();
  // The numbers sit after the #, which a browser never sends to the website.
  expect(link).toContain('/calculator/candles#b='); expect(new URL(link).search).toBe('');
  const other = await context.browser()!.newPage();
  await other.goto(link);
  await expect(other.getByRole('textbox', { name: 'Product' })).toHaveValue('Cedar candle');
  await expect(other.getByTestId('calc-hour')).toHaveText(hour!);
  // A link made by the paid version had them after the ?.
  await other.goto(link.replace('#b=', '?b=')); await expect(other.getByRole('textbox', { name: 'Product' })).toHaveValue('Cedar candle');
  await other.close();
  await page.getByRole('button', { name: 'Save as a recipe' }).click();
  await page.waitForURL('**/recipes/*');
  await expect(page.getByTestId('batch-cost')).toHaveText('$23.62');
  await expect(page.getByTestId('pay-hour')).toHaveText(hour!);
});

test('S2: a broken share link falls back to the example', async ({ page }) => {
  await page.goto('/calculator/soap?b=not-a-real-link');
  await expect(page.getByRole('textbox', { name: 'Product' })).toHaveValue('Lavender bar');
  await page.getByLabel('A batch makes').fill('0');
  await expect(page.getByText('A batch has to make at least 1.')).toBeVisible();
  await expect(page.getByTestId('calc-each')).toHaveText('?');
});

test('S3: sample shop is labeled everywhere and clears completely', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Look around a sample shop' }).click();
  await page.waitForURL('**/bench');
  for (const path of ['/bench', '/recipes', '/shelf', '/sales', '/history', '/records', '/settings', '/count', '/import', '/sales/import']) {
    await page.goto(path);
    await expect(page.getByText('Sample shop. Everything here is made up.'), path).toBeVisible();
  }
  await page.goto('/import');
  await expect(page.getByText('Your own recipes never go into it.')).toBeVisible();
  await page.goto('/bench');
  await page.getByRole('button', { name: 'Start my own shop' }).click();
  await page.waitForURL('**/start');
  expect((await call(page, 'GET', '/state')).body).toEqual({ none: true });
});

test('S3: real work waits untouched while the sample is open', async ({ page }) => {
  await guest(page);
  await call(page, 'POST', '/materials', { name: 'My own wax', unit: 'lb' });
  await call(page, 'POST', '/sample');
  await page.goto('/shelf');
  await expect(page.getByText('Soy wax flakes').first()).toBeVisible();
  await expect(page.getByText('My own wax')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back to my shop' }).click();
  await page.waitForURL('**/bench');
  await page.goto('/shelf');
  await expect(page.getByText('My own wax')).toBeVisible();
  await expect(page.getByText('Soy wax flakes')).toHaveCount(0);
});

test('the walk-through finds its buttons in an empty shop', async ({ page }) => {
  const phone = page.viewportSize()!.width < 1024;
  await page.goto('/'); await page.getByRole('button', { name: 'Type one recipe' }).click(); await page.waitForURL('**/recipes/new');
  if (phone) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save settings' })).toBeVisible(); await expect(page.getByRole('button', { name: 'Add a fee set' })).toBeVisible();
  await page.getByRole('link', { name: 'Recipes', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Paste my spreadsheet' })).toBeVisible(); await expect(page.getByRole('link', { name: 'Type one recipe' })).toBeVisible();
});

test('S2: each craft page has its own title, heading and example, before any script runs', async ({ page }) => {
  const seen = new Set<string>();
  for (const path of ['/calculator', '/calculator/soap', '/calculator/candles', '/calculator/jewelry']) {
    const html = await (await page.request.get(path)).text();
    const title = /<title>(.*?)<\/title>/.exec(html)![1]!;
    await page.goto(path);
    await expect(page).toHaveTitle(title.replace(/&amp;/g, '&'));
    seen.add(title); seen.add((await page.getByRole('heading', { level: 1 }).textContent())!); seen.add(await page.getByRole('textbox', { name: 'Product' }).inputValue());
  }
  expect(seen.size).toBe(12);
});
