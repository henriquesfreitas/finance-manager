import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma-client.js';
import {
  createPromotionService,
  PromotionCheckInProgressError,
  PromotionInvalidStateError,
  PromotionNotFoundError,
  type PromotionService,
} from '../services/promotion-service.js';
import {
  createPromotionSchema,
  markBoughtSchema,
  updatePromotionSchema,
} from '../validators/promotion-validators.js';

function validationError(res: Response, error: z.ZodError): void {
  res.status(400).json({ error: 'Validation failed', details: error.issues });
}

function handleServiceError(res: Response, error: unknown): boolean {
  if (error instanceof PromotionNotFoundError) {
    res.status(404).json({ error: error.message });
    return true;
  }
  if (error instanceof PromotionInvalidStateError) {
    res.status(400).json({ error: error.message });
    return true;
  }
  if (error instanceof PromotionCheckInProgressError) {
    res.status(409).json({ error: error.message });
    return true;
  }
  return false;
}

export function createPromotionRouter(
  service: PromotionService = createPromotionService({ db: prisma }),
): Router {
  const router = Router();

  router.get('/promotions', async (_req: Request, res: Response) => {
    const watches = await service.listWatches();
    res.json(watches);
  });

  router.post('/promotions', async (req: Request, res: Response) => {
    const parsed = createPromotionSchema.safeParse(req.body);
    if (!parsed.success) {
      validationError(res, parsed.error);
      return;
    }
    const created = await service.createWatch(parsed.data);
    res.status(201).json(created);
  });

  router.post('/promotions/check-all', async (_req: Request, res: Response) => {
    try {
      const results = await service.checkAllActiveWatches();
      res.json({
        checkedCount: results.length,
        watches: results.map((entry) => entry.watch),
      });
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.get('/promotions/:id/history', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    const rawLimit = req.query['limit'];
    let limit = 50;
    if (typeof rawLimit === 'string' && rawLimit.trim() !== '') {
      const parsedLimit = Number(rawLimit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
        res.status(400).json({ error: 'limit must be an integer between 1 and 200' });
        return;
      }
      limit = parsedLimit;
    }
    try {
      const history = await service.getWatchHistory(id, limit);
      res.json(history);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.put('/promotions/:id', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    const parsed = updatePromotionSchema.safeParse(req.body);
    if (!parsed.success) {
      validationError(res, parsed.error);
      return;
    }
    try {
      const updated = await service.updateWatch(id, parsed.data);
      res.json(updated);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.post('/promotions/:id/check', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    try {
      const result = await service.checkWatch(id);
      res.json(result);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.post('/promotions/:id/bought', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    const parsed = markBoughtSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      validationError(res, parsed.error);
      return;
    }
    try {
      const updated = await service.markBought(id, parsed.data);
      res.json(updated);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.post('/promotions/:id/archive', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    try {
      const updated = await service.archiveWatch(id);
      res.json(updated);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.post('/promotions/:id/restore', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    try {
      const updated = await service.restoreWatch(id);
      res.json(updated);
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  router.delete('/promotions/:id', async (req: Request, res: Response) => {
    const id = req.params['id'] as string;
    try {
      await service.deleteWatch(id);
      res.status(204).send();
    } catch (error: unknown) {
      if (handleServiceError(res, error)) return;
      throw error;
    }
  });

  return router;
}
