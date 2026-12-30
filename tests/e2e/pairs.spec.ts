import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { call, dialog, guest, recipes } from './help.ts';

// Two tabs, every order. One tab gets ready to do something, the other does something first, and then the first goes on.
// The first tab can't hear the second one: BroadcastChannel is taken away from it, so only the check inside the lock is left.

const old = readFileSync('tests/fixtures/old-paid-version.json');
const give = async (page: Page) => { await page.getByLabel('Backup file').setInputFiles({ name: 'everything.json', mimeType: 'application/json', buffer: old }); await expect(dialog(page)).toContainText('Open this backup?'); };
const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).first().click();
const answer = (page: Page) => dialog(page).getByRole('button', { name: /^(Replace my shop|Open)$/ }).click();

interface Shop { shop: { mark: string; name: string; sample: boolean }; items: { name: string }[]; recipes: { name: string }[] }
/** The maker's own shop as it is saved, read by a tab that has never shown anything. Null when there is none. */
async function own(page: Page): Promise<Shop | null> {
  const fresh = await page.context().newPage(); await fresh.goto('/privacy');
  const s = (await call(fresh, 'GET', '/state')).body; await fresh.close();
  return s.none ? null : s;
}
const has = (s: Shop | null, name: string) => (s?.items ?? []).some((i) => i.name === name);

/** What the other tab does first. It starts in the maker's own shop, or on the first page when there is none. */
const FIRST = {
  'saves something': async (b: Page) => { await call(b, 'POST', '/shop'); await call(b, 'POST', '/materials', { name: 'Theirs', unit: 'g' }); },
  'replaces the shop from a backup': async (b: Page) => { await b.goto((await own(b)) ? '/settings' : '/start'); await give(b); await answer(b); await b.waitForURL('**/bench'); },
  'deletes the shop': async (b: Page) => { await b.goto('/settings'); await press(b, 'Delete shop'); await dialog(b).getByLabel('Shop name').fill('My shop'); await dialog(b).getByRole('button', { name: 'Delete everything' }).click(); await b.waitForURL('**/start'); },
  'deletes the shop and starts another': async (b: Page) => { await FIRST['deletes the shop'](b); await call(b, 'POST', '/shop'); await recipes(b, ['Pine candle']); },
  'opens the sample': async (b: Page) => { await call(b, 'POST', '/sample'); },
  'opens the sample and leaves it': async (b: Page) => { await call(b, 'POST', '/sample'); await call(b, 'POST', '/sample/clear'); },
};
type First = keyof typeof FIRST;
const REPLACED = 'This shop was replaced in another tab.'; const DELETED = 'This shop was deleted in another tab.'; const CLOSED = 'The sample shop was closed in another tab.';

interface Case { from: 'own' | 'sample' | 'none'; ready: (a: Page) => Promise<void>; go: (a: Page) => Promise<void>; ends: Partial<Record<First, (a: Page, before: Shop | null) => Promise<void>>> }

const refused = (why: string) => async (a: Page, before: Shop | null) => { await expect(a.getByRole('alert').filter({ hasText: why })).toBeVisible(); expect(await own(a)).toEqual(before); };
const askedAgain = (what: string) => async (a: Page, before: Shop | null) => { await expect(dialog(a).getByRole('alert')).toContainText(`Your shop changed just now, so nothing was ${what}. Look again.`); expect(await own(a)).toEqual(before); };

const addReady = async (a: Page) => { await a.goto('/shelf'); await press(a, 'Add a material'); await dialog(a).getByLabel('Name').fill('Lost wax'); await dialog(a).getByLabel('Kept in').selectOption('lb'); };
const addGo = (a: Page) => dialog(a).getByRole('button', { name: 'Save' }).click();
const added = async (a: Page, before: Shop | null) => { await expect(dialog(a)).toHaveCount(0); const now = await own(a); expect(has(now, 'Lost wax')).toBe(true); expect(now!.shop.mark).toBe(before!.shop.mark); expect(now!.items).toHaveLength(before!.items.length + 1); };
const notAdded = (why: string) => async (a: Page, before: Shop | null) => { await refused(why)(a, before); await expect(dialog(a).getByLabel('Name')).toHaveValue('Lost wax'); };
const intoSample = async (a: Page, before: Shop | null) => { await expect(dialog(a)).toHaveCount(0); const s = (await call(a, 'GET', '/state')).body as Shop; expect(s.shop.sample).toBe(true); expect(has(s, 'Lost wax')).toBe(true); expect(await own(a)).toEqual(before); };

const replaced = async (a: Page, before: Shop | null) => { await a.waitForURL('**/bench'); const now = await own(a); expect(now!.recipes).toHaveLength(5); expect(now!.shop.mark).not.toBe(before?.shop.mark); expect((await call(a, 'GET', '/state')).body).toEqual(now); };
const restoring = (from: Case['from'], page: string): Case => ({
  from, ready: async (a) => { await a.goto(page); await give(a); }, go: answer,
  ends: { 'saves something': askedAgain('replaced'), 'replaces the shop from a backup': askedAgain('replaced'), ...(from === 'none' ? {} : { 'deletes the shop': askedAgain('replaced'), 'deletes the shop and starts another': askedAgain('replaced') }), 'opens the sample': replaced, 'opens the sample and leaves it': replaced },
});

