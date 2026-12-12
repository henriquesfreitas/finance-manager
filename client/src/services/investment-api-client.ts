import type {
  ArchivedInvestmentItem,
  FixedIncomeType,
  InvestmentListItem,
  InvestmentRecord,
  MarketQuote,
  TreasuryProduct,
} from '../types/investment';

/**
 * Base URL comes from the Vite env variable.
 * Falls back to localhost:3000 so tests / local dev work without a .env file.
 */
const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(
      (body as { error?: string }).error ?? `HTTP ${res.status}`,
    );
  }

  // 204 No Content — return empty object cast to T
  if (res.status === 204) return undefined as unknown as T;

  return res.json() as Promise<T>;
}

/**
 * Fetches all active investments enriched with computed position and live market quotes.
 * GET /api/investments
 */
export function fetchActiveInvestments(): Promise<InvestmentListItem[]> {
  return request<InvestmentListItem[]>('/api/investments');
}

/** Fetches active investment records and positions without waiting for market quotes. */
export function fetchActiveInvestmentRecords(): Promise<InvestmentListItem[]> {
  return request<InvestmentListItem[]>('/api/investments/active-data');
}

/** Fetches market quotes separately from the stored investment list. */
export function fetchActiveInvestmentQuotes(signal?: AbortSignal): Promise<Record<string, MarketQuote | null>> {
  return request<Record<string, MarketQuote | null>>('/api/investments/quotes', signal ? { signal } : {});
}

export interface HistoricalPricePoint {
  date: string;
  price: number;
}

export type PriceHistoryRange = '1D' | '5D' | '1M' | '6M' | 'YTD' | '1Y' | '5Y' | 'Max';

export function fetchInvestmentPriceHistory(
  investmentId: string,
  range: PriceHistoryRange,
): Promise<HistoricalPricePoint[]> {
  return request<HistoricalPricePoint[]>(`/api/investments/${investmentId}/price-history?range=${range}`);
}

/**
 * Fetches all archived investments with their final computed position.
 * GET /api/investments/archived
 */
export function fetchArchivedInvestments(): Promise<ArchivedInvestmentItem[]> {
  return request<ArchivedInvestmentItem[]>('/api/investments/archived');
}

/**
 * Creates a new investment by ticker and sector, returns the stored record.
 * POST /api/investments
 *
 * @example createInvestment('ITUB3', 'Bancos')
 */
export function createInvestment(ticker: string, sector: string): Promise<InvestmentRecord> {
  return request<InvestmentRecord>('/api/investments', {
    method: 'POST',
    body: JSON.stringify({ ticker, sector }),
  });
}

/**
 * Updates the sector of an existing investment.
 * PATCH /api/investments/:id/sector
 *
 * @example updateInvestmentSector('some-uuid', 'Tecnologia')
 */
export function updateInvestmentSector(id: string, sector: string): Promise<InvestmentRecord> {
  return request<InvestmentRecord>(`/api/investments/${id}/sector`, {
    method: 'PATCH',
    body: JSON.stringify({ sector }),
  });
}

/** Updates or clears the user-assigned ticker recommendation score. */
export function updateInvestmentRecommendation(
  id: string,
  recommendation: number | null,
): Promise<InvestmentRecord> {
  return request<InvestmentRecord>(`/api/investments/${id}/recommendation`, {
    method: 'PATCH',
    body: JSON.stringify({ recommendation }),
  });
}

/**
 * Soft-deletes an investment by setting its archivedAt timestamp.
 * PATCH /api/investments/:id/archive
 *
 * @example archiveInvestment('some-uuid')
 */
export function archiveInvestment(id: string): Promise<InvestmentRecord> {
  return request<InvestmentRecord>(`/api/investments/${id}/archive`, {
    method: 'PATCH',
  });
}

/**
 * Updates the target sell/buy prices and intended quantities for an investment.
 * Pass null for a field to clear it.
 * PATCH /api/investments/:id/target-prices
 *
 * @example updateTargetPrices('some-uuid', { targetSellPrice: 35.5, targetBuyPrice: 28.0 })
 */
export function updateTargetPrices(
  id: string,
  data: { targetSellPrice?: number | null; targetBuyPrice?: number | null; targetBuyQuantity?: number | null; targetSellQuantity?: number | null },
): Promise<InvestmentRecord> {
  return request<InvestmentRecord>(`/api/investments/${id}/target-prices`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

/**
 * Fetches the catalog of available Tesouro Direto products.
 * GET /api/treasury-products
 */
export function fetchTreasuryProducts(): Promise<TreasuryProduct[]> {
  return request<TreasuryProduct[]>('/api/treasury-products');
}

/**
 * Creates a new TREASURY investment from a treasury product catalog entry.
 * POST /api/investments (type: "TREASURY")
 *
 * @example createTreasuryInvestment('prod-uuid')
 */
export function createTreasuryInvestment(treasuryProductId: string): Promise<InvestmentRecord> {
  return request<InvestmentRecord>('/api/investments', {
    method: 'POST',
    body: JSON.stringify({ type: 'TREASURY', treasuryProductId }),
  });
}

/** Payload for creating a new FIXED_INCOME investment (CDB, LCI, LCA, Debênture). */
export interface CreateFixedIncomeInvestmentPayload {
  fixedIncomeType: FixedIncomeType;
  displayName: string;
  ticker?: string;
}

/**
 * Creates a new FIXED_INCOME investment (CDB, LCI, LCA, or Debênture).
 * POST /api/investments (type: "FIXED_INCOME")
 */
export function createFixedIncomeInvestment(
  payload: CreateFixedIncomeInvestmentPayload,
): Promise<InvestmentRecord> {
  return request<InvestmentRecord>('/api/investments', {
    method: 'POST',
    body: JSON.stringify({
      type: 'FIXED_INCOME',
      fixedIncomeType: payload.fixedIncomeType,
      displayName: payload.displayName,
      ...(payload.ticker ? { ticker: payload.ticker } : {}),
    }),
  });
}

/**
 * Updates the manually-entered current value of a non-STOCK investment.
 * Pass null to clear it (UI will show N/A).
 * PATCH /api/investments/:id/current-value
 *
 * @example updateCurrentValue('some-uuid', 30882.59)
 * @example updateCurrentValue('some-uuid', null)  // clears it
 */
export function updateCurrentValue(id: string, currentValue: number | null): Promise<InvestmentRecord> {
  return request<InvestmentRecord>(`/api/investments/${id}/current-value`, {
    method: 'PATCH',
    body: JSON.stringify({ currentValue }),
  });
}
