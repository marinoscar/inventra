// Draws the mocks: node docs/images/mock/src/render.mjs [name ...]
// Needs Playwright with Chromium on the machine; it is not a dependency of the app.
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCREENS } from './screens.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const out = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SCREENS);
const browser = await chromium.launch();
await Promise.all(names.map(async (name) => {
  const width = name.startsWith('phone-') ? 390 : 1440;
  const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: 2 });
  await page.setContent(SCREENS[name]);
  await page.evaluate(() => document.fonts.ready);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 0) console.error(`${name}: ${wide}px too wide`);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
}));
await browser.close();
console.log(`${names.length} mocks drawn`);
