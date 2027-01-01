import { expect, test, type Page } from '@playwright/test';
import { axe, noSideScroll } from './help.ts';

// A message says that something is done. It never lies over a button or a number, and it stays on its own page.

const said = (page: Page) => page.locator('.said p, .toast');
async function sample(page: Page, path: string) {
  await page.goto('/start'); await page.getByRole('button', { name: 'Look around a sample shop' }).click(); await page.waitForURL('**/bench');
  await page.goto(path);
}
/** Everything that can be pressed or read under the message. */
const under = (page: Page) => said(page).evaluate((box) => {
  const m = box.getBoundingClientRect(); const lies: string[] = [];
  // What has scrolled up behind the top bar was hidden before the message came. Inside the bar, its own buttons count.
  const bar = box.closest('.topbar, .rail');
  for (const el of bar ? bar.querySelectorAll('a, button') : document.querySelectorAll('main *, .bottom *, .strip *')) {
    if (box.contains(el) || (el.children.length && !el.matches('a, button, input, select'))) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const x = Math.min(m.right, r.right) - Math.max(m.left, r.left); const y = Math.min(m.bottom, r.bottom) - Math.max(m.top, r.top);
    if (x > 1 && y > 1) lies.push((el.textContent || el.tagName).slice(0, 40));
  }
  return lies;
});

test('the button to check the count can be pressed straight after a price was changed', async ({ page }) => {
  await sample(page, '/recipes/3');
  await page.getByLabel('Pay I want per hour').fill('60'); await page.getByRole('button', { name: 'Try it' }).click(); await page.getByRole('button', { name: 'Use this price' }).click();
  await expect(said(page)).toContainText('now sells for'); expect(await under(page)).toEqual([]);
  await axe(page, 'a message'); await noSideScroll(page, 'a message');
  await page.getByRole('navigation', { name: 'Main' }).filter({ visible: true }).getByRole('link', { name: 'Shelf' }).click();
  await expect(said(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Count the shelf' }).filter({ visible: true }).click();
  await page.locator('main input[inputmode="decimal"]').first().fill('3');
  const next = page.locator('.savebar button').last(); const b = (await next.boundingBox())!;
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('.savebar button'), [b.x + b.width / 2, b.y + b.height / 2])).toBe(true);
});

test('locking a year can be pressed while the last message is still up, and messages never stack', async ({ page }) => {
  await sample(page, '/records');
  const lock = page.getByRole('button', { name: /^Lock \d{4}$/ }); const open = page.getByRole('button', { name: /^Unlock \d{4}|^Open \d{4}/ });
  // The sample's year is not finished, so locking it asks first.
  const anyway = page.getByRole('dialog').getByRole('button', { name: 'Lock it anyway' });
  await lock.click(); await anyway.click(); await expect(said(page)).toContainText('is locked.'); expect(await under(page)).toEqual([]);
  await open.click({ timeout: 2000 }); await page.getByRole('dialog').getByRole('button', { name: /^Unlock/ }).click(); await expect(said(page)).toContainText('is open for changes'); await expect(said(page)).toHaveCount(1);
  await lock.click({ timeout: 2000 }); await anyway.click(); await expect(said(page)).toContainText('is locked.');
});

test('an undo is offered on the page where it was done, and works there', async ({ page }) => {
  await sample(page, '/recipes/3'); const name = 'Lavender Oat Soap';
  await page.getByRole('button', { name: 'Delete recipe' }).click(); await page.getByRole('dialog').getByRole('button', { name: /^Delete/ }).click();
  await page.waitForURL('**/recipes'); await expect(said(page)).toContainText(`${name} deleted.`);
  await said(page).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('main').getByText(name).first()).toBeVisible(); await expect(said(page)).toHaveCount(0);
});
