import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createCsrfMiddleware } from '../middleware/csrf-middleware.js';

function buildApp(trustedOrigin = 'https://finance.example.com'): express.Express {
  const app = express();
  app.use('/api', createCsrfMiddleware(trustedOrigin));
  app.all('/api/resource', (_req, res) => {
    res.json({ ok: true });
  });
  return app;
}

describe('createCsrfMiddleware', () => {
  it('allows safe HTTP methods without Origin or Referer headers', async () => {
    const app = buildApp();

    const getRes = await request(app).get('/api/resource');
    const headRes = await request(app).head('/api/resource');
    const optionsRes = await request(app).options('/api/resource');

    expect(getRes.status).toBe(200);
    expect(headRes.status).toBe(200);
    expect(optionsRes.status).toBe(200);
  });

  it('allows state-changing requests with a matching Origin header', async () => {
    const app = buildApp();

    for (const method of ['post', 'put', 'patch', 'delete'] as const) {
      const res = await request(app)[method]('/api/resource')
        .set('Origin', 'https://finance.example.com');
      expect(res.status).toBe(200);
    }
  });

  it('allows state-changing requests with a matching Referer when Origin is absent', async () => {
    const app = buildApp();

    const res = await request(app)
      .post('/api/resource')
      .set('Referer', 'https://finance.example.com/bills?month=2026-04');

    expect(res.status).toBe(200);
  });

  it('rejects state-changing requests when both Origin and Referer are missing', async () => {
    const res = await request(buildApp()).post('/api/resource');

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Invalid request origin' });
  });

  it('rejects requests from a different host, scheme, or port', async () => {
    const app = buildApp('https://finance.example.com');

    const otherHost = await request(app).post('/api/resource').set('Origin', 'https://evil.example.com');
    const otherScheme = await request(app).post('/api/resource').set('Origin', 'http://finance.example.com');
    const otherPort = await request(app).post('/api/resource').set('Origin', 'https://finance.example.com:8443');

    expect(otherHost.status).toBe(403);
    expect(otherScheme.status).toBe(403);
    expect(otherPort.status).toBe(403);
  });

  it('rejects untrusted Origin even when Referer matches trusted origin', async () => {
    const res = await request(buildApp())
      .post('/api/resource')
      .set('Origin', 'https://evil.example.com')
      .set('Referer', 'https://finance.example.com/dashboard');

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: 'Invalid request origin' });
  });

  it('rejects malformed Origin or Referer values', async () => {
    const app = buildApp();

    const badOrigin = await request(app).post('/api/resource').set('Origin', 'not-a-valid-url');
    const badReferer = await request(app).post('/api/resource').set('Referer', '://broken');

    expect(badOrigin.status).toBe(403);
    expect(badReferer.status).toBe(403);
  });
});
