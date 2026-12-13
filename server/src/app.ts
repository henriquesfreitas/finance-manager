import express, { type Application, type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { createInvestmentRouter } from './routes/investment-routes.js';
import { createOrderRouter } from './routes/order-routes.js';
import { createCommentRouter } from './routes/comment-routes.js';
import { createPortfolioCommentRouter } from './routes/portfolio-comment-routes.js';
import { createTreasuryProductRouter } from './routes/treasury-product-routes.js';
import { createAuthRouter } from './routes/auth-routes.js';
import { createBillRouter } from './routes/bill-routes.js';
import { createBudgetRouter } from './routes/budget-routes.js';
import { createNewsRouter } from './routes/news-routes.js';
import { createConcursoRouter } from './routes/concurso-routes.js';
import { createPromotionRouter } from './routes/promotion-routes.js';
import { createAuthService } from './services/auth-service.js';
import { createAuthMiddleware } from './middleware/auth-middleware.js';
import { createCsrfMiddleware } from './middleware/csrf-middleware.js';
import { requirePermission } from './middleware/permission-middleware.js';
import { prisma } from './lib/prisma-client.js';

/**
 * Creates and configures the Express application.
 * Kept separate from the HTTP server bootstrap (index.ts) so tests
 * can import the app without binding to a port.
 */
export function createApp(): Application {
  const app = express();
  app.disable('x-powered-by');
  // Single nginx reverse proxy in front of the server: trusting it makes
  // req.protocol reflect X-Forwarded-Proto, which /news/feed relies on
  // to build its canonical https self link for feed readers.
  app.set('trust proxy', 1);
  const corsOrigin = process.env['CORS_ORIGIN'] ?? 'http://localhost:5173';

  // ── Middleware ──────────────────────────────────────────────────────────────
  app.use(cors({
    origin: corsOrigin,
    credentials: true,
  }));
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', createCsrfMiddleware(corsOrigin));

  // ── Auth setup ──────────────────────────────────────────────────────────────
  const authService = createAuthService({ db: prisma });
  const authMiddleware = createAuthMiddleware({ authService });

  // ── Routes ──────────────────────────────────────────────────────────────────

  // /health is registered before any /api middleware — always exempt (Req 3.4)
  app.get('/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Auth routes registered BEFORE the global auth middleware so /api/auth/login
  // is reachable without a session token (Req 3.4)
  app.use('/api/auth', createAuthRouter(authService));

  // Public news routes — the RSS feed lives at /news/feed and the JSON at
  // /api/news. Both are open (the /news page needs no session), so this must
  // stay before the global auth middleware below. Mounted at the root because
  // /news/feed must not live under /api.
  app.use(createNewsRouter());

  // Test-only reset route registered BEFORE global auth middleware so E2E tests
  // can reset DB state without needing a valid session (non-production only)
  if (process.env['NODE_ENV'] !== 'production') {
    app.post('/api/test/reset', async (_req: Request, res: Response) => {
      // Comments and orders must be deleted before investments (ON DELETE RESTRICT)
      await prisma.promotionPriceCheck.deleteMany({});
      await prisma.promotionWatch.deleteMany({});
      await prisma.concursoSearchSourceLog.deleteMany({});
      await prisma.concursoSearchRun.deleteMany({});
      await prisma.concurso.deleteMany({});
      await prisma.budgetItem.deleteMany({});
      await prisma.budget.deleteMany({});
      await prisma.billMonthSettlement.deleteMany({});
      await prisma.bill.deleteMany({});
      await prisma.portfolioComment.deleteMany({});
      await prisma.comment.deleteMany({});
      await prisma.order.deleteMany({});
      await prisma.investment.deleteMany({});
      res.json({ ok: true });
    });
  }

  // Global auth middleware — applies to all /api/* routes registered after this
  // point. Routes above (/api/auth, /api/test/reset) are already matched by
  // Express before reaching this middleware (Req 3.4)
  app.use('/api', authMiddleware);

  app.use('/api/investments', requirePermission('INVESTMENTS'));
  app.use('/api/orders', requirePermission('INVESTMENTS'));
  app.use('/api/treasury-products', requirePermission('INVESTMENTS'));
  app.use('/api/bills', requirePermission('BILLS_CONTROL'));
  app.use('/api/budgets', requirePermission('BUDGET'));
  app.use('/api/concursos', requirePermission('CONCURSOS'));
  app.use('/api/promotions', requirePermission('PROMOTIONS'));
  app.use('/api', createInvestmentRouter());
  app.use('/api', createOrderRouter());
  app.use('/api', createCommentRouter());
  app.use('/api', createPortfolioCommentRouter());
  app.use('/api', createTreasuryProductRouter());
  app.use('/api', createBillRouter());
  app.use('/api', createBudgetRouter());
  app.use('/api', createConcursoRouter());
  app.use('/api', createPromotionRouter());

  // ── Error handler (must be last) ─────────────────────────────────────────
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    console.error(JSON.stringify({ level: 'error', message, err }));
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
