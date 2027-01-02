// Signing in, and the few steps both journeys share.
import { expect, type Page } from '@playwright/test';

/** Through the test sign-in: the session cookie lands in the browser, as after OAuth. */
export async function signIn(page: Page): Promise<string> {
  // A new administrator is welcomed once, whenever the page gets round to it: put it off.
  const welcome = page.getByRole('dialog', { name: /^Welcome to/ });
  await page.addLocatorHandler(welcome, () => welcome.getByRole('button', { name: 'Later' }).click());
  const res = await page.request.post('/api/auth/test/login', { data: { email: process.env.E2E_ADMIN, role: 'admin', displayName: 'Sam Example' }, maxRedirects: 0 });
  const location = res.headers().location!;
  await page.goto(location);
  await expect(page).not.toHaveURL(/auth\/callback|login/);
  await expect(page.getByRole('main')).toBeVisible();
  return new URL(location).searchParams.get('token')!;
}

/**
 * Goes to a page inside the app, as a link does. A full load renews the session,
 * and a test can leave before that has finished, which loses it.
 */
export async function open(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState({}, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}
