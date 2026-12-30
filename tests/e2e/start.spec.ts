import { expect, test } from '@playwright/test';
import { account, answers, call, cash, newEmail, PASSWORD, phone, sheet } from './help.ts';

test('S1: from the landing page to a costed recipe with no email, kept after sign-up', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Know what every product really pays you.');
  await expect(page.locator('.hero .lede')).toContainText('No order limit, automatic deduction included.');
  await page.getByLabel('Paste your recipe spreadsheet').fill(sheet('1-soap-blocks.csv'));
  await page.getByRole('button', { name: 'Paste my spreadsheet' }).click();
  await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByRole('heading', { name: 'What do they pay you?' })).toBeVisible();
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-list')).toContainText('Lavender Oat Bar');
  await expect(page.getByTestId('recipe-list')).toContainText(cash(Number(answers.sheets['1-soap-blocks.csv']![0]!.unit_cost)));
  await page.goto('/signup');
  await expect(page.getByText('Your 2 recipes come with you.')).toBeVisible();
  await page.getByLabel('Email').fill(newEmail());
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/bench');
  await page.goto('/recipes');
  await expect(page.getByTestId('recipe-list')).toContainText('Lavender Oat Bar');
});

test('S1: the landing tape follows the price', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('landing-pay')).toHaveText('$95.23');
  await page.getByRole('textbox', { name: 'Selling price' }).fill('3');
  await expect(page.getByTestId('tape-loss')).toContainText('You lose');
});

test('S2: calculator matches the worked example, keeps the recipe and shares by link', async ({ page, context }) => {
  await page.goto('/calculator/candles');
  await expect(page.getByTestId('calc-batch')).toHaveText('$23.62');
  await expect(page.getByTestId('calc-each')).toHaveText('$3.94');
  await expect(page.getByTestId('calc-hour')).toHaveText('$95.23');
  await page.getByRole('textbox', { name: 'Product' }).fill('Cedar candle');
  await page.getByRole('textbox', { name: 'Selling price' }).fill('20');
  const hour = await page.getByTestId('calc-hour').textContent();
  await page.getByRole('button', { name: 'Copy a link' }).click();
  const link = await page.getByLabel('Link to these numbers').inputValue();
  const other = await context.browser()!.newPage();
  await other.goto(link);
  await expect(other.getByRole('textbox', { name: 'Product' })).toHaveValue('Cedar candle');
  await expect(other.getByTestId('calc-hour')).toHaveText(hour!);
  await other.close();
  await page.getByRole('button', { name: 'Keep this recipe' }).click();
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
  for (const path of ['/bench', '/recipes', '/shelf', '/sales', '/history', '/records', '/settings', '/count', '/import', '/sales/import', '/upgrade']) {
    await page.goto(path);
    await expect(page.getByText('Sample shop. Nothing here is real or yours.'), path).toBeVisible();
  }
  await page.goto('/import');
  await expect(page.getByText('Your own recipes never go into it.')).toBeVisible();
  await page.goto('/bench');
  await page.getByRole('button', { name: 'Clear sample and start mine' }).click();
  await page.waitForURL('**/start');
  const { body } = await call(page, 'GET', '/state');
  expect(body.items).toEqual([]); expect(body.recipes).toEqual([]); expect(body.counts.sales).toBe(0); expect(body.shop.sample).toBe(false);
});

test('S3: real work waits untouched while the sample is open', async ({ page }) => {
  await account(page);
  await call(page, 'POST', '/materials', { name: 'My own wax', unit: 'lb' });
  await call(page, 'POST', '/sample');
  await page.goto('/shelf');
  await expect(page.getByText('Soy wax flakes').first()).toBeVisible();
  await expect(page.getByText('My own wax')).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear sample and start mine' }).click();
  await page.waitForURL('**/start');
  await page.goto('/shelf');
  await expect(page.getByText('My own wax')).toBeVisible();
  await expect(page.getByText('Soy wax flakes')).toHaveCount(0);
});

test('S4: sign up, log out, log in, reset a password', async ({ page }) => {
  const email = newEmail();
  await page.goto('/signup');
  await page.getByLabel('Email').fill('nope');
  await page.getByLabel('Password').fill('short');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter a full email address')).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/start');
  await page.goto('/bench');
  if (phone(page)) await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL((u) => u.pathname === '/');

  await page.goto('/login');
  const wrong = async (e: string) => { await page.getByLabel('Email').fill(e); await page.getByLabel('Password').fill('wrong password'); await page.getByRole('button', { name: 'Log in' }).click(); await expect(page.getByRole('alert')).toContainText("don't match"); return page.getByRole('alert').textContent(); };
  expect(await wrong(email)).toBe(await wrong('nobody-here@example.com'));

  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send me a link' }).click();
  await page.getByRole('link', { name: 'Open the local test mail' }).click();
  await expect(page.getByRole('heading', { name: 'Local test mail' })).toBeVisible();
  await page.getByRole('link', { name: 'Choose a new password' }).first().click();
  await page.getByLabel('New password').fill('a different one 7');
  await page.getByRole('button', { name: 'Save password' }).click();
  await page.getByRole('link', { name: 'Log in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('a different one 7');
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.waitForURL('**/bench');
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
