import { expect, test } from '@playwright/test';
import { account, axe, call, dialog, guest, noSideScroll, phone, recipes, record, settled, sheet } from './help.ts';

const PUBLIC = ['/', '/calculator', '/calculator/soap', '/calculator/candles', '/calculator/jewelry', '/compare', '/pricing', '/start', '/signup', '/login', '/reset', '/reset?token=x', '/local-mail', '/privacy', '/terms', '/nothing-here'];
const APP = ['/bench', '/recipes', '/recipes/new', '/shelf', '/shelf/plan', '/count', '/sales', '/sales/import', '/history', '/records', '/import', '/upgrade', '/choose', '/settings'];

test('S33, S34: public pages have no accessibility faults and never scroll sideways', async ({ page }) => {
  test.setTimeout(150_000);
  const size = page.viewportSize()!;
  for (const path of PUBLIC) {
    await page.setViewportSize(size);
    await page.goto(path); await page.waitForLoadState('networkidle');
    await axe(page, path);
    await page.setViewportSize({ width: 320, height: 640 });
    await noSideScroll(page, path);
  }
});

for (const kind of ['full', 'empty'] as const) {
  test(`S33, S34: app pages of ${kind === 'full' ? 'a busy' : 'an empty'} shop are clean`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/start');
    if (kind === 'full') await call(page, 'POST', '/sample'); else await call(page, 'POST', '/guest');
    const size = page.viewportSize()!;
    const { body } = await call(page, 'GET', '/state');
    const extra = kind === 'full' ? [`/recipes/${body.recipes[0].id}`, `/shelf/${body.items[0].id}`, `/shelf/${body.items.at(-1).id}`] : ['/recipes/99999', '/shelf/99999'];
    for (const path of [...APP, ...extra]) {
      await page.setViewportSize(size);
      await page.goto(path); await page.waitForLoadState('networkidle'); await page.waitForTimeout(500);
      await axe(page, path);
      await page.setViewportSize({ width: 320, height: 640 });
      await noSideScroll(page, path);
    }
  });
}

test('S34: forms, import check and checkout are clean too', async ({ page }) => {
  test.setTimeout(120_000);
  await account(page);
  await page.goto('/import');
  await page.getByLabel('Paste cells').fill(sheet('5-body-butter-two-tables.csv'));
  await page.getByRole('button', { name: 'Read my sheet' }).click();
  await page.waitForTimeout(700);
  await axe(page, 'import check');
  if (phone(page)) { await page.getByRole('tab', { name: 'My sheet' }).click(); await axe(page, 'import sheet'); }
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 640 }); await noSideScroll(page, 'import check'); await page.setViewportSize(size);
  await recipes(page, ['A candle with quite a long name for one line, extra large', 'B', 'C', 'D']);
  await page.goto('/bench');
  for (const what of [/Made a batch/, /Sold something/, /Bought supplies/, /Threw away/]) {
    await record(page, what);
    await page.waitForTimeout(350);
    await axe(page, String(what));
    const wide = await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth);
    expect(wide, String(what)).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
  }
  await page.goto('/upgrade');
  await page.getByRole('button', { name: /^Choose \$149/ }).click();
  await page.waitForURL('**/checkout*');
  await axe(page, 'checkout');
});

