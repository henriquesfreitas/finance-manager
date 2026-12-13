CREATE TYPE "PromotionStore" AS ENUM ('AMAZON_BR', 'MAGALU', 'OTHER');

CREATE TYPE "PromotionStatus" AS ENUM ('ACTIVE', 'BOUGHT', 'ARCHIVED');

CREATE TYPE "PromotionFetchStatus" AS ENUM ('NEVER_CHECKED', 'OK', 'OUT_OF_STOCK', 'BLOCKED', 'ERROR');

CREATE TABLE "promotion_watches" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "store" "PromotionStore" NOT NULL DEFAULT 'OTHER',
    "externalId" VARCHAR(100),
    "targetPrice" DECIMAL(18,2) NOT NULL,
    "currentPrice" DECIMAL(18,2),
    "lowestPrice" DECIMAL(18,2),
    "lowestPriceAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "lastFetchStatus" "PromotionFetchStatus" NOT NULL DEFAULT 'NEVER_CHECKED',
    "lastFetchProvider" VARCHAR(50),
    "lastFetchError" VARCHAR(500),
    "lastAlertedPrice" DECIMAL(18,2),
    "lastAlertedAt" TIMESTAMP(3),
    "notes" VARCHAR(1000),
    "status" "PromotionStatus" NOT NULL DEFAULT 'ACTIVE',
    "boughtAt" TIMESTAMP(3),
    "boughtPrice" DECIMAL(18,2),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "promotion_watches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "promotion_price_checks" (
    "id" TEXT NOT NULL,
    "watchId" TEXT NOT NULL,
    "price" DECIMAL(18,2),
    "status" "PromotionFetchStatus" NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "errorMessage" VARCHAR(500),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "promotion_price_checks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "promotion_watches_status_createdAt_idx" ON "promotion_watches"("status", "createdAt");

CREATE INDEX "promotion_price_checks_watchId_checkedAt_idx" ON "promotion_price_checks"("watchId", "checkedAt");

ALTER TABLE "promotion_price_checks" ADD CONSTRAINT "promotion_price_checks_watchId_fkey"
    FOREIGN KEY ("watchId") REFERENCES "promotion_watches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
