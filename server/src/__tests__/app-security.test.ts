import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { AppPermission } from '../generated/prisma/client.js';

const fakePrisma = {
  adminSession: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
};

vi.mock('../lib/prisma-client.js', () => ({ prisma: fakePrisma }));

const { createApp } = await import('../app.js');

const VALID_TOKEN = 'a'.repeat(64);
const COOKIE_NAME = process.env['SESSION_COOKIE_NAME'] ?? 'finance_session';
const TRUSTED_ORIGIN = new URL(process.env['CORS_ORIGIN'] ?? 'http://localhost:5173').origin;

function mockSessionPermissions(permissions: AppPermission[]): void {
  fakePrisma.adminSession.findUnique.mockResolvedValue({
    token: VALID_TOKEN,
    adminId: 'admin-1',
    expiresAt: new Date(Date.now() + 60_000),
    admin: { id: 'admin-1', username: 'test_user', permissions },
  });
  fakePrisma.adminSession.update.mockResolvedValue({});
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('application security responses', () => {
  it('does not send the Express X-Powered-By header', async () => {
    const response = await request(createApp()).get('/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('returns a generic error response while logging the parser error', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await request(createApp())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"username":');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'Internal server error' });
    expect(errorLog).toHaveBeenCalledOnce();
    expect(String(errorLog.mock.calls[0]?.[0])).toContain('Unexpected end of JSON input');
  });

  it('rejects state-changing /api requests from untrusted origins via CSRF middleware', async () => {
    const response = await request(createApp())
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example.com')
      .send({ username: 'admin', password: 'password123' });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Invalid request origin' });
  });

  it('requires authentication on all protected /api resource prefixes', async () => {
    const app = createApp();
    const protectedPaths = [
      '/api/investments',
      '/api/investments/plan-comments',
      '/api/orders',
      '/api/treasury-products',
      '/api/bills',
      '/api/budgets',
    ];

    for (const path of protectedPaths) {
      const response = await request(app).get(path);
      expect(response.status, `Expected 401 for ${path}`).toBe(401);
    }
  });

  it('enforces route-level permissions on createApp()', async () => {
    const app = createApp();

    // User with only BUDGET cannot access investments, orders, treasury products, or bills
    mockSessionPermissions(['BUDGET']);
    for (const path of ['/api/investments', '/api/investments/plan-comments', '/api/orders', '/api/treasury-products', '/api/bills']) {
      const res = await request(app).get(path).set('Cookie', `${COOKIE_NAME}=${VALID_TOKEN}`);
      expect(res.status, `Expected 403 for BUDGET-only user on ${path}`).toBe(403);
    }

    // User with only INVESTMENTS cannot access bills or budgets
    mockSessionPermissions(['INVESTMENTS']);
    for (const path of ['/api/bills', '/api/budgets']) {
      const res = await request(app).get(path).set('Cookie', `${COOKIE_NAME}=${VALID_TOKEN}`);
      expect(res.status, `Expected 403 for INVESTMENTS-only user on ${path}`).toBe(403);
    }
  });

  it('does not expose /api/test/reset when NODE_ENV is production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const prodApp = createApp();

    const response = await request(prodApp)
      .post('/api/test/reset')
      .set('Origin', TRUSTED_ORIGIN);

    // Falls through to global auth middleware instead of resetting the database
    expect(response.status).toBe(401);
  });
});
