-- AlterEnum
ALTER TYPE "AssetType" ADD VALUE 'FIXED_INCOME';

-- CreateEnum
CREATE TYPE "FixedIncomeType" AS ENUM ('CDB', 'LCI', 'LCA', 'DEBENTURE');

-- AlterTable
ALTER TABLE "investments"
  ADD COLUMN "displayName" VARCHAR(120),
  ADD COLUMN "fixedIncomeType" "FixedIncomeType";

-- AlterTable
ALTER TABLE "orders"
  ADD COLUMN "code" VARCHAR(50),
  ADD COLUMN "maturityDate" DATE;

-- Migrate existing TREASURY investments to the dedicated Tesouro sub-sector
UPDATE "investments"
SET "sector" = 'Renda Fixa — Tesouro'
WHERE "type" = 'TREASURY'
  AND ("sector" IS NULL OR "sector" = 'Renda Fixa');

-- Migrate known fixed-income ETF / FI-Infra tickers from generic ETFs to Renda Fixa — ETF
UPDATE "investments"
SET "sector" = 'Renda Fixa — ETF'
WHERE "type" = 'STOCK'
  AND "sector" = 'ETFs'
  AND "ticker" IN (
    'AUPO11', 'B5P211', 'CDIB11', 'DEBB11', 'GPCA11', 'IB5M11', 'IFRA11',
    'IMAB11', 'JURO11', 'KDIF11', 'LFTB11', 'LFTS11', 'LLFT11', 'PACB11'
  );
