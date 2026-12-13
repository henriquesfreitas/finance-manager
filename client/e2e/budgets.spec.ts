import { test, expect } from '@playwright/test';
import { API_BASE, CLIENT_ORIGIN, loginViaApi, resetDatabase } from './helpers';

test.beforeEach(async ({ page }) => {
  await resetDatabase();
  await loginViaApi(page);
  await page.addInitScript(() => {
    window.localStorage.setItem('finance-manager:budgets-language', 'en');
  });
});

test('creates and renames a budget, manages signed items, blocks non-empty deletion, and deletes when empty', async ({ page }) => {
  await page.goto('/budgets');
  await expect(page.getByRole('heading', { name: 'New budget' })).toBeVisible();

  // Create a budget
  await page.getByLabel('Budget name').fill('Trip');
  await page.getByRole('button', { name: 'Create budget' }).click();
  await expect(page.getByRole('heading', { name: 'Trip' })).toBeVisible({ timeout: 10_000 });

  // Rename the budget
  await page.getByRole('button', { name: 'Edit budget name' }).click();
  const editNameInput = page.locator('form').filter({ hasText: 'Save name' }).getByLabel('Budget name');
  await editNameInput.fill('Summer Trip');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Summer Trip' })).toBeVisible({ timeout: 10_000 });

  // Add a positive item and a negative adjustment; signed total includes unpaid items
  await page.getByLabel('Value (R$)').fill('150.50');
  await page.getByLabel('Description (optional)').fill('Hotel');
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Hotel')).toBeVisible({ timeout: 10_000 });

  await page.getByLabel('Value (R$)').fill('-25.50');
  await page.getByLabel('Description (optional)').fill('Cashback');
  await page.getByRole('button', { name: 'Add item' }).click();
  await expect(page.getByText('Cashback')).toBeVisible({ timeout: 10_000 });

  // Signed total = 150.50 - 25.50 = 125.00
  await expect(page.getByText(/125\.00/).first()).toBeVisible();

  // Delete budget button is hidden while items exist, and server enforces 409 on direct API call
  await expect(page.getByRole('button', { name: 'Delete budget' })).not.toBeVisible();
  const budgetsRes = await page.request.get(`${API_BASE}/api/budgets`);
  const budgets = (await budgetsRes.json()) as Array<{ id: string; name: string }>;
  const created = budgets.find((b) => b.name === 'Summer Trip');
  expect(created).toBeDefined();

  const blockedDelete = await page.request.delete(`${API_BASE}/api/budgets/${created!.id}`, {
    headers: { Origin: CLIENT_ORIGIN },
  });
  expect(blockedDelete.status()).toBe(409);

  // Remove both items, then delete the empty budget
  await page.getByRole('button', { name: 'Remove: Hotel' }).click();
  await expect(page.getByText('Hotel')).not.toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Remove: Cashback' }).click();
  await expect(page.getByText('Cashback')).not.toBeVisible({ timeout: 10_000 });

  const deleteBudgetBtn = page.getByRole('button', { name: 'Delete budget' });
  await expect(deleteBudgetBtn).toBeVisible();
  await deleteBudgetBtn.click();
  await expect(page.getByRole('heading', { name: 'Summer Trip' })).not.toBeVisible({ timeout: 10_000 });
});
