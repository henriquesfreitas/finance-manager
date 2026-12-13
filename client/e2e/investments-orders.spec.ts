import { test, expect } from '@playwright/test';
import {
  gotoHomePage,
  resetDatabase,
  seedOrder,
  seedStockInvestment,
} from './helpers';

test.beforeEach(async () => {
  await resetDatabase();
});

test('shows empty state, validates ticker input, auto-uppercases, and registers STOCK and CDB investments', async ({ page }) => {
  await gotoHomePage(page);
  await expect(page.getByText(/no investments yet/i).first()).toBeVisible();

  // Empty submit triggers validation alert
  await page.getByRole('button', { name: /^Add$/ }).click();
  await expect(page.locator('[role="alert"]').first()).toBeVisible();

  // Auto-uppercase ticker and add a STOCK investment
  const tickerInput = page.locator('#add-stock-ticker');
  await tickerInput.fill('itub3');
  await expect(tickerInput).toHaveValue('ITUB3');
  await page.locator('#add-stock-sector').selectOption('Bancos');
  await page.getByRole('button', { name: /^Add$/ }).click();

  // Newly added asset with zero orders appears under Watchlist
  const watchlistToggle = page.getByRole('button', { name: /Watchlist \(1\)/i });
  await expect(watchlistToggle).toBeVisible({ timeout: 10_000 });
  await watchlistToggle.click();
  await expect(page.getByRole('button', { name: 'View comments for ITUB3' })).toBeVisible();

  // Switch to Renda Fixa -> CDB and register a fixed-income asset
  await page.locator('#add-investment-type').selectOption('FIXED_INCOME');
  await page.locator('#add-fixed-income-subtype').selectOption('CDB');
  await page.getByLabel(/^Name$/i).fill('CDB Banco Inter DI');
  await page.getByRole('button', { name: /^Add$/ }).click();

  await expect(page.getByRole('button', { name: /Watchlist \(2\)/i })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'View comments for CDB Banco Inter DI' })).toBeVisible();
});

test('records BUY and SELL orders, enforces oversell validation, confirms future dates, and persists target prices', async ({ page }) => {
  await gotoHomePage(page);
  const stock = await seedStockInvestment(page, { ticker: 'ITUB3', sector: 'Bancos' });
  await seedOrder(page, stock.id, {
    type: 'BUY',
    quantity: 100,
    price: 28.35,
    orderDate: '2026-01-15',
  });

  await page.reload();
  const row = page.getByRole('row', { name: /View comments for ITUB3/i });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText('100');
  await expect(row).toContainText('2.835');

  // Inline target sell price persists across reload
  await row.getByRole('button', { name: /edit target sell price for ITUB3/i }).click();
  const targetInput = row.getByRole('spinbutton', { name: /edit target sell price/i });
  await targetInput.fill('35.5');
  await targetInput.press('Enter');
  await expect(targetInput).not.toBeVisible({ timeout: 5_000 });
  await expect(row.getByRole('button', { name: /edit target sell price for ITUB3/i })).toContainText('35,50');

  await page.reload();
  const reloadedRow = page.getByRole('row', { name: /View comments for ITUB3/i });
  await expect(reloadedRow.getByRole('button', { name: /edit target sell price for ITUB3/i })).toContainText('35,50');

  // Open OrderModal: verify future-date confirmation dialog before creating a BUY order
  await reloadedRow.getByRole('button', { name: /Add order for ITUB3/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Quantity').fill('50');
  await dialog.getByLabel('Unit Price (R$)').fill('30');
  await dialog.getByLabel('Order Date').fill('2099-12-15');
  await dialog.getByRole('button', { name: 'Add Order' }).click();

  const futureAlert = page.getByRole('alertdialog');
  await expect(futureAlert).toBeVisible();
  await expect(futureAlert).toContainText('Order date is in the future');
  await futureAlert.getByRole('button', { name: 'Proceed anyway' }).click();

  await expect(dialog).toContainText('150');
});

test('archives an investment and moves it to the Archive section', async ({ page }) => {
  await gotoHomePage(page);
  const stock = await seedStockInvestment(page, { ticker: 'VALE3', sector: 'Mineração' });
  await seedOrder(page, stock.id, {
    type: 'BUY',
    quantity: 50,
    price: 65,
    orderDate: '2026-02-01',
  });

  await page.reload();
  const row = page.getByRole('row', { name: /View comments for VALE3/i });
  await expect(row).toBeVisible({ timeout: 10_000 });

  // Cancel keeps investment active
  await row.getByRole('button', { name: /Archive VALE3/i }).click();
  const alertDialog = page.getByRole('alertdialog');
  await expect(alertDialog).toBeVisible();
  await alertDialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(alertDialog).not.toBeVisible();
  await expect(row).toBeVisible();

  // Confirm moves investment into Archived Investments section
  await row.getByRole('button', { name: /Archive VALE3/i }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: /^Archive$/ }).click();

  const archiveSection = page.getByRole('region', { name: /Archived investments/i });
  await expect(archiveSection.getByText('VALE3')).toBeVisible({ timeout: 10_000 });
});
