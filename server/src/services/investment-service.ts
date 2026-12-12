import type { PrismaClient } from '../generated/prisma/client.js';
import { fetchQuotes, resolveYahooSymbol } from './yahoo-finance-quote-service.js';
import { fetchRawPriceHistory, type PriceHistoryRange } from '../lib/yahoo-finance-wrapper.js';
import { createWeightedAverageCalculator } from './weighted-average-calculator.js';
import { FIXED_INCOME_SECTOR_BY_TYPE } from '../validators/investment-validator.js';
import type {
  AssetType,
  CreateInvestmentInput,
  CreateTreasuryInvestmentInput,
  CreateFixedIncomeInvestmentInput,
  FixedIncomeType,
  UpdateTargetPricesInput,
  UpdateInvestmentRecommendationInput,
  UpdateCurrentValueInput,
  InvestmentRecord,
  MarketQuote,
} from '../types/investment.js';
import type { EnrichedInvestment, ArchivedInvestment, ComputedPosition } from '../types/order.js';

const calculator = createWeightedAverageCalculator();

/** Minimal row shape accepted by toRecord. */
type InvestmentRow = {
  id: string;
  ticker: string;
  type: AssetType;
  sector: string | null;
  archivedAt: Date | null;
  targetSellPrice?: { toString(): string } | null;
  targetBuyPrice?: { toString(): string } | null;
  targetBuyQuantity?: { toString(): string } | null;
  targetSellQuantity?: { toString(): string } | null;
  recommendation?: number | null;
  currentValue?: { toString(): string } | null;
  displayName?: string | null;
  fixedIncomeType?: FixedIncomeType | null;
  treasuryProductId: string | null;
  treasuryProduct?: { name: string } | null;
  createdAt: Date;
  updatedAt: Date;
};

/** Shape returned by Prisma when fetching an investment with its orders. */
type InvestmentWithOrders = InvestmentRow & {
  orders: Array<{
    type: 'BUY' | 'SELL' | 'BONUS' | 'SPLIT';
    quantity: { toNumber(): number };
    price: { toNumber(): number };
  }>;
};

/** Shared query options: include orders in chronological order + treasury product name. */
const includeOrdersAndProduct = {
  orders: {
    orderBy: [
      { orderDate: 'asc' as const },
      { createdAt: 'asc' as const },
    ],
  },
  treasuryProduct: { select: { name: true } },
};

/** Converts a Prisma investment row to the plain InvestmentRecord shape. */
function toRecord(row: InvestmentRow): InvestmentRecord {
  return {
    id: row.id,
    ticker: row.ticker,
    type: row.type,
    sector: row.sector,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    targetSellPrice: row.targetSellPrice ? row.targetSellPrice.toString() : null,
    targetBuyPrice: row.targetBuyPrice ? row.targetBuyPrice.toString() : null,
    targetBuyQuantity: row.targetBuyQuantity ? row.targetBuyQuantity.toString() : null,
    targetSellQuantity: row.targetSellQuantity ? row.targetSellQuantity.toString() : null,
    recommendation: row.recommendation ?? null,
    currentValue: row.currentValue ? row.currentValue.toString() : null,
    displayName: row.displayName ?? null,
    fixedIncomeType: row.fixedIncomeType ?? null,
    treasuryProductId: row.treasuryProductId,
    treasuryProductName: row.treasuryProduct?.name ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Derives a deterministic URL-safe uppercase slug from fixedIncomeType + displayName
 * when the caller does not provide an explicit ticker (e.g. "CDB Banco Inter DI" -> "CDB-BANCO-INTER-DI").
 */
function slugifyFixedIncomeTicker(fixedIncomeType: FixedIncomeType, displayName: string): string {
  const normalized = displayName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '-');
  const base = trimDashes(normalized);

  const prefixed =
    base === fixedIncomeType || base.startsWith(`${fixedIncomeType}-`)
      ? base
      : base.length > 0
        ? `${fixedIncomeType}-${base}`
        : fixedIncomeType;

  return trimDashes(prefixed.slice(0, 40)) || fixedIncomeType;
}

/**
 * Strips leading/trailing '-' with a linear scan. A regex like /-+$/ backtracks
 * quadratically on long dash runs, and displayName is user-controlled input.
 */
function trimDashes(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value[start] === '-') start++;
  while (end > start && value[end - 1] === '-') end--;
  return value.slice(start, end);
}

