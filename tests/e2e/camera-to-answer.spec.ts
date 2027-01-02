import { join } from 'node:path';

import { expect, test } from '@playwright/test';

import { open, signIn } from './fixtures/app';

const photo = join(import.meta.dirname, 'fixtures/photos/shelf.jpg');
const receipt = join(import.meta.dirname, 'fixtures/photos/receipt.jpg');

test('from the camera to the answer', async ({ page, isMobile }) => {
  await signIn(page);

  await open(page, '/properties');
  await page.getByRole('button', { name: 'Add property' }).first().click();
  await page.getByRole('dialog').getByLabel('Name').fill('Hillside house');
  await page.getByRole('dialog').getByRole('button', { name: 'Add property' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  for (const name of ['Garage', 'Attic']) {
    await page.getByRole('button', { name: 'Add place', exact: true }).first().click();
    await page.getByRole('dialog').getByLabel('Name').fill(name);
    await page.getByRole('dialog').getByRole('button', { name: /^(Add|Add place|Save)$/ }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  }

  await open(page, '/capture');
  await page.locator('input[type=file][multiple]').first().setInputFiles(photo);
  await page.getByLabel(/Where do they go/).fill('Garage');
  await page.getByRole('button', { name: 'Find details' }).click();

  // The job worker reads the photo; one answer is still needed.
  // A phone lists what was found, and the question opens with a tap on its row.
  if (isMobile) await page.getByRole('button', { name: /Tap to answer/ }).click();
  await page.getByRole('button', { name: '3', exact: true }).click();
  await page.getByRole('button', { name: 'Add 2 ready items' }).click();
  await expect(page.getByText('Added 2 items')).toBeVisible();

  await open(page, '/search');
  await page.getByLabel('Search your things').fill('bulb');
  await page.getByLabel('Search your things').press('Enter');
  await expect(page.getByRole('region', { name: 'Best matches' }).getByRole('link', { name: /LED bulb/ })).toBeVisible();

  await open(page, '/ask');
  const composer = page.getByLabel('Ask a question, or say what happened');
  await composer.fill('Where are my bulbs?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByRole('article', { name: 'Answer' }).getByText('Your LED bulbs are in the Garage.')).toBeVisible();
  await page.getByRole('button', { name: 'I used one' }).click();
  await expect(page.getByText('Used one LED bulb')).toBeVisible();
  // The balance, and the movements behind it.
  await page.getByRole('link', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Where they are' }).getByRole('listitem')).toContainText(['Garage']);
  await expect(page.getByRole('region', { name: 'Where they are' }).getByRole('listitem').getByText('2', { exact: true })).toBeVisible();
  const history = page.getByRole('region', { name: 'History' });
  await expect(history.getByRole('listitem')).toContainText([/Used 1/, /Added 3/]);

  await open(page, '/ask');
  await composer.fill('Move the drill to the attic');
  await page.getByRole('button', { name: 'Send' }).click();
  const answer = page.getByRole('article', { name: 'Answer' }).last();
  await expect(answer.getByText('The drill is now in the Attic.')).toBeVisible();
  await expect(answer).toContainText(/Moved Cordless drill.*Attic/);
  await answer.getByRole('button', { name: 'Undo' }).click();
  await expect(answer.getByText(/^Undone/)).toBeVisible();

  // Both the move and its undoing are kept, and it is back where it was.
  await open(page, '/search');
  await page.getByLabel('Search your things').fill('drill');
  await page.getByLabel('Search your things').press('Enter');
  const drill = page.getByRole('region', { name: 'Best matches' }).getByRole('link', { name: /Cordless drill/ });
  await expect(drill).toContainText('Garage');
  await drill.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cordless drill' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'History' }).getByRole('listitem')).toContainText([/Moved back to Garage/, /Moved to Attic.*Undone/]);

  // A photo of a receipt is read as one, and adds the item with its purchase.
  await open(page, '/capture');
  await page.locator('input[type=file][multiple]').first().setInputFiles(receipt);
  await page.getByRole('button', { name: 'Find details' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Order from Northgate Hardware' })).toBeVisible();
  await page.getByRole('button', { name: 'Add 1 to inventory' }).click();
  await expect(page.getByRole('button', { name: 'Add 1 to inventory' })).toBeHidden();
  await open(page, '/search');
  await page.getByLabel('Search your things').fill('mallet');
  await page.getByLabel('Search your things').press('Enter');
  await expect(page.getByRole('region', { name: 'Best matches' }).getByRole('link', { name: /Rubber mallet/ })).toBeVisible();
});
