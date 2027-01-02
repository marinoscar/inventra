// Adding, finding and using never depend on AI: the same app with it switched off.
import { expect, test } from '@playwright/test';

import { open, signIn } from './fixtures/app';

test('add by hand, find and use with AI off', async ({ page }) => {
  const token = await signIn(page);
  const headers = { authorization: `Bearer ${token}` };
  const off = await page.request.put('/api/admin/ai/config', {
    headers,
    data: { enabled: false, keyPolicy: 'byok', logPromptContent: false, defaults: { allowBackgroundRuns: true }, providers: { recorded: { enabled: true } } },
  });
  expect(off.ok(), await off.text()).toBeTruthy();

  // A full load, as the next visit would be: the app asks whether AI is on when it starts.
  await page.goto('/capture');
  await expect(page.getByText('AI is off, so photos cannot be looked at.')).toBeVisible();

  await open(page, '/inventory/new');
  await page.getByRole('button', { name: 'Something I count' }).click();
  await page.getByLabel('Name').fill('AA battery');
  await page.getByRole('combobox', { name: 'Category' }).click();
  await page.getByRole('option', { name: 'Batteries' }).click();
  await page.getByLabel('How many').fill('4');
  await page.getByRole('button', { name: 'Add item', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'AA battery' })).toBeVisible();

  await open(page, '/search');
  await page.getByLabel('Search your things').fill('battery');
  await page.getByLabel('Search your things').press('Enter');
  await page.getByRole('region', { name: 'Best matches' }).getByRole('link', { name: /AA battery/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'AA battery' })).toBeVisible();
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Use/ }).click();
  await expect(page.getByRole('region', { name: 'History' }).getByRole('listitem')).toContainText([/Used 1/, /Added 4/]);
});