/** Computes the position from order rows and serialises to Decimal strings. */
function computeSerializedPosition(orders: InvestmentWithOrders['orders']): ComputedPosition {
  const entries = orders.map((o) => ({
    type: o.type,
    quantity: o.quantity.toNumber(),
    price: o.price.toNumber(),
  }));
  const state = calculator.computePosition(entries);
  return {
    quantity: state.quantity.toFixed(8),
    averagePrice: state.averagePrice.toFixed(8),
  };
}

/**
 * Investment service (v3) — supports STOCK, TREASURY, and FIXED_INCOME asset types.
 * STOCK investments (including ETF Renda Fixa) use Yahoo Finance for live quotes.
 * TREASURY and FIXED_INCOME investments use a manually-entered currentValue instead.
 *
 * @example
 *   const svc = createInvestmentService(prisma);
 *   const investments = await svc.listActiveInvestments();
 */
export function createInvestmentService(db: PrismaClient) {
  return {
    /**
     * Creates a new STOCK investment with ticker and sector.
     * Throws with a 409-friendly message when the ticker already exists.
     */
    async createInvestment(data: CreateInvestmentInput): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { ticker: data.ticker } });
      if (existing) {
        throw new Error(`Ticker "${data.ticker}" is already registered`);
      }
      const record = await db.investment.create({
        data: { ticker: data.ticker, sector: data.sector, type: 'STOCK' },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Creates a new TREASURY investment from a treasury product catalog entry.
     * Uses the product's slug as the ticker (unique, URL-safe).
     * Sector is set to "Renda Fixa — Tesouro" automatically.
     * Throws 404 when product not found, 409 when already registered.
     */
    async createTreasuryInvestment(data: CreateTreasuryInvestmentInput): Promise<InvestmentRecord> {
      const product = await db.treasuryProduct.findUnique({
        where: { id: data.treasuryProductId },
      });
      if (!product) {
        throw new Error(`Treasury product with id "${data.treasuryProductId}" not found`);
      }
      const existing = await db.investment.findUnique({ where: { ticker: product.slug } });
      if (existing) {
        throw new Error(`"${product.name}" is already registered`);
      }
      const record = await db.investment.create({
        data: {
          ticker: product.slug,
          sector: 'Renda Fixa — Tesouro',
          type: 'TREASURY',
          treasuryProductId: product.id,
        },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Creates a new FIXED_INCOME investment (CDB, LCI, LCA, Debênture).
     * Uses caller-supplied ticker or derives a deterministic slug from fixedIncomeType + displayName.
     * Throws 409-friendly error when the derived/provided ticker is already registered.
     */
    async createFixedIncomeInvestment(
      data: CreateFixedIncomeInvestmentInput,
    ): Promise<InvestmentRecord> {
      const ticker = data.ticker
        ? data.ticker.trim().toUpperCase()
        : slugifyFixedIncomeTicker(data.fixedIncomeType, data.displayName);

      const existing = await db.investment.findUnique({ where: { ticker } });
      if (existing) {
        throw new Error(`"${data.displayName}" (${ticker}) is already registered`);
      }

      const record = await db.investment.create({
        data: {
          ticker,
          displayName: data.displayName,
          fixedIncomeType: data.fixedIncomeType,
          type: 'FIXED_INCOME',
          sector: FIXED_INCOME_SECTOR_BY_TYPE[data.fixedIncomeType],
        },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Returns all active (non-archived) investments enriched with computed
     * positions. STOCK investments get live Yahoo Finance quotes;
     * TREASURY and FIXED_INCOME investments get null quotes (they use currentValue instead).
     */
    async listActiveInvestments(): Promise<EnrichedInvestment[]> {
      const rows = await db.investment.findMany({
        where: { archivedAt: null },
        include: includeOrdersAndProduct,
        orderBy: { createdAt: 'asc' },
      });
      if (rows.length === 0) return [];

      // Only fetch quotes for STOCK investments — non-STOCK assets have no Yahoo ticker.
      const stockTickers = rows
        .filter((r) => r.type === 'STOCK')
        .map((r) => r.ticker);

      const quoteMap = stockTickers.length > 0
        ? await fetchQuotes(stockTickers)
        : new Map();

      return rows.map((row) => ({
        ...toRecord(row),
        position: computeSerializedPosition(row.orders),
        quote: row.type === 'STOCK' ? (quoteMap.get(row.ticker) ?? null) : null,
      }));
    },

    /** Returns active investments and computed positions without waiting for market quotes. */
    async listActiveInvestmentRecords(): Promise<EnrichedInvestment[]> {
      const rows = await db.investment.findMany({
        where: { archivedAt: null },
        include: includeOrdersAndProduct,
        orderBy: { createdAt: 'asc' },
      });
      return rows.map((row) => ({
        ...toRecord(row),
        position: computeSerializedPosition(row.orders),
        quote: null,
      }));
    },

    /** Fetches quotes separately so the portfolio can render its tickers first. */
    async listActiveInvestmentQuotes(): Promise<Record<string, MarketQuote | null>> {
      const rows = await db.investment.findMany({
        where: { archivedAt: null, type: 'STOCK' },
        select: { ticker: true },
      });
      const quotes = rows.length > 0 ? await fetchQuotes(rows.map((row) => row.ticker)) : new Map();
      return Object.fromEntries(quotes);
    },

    /** Fetches a year's daily closing prices for a stock investment. */
    async getPriceHistory(id: string, range: PriceHistoryRange = '1Y') {
      const investment = await db.investment.findUnique({ where: { id }, select: { ticker: true, type: true } });
      if (!investment) throw new Error(`Investment with id "${id}" not found`);
      if (investment.type !== 'STOCK') return [];
      return fetchRawPriceHistory(resolveYahooSymbol(investment.ticker), range);
    },

    /**
     * Returns all archived investments with their final computed position.
     * No live quote is fetched for any type — archived investments are read-only.
     */
    async listArchivedInvestments(): Promise<ArchivedInvestment[]> {
      const rows = await db.investment.findMany({
        where: { archivedAt: { not: null } },
        include: includeOrdersAndProduct,
        orderBy: { archivedAt: 'desc' },
      });

      return rows.map((row) => ({
        ...toRecord(row),
        position: computeSerializedPosition(row.orders),
      }));
    },

    /**
     * Soft-deletes an investment by setting archivedAt to the current timestamp.
     * Throws 404 when the investment does not exist, 409 when already archived.
     */
    async archiveInvestment(id: string): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Investment with id "${id}" not found`);
      }
      if (existing.archivedAt !== null) {
        throw new Error(`Investment "${existing.ticker}" is already archived`);
      }
      const record = await db.investment.update({
        where: { id },
        data: { archivedAt: new Date() },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Updates the sector of an existing investment.
     * Throws 404 when the investment does not exist.
     */
    async updateSector(id: string, sector: string): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Investment with id "${id}" not found`);
      }
      const record = await db.investment.update({
        where: { id },
        data: { sector },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Updates target sell/buy prices and/or intended quantities of an existing investment.
     * Pass null for a field to explicitly clear it.
     * Throws 404 when the investment does not exist.
     *
     * @example
     *   await svc.updateTargetPrices('uuid', { targetSellPrice: 35.5, targetBuyPrice: null });
     */
    async updateTargetPrices(id: string, data: UpdateTargetPricesInput): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Investment with id "${id}" not found`);
      }
      const record = await db.investment.update({
        where: { id },
        data: {
          ...(data.targetSellPrice !== undefined && { targetSellPrice: data.targetSellPrice }),
          ...(data.targetBuyPrice !== undefined && { targetBuyPrice: data.targetBuyPrice }),
          ...(data.targetBuyQuantity !== undefined && { targetBuyQuantity: data.targetBuyQuantity }),
          ...(data.targetSellQuantity !== undefined && { targetSellQuantity: data.targetSellQuantity }),
        },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /** Updates or clears the user-assigned 1–5 recommendation score. */
    async updateRecommendation(id: string, data: UpdateInvestmentRecommendationInput): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Investment with id "${id}" not found`);
      }
      const record = await db.investment.update({
        where: { id },
        data: { recommendation: data.recommendation },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },

    /**
     * Updates the manually-entered current value of a non-STOCK investment.
     * Pass null to clear the value (UI will show N/A).
     * Throws 404 when the investment does not exist.
     *
     * @example
     *   await svc.updateCurrentValue('uuid', { currentValue: 30882.59 });
     *   await svc.updateCurrentValue('uuid', { currentValue: null }); // clears it
     */
    async updateCurrentValue(id: string, data: UpdateCurrentValueInput): Promise<InvestmentRecord> {
      const existing = await db.investment.findUnique({ where: { id } });
      if (!existing) {
        throw new Error(`Investment with id "${id}" not found`);
      }
      const record = await db.investment.update({
        where: { id },
        data: { currentValue: data.currentValue },
        include: { treasuryProduct: { select: { name: true } } },
      });
      return toRecord(record);
    },
  };
}

export type InvestmentService = ReturnType<typeof createInvestmentService>;