test('S34: paused, ended, declined, paid and just-imported pages are clean', async ({ page }) => {
  test.setTimeout(120_000);
  await account(page);
  const ids = await recipes(page, ['A', 'B', 'C', 'D']);
  const [loss] = await recipes(page, ['Tiny tin'], { price: 4_000_000, minutes: 60_000_000 });
  for (const path of [`/recipes/${ids[3]}`, `/recipes/${loss}`]) { await page.goto(path); await page.waitForTimeout(700); await axe(page, path); await noSideScroll(page, path); }
  await page.goto('/upgrade'); await page.getByRole('button', { name: /^Choose \$149/ }).click();
  await page.getByLabel('Test card that is declined').check(); await page.getByRole('button', { name: 'Finish test payment' }).click();
  await expect(page.getByTestId('declined')).toBeVisible(); await axe(page, 'declined');
  await call(page, 'POST', '/trial'); await call(page, 'POST', '/local/end-plan');
  await page.goto('/choose'); await expect(page.getByText('Your free trial has ended.').first()).toBeVisible(); await axe(page, 'choose'); await noSideScroll(page, 'choose');
  await page.goto('/upgrade'); await page.getByRole('button', { name: /^Choose \$149/ }).click(); await page.getByRole('button', { name: 'Finish test payment' }).click();
  await expect(page.getByTestId('paid')).toBeVisible(); await axe(page, 'paid');
  await page.goto('/sales/import'); await page.getByLabel('Paste your sales').fill('Date,Item,Price\n2026-10-03,Tiny tin gift,4.00'); await page.getByRole('button', { name: 'Read my sales' }).click();
  await expect(page.getByText('Our guess from the name')).toBeVisible(); await axe(page, 'sales check'); await noSideScroll(page, 'sales check');
  await page.goto('/import'); await page.getByLabel('Paste cells').fill(sheet('1-soap-blocks.csv')); await page.getByRole('button', { name: 'Read my sheet' }).click(); await page.getByRole('button', { name: 'Save 2 recipes' }).click();
  await expect(page.getByText('What was added')).toBeVisible(); await page.waitForTimeout(500); await axe(page, 'imported'); await noSideScroll(page, 'imported');
});

test('S33: main tap targets are at least 44 by 44', async ({ page }) => {
  await page.goto('/start');
  await call(page, 'POST', '/sample');
  const { body } = await call(page, 'GET', '/state');
  for (const path of ['/bench', '/recipes', `/recipes/${body.recipes[0].id}`, '/shelf', '/count', '/records', '/settings', '/recipes/new']) {
    await page.goto(path); await page.waitForLoadState('networkidle');
    const small = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.btn, .iconbtn, .rowlink, .bottom a, .bottom button, .rail nav a, input:not([type=checkbox]):not([type=radio]):not([hidden]), select')]
      .filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => ({ r: e.getBoundingClientRect(), t: `${e.tagName} ${e.textContent?.slice(0, 20)}` })).filter(({ r }) => r.width > 0 && (r.height < 43.5 || r.width < 43.5)).map(({ r, t }) => `${t} ${Math.round(r.width)}x${Math.round(r.height)}`));
    expect(small, path).toEqual([]);
  }
});

