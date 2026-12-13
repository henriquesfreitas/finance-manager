import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { type Page, expect } from '@playwright/test';

/** Reads simple KEY=VALUE entries from server/.env when running local E2E tests. */
function loadServerEnv(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), '../server/.env');
  if (!existsSync(envPath)) return {};
  const result: Record<string, string> = {};
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const serverEnv = loadServerEnv();

export const API_BASE = process.env['E2E_API_BASE_URL'] ?? 'http://localhost:3000';
export const CLIENT_ORIGIN = process.env['E2E_CLIENT_ORIGIN'] ?? 'http://localhost:5173';

export const ADMIN_CREDENTIALS = {
  username: process.env['E2E_ADMIN_USERNAME'] ?? process.env['ADMIN_USERNAME'] ?? serverEnv['ADMIN_USERNAME'] ?? 'admin',
  password: process.env['E2E_ADMIN_PASSWORD'] ?? process.env['ADMIN_PASSWORD'] ?? serverEnv['ADMIN_PASSWORD'] ?? 'changeme123',
};

export const AMANDA_PASSWORD = process.env['E2E_AMANDA_PASSWORD'] ?? process.env['AMANDA_PASSWORD'] ?? serverEnv['AMANDA_PASSWORD'] ?? '';

/**
 * Clears mutable domain tables via the non-production reset endpoint.
 * Includes the trusted Origin header required by CSRF middleware.
 */
export async function resetDatabase(): Promise<void> {
  const res = await fetch(`${API_BASE}/api/test/reset`, {
    method: 'POST',
    headers: { Origin: CLIENT_ORIGIN },
  });
  if (!res.ok) {
    throw new Error(`DB reset failed: ${res.status} ${await res.text()}`);
  }
}

/** Logs in through the real /login UI form. */
export async function loginViaUi(
  page: Page,
  credentials = ADMIN_CREDENTIALS,
): Promise<void> {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Finance Manager' })).toBeVisible();
  await page.getByLabel('Username').fill(credentials.username);
  await page.getByLabel('Password').fill(credentials.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/**
 * Logs in via the API using Playwright's page request context so the
 * httpOnly session cookie is stored directly in the browser context.
 */
export async function loginViaApi(
  page: Page,
  credentials = ADMIN_CREDENTIALS,
): Promise<void> {
  const res = await page.request.post(`${API_BASE}/api/auth/login`, {
    headers: {
      Origin: CLIENT_ORIGIN,
      'Content-Type': 'application/json',
    },
    data: credentials,
  });
  if (!res.ok()) {
    throw new Error(`API login failed (${res.status()}): ${await res.text()}`);
  }
}

/** Seeds a stock investment using the authenticated browser context. */
export async function seedStockInvestment(
  page: Page,
  data: { ticker: string; sector: string },
): Promise<{ id: string; ticker: string }> {
  const res = await page.request.post(`${API_BASE}/api/investments`, {
    headers: {
      Origin: CLIENT_ORIGIN,
      'Content-Type': 'application/json',
    },
    data: { type: 'STOCK', ...data },
  });
  if (!res.ok()) {
    throw new Error(`Seed stock failed (${res.status()}): ${await res.text()}`);
  }
  return res.json() as Promise<{ id: string; ticker: string }>;
}

/** Seeds an order for an investment using the authenticated browser context. */
export async function seedOrder(
  page: Page,
  investmentId: string,
  data: {
    type: 'BUY' | 'SELL' | 'BONUS' | 'SPLIT';
    quantity: number;
    price: number;
    orderDate: string;
  },
): Promise<void> {
  const res = await page.request.post(`${API_BASE}/api/investments/${investmentId}/orders`, {
    headers: {
      Origin: CLIENT_ORIGIN,
      'Content-Type': 'application/json',
    },
    data,
  });
  if (!res.ok()) {
    throw new Error(`Seed order failed (${res.status()}): ${await res.text()}`);
  }
}

/** Logs in and opens the main Investments portfolio page. */
export async function gotoHomePage(page: Page): Promise<void> {
  await loginViaApi(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Finance Investment Manager' })).toBeVisible();
}
