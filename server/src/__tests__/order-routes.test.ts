import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';

const fakeService = {
  createOrder: vi.fn(),
  listAllOrders: vi.fn(),
  listOrders: vi.fn(),
  updateOrder: vi.fn(),
  deleteOrder: vi.fn(),
};

vi.mock('../services/order-service.js', () => ({
  createOrderService: vi.fn(() => fakeService),
}));

vi.mock('../lib/prisma-client.js', () => ({ prisma: {} }));

const { createOrderRouter } = await import('../routes/order-routes.js');

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use('/api', createOrderRouter());
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });
  return app;
}

const validOrderPayload = {
  type: 'BUY',
  quantity: 10,
  price: 25.5,
  orderDate: '2026-04-10',
};

const samplePosition = { quantity: '10.00000000', averagePrice: '25.50000000' };

beforeEach(() => vi.clearAllMocks());

describe('order routes', () => {
  it('lists all orders and investment-specific orders', async () => {
    fakeService.listAllOrders.mockResolvedValueOnce([{ id: 'o-1' }]);
    fakeService.listOrders.mockResolvedValueOnce([{ id: 'o-2' }]);
    const app = buildApp();

    const allRes = await request(app).get('/api/orders');
    const byInvRes = await request(app).get('/api/investments/inv-1/orders');

    expect(allRes.status).toBe(200);
    expect(allRes.body).toEqual([{ id: 'o-1' }]);
    expect(byInvRes.status).toBe(200);
    expect(byInvRes.body).toEqual([{ id: 'o-2' }]);
    expect(fakeService.listOrders).toHaveBeenCalledWith('inv-1');
  });

  describe('POST /api/investments/:id/orders', () => {
    it('creates an order and returns 201 with the computed position', async () => {
      fakeService.createOrder.mockResolvedValueOnce(samplePosition);

      const res = await request(buildApp())
        .post('/api/investments/inv-1/orders')
        .send(validOrderPayload);

      expect(res.status).toBe(201);
      expect(res.body).toEqual(samplePosition);
      expect(fakeService.createOrder).toHaveBeenCalledWith('inv-1', expect.objectContaining({
        type: 'BUY',
        quantity: 10,
        price: 25.5,
      }));
    });

    it('returns 400 on invalid order payload without calling service', async () => {
      const res = await request(buildApp())
        .post('/api/investments/inv-1/orders')
        .send({ type: 'BUY', quantity: -5, price: 10, orderDate: '2026-04-10' });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe('Validation failed');
      expect(fakeService.createOrder).not.toHaveBeenCalled();
    });

    it('maps service domain errors to 404, 409, and 422', async () => {
      const app = buildApp();

      fakeService.createOrder.mockRejectedValueOnce(new Error('Investment with id "inv-1" not found'));
      const notFound = await request(app).post('/api/investments/inv-1/orders').send(validOrderPayload);
      expect(notFound.status).toBe(404);

      fakeService.createOrder.mockRejectedValueOnce(new Error('Investment "ITUB3" is already archived'));
      const archived = await request(app).post('/api/investments/inv-1/orders').send(validOrderPayload);
      expect(archived.status).toBe(409);

      fakeService.createOrder.mockRejectedValueOnce(new Error('Sell quantity exceeds available position'));
      const oversell = await request(app).post('/api/investments/inv-1/orders').send(validOrderPayload);
      expect(oversell.status).toBe(422);
    });
  });

  describe('PUT /api/investments/:id/orders/:orderId', () => {
    it('updates an order and returns 200', async () => {
      fakeService.updateOrder.mockResolvedValueOnce(samplePosition);

      const res = await request(buildApp())
        .put('/api/investments/inv-1/orders/ord-1')
        .send({ quantity: 20 });

      expect(res.status).toBe(200);
      expect(res.body).toEqual(samplePosition);
      expect(fakeService.updateOrder).toHaveBeenCalledWith('inv-1', 'ord-1', { quantity: 20 });
    });

    it('returns 400 on invalid update payload', async () => {
      const res = await request(buildApp())
        .put('/api/investments/inv-1/orders/ord-1')
        .send({ quantity: 0 });

      expect(res.status).toBe(400);
      expect(fakeService.updateOrder).not.toHaveBeenCalled();
    });

    it('maps update errors to 404, 409, and 422', async () => {
      const app = buildApp();

      fakeService.updateOrder.mockRejectedValueOnce(new Error('Order "ord-1" not found'));
      expect((await request(app).put('/api/investments/inv-1/orders/ord-1').send({ quantity: 5 })).status).toBe(404);

      fakeService.updateOrder.mockRejectedValueOnce(new Error('Investment is already archived'));
      expect((await request(app).put('/api/investments/inv-1/orders/ord-1').send({ quantity: 5 })).status).toBe(409);

      fakeService.updateOrder.mockRejectedValueOnce(new Error('Order update would leave a negative position'));
      expect((await request(app).put('/api/investments/inv-1/orders/ord-1').send({ quantity: 5 })).status).toBe(422);
    });
  });

  describe('DELETE /api/investments/:id/orders/:orderId', () => {
    it('deletes an order and returns the recomputed position', async () => {
      fakeService.deleteOrder.mockResolvedValueOnce(samplePosition);

      const res = await request(buildApp()).delete('/api/investments/inv-1/orders/ord-1');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(samplePosition);
      expect(fakeService.deleteOrder).toHaveBeenCalledWith('inv-1', 'ord-1');
    });

    it('maps delete errors to 404, 409, and 422', async () => {
      const app = buildApp();

      fakeService.deleteOrder.mockRejectedValueOnce(new Error('Order not found'));
      expect((await request(app).delete('/api/investments/inv-1/orders/ord-1')).status).toBe(404);

      fakeService.deleteOrder.mockRejectedValueOnce(new Error('Investment is already archived'));
      expect((await request(app).delete('/api/investments/inv-1/orders/ord-1')).status).toBe(409);

      fakeService.deleteOrder.mockRejectedValueOnce(new Error('Cannot delete this order because a later SELL would go negative'));
      expect((await request(app).delete('/api/investments/inv-1/orders/ord-1')).status).toBe(422);
    });
  });
});
