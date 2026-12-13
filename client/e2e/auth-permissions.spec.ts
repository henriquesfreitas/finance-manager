import { test, expect } from '@playwright/test';
import {
  ADMIN_CREDENTIALS,
  AMANDA_PASSWORD,
  loginViaUi,
  resetDatabase,
} from './helpers';

test.beforeEach(async () => {
  await resetDatabase();
});

test('redirects unauthenticated visitors to /login with returnTo and allows public /news', async ({ page }) => {
  await page.goto('/bills-control');
  await expect(page).toHaveURL(/\/login\?returnTo=%2Fbills-control/);
  await expect(page.getByRole('heading', { name: 'Finance Manager' })).toBeVisible();

  // Public news page does not require authentication
  await page.goto('/news');
  await expect(page).toHaveURL(/\/news$/);
  await expect(page.getByRole('heading', { name: /news/i })).toBeVisible();
});

test('rejects invalid credentials and succeeds with valid login, surviving reload and clearing on logout', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username').fill(ADMIN_CREDENTIALS.username);
  await page.getByLabel('Password').fill('wrong-password-123');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('alert')).toContainText('Invalid credentials');

  await page.getByLabel('Password').fill(ADMIN_CREDENTIALS.password);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Finance Investment Manager' })).toBeVisible();

  // Reloading keeps the authenticated session cookie active
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Finance Investment Manager' })).toBeVisible();

  // Signing out clears the session and redirects back to /login
  await page.getByRole('button', { name: /sign out/i }).click();
  await expect(page).toHaveURL(/\/login/);

  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
});

test('restricts a BILLS_CONTROL-only user (amanda) away from investments and budgets', async ({ page }) => {
  test.skip(!AMANDA_PASSWORD, 'Set AMANDA_PASSWORD or E2E_AMANDA_PASSWORD to run restricted-user E2E test');

  await loginViaUi(page, { username: 'amanda', password: AMANDA_PASSWORD });

  await expect(page).toHaveURL(/\/bills-control/);
  await page.goto('/budgets');
  await expect(page).toHaveURL(/\/bills-control/);
});
