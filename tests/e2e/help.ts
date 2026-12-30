import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page } from '@playwright/test';

export const sheet = (name: string): string => readFileSync(`tests/fixtures/${name}`, 'utf8');
export const answers = JSON.parse(sheet('expected.json')) as { sheets: Record<string, { name: string; makes: number; batch_cost: string; unit_cost: string }[]> };

/** The same rounding the app shows: two decimals, or four under ten cents. */
export const cash = (n: number): string => `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;

let people = 0;
export const newEmail = (): string => `maker${Date.now()}${people++}@example.com`;
export const PASSWORD = 'candle wax 42';

/** Calls the real API from inside the page, with the page's own cookie. */
export async function call<T = any>(page: Page, method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> {
  if (!page.url().startsWith('http')) await page.goto('/start');
  return page.evaluate(async ([m, p, b]) => {
    const d = new Date(); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = await fetch(`/api${p}`, { method: m as string, headers: { 'content-type': 'application/json', 'x-today': day }, ...(b === undefined ? {} : { body: JSON.stringify(b) }) });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, [method, path, body] as const);
}
export const day = (page: Page, back = 0): Promise<string> => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, back);

export async function guest(page: Page) { await page.goto('/start'); await call(page, 'POST', '/guest'); }
export async function account(page: Page): Promise<string> { await page.goto('/start'); const email = newEmail(); const r = await call(page, 'POST', '/signup', { email, password: PASSWORD }); expect(r.status).toBe(200); return email; }

const G = 453.59237 * 1e6; // one pound
/** Saves recipes straight through the API, for tests that start further in. */
export async function recipes(page: Page, names: string[], extra: Record<string, unknown> = {}): Promise<number[]> {
  const r = await call(page, 'POST', '/imports/recipes', {
    date: await day(page),
    materials: [{ key: 'wax', name: 'Soy wax', unit: 'lb', price: { cost: 30_000_000, qty: Math.round(10 * G) }, density: null }, { key: 'jar', name: 'Jar', unit: 'each', price: { cost: 36_000_000, qty: 24_000_000 }, density: null }],
    recipes: names.map((name) => ({ name, makes: 6, minutes: 45_000_000, price: 18_000_000, working: true, lines: [{ key: 'wax', amount: 3_000_000, unit: 'lb' }, { key: 'jar', amount: 6_000_000, unit: 'each' }], ...extra })),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.recipes;
}

export const phone = (page: Page): boolean => page.viewportSize()!.width < 1024;
export async function record(page: Page, what: RegExp) {
  await (phone(page) ? page.locator('.bottom') : page.locator('.pagehead')).getByRole('button', { name: 'Record' }).click();
  await page.getByRole('dialog').getByRole('button', { name: what }).click();
}
export const dialog = (page: Page): Locator => page.getByRole('dialog');

export async function noSideScroll(page: Page, where: string) {
  // The tape measures itself after a resize, so give it a moment to settle.
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: `${where} scrolls sideways`, timeout: 3000 }).toBeLessThanOrEqual(0);
}
/** Waits for anything still sliding or fading in, so checks and taps meet the finished page. */
export const settled = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
export async function axe(page: Page, where: string) {
  await settled(page);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const bad = r.violations.filter((v) => ['serious', 'critical', 'moderate'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.failureSummary?.split('\n')[1] ?? ''}`).join(' | ')}`);
  expect(bad, where).toEqual([]);
}

/** Puts text in as one change, the way a paste does. Typing thousands of rows through the test tool takes 20 seconds or more. */
export const put = (box: Locator, text: string) => box.evaluate((b, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(b, v); b.dispatchEvent(new Event('input', { bubbles: true })); }, text);
