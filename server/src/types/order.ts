import type { AssetType, FixedIncomeType, MarketQuote } from './investment.js';

/**
 * Types for the order domain (v2).
 * Orders are the source of truth for investment positions — quantity and
 * weighted average price are computed at query time from order history.
 */

/** Distinguishes a buy from a sell transaction. */
export type OrderType = 'BUY' | 'SELL' | 'BONUS' | 'SPLIT';

/**
 * Validated input for creating a new order.
 * Received from the client after Zod parsing.
 */
export interface CreateOrderInput {
  type: OrderType;
  /** Must be greater than 0 */
  quantity: number;
  /** Unit price, must be greater than 0 */
  price: number;
  /** ISO date string (YYYY-MM-DD); future dates are allowed after client confirmation */
  orderDate: string;
  /** Contracted rate at purchase time — for TREASURY and FIXED_INCOME orders (e.g. 6.5 or 100). Optional. */
  contractedRate?: number | null;
  /** Optional contract or B3 code (e.g. CDB52675207, PETR17). */
  code?: string | null;
  /** Optional maturity date per order tranche (YYYY-MM-DD). */
  maturityDate?: string | null;
  /**
   * Weighted average price (preço médio) at sell time — only relevant for SELL orders.
   * When omitted on create, the service auto-computes it from order history.
   * Null for BUY/BONUS/SPLIT.
   */
  averagePriceAtSell?: number | null;
}

/**
 * Validated input for updating an existing order.
 * All fields are optional — only supplied fields are changed.
 */
export interface UpdateOrderInput {
  type?: OrderType;
  /** Must be greater than 0 when provided */
  quantity?: number;
  /** Unit price, must be greater than 0 when provided */
  price?: number;
  /** ISO date string (YYYY-MM-DD) when provided */
  orderDate?: string;
  /** Contracted rate — pass null to clear it */
  contractedRate?: number | null;
  /** Contract or B3 code — pass null to clear it */
  code?: string | null;
  /** Maturity date (YYYY-MM-DD) — pass null to clear it */
  maturityDate?: string | null;
  /** Weighted average price snapshot at sell time — pass null to clear it */
  averagePriceAtSell?: number | null;
}

/**
 * Order as stored in the database, with all fields serialised for JSON.
 * Decimal fields (quantity, price) are represented as strings to avoid
 * floating-point drift.
 */
export interface OrderRecord {
  id: string;
  investmentId: string;
  type: OrderType;
  /** Serialised Decimal(18,8) string, e.g. "100.00000000" */
  quantity: string;
  /** Serialised Decimal(18,8) string, e.g. "28.35000000" */
  price: string;
  /** ISO date string (date only, no time component) */
  orderDate: string;
  /** Contracted rate at purchase time, e.g. "6.50". Null for STOCK orders or when not recorded. */
  contractedRate: string | null;
  /** Optional contract or B3 code, e.g. "CDB52675207". Null when not recorded. */
  code: string | null;
  /** Optional maturity date (YYYY-MM-DD). Null when not recorded. */
  maturityDate: string | null;
  /**
   * Weighted average price (preço médio) snapshot at the time this SELL order was created.
   * Null for BUY/BONUS/SPLIT orders and for historical SELL orders without a recorded PM.
   */
  averagePriceAtSell: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * OrderRecord enriched with the ticker symbol for display in global lists.
 */
export interface OrderWithTicker extends OrderRecord {
  ticker: string;
  sector: string | null;
}

/**
 * Computed position derived from a sequence of orders using the Brazilian
 * "preço médio ponderado" (weighted average price) method.
 * Both fields are Decimal strings to preserve precision.
 */
export interface ComputedPosition {
  /** Sum of all BUY quantities minus sum of all SELL quantities */
  quantity: string;
  /** Weighted average unit price; zero when quantity is zero */
  averagePrice: string;
}

/**
 * Investment record as returned by the v3 active-listing endpoint.
 * Extends the base record with a computed position and optional live quote.
 */
export interface EnrichedInvestment {
  id: string;
  ticker: string;
  type: AssetType;
  sector: string | null;
  archivedAt: string | null;
  targetSellPrice: string | null;
  targetBuyPrice: string | null;
  targetBuyQuantity?: string | null;
  targetSellQuantity?: string | null;
  recommendation: number | null;
  /** Manually-entered current value for non-STOCK assets. Null when not set. */
  currentValue: string | null;
  /** Human-readable name for FIXED_INCOME investments. Null for STOCK and TREASURY. */
  displayName: string | null;
  /** Subtype for FIXED_INCOME investments. Null for STOCK and TREASURY. */
  fixedIncomeType: FixedIncomeType | null;
  treasuryProductId: string | null;
  /** Full display name from the treasury product catalog; null for STOCK. */
  treasuryProductName: string | null;
  createdAt: string;
  updatedAt: string;
  /** Computed from order history at query time — never stored. */
  position: ComputedPosition;
  /** null for non-STOCK assets or when Yahoo Finance is unavailable. */
  quote: MarketQuote | null;
}

/**
 * Archived investment as returned by the archived-listing endpoint.
 * Includes the final computed position at the time of the query.
 */
export interface ArchivedInvestment {
  id: string;
  ticker: string;
  type: AssetType;
  sector: string | null;
  archivedAt: string | null;
  targetSellPrice: string | null;
  targetBuyPrice: string | null;
  targetBuyQuantity?: string | null;
  targetSellQuantity?: string | null;
  recommendation: number | null;
  currentValue: string | null;
  displayName: string | null;
  fixedIncomeType: FixedIncomeType | null;
  treasuryProductId: string | null;
  treasuryProductName: string | null;
  createdAt: string;
  updatedAt: string;
  /** Final position computed from all historical orders. */
  position: ComputedPosition;
}
