import { test, expect } from '@playwright/test';
import { loginViaApi, resetDatabase } from './helpers';

test.beforeEach(async ({ page }) => {
  await resetDatabase();
  await loginViaApi(page);
  await page.addInitScript(() => {
    window.localStorage.setItem('finance-manager:bills-language', 'en');
  });
});

test('adds expenses and received amounts, computes settlement, and resets settlement when bills change', async ({ page }) => {
  await page.goto('/bills-control');
  await expect(page.getByRole('heading', { name: 'Add a bill' })).toBeVisible();

  // Add an equal-split INTERNET bill paid by Henrique (R$ 100.00)
  await page.getByLabel('Amount (R$)').fill('100');
  await page.getByLabel('Type').selectOption('INTERNET');
  await page.getByLabel('Month').fill('2026-10');
  await page.getByLabel(/Who paid/).selectOption('HENRIQUE');
  await page.getByRole('button', { name: 'Add bill' }).click();

  const monthSection = page.locator('section section', {
    has: page.getByRole('heading', { name: 'October 2026' }),
  });
  await expect(monthSection).toBeVisible({ timeout: 10_000 });
  await expect(monthSection).toContainText('Amanda pays Henrique R$50.00 to balance paid bills.');

  // Mark settlement as paid and verify it persists across reload
  const settlementCheckbox = monthSection.getByRole('checkbox', { name: /october 2026 settlement paid/i });
  await settlementCheckbox.click();
  await expect(settlementCheckbox).toBeChecked({ timeout: 10_000 });
  await page.reload();
  await expect(
    page.locator('section section', { has: page.getByRole('heading', { name: 'October 2026' }) })
      .getByRole('checkbox', { name: /october 2026 settlement paid/i }),
  ).toBeChecked();

  // Adding a RECEIVED amount (R$ 20.00 received by Henrique) excludes it from expense total,
  // adjusts settlement to R$ 40.00, and resets the month's settlement-paid status
  await page.getByLabel('Amount (R$)').fill('20');
  await page.getByLabel('Type').selectOption('RECEIVED');
  await page.getByLabel(/Details/).fill('Cashback');
  await page.getByLabel('Month').fill('2026-10');
  await page.getByLabel(/Who received/).selectOption('HENRIQUE');
  await page.getByRole('button', { name: 'Add received amount' }).click();

  const updatedMonth = page.locator('section section', {
    has: page.getByRole('heading', { name: 'October 2026' }),
  });
  await expect(updatedMonth).toContainText('Amanda pays Henrique R$40.00 to balance paid bills.');
  await expect(
    updatedMonth.getByRole('checkbox', { name: /october 2026 settlement paid/i }),
  ).not.toBeChecked();
});

test('warns before adding a duplicate INTERNET bill in the same month', async ({ page }) => {
  await page.goto('/bills-control');

  await page.getByLabel('Amount (R$)').fill('120');
  await page.getByLabel('Type').selectOption('INTERNET');
  await page.getByLabel('Month').fill('2026-10');
  await page.getByRole('button', { name: 'Add bill' }).click();
  await expect(page.getByRole('heading', { name: 'October 2026' })).toBeVisible({ timeout: 10_000 });
  // Wait for the first submission's form reset to finish before entering the duplicate
  await expect(page.getByLabel('Amount (R$)')).toHaveValue('');

  // Attempt a second INTERNET bill in the same month
  await page.getByLabel('Amount (R$)').fill('130');
  await page.getByLabel('Type').selectOption('INTERNET');
  await page.getByLabel('Month').fill('2026-10');
  await page.getByRole('button', { name: 'Add bill' }).click();

  const alertDialog = page.getByRole('alertdialog');
  await expect(alertDialog).toBeVisible();
  await alertDialog.getByRole('button', { name: 'Add anyway' }).click();

  await expect(page.getByText('2 bills recorded')).toBeVisible({ timeout: 10_000 });
});
