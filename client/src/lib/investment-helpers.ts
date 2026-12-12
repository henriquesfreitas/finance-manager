import { calculateCurrentTotal } from './investment-calculator';
import type {
  AssetType,
  ComputedPosition,
  FixedIncomeType,
  MarketQuote,
} from '../types/investment';

type InvestmentIdentity = {
  ticker: string;
  type: AssetType;
  displayName?: string | null;
  fixedIncomeType?: FixedIncomeType | null;
  treasuryProductName?: string | null;
};

type InvestmentValuationTarget = InvestmentIdentity & {
  currentValue: string | null;
  position: ComputedPosition;
  quote: MarketQuote | null;
};

/**
 * Returns true for assets whose current price/value is entered manually
 * rather than fetched from Yahoo Finance (Tesouro Direto and Fixed Income).
 */
export function isManualPriceAsset(inv: Pick<InvestmentIdentity, 'type'>): boolean {
  return inv.type === 'TREASURY' || inv.type === 'FIXED_INCOME';
}

/**
 * Returns true for grouped fixed-income titles (CDB, LCI, LCA) that track
 * principal (quantity = R$, price = 1 on BUY) and store total current value
 * directly in Investment.currentValue.
 */
export function isPrincipalBasedFixedIncome(
  inv: Pick<InvestmentIdentity, 'type' | 'fixedIncomeType'>,
): boolean {
  return (
    inv.type === 'FIXED_INCOME' &&
    (inv.fixedIncomeType === 'CDB' ||
      inv.fixedIncomeType === 'LCI' ||
      inv.fixedIncomeType === 'LCA')
  );
}

/** Returns the best human-readable display name for an investment. */
export function getInvestmentDisplayName(inv: Pick<InvestmentIdentity, 'ticker' | 'displayName' | 'treasuryProductName'>): string {
  return inv.displayName ?? inv.treasuryProductName ?? inv.ticker;
}

/**
 * Resolves the unit price of an investment.
 * - Principal-based fixed income (CDB/LCI/LCA): null (no unit price concept).
 * - TREASURY and DEBENTURE: manually entered unit currentValue (or null).
 * - STOCK (including ETF Renda Fixa): live Yahoo quote currentPrice (or null).
 */
export function getInvestmentUnitPrice(
  inv: Pick<InvestmentValuationTarget, 'type' | 'fixedIncomeType' | 'currentValue' | 'quote'>,
): number | null {
  if (isPrincipalBasedFixedIncome(inv)) return null;
  if (isManualPriceAsset(inv)) {
    return inv.currentValue !== null ? Number(inv.currentValue) : null;
  }
  return inv.quote?.currentPrice ?? null;
}

/**
 * Resolves the total current market value of a position.
 * - Zero position returns 0.
 * - Principal-based fixed income (CDB/LCI/LCA) reads Investment.currentValue directly as the total.
 * - Other assets compute quantity × unit price.
 */
export function getInvestmentCurrentTotal(inv: InvestmentValuationTarget): number | null {
  const quantity = Number(inv.position.quantity);
  if (quantity === 0) return 0;
  if (isPrincipalBasedFixedIncome(inv)) {
    return inv.currentValue !== null ? Number(inv.currentValue) : null;
  }
  return calculateCurrentTotal(quantity, getInvestmentUnitPrice(inv));
}

/** Returns true for legacy 'Renda Fixa' and all 'Renda Fixa — *' sub-sectors. */
export function isFixedIncomeSector(sector: string | null | undefined): boolean {
  return sector === 'Renda Fixa' || sector?.startsWith('Renda Fixa — ') === true;
}

/** Returns true for principal-based fixed-income sectors (CDB, LCI, LCA). */
export function isPrincipalBasedFixedIncomeSector(sector: string | null | undefined): boolean {
  return (
    sector === 'Renda Fixa — CDB' ||
    sector === 'Renda Fixa — LCI' ||
    sector === 'Renda Fixa — LCA'
  );
}
