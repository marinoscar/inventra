// Run through `run.mjs`, which starts the application for one project at a time.
import { defineConfig, devices } from '@playwright/test';

const chromium = process.env.E2E_CHROMIUM ? { launchOptions: { executablePath: process.env.E2E_CHROMIUM } } : {};

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  // One household, one deployment-wide AI switch: in order, one at a time.
  workers: 1,
  // A failure is a failure: nothing is tried again.
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  outputDir: `test-results/${process.env.E2E_PROJECT ?? 'all'}`,
  use: {
    baseURL: process.env.E2E_ORIGIN,
    colorScheme: 'dark',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    ...chromium,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
});