const inOwn = async (a: Page, before: Shop | null) => { await expect.poll(async () => (await call(a, 'GET', '/state')).body.shop?.sample).toBe(false); expect(await own(a)).toEqual(before); expect((await call(a, 'GET', '/state')).body).toEqual(before); };
const inNew = async (a: Page) => { await a.waitForURL('**/recipes/new'); const now = await own(a); expect(now).toMatchObject({ recipes: [], items: [] }); };
const inSample = async (a: Page, before: Shop | null) => { await a.waitForURL('**/bench'); expect((await call(a, 'GET', '/state')).body.shop.sample).toBe(true); expect(await own(a)).toEqual(before); };
const file = async (a: Page, before: Shop | null) => { await expect(a.getByText(/^Backup made on .*Check that the file is there/)).toBeVisible(); expect(await own(a)).toEqual(before); };

const CASES: Record<string, Case> = {
  'adds to its own shop': { from: 'own', ready: addReady, go: addGo, ends: {
    'saves something': added, 'replaces the shop from a backup': notAdded(REPLACED), 'deletes the shop': notAdded(DELETED), 'deletes the shop and starts another': notAdded(REPLACED), 'opens the sample': added, 'opens the sample and leaves it': added } },
  'saves a backup': { from: 'own', ready: async (a) => { await a.goto('/settings'); await expect(a.getByText('No backup saved yet.')).toBeVisible(); }, go: (a) => press(a, 'Save a backup'), ends: {
    'saves something': file, 'replaces the shop from a backup': refused(REPLACED), 'deletes the shop': refused(DELETED), 'deletes the shop and starts another': refused(REPLACED), 'opens the sample': file, 'opens the sample and leaves it': file } },
  'deletes its own shop': { from: 'own', ready: async (a) => { await a.goto('/settings'); await press(a, 'Delete shop'); await expect(dialog(a)).toContainText('My shop has 1 recipe and 0 sales.'); await dialog(a).getByLabel('Shop name').fill('My shop'); }, go: (a) => dialog(a).getByRole('button', { name: 'Delete everything' }).click(), ends: {
    'saves something': async (a, before) => { await askedAgain('deleted')(a, before); await dialog(a).getByRole('button', { name: 'Delete everything' }).click(); await a.waitForURL('**/start'); expect(await own(a)).toBeNull(); },
    'replaces the shop from a backup': refused(REPLACED), 'deletes the shop': refused(DELETED), 'deletes the shop and starts another': refused(REPLACED),
    'opens the sample': async (a) => { await a.waitForURL('**/start'); expect(await own(a)).toBeNull(); }, 'opens the sample and leaves it': async (a) => { await a.waitForURL('**/start'); expect(await own(a)).toBeNull(); } } },
  'opens a backup over its own shop': restoring('own', '/settings'),
  'opens a backup from the sample': restoring('sample', '/settings'),
  'opens a backup on the first page': restoring('none', '/start'),
  'adds to the sample': { from: 'sample', ready: addReady, go: addGo, ends: {
    'saves something': intoSample, 'replaces the shop from a backup': notAdded(CLOSED), 'deletes the shop': intoSample, 'deletes the shop and starts another': intoSample, 'opens the sample': intoSample, 'opens the sample and leaves it': notAdded(CLOSED) } },
  'leaves the sample': { from: 'sample', ready: async (a) => { await a.goto('/bench'); await expect(a.getByRole('button', { name: 'Back to my shop' })).toBeVisible(); }, go: (a) => press(a, 'Back to my shop'), ends: {
    'saves something': inOwn, 'replaces the shop from a backup': inOwn, 'deletes the shop': async (a) => { await a.waitForURL('**/start'); expect(await own(a)).toBeNull(); }, 'deletes the shop and starts another': inOwn, 'opens the sample': inOwn, 'opens the sample and leaves it': inOwn } },
  'opens the sample from the first page': { from: 'none', ready: async (a) => { await a.goto('/start'); await expect(a.getByText('Look around a sample shop')).toBeVisible(); }, go: (a) => press(a, 'Look around a sample shop'), ends: {
    'saves something': inSample, 'replaces the shop from a backup': inSample, 'opens the sample': inSample, 'opens the sample and leaves it': inSample } },
  'starts its own shop from the first page': { from: 'none', ready: async (a) => { await a.goto('/start'); await expect(a.getByText('Type one recipe')).toBeVisible(); }, go: (a) => press(a, 'Type one recipe'), ends: {
    'saves something': inOwn, 'replaces the shop from a backup': inOwn, 'opens the sample': inNew, 'opens the sample and leaves it': inNew } },
};

async function twoTabs(browser: Browser, from: Case['from']) {
  const { baseURL, viewport } = test.info().project.use; const context = await browser.newContext({ baseURL: baseURL!, viewport: viewport!, timezoneId: 'America/New_York' });
  const a = await context.newPage(); await a.addInitScript(() => { delete (window as { BroadcastChannel?: unknown }).BroadcastChannel; });
  const b = await context.newPage();
  if (from === 'none') { await a.goto('/start'); await b.goto('/start'); } else { await guest(b); await recipes(b, ['Fig candle']); await a.goto('/bench'); await expect(a.locator('main').getByText('Fig candle').first()).toBeVisible(); }
  if (from === 'sample') await call(a, 'POST', '/sample');
  return { context, a, b };
}

for (const [what, c] of Object.entries(CASES)) {
  test(`one tab ${what} after the other did something first`, async ({ browser }) => {
    test.setTimeout(150_000);
    for (const [first, ends] of Object.entries(c.ends) as [First, NonNullable<Case['ends'][First]>][]) {
      await test.step(`the other tab ${first}`, async () => {
        const { context, a, b } = await twoTabs(browser, c.from);
        await c.ready(a); await FIRST[first](b); const before = await own(b);
        await c.go(a); await ends(a, before);
        await context.close();
      });
    }
  });
}
