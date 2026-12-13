import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AppPermission, PrismaClient } from '../generated/prisma/client.js';
import { requirePermission } from '../middleware/permission-middleware.js';
import { createPromotionRouter } from '../routes/promotion-routes.js';
import { createPromotionService } from '../services/promotion-service.js';

function makeWatchRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-12-13T12:00:00.000Z');
  return {
    id: 'watch-1',
    name: 'Kindle Paperwhite',
    url: 'https://www.amazon.com.br/dp/B09TMN58KL',
    store: 'AMAZON_BR',
    externalId: 'B09TMN58KL',
    targetPrice: { toNumber: () => 600 },
    currentPrice: { toNumber: () => 580 },
    lowestPrice: { toNumber: () => 580 },
    lowestPriceAt: now,
    lastCheckedAt: now,
    lastFetchStatus: 'OK',
    lastFetchProvider: 'direct',
    lastFetchError: null,
    lastAlertedPrice: null,
    lastAlertedAt: null,
    notes: null,
    status: 'ACTIVE',
    boughtAt: null,
    boughtPrice: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeFakeDb() {
  return {
    promotionWatch: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    promotionPriceCheck: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    $transaction: vi.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}

function buildApp(
  fakeDb: ReturnType<typeof makeFakeDb>,
  fetchPrice = vi.fn().mockResolvedValue({
    status: 'OK',
    price: 580,
    provider: 'direct',
    errorMessage: null,
  }),
) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.adminId = 'admin-1';
    req.permissions = (req.header('x-permissions')?.split(',') ?? ['PROMOTIONS']) as AppPermission[];
    next();
  });
  app.use('/api/promotions', requirePermission('PROMOTIONS'));
  const service = createPromotionService({
    db: fakeDb as unknown as PrismaClient,
    fetchPrice,
    delayMs: 0,
  });
  app.use('/api', createPromotionRouter(service));
  return app;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('promotion routes', () => {
  it('rejects requests without PROMOTIONS permission with 403', async () => {
    const fakeDb = makeFakeDb();
    const res = await request(buildApp(fakeDb))
      .get('/api/promotions')
      .set('x-permissions', 'INVESTMENTS,BILLS_CONTROL,BUDGET,ADMIN');

    expect(res.status).toBe(403);
    expect(fakeDb.promotionWatch.findMany).not.toHaveBeenCalled();
  });

  it('lists promotion watches with computed isTargetReached', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.promotionWatch.findMany.mockResolvedValueOnce([makeWatchRow()]);

    const res = await request(buildApp(fakeDb)).get('/api/promotions');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].isTargetReached).toBe(true);
    expect(res.body[0].currentPrice).toBe(580);
  });

  it('validates input and rejects private URLs on POST /api/promotions', async () => {
    const fakeDb = makeFakeDb();
    const res = await request(buildApp(fakeDb)).post('/api/promotions').send({
      name: 'Bad item',
      url: 'http://127.0.0.1:8080/internal',
      targetPrice: 100,
    });
    expect(res.status).toBe(400);
    expect(fakeDb.promotionWatch.create).not.toHaveBeenCalled();
  });

  it('creates a watch and skips immediate check when checkImmediately=false', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.promotionWatch.create.mockResolvedValueOnce(
      makeWatchRow({ currentPrice: null, lastFetchStatus: 'NEVER_CHECKED' }),
    );

    const res = await request(buildApp(fakeDb)).post('/api/promotions').send({
      name: 'Kindle Paperwhite',
      url: 'https://www.amazon.com.br/dp/B09TMN58KL',
      targetPrice: 600,
      checkImmediately: false,
    });

    expect(res.status).toBe(201);
    expect(res.body.store).toBe('AMAZON_BR');
    expect(res.body.externalId).toBe('B09TMN58KL');
  });

  it('runs on-demand price check via POST /api/promotions/:id/check', async () => {
    const fakeDb = makeFakeDb();
    const now = new Date('2026-12-13T12:00:00.000Z');
    fakeDb.promotionWatch.findUnique.mockResolvedValueOnce(makeWatchRow({ currentPrice: null }));
    fakeDb.promotionPriceCheck.create.mockResolvedValueOnce({
      id: 'chk-1',
      watchId: 'watch-1',
      price: { toNumber: () => 580 },
      status: 'OK',
      provider: 'direct',
      errorMessage: null,
      checkedAt: now,
    });
    fakeDb.promotionWatch.update.mockResolvedValueOnce(makeWatchRow());

    const res = await request(buildApp(fakeDb)).post('/api/promotions/watch-1/check');
    expect(res.status).toBe(200);
    expect(res.body.watch.currentPrice).toBe(580);
    expect(res.body.check.status).toBe('OK');
  });

  it('marks an item as bought via POST /api/promotions/:id/bought', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.promotionWatch.findUnique.mockResolvedValueOnce(makeWatchRow());
    fakeDb.promotionWatch.update.mockResolvedValueOnce(
      makeWatchRow({
        status: 'BOUGHT',
        boughtPrice: { toNumber: () => 550 },
        boughtAt: new Date('2026-12-13T15:00:00.000Z'),
      }),
    );

    const res = await request(buildApp(fakeDb))
      .post('/api/promotions/watch-1/bought')
      .send({ boughtPrice: 550 });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('BOUGHT');
    expect(res.body.boughtPrice).toBe(550);
  });

  it('returns 404 when deleting a non-existent watch', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.promotionWatch.findUnique.mockResolvedValueOnce(null);

    const res = await request(buildApp(fakeDb)).delete('/api/promotions/missing-id');
    expect(res.status).toBe(404);
  });
});
