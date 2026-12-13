import type {
  PrismaClient,
  PromotionFetchStatus,
  PromotionPriceCheck,
  PromotionStatus,
  PromotionStore,
  PromotionWatch,
} from '../generated/prisma/client.js';
import {
  evaluatePromotionAlert,
  type PromotionAlertEvaluation,
} from './promotion-alert-service.js';
import {
  fetchProductPrice,
  type PriceFetchOutcome,
  type PriceFetchTarget,
} from './promotion-price-fetcher.js';
import { parseProductUrl } from './promotion-url-service.js';
import type {
  CreatePromotionInput,
  MarkBoughtInput,
  UpdatePromotionInput,
} from '../validators/promotion-validators.js';

export interface PromotionPriceCheckDto {
  id: string;
  watchId: string;
  price: number | null;
  status: PromotionFetchStatus;
  provider: string;
  errorMessage: string | null;
  checkedAt: string;
}

export interface PromotionWatchDto {
  id: string;
  name: string;
  url: string;
  store: PromotionStore;
  externalId: string | null;
  targetPrice: number;
  currentPrice: number | null;
  lowestPrice: number | null;
  lowestPriceAt: string | null;
  lastCheckedAt: string | null;
  lastFetchStatus: PromotionFetchStatus;
  lastFetchProvider: string | null;
  lastFetchError: string | null;
  lastAlertedPrice: number | null;
  lastAlertedAt: string | null;
  notes: string | null;
  status: PromotionStatus;
  boughtAt: string | null;
  boughtPrice: number | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isTargetReached: boolean;
}

export interface PromotionCheckResult {
  watch: PromotionWatchDto;
  check: PromotionPriceCheckDto;
  alertEvaluation: PromotionAlertEvaluation;
}

export class PromotionNotFoundError extends Error {
  constructor(message = 'Promotion watch not found') {
    super(message);
    this.name = 'PromotionNotFoundError';
  }
}

export class PromotionInvalidStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PromotionInvalidStateError';
  }
}

export class PromotionCheckInProgressError extends Error {
  constructor(message = 'A batch price check is already in progress') {
    super(message);
    this.name = 'PromotionCheckInProgressError';
  }
}

interface DecimalLike {
  toNumber(): number;
}

function toNumberOrNull(value: DecimalLike | number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'object' && typeof value.toNumber === 'function') {
    return value.toNumber();
  }
  return null;
}

