/**
 * TypeScript types for investments on the frontend (v3).
 * Mirror the shapes the server returns over the API.
 */

/** Discriminates between equity/stock assets, government bonds, and private fixed-income assets. */
export type AssetType = 'STOCK' | 'TREASURY' | 'FIXED_INCOME';

/** Subtype for private fixed-income investments (type = FIXED_INCOME). */
export type FixedIncomeType = 'CDB' | 'LCI' | 'LCA' | 'DEBENTURE';

/** Live market data from Yahoo Finance, null when unavailable. */
export interface MarketQuote {
  currentPrice: number;
  dailyChangePercent: number;
  fundamentals?: {
    pl: number | null;
    pvp: number | null;
    roe: number | null;
    dividendYield: number | null;
    netDebtToEbitda: number | null;
  };
}

/** Computed position derived from order history (never stored). */
export interface ComputedPosition {
  /** Decimal string, e.g. "100.50000000" */
  quantity: string;
  /** Decimal string, e.g. "28.35000000" */
  averagePrice: string;
}

/**
 * Raw investment record as returned by POST /api/investments
 * and PATCH /api/investments/:id/archive.
 */
export interface InvestmentRecord {
  id: string;
  ticker: string;
  /** Asset class. STOCK for equities/ETFs, TREASURY for Tesouro Direto, FIXED_INCOME for CDB/LCI/LCA/Debênture. */
  type: AssetType;
  /** Investment sector (e.g. "Bancos", "Energia Elétrica"). Nullable for legacy rows. */
  sector: string | null;
  archivedAt: string | null;
  /** User-defined sell target price as a Decimal string. Null when not set. */
  targetSellPrice: string | null;
  /** User-defined buy target price as a Decimal string. Null when not set. */
  targetBuyPrice: string | null;
  /** User-defined quantity intended for the next buy. Null when not set. */
  targetBuyQuantity: string | null;
  /** User-defined quantity intended for the next sell. Null when not set. */
  targetSellQuantity: string | null;
  /** User-assigned recommendation from 1 (lowest) to 5 (best), or null. */
  recommendation: number | null;
  /**
   * Manually-entered current value for non-STOCK assets (Tesouro Direto and Fixed Income).
   * For TREASURY and DEBENTURE this is the unit price; for CDB/LCI/LCA it is the total current value.
   * Null when not set — UI shows N/A.
   */
  currentValue: string | null;
  /** Human-readable name for FIXED_INCOME investments (e.g. "CDB Banco Inter DI"). */
  displayName?: string | null;
  /** Subtype for FIXED_INCOME investments. Null for STOCK and TREASURY. */
  fixedIncomeType?: FixedIncomeType | null;
  /** FK to treasury_products; only set when type = TREASURY. */
  treasuryProductId: string | null;
  /** Full display name from the treasury product catalog. Null for STOCK investments. */
  treasuryProductName: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Active investment enriched with computed position + live market quote.
 * Returned by GET /api/investments.
 */
export interface InvestmentListItem extends InvestmentRecord {
  position: ComputedPosition;
  /** null for non-STOCK assets or when Yahoo Finance is unavailable. */
  quote: MarketQuote | null;
}

/**
 * Archived investment with its final computed position.
 * archivedAt is guaranteed non-null.
 * Returned by GET /api/investments/archived.
 */
export interface ArchivedInvestmentItem extends InvestmentRecord {
  archivedAt: string; // non-null for archived items
  position: ComputedPosition;
}

/** Calculated fields derived on the frontend — never stored. */
export interface CalculatedFields {
  totalInvested: number;
  currentTotal: number | null;
  profit: number | null;
  totalVariation: number | null;
}

/**
 * Treasury product from the catalog, used to populate the add-investment dropdown.
 * Returned by GET /api/treasury-products.
 */
export interface TreasuryProduct {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}
