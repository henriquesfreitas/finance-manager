import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AppPermission, PrismaClient } from '../generated/prisma/client.js';
import { createConcursoRouter } from '../routes/concurso-routes.js';
import { requirePermission } from '../middleware/permission-middleware.js';

function makeFakeDb() {
  return {
    concurso: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    concursoSearchRun: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    },
  };
}

function buildApp(fakeDb: ReturnType<typeof makeFakeDb>, executeSearch = vi.fn().mockResolvedValue(undefined)) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.adminId = req.header('x-admin-id') ?? 'admin-1';
    req.permissions = (req.header('x-permissions')?.split(',') ?? ['CONCURSOS']) as AppPermission[];
    next();
  });
  app.use('/api/concursos', requirePermission('CONCURSOS'));
  app.use('/api', createConcursoRouter({ db: fakeDb as unknown as PrismaClient, executeSearch }));
  return app;
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('concurso routes', () => {
  it('rejects requests without CONCURSOS permission with 403', async () => {
    const fakeDb = makeFakeDb();
    const res = await request(buildApp(fakeDb))
      .get('/api/concursos')
      .set('x-permissions', 'INVESTMENTS,BILLS_CONTROL,BUDGET,ADMIN');

    expect(res.status).toBe(403);
    expect(fakeDb.concurso.findMany).not.toHaveBeenCalled();
  });

  it('lists concursos with summary counts and activeRun', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.concurso.findMany
      .mockResolvedValueOnce([{ id: 'c-1', title: 'CIASC SC', status: 'OPEN', isFavorite: true, isDismissed: false }])
      .mockResolvedValueOnce([
        { status: 'OPEN', isFavorite: true, isDismissed: false },
        { status: 'UPCOMING', isFavorite: false, isDismissed: false },
        { status: 'CLOSED', isFavorite: false, isDismissed: false },
        { status: 'OPEN', isFavorite: false, isDismissed: true },
      ]);
    fakeDb.concursoSearchRun.findFirst.mockResolvedValueOnce(null);

    const res = await request(buildApp(fakeDb)).get('/api/concursos?status=OPEN&locationScope=SANTA_CATARINA');

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.counts).toEqual({
      open: 1,
      upcoming: 1,
      closed: 1,
      favorites: 1,
      dismissed: 1,
      totalActive: 3,
    });
  });

  it('updates favorite, notes, and manual status via PATCH /api/concursos/:id', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.concurso.findUnique.mockResolvedValueOnce({ id: 'c-1', status: 'OPEN', closedAt: null });
    fakeDb.concurso.update.mockResolvedValueOnce({
      id: 'c-1',
      status: 'CLOSED',
      isFavorite: true,
      notes: 'Estudar redes',
    });

    const res = await request(buildApp(fakeDb))
      .patch('/api/concursos/c-1')
      .send({ isFavorite: true, notes: ' Estudar redes ', status: 'CLOSED' });

    expect(res.status).toBe(200);
    expect(fakeDb.concurso.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'c-1' },
        data: expect.objectContaining({
          isFavorite: true,
          notes: 'Estudar redes',
          status: 'CLOSED',
          closedAt: expect.any(Date),
        }),
      }),
    );
  });

  it('rejects empty PATCH body with 400', async () => {
    const fakeDb = makeFakeDb();
    const res = await request(buildApp(fakeDb)).patch('/api/concursos/c-1').send({});
    expect(res.status).toBe(400);
  });

  it('returns recent runs with per-site sourceLogs from GET /api/concursos/runs', async () => {
    const fakeDb = makeFakeDb();
    fakeDb.concursoSearchRun.findMany.mockResolvedValueOnce([
      { id: 'run-1', status: 'SUCCESS', sourceLogs: [{ sourceKey: 'pci_sc', status: 'OK' }] },
    ]);

    const res = await request(buildApp(fakeDb)).get('/api/concursos/runs');
    expect(res.status).toBe(200);
    expect(res.body.runs).toHaveLength(1);
  });

  it('starts a manual search asynchronously with 202 Accepted and rejects concurrent triggers with 409', async () => {
    const fakeDb = makeFakeDb();
    const executeSearch = vi.fn().mockResolvedValue(undefined);
    const app = buildApp(fakeDb, executeSearch);

    fakeDb.concursoSearchRun.findFirst.mockResolvedValueOnce(null);
    fakeDb.concursoSearchRun.create.mockResolvedValueOnce({
      id: 'run-new',
      startedAt: new Date('2026-12-14T12:00:00Z'),
    });

    const accepted = await request(app).post('/api/concursos/runs');
    expect(accepted.status).toBe(202);
    expect(accepted.body.run.id).toBe('run-new');
    expect(executeSearch).toHaveBeenCalledOnce();

    fakeDb.concursoSearchRun.findFirst.mockResolvedValueOnce({ id: 'run-new' });
    const conflict = await request(app).post('/api/concursos/runs');
    expect(conflict.status).toBe(409);
    expect(conflict.body.activeRunId).toBe('run-new');
  });
});