function toIsoOrNull(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export function serializePriceCheck(row: PromotionPriceCheck): PromotionPriceCheckDto {
  return {
    id: row.id,
    watchId: row.watchId,
    price: toNumberOrNull(row.price),
    status: row.status,
    provider: row.provider,
    errorMessage: row.errorMessage,
    checkedAt: row.checkedAt.toISOString(),
  };
}

export function serializeWatch(row: PromotionWatch): PromotionWatchDto {
  const targetPrice = toNumberOrNull(row.targetPrice) ?? 0;
  const currentPrice = toNumberOrNull(row.currentPrice);
  const isTargetReached =
    row.status === 'ACTIVE' &&
    row.lastFetchStatus === 'OK' &&
    currentPrice !== null &&
    currentPrice <= targetPrice;

  return {
    id: row.id,
    name: row.name,
    url: row.url,
    store: row.store,
    externalId: row.externalId,
    targetPrice,
    currentPrice,
    lowestPrice: toNumberOrNull(row.lowestPrice),
    lowestPriceAt: toIsoOrNull(row.lowestPriceAt),
    lastCheckedAt: toIsoOrNull(row.lastCheckedAt),
    lastFetchStatus: row.lastFetchStatus,
    lastFetchProvider: row.lastFetchProvider,
    lastFetchError: row.lastFetchError,
    lastAlertedPrice: toNumberOrNull(row.lastAlertedPrice),
    lastAlertedAt: toIsoOrNull(row.lastAlertedAt),
    notes: row.notes,
    status: row.status,
    boughtAt: toIsoOrNull(row.boughtAt),
    boughtPrice: toNumberOrNull(row.boughtPrice),
    archivedAt: toIsoOrNull(row.archivedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    isTargetReached,
  };
}

export interface PromotionServiceDeps {
  db: PrismaClient;
  fetchPrice?: (target: PriceFetchTarget) => Promise<PriceFetchOutcome>;
  delayMs?: number;
  now?: () => Date;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface PromotionService {
  listWatches(): Promise<PromotionWatchDto[]>;
  getWatchHistory(id: string, limit?: number): Promise<PromotionPriceCheckDto[]>;
  createWatch(input: CreatePromotionInput): Promise<PromotionWatchDto>;
  updateWatch(id: string, input: UpdatePromotionInput): Promise<PromotionWatchDto>;
  checkWatch(id: string): Promise<PromotionCheckResult>;
  checkAllActiveWatches(): Promise<PromotionCheckResult[]>;
  recordAlertsDelivered(
    delivered: Array<{ watchId: string; price: number }>,
    deliveredAt?: Date,
  ): Promise<void>;
  markBought(id: string, input?: MarkBoughtInput): Promise<PromotionWatchDto>;
  archiveWatch(id: string): Promise<PromotionWatchDto>;
  restoreWatch(id: string): Promise<PromotionWatchDto>;
  deleteWatch(id: string): Promise<void>;
}

export function createPromotionService(deps: PromotionServiceDeps): PromotionService {
  const { db } = deps;
  const fetchPrice = deps.fetchPrice ?? ((target: PriceFetchTarget) => fetchProductPrice(target));
  const delayMs = deps.delayMs ?? 1_000;
  const nowFn = deps.now ?? (() => new Date());

  let batchCheckRunning = false;

  async function runCheckForRow(existing: PromotionWatch): Promise<PromotionCheckResult> {
    const checkedAt = nowFn();
    const outcome = await fetchPrice({
      url: existing.url,
      store: existing.store,
      externalId: existing.externalId,
    });

    const targetPrice = toNumberOrNull(existing.targetPrice) ?? 0;
    const previousLowest = toNumberOrNull(existing.lowestPrice);
    const previousAlerted = toNumberOrNull(existing.lastAlertedPrice);

    const fetchedPrice = outcome.status === 'OK' ? outcome.price : null;
    const isNewLowest =
      fetchedPrice !== null && (previousLowest === null || fetchedPrice < previousLowest);

    const alertEvaluation = evaluatePromotionAlert({
      watchStatus: existing.status,
      targetPrice,
      fetchStatus: outcome.status,
      fetchedPrice,
      lastAlertedPrice: previousAlerted,
    });

    const nextStore = outcome.resolvedStore ?? existing.store;
    const nextExternalId = outcome.resolvedExternalId ?? existing.externalId;

    const [checkRow, updatedWatch] = await db.$transaction([
      db.promotionPriceCheck.create({
        data: {
          watchId: existing.id,
          price: fetchedPrice,
          status: outcome.status,
          provider: outcome.provider,
          errorMessage: outcome.errorMessage,
          checkedAt,
        },
      }),
      db.promotionWatch.update({
        where: { id: existing.id },
        data: {
          store: nextStore,
          externalId: nextExternalId,
          ...(fetchedPrice !== null ? { currentPrice: fetchedPrice } : {}),
          ...(isNewLowest ? { lowestPrice: fetchedPrice, lowestPriceAt: checkedAt } : {}),
          lastCheckedAt: checkedAt,
          lastFetchStatus: outcome.status,
          lastFetchProvider: outcome.provider,
          lastFetchError: outcome.errorMessage,
          ...(alertEvaluation.shouldResetAlertState ? { lastAlertedPrice: null } : {}),
        },
      }),
    ]);

    return {
      watch: serializeWatch(updatedWatch),
      check: serializePriceCheck(checkRow),
      alertEvaluation,
    };
  }

  return {
    async listWatches(): Promise<PromotionWatchDto[]> {
      const rows = await db.promotionWatch.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map(serializeWatch);
    },

    async getWatchHistory(id: string, limit = 50): Promise<PromotionPriceCheckDto[]> {
      const existing = await db.promotionWatch.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      const safeLimit = Math.min(Math.max(limit, 1), 200);
      const checks = await db.promotionPriceCheck.findMany({
        where: { watchId: id },
        orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }],
        take: safeLimit,
      });
      return checks.map(serializePriceCheck);
    },

    async createWatch(input: CreatePromotionInput): Promise<PromotionWatchDto> {
      const parsedUrl = parseProductUrl(input.url);
      const created = await db.promotionWatch.create({
        data: {
          name: input.name,
          url: parsedUrl.normalizedUrl,
          store: parsedUrl.store,
          externalId: parsedUrl.externalId,
          targetPrice: input.targetPrice,
          notes: input.notes ?? null,
        },
      });

      if (!input.checkImmediately) {
        return serializeWatch(created);
      }

      try {
        const result = await runCheckForRow(created);
        return result.watch;
      } catch {
        return serializeWatch(created);
      }
    },

    async updateWatch(id: string, input: UpdatePromotionInput): Promise<PromotionWatchDto> {
      const existing = await db.promotionWatch.findUnique({ where: { id } });
      if (!existing) {
        throw new PromotionNotFoundError();
      }

      const parsedUrl = parseProductUrl(input.url);
      const urlChanged = parsedUrl.normalizedUrl !== existing.url;
      const targetChanged = (toNumberOrNull(existing.targetPrice) ?? 0) !== input.targetPrice;

      const updated = await db.promotionWatch.update({
        where: { id },
        data: {
          name: input.name,
          url: parsedUrl.normalizedUrl,
          store: parsedUrl.store,
          externalId: parsedUrl.externalId,
          targetPrice: input.targetPrice,
          notes: input.notes ?? null,
          ...(urlChanged || targetChanged ? { lastAlertedPrice: null } : {}),
        },
      });

      return serializeWatch(updated);
    },

    async checkWatch(id: string): Promise<PromotionCheckResult> {
      const existing = await db.promotionWatch.findUnique({ where: { id } });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      if (existing.status !== 'ACTIVE') {
        throw new PromotionInvalidStateError('Only active promotion watches can be checked');
      }
      return runCheckForRow(existing);
    },

    async checkAllActiveWatches(): Promise<PromotionCheckResult[]> {
      if (batchCheckRunning) {
        throw new PromotionCheckInProgressError();
      }
      batchCheckRunning = true;
      try {
        const activeRows = await db.promotionWatch.findMany({
          where: { status: 'ACTIVE' },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        const results: PromotionCheckResult[] = [];
        for (const [index, row] of activeRows.entries()) {
          if (index > 0) {
            await sleep(delayMs);
          }
          results.push(await runCheckForRow(row));
        }
        return results;
      } finally {
        batchCheckRunning = false;
      }
    },

    async recordAlertsDelivered(
      delivered: Array<{ watchId: string; price: number }>,
      deliveredAt: Date = nowFn(),
    ): Promise<void> {
      if (delivered.length === 0) return;
      await db.$transaction(
        delivered.map((item) =>
          db.promotionWatch.update({
            where: { id: item.watchId },
            data: {
              lastAlertedPrice: item.price,
              lastAlertedAt: deliveredAt,
            },
          }),
        ),
      );
    },

    async markBought(id: string, input?: MarkBoughtInput): Promise<PromotionWatchDto> {
      const existing = await db.promotionWatch.findUnique({ where: { id } });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      const boughtPrice =
        input?.boughtPrice !== undefined
          ? input.boughtPrice
          : toNumberOrNull(existing.currentPrice);
      const updated = await db.promotionWatch.update({
        where: { id },
        data: {
          status: 'BOUGHT',
          boughtAt: nowFn(),
          boughtPrice,
          archivedAt: null,
        },
      });
      return serializeWatch(updated);
    },

    async archiveWatch(id: string): Promise<PromotionWatchDto> {
      const existing = await db.promotionWatch.findUnique({ where: { id } });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      const updated = await db.promotionWatch.update({
        where: { id },
        data: {
          status: 'ARCHIVED',
          archivedAt: nowFn(),
        },
      });
      return serializeWatch(updated);
    },

    async restoreWatch(id: string): Promise<PromotionWatchDto> {
      const existing = await db.promotionWatch.findUnique({ where: { id } });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      const updated = await db.promotionWatch.update({
        where: { id },
        data: {
          status: 'ACTIVE',
          archivedAt: null,
          boughtAt: null,
          boughtPrice: null,
          lastAlertedPrice: null,
        },
      });
      return serializeWatch(updated);
    },

    async deleteWatch(id: string): Promise<void> {
      const existing = await db.promotionWatch.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!existing) {
        throw new PromotionNotFoundError();
      }
      await db.promotionWatch.delete({ where: { id } });
    },
  };
}