test('S34: a sale can be recorded with the keyboard alone, and focus is visible and returns', async ({ page }) => {
  test.skip(phone(page), 'keyboard run is done at desk size');
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the page' })).toBeFocused();
  const button = page.locator('.pagehead').getByRole('button', { name: 'Record' });
  for (let i = 0; i < 25 && !(await button.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  expect(await button.evaluate((b) => getComputedStyle(b).outlineWidth)).toBe('3px');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  const sold = dialog(page).getByRole('button', { name: /Sold something/ });
  for (let i = 0; i < 10 && !(await sold.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const price = dialog(page).getByLabel('Price each');
  for (let i = 0; i < 10 && !(await price.evaluate((b) => b === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.type('20');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Sale saved.')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  await expect(button).toBeFocused();
  expect((await call(page, 'GET', '/sales')).body.sales[0].total).toBe(20_000_000);
});

test('S34: errors are tied to their fields, and reduced motion is respected', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Sold something/);
  await dialog(page).getByLabel('Price each').fill('abc');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  const f = dialog(page).getByLabel('Price each');
  await expect(f).toHaveAttribute('aria-invalid', 'true');
  const id = (await f.getAttribute('aria-describedby'))!.split(' ').pop()!;
  await expect(page.locator(`[id="${id}"]`)).toContainText("isn't a number");
  const ms = await dialog(page).evaluate((d) => parseFloat(getComputedStyle(d).animationDuration));
  expect(ms).toBeLessThan(0.01);
});

test('S35: a failed save keeps what was typed, and trying again saves it once', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Sold something/);
  await dialog(page).getByLabel('Price each').fill('21');
  await page.route('**/api/sales', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText("That didn't save. Your numbers are still here. Try again.");
  await expect(dialog(page).getByLabel('Price each')).toHaveValue('21');
  await page.unroute('**/api/sales');
  // The server saves it but the answer is lost on the way back.
  await page.route('**/api/sales', async (r) => { if (r.request().method() === 'POST') { await r.fetch(); await r.abort(); } else await r.continue(); }, { times: 1 });
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText("didn't save");
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(page.getByText('Sale saved.')).toBeVisible();
  expect((await call(page, 'GET', '/state')).body.counts.sales).toBe(1);
});

test('S35: a press that slips off the form, or a tap beside it, never throws typing away', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Made a batch/);
  const note = dialog(page).getByLabel('Note (optional)');
  await note.fill('Second pour');
  await page.waitForTimeout(350);
  const box = (await note.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(4, 4, { steps: 5 });
  await page.mouse.up();
  await expect(note).toHaveValue('Second pour');
  await page.mouse.click(4, 4);
  await expect(note).toHaveValue('Second pour');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  // A dialog with nothing to lose still closes with a tap beside it.
  await (phone(page) ? page.locator('.bottom') : page.locator('.pagehead')).getByRole('button', { name: 'Record' }).click();
  await settled(page);
  await page.mouse.click(4, 4);
  await expect(dialog(page)).toHaveCount(0);
});

test('S35: a double tap saves once', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Made a batch/);
  await settled(page);
  await dialog(page).getByRole('button', { name: 'Save batch' }).dblclick({ delay: 10 });
  await expect(dialog(page)).toHaveCount(0);
  expect((await call(page, 'GET', '/state')).body.counts.batches).toBe(1);
});

test('S35: one account cannot open another\'s things by address', async ({ page, browser }) => {
  await account(page);
  const [id] = await recipes(page, ['Secret candle']);
  const other = await (await browser.newContext({ baseURL: new URL(page.url()).origin })).newPage();
  await account(other);
  await other.goto(`/recipes/${id}`);
  await expect(other.getByText("That recipe isn't here.")).toBeVisible();
  await expect(other.getByText('Secret candle')).toHaveCount(0);
  expect((await call(other, 'DELETE', `/recipes/${id}`)).status).toBe(404);
  await other.close();
});

test('S36: future dates, negative prices and long names give clear messages', async ({ page }) => {
  await guest(page);
  await recipes(page, ['Fig candle']);
  await page.goto('/bench');
  await record(page, /Sold something/);
  await dialog(page).getByLabel('Date').fill('2062-01-01');
  await dialog(page).getByLabel('Price each').fill('-5');
  await dialog(page).getByRole('button', { name: 'Save sale' }).click();
  await expect(dialog(page)).toContainText('That date is in the future.');
  await expect(dialog(page)).toContainText("This can't be less than 0.");
  await page.keyboard.press('Escape');
  const long = 'Wild Mountain Honey and Toasted Oat Goat Milk Bar with Calendula, extra large gift size for December';
  await recipes(page, [long], { price: 1_240_000_000 });
  await page.setViewportSize({ width: 320, height: 640 });
  for (const p of ['/bench', '/recipes', '/shelf']) { await page.goto(p); await expect(page.getByText(long).first()).toBeVisible(); await noSideScroll(page, p); }
});

test('the app says so when the server cannot be reached', async ({ page }) => {
  await guest(page);
  await page.route('**/api/state', (r) => r.abort());
  await page.goto('/bench');
  await expect(page.getByRole('alert')).toContainText("can't be reached");
  await page.unroute('**/api/state');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('main').getByRole('link', { name: 'Paste my spreadsheet' })).toBeVisible();
});
