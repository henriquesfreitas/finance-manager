import { Router, type Request, type Response } from 'express';
import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import { prisma as defaultPrisma } from '../lib/prisma-client.js';
import {
  listConcursosQuerySchema,
  updateConcursoSchema,
} from '../validators/concurso-validator.js';
import {
  ConcursoSearchAlreadyRunningError,
  recoverStaleRunningRuns,
  reserveConcursoSearchRun,
  runConcursoSearch,
  type RunConcursoSearchOptions,
} from '../services/concursos/concurso-sync-service.js';

export interface ConcursoRouterDeps {
  db?: PrismaClient;
  executeSearch?: (db: PrismaClient, options: RunConcursoSearchOptions) => Promise<unknown>;
}

export function createConcursoRouter(deps: ConcursoRouterDeps = {}): Router {
  const db = deps.db ?? defaultPrisma;
  const executeSearch = deps.executeSearch ?? runConcursoSearch;
  const router = Router();

  /** GET /api/concursos — lists persisted concursos with summary counts and active run info. */
  router.get('/concursos', async (req: Request, res: Response) => {
    const parsedQuery = listConcursosQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: 'Invalid query parameters', details: parsedQuery.error.issues });
      return;
    }

    const { status, locationScope, includeDismissed, favoritesOnly, search } = parsedQuery.data;

    await recoverStaleRunningRuns(db);

    const where: Prisma.ConcursoWhereInput = {};
    if (!includeDismissed) {
      where.isDismissed = false;
    }
    if (status !== 'ALL') {
      where.status = status;
    }
    if (locationScope !== 'ALL') {
      where.locationScope = locationScope;
    }
    if (favoritesOnly) {
      where.isFavorite = true;
    }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { organization: { contains: search, mode: 'insensitive' } },
        { city: { contains: search, mode: 'insensitive' } },
        { banca: { contains: search, mode: 'insensitive' } },
        { notes: { contains: search, mode: 'insensitive' } },
        { aiSummary: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [items, allCountsRows, activeRun] = await Promise.all([
      db.concurso.findMany({
        where,
        orderBy: [
          { isFavorite: 'desc' },
          { status: 'asc' },
          { registrationEnd: 'asc' },
          { firstSeenAt: 'desc' },
        ],
      }),
      db.concurso.findMany({
        select: { status: true, isFavorite: true, isDismissed: true },
      }),
      db.concursoSearchRun.findFirst({
        where: { status: 'RUNNING' },
        orderBy: { startedAt: 'desc' },
        select: { id: true, status: true, trigger: true, startedAt: true },
      }),
    ]);

    const counts = {
      open: 0,
      upcoming: 0,
      closed: 0,
      favorites: 0,
      dismissed: 0,
      totalActive: 0,
    };

    for (const row of allCountsRows) {
      if (row.isDismissed) {
        counts.dismissed += 1;
        continue;
      }
      counts.totalActive += 1;
      if (row.status === 'OPEN') counts.open += 1;
      else if (row.status === 'UPCOMING') counts.upcoming += 1;
      else counts.closed += 1;
      if (row.isFavorite) counts.favorites += 1;
    }

    res.json({ items, counts, activeRun });
  });

  /** PATCH /api/concursos/:id — updates user curation fields or manual status override. */
  router.patch('/concursos/:id', async (req: Request, res: Response) => {
    const parsedBody = updateConcursoSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: 'Validation failed', details: parsedBody.error.issues });
      return;
    }

    const id = req.params['id'] as string;
    const existing = await db.concurso.findUnique({
      where: { id },
      select: { id: true, status: true, closedAt: true },
    });

    if (!existing) {
      res.status(404).json({ error: 'Concurso not found' });
      return;
    }

    const data: Prisma.ConcursoUpdateInput = {};
    if (parsedBody.data.isFavorite !== undefined) data.isFavorite = parsedBody.data.isFavorite;
    if (parsedBody.data.isDismissed !== undefined) data.isDismissed = parsedBody.data.isDismissed;
    if (parsedBody.data.notes !== undefined) {
      data.notes = parsedBody.data.notes && parsedBody.data.notes.length > 0 ? parsedBody.data.notes : null;
    }
    if (parsedBody.data.status !== undefined) {
      data.status = parsedBody.data.status;
      if (parsedBody.data.status === 'CLOSED') {
        data.closedAt = existing.closedAt ?? new Date();
      } else {
        data.closedAt = null;
        data.missedFullRunsCount = 0;
      }
    }

    const updated = await db.concurso.update({
      where: { id },
      data,
    });

    res.json(updated);
  });

  /** GET /api/concursos/runs — returns recent search runs with per-site source logs. */
  router.get('/concursos/runs', async (_req: Request, res: Response) => {
    await recoverStaleRunningRuns(db);

    const runs = await db.concursoSearchRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 10,
      include: {
        sourceLogs: {
          orderBy: { sourceKey: 'asc' },
        },
      },
    });

    res.json({ runs });
  });

  /** POST /api/concursos/runs — triggers an asynchronous manual search run (202 Accepted). */
  router.post('/concursos/runs', async (_req: Request, res: Response) => {
    try {
      const reserved = await reserveConcursoSearchRun(db, 'MANUAL_UI');

      // Fire and forget so the HTTP request never hits Nginx's 60s proxy timeout.
      void executeSearch(db, {
        trigger: 'MANUAL_UI',
        existingRunId: reserved.id,
        notifyTelegram: false,
        allowEmailFallback: false,
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`[concursos] Manual search run ${reserved.id} failed: ${message}`);
      });

      res.status(202).json({
        run: {
          id: reserved.id,
          status: 'RUNNING',
          trigger: 'MANUAL_UI',
          startedAt: reserved.startedAt,
        },
      });
    } catch (error: unknown) {
      if (error instanceof ConcursoSearchAlreadyRunningError) {
        res.status(409).json({
          error: error.message,
          activeRunId: error.activeRunId,
        });
        return;
      }
      throw error;
    }
  });

  return router;
}
