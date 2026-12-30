import { defineConfig } from '@playwright/test';

const PORT = 4381;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const desk = { viewport: { width: 1440, height: 900 } };

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 7_000 },
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${PORT}`, timezoneId: 'America/New_York', locale: 'en-US', trace: 'off', screenshot: 'only-on-failure', acceptDownloads: true },
  projects: [
    { name: 'desk', use: desk, testIgnore: /tour/ },
    { name: 'phone', use: phone, testIgnore: /tour|speed/ },
    // Only takes pictures for a person to look at: npx playwright test --project=tour
    { name: 'tour', use: desk, testMatch: /tour/ },
  ],
  webServer: [
    { command: `node scripts/serve.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false, timeout: 20_000 },
    // The same files built for a folder, the way GitHub Pages serves them.
    { command: `node scripts/serve.mjs ${PORT + 2} dist-pages /benchtally/`, url: `http://127.0.0.1:${PORT + 2}/benchtally/`, reuseExistingServer: false, timeout: 20_000 },
  ],
});
