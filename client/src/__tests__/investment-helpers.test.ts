import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getInvestmentCurrentTotal,
  getInvestmentDisplayName,
  getInvestmentUnitPrice,
  isFixedIncomeSector,
  isManualPriceAsset,
  isPrincipalBasedFixedIncome,
  isPrincipalBasedFixedIncomeSector,
} from '@/lib/investment-helpers';
import {
  CREATE_INVESTMENT_SECTORS,
  INVESTMENT_SECTORS,
  VARIABLE_INCOME_SECTORS,
} from '@/lib/investment-sectors';

describe('investment-helpers', () => {
  it('classifies manual-price and principal-based fixed-income assets correctly', () => {
    expect(isManualPriceAsset({ type: 'STOCK' })).toBe(false);
    expect(isManualPriceAsset({ type: 'TREASURY' })).toBe(true);
    expect(isManualPriceAsset({ type: 'FIXED_INCOME' })).toBe(true);

    expect(isPrincipalBasedFixedIncome({ type: 'FIXED_INCOME', fixedIncomeType: 'CDB' })).toBe(true);
    expect(isPrincipalBasedFixedIncome({ type: 'FIXED_INCOME', fixedIncomeType: 'LCI' })).toBe(true);
    expect(isPrincipalBasedFixedIncome({ type: 'FIXED_INCOME', fixedIncomeType: 'LCA' })).toBe(true);
    expect(isPrincipalBasedFixedIncome({ type: 'FIXED_INCOME', fixedIncomeType: 'DEBENTURE' })).toBe(false);
    expect(isPrincipalBasedFixedIncome({ type: 'TREASURY', fixedIncomeType: null })).toBe(false);
    expect(isPrincipalBasedFixedIncome({ type: 'STOCK', fixedIncomeType: null })).toBe(false);
  });

  it('resolves display name priority: displayName > treasuryProductName > ticker', () => {
    expect(getInvestmentDisplayName({
      ticker: 'CDB-INTER',
      displayName: 'CDB Banco Inter',
      treasuryProductName: 'Ignored',
    })).toBe('CDB Banco Inter');

    expect(getInvestmentDisplayName({
      ticker: 'TESOURO-SELIC-2029',
      displayName: null,
      treasuryProductName: 'Tesouro Selic 2029',
    })).toBe('Tesouro Selic 2029');

    expect(getInvestmentDisplayName({
      ticker: 'ITUB3',
      displayName: null,
      treasuryProductName: null,
    })).toBe('ITUB3');
  });

  it('computes unit price and current total across STOCK, TREASURY, DEBENTURE, and CDB/LCI/LCA', () => {
    // STOCK uses live market quote
    expect(getInvestmentUnitPrice({
      type: 'STOCK',
      fixedIncomeType: null,
      currentValue: '999',
      quote: { currentPrice: 32.5, dailyChangePercent: 1.1 },
    })).toBe(32.5);
    expect(getInvestmentCurrentTotal({
      ticker: 'ITUB3',
      type: 'STOCK',
      fixedIncomeType: null,
      currentValue: null,
      position: { quantity: '10', averagePrice: '30' },
      quote: { currentPrice: 32.5, dailyChangePercent: 1.1 },
    })).toBe(325);

    // TREASURY and DEBENTURE multiply quantity by manual unit currentValue
    expect(getInvestmentUnitPrice({
      type: 'FIXED_INCOME',
      fixedIncomeType: 'DEBENTURE',
      currentValue: '1050.50',
      quote: null,
    })).toBe(1050.5);
    expect(getInvestmentCurrentTotal({
      ticker: 'PETR17',
      type: 'FIXED_INCOME',
      fixedIncomeType: 'DEBENTURE',
      currentValue: '1050.50',
      position: { quantity: '2', averagePrice: '1000' },
      quote: null,
    })).toBe(2101);

    // Principal-based CDB/LCI/LCA has no unit price and reads currentValue directly as total
    expect(getInvestmentUnitPrice({
      type: 'FIXED_INCOME',
      fixedIncomeType: 'CDB',
      currentValue: '5420.15',
      quote: null,
    })).toBeNull();
    expect(getInvestmentCurrentTotal({
      ticker: 'CDB-INTER',
      type: 'FIXED_INCOME',
      fixedIncomeType: 'CDB',
      currentValue: '5420.15',
      position: { quantity: '5000', averagePrice: '1' },
      quote: null,
    })).toBe(5420.15);

    // Zero position always returns 0 even if a manual currentValue is still set
    expect(getInvestmentCurrentTotal({
      ticker: 'CDB-INTER',
      type: 'FIXED_INCOME',
      fixedIncomeType: 'CDB',
      currentValue: '5420.15',
      position: { quantity: '0', averagePrice: '0' },
      quote: null,
    })).toBe(0);

    // Missing currentValue for held CDB returns null (unavailable, not zero)
    expect(getInvestmentCurrentTotal({
      ticker: 'CDB-INTER',
      type: 'FIXED_INCOME',
      fixedIncomeType: 'CDB',
      currentValue: null,
      position: { quantity: '5000', averagePrice: '1' },
      quote: null,
    })).toBeNull();
  });

  it('identifies fixed-income and principal-based fixed-income sectors', () => {
    expect(isFixedIncomeSector('Renda Fixa')).toBe(true);
    expect(isFixedIncomeSector('Renda Fixa — ETF')).toBe(true);
    expect(isFixedIncomeSector('Renda Fixa — CDB')).toBe(true);
    expect(isFixedIncomeSector('Bancos')).toBe(false);
    expect(isFixedIncomeSector(null)).toBe(false);

    expect(isPrincipalBasedFixedIncomeSector('Renda Fixa — CDB')).toBe(true);
    expect(isPrincipalBasedFixedIncomeSector('Renda Fixa — LCI')).toBe(true);
    expect(isPrincipalBasedFixedIncomeSector('Renda Fixa — LCA')).toBe(true);
    expect(isPrincipalBasedFixedIncomeSector('Renda Fixa — Debênture')).toBe(false);
    expect(isPrincipalBasedFixedIncomeSector('Renda Fixa — ETF')).toBe(false);
  });
});

describe('INVESTMENT_SECTORS server/client alignment', () => {
  it('stays strictly in sync with server/src/validators/investment-validator.ts', () => {
    const validatorSource = readFileSync(
      path.resolve(process.cwd(), '../server/src/validators/investment-validator.ts'),
      'utf8',
    );
    const match = validatorSource.match(/export const INVESTMENT_SECTORS = \[([\s\S]*?)\] as const;/);
    expect(match).not.toBeNull();

    const serverSectors = Array.from(match![1].matchAll(/'([^']+)'/g), (entry) => entry[1]);
    expect([...INVESTMENT_SECTORS]).toEqual(serverSectors);

    // Legacy generic labels are excluded from creation lists
    expect(CREATE_INVESTMENT_SECTORS).not.toContain('FIIs');
    expect(CREATE_INVESTMENT_SECTORS).not.toContain('Renda Fixa');
    expect(VARIABLE_INCOME_SECTORS.some((s) => s.startsWith('Renda Fixa'))).toBe(false);
  });
});
