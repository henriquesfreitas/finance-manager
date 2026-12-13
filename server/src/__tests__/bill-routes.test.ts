import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AppPermission } from '../generated/prisma/client.js';

const fakePrisma = {
  bill: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  billMonthSettlement: {
    findMany: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
};

vi.mock('../lib/prisma-client.js', () => ({ prisma: fakePrisma }));

const { createBillRouter } = await import('../routes/bill-routes.js');
const { requirePermission } = await import('../middleware/permission-middleware.js');

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.permissions = (req.header('x-permissions')?.split(',') ?? ['BILLS_CONTROL']) as AppPermission[];
    next();
  });
  app.use('/api/bills', requirePermission('BILLS_CONTROL'));
  app.use('/api', createBillRouter());
  return app;
}

const basePayload = {
  amount: 120.5,
  type: 'INTERNET',
  billMonth: '2026-04',
  paidBy: 'HENRIQUE',
  responsibleBy: null,
  isPaid: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  fakePrisma.billMonthSettlement.updateMany.mockResolvedValue({ count: 0 });
});

afterEach(() => vi.restoreAllMocks());

describe('bill routes', () => {
  it('requires BILLS_CONTROL permission', async () => {
    const res = await request(buildApp()).get('/api/bills').set('x-permissions', 'INVESTMENTS');

    expect(res.status).toBe(403);
    expect(fakePrisma.bill.findMany).not.toHaveBeenCalled();
  });

  it('lists bills newest first and settlements by month descending', async () => {
    fakePrisma.bill.findMany.mockResolvedValueOnce([{ id: 'b-1' }]);
    fakePrisma.billMonthSettlement.findMany.mockResolvedValueOnce([{ month: '2026-04', settlementPaid: true }]);

    const app = buildApp();
    const billsRes = await request(app).get('/api/bills');
    const settlementsRes = await request(app).get('/api/bills/settlements');

    expect(billsRes.status).toBe(200);
    expect(billsRes.body).toEqual([{ id: 'b-1' }]);
    expect(fakePrisma.bill.findMany).toHaveBeenCalledWith({
      orderBy: [{ billDate: 'desc' }, { createdAt: 'desc' }],
    });

    expect(settlementsRes.status).toBe(200);
    expect(settlementsRes.body).toEqual([{ month: '2026-04', settlementPaid: true }]);
    expect(fakePrisma.billMonthSettlement.findMany).toHaveBeenCalledWith({
      orderBy: { month: 'desc' },
    });
  });

  describe('PATCH /api/bills/settlements/:month', () => {
    it('rejects invalid YYYY-MM month values', async () => {
      const app = buildApp();
      const badMonth = await request(app).patch('/api/bills/settlements/2026-13').send({ settlementPaid: true });
      const badFormat = await request(app).patch('/api/bills/settlements/april').send({ settlementPaid: true });

      expect(badMonth.status).toBe(400);
      expect(badFormat.status).toBe(400);
      expect(fakePrisma.billMonthSettlement.upsert).not.toHaveBeenCalled();
    });

    it('rejects non-boolean settlementPaid payloads', async () => {
      const res = await request(buildApp())
        .patch('/api/bills/settlements/2026-04')
        .send({ settlementPaid: 'yes' });

      expect(res.status).toBe(400);
      expect(fakePrisma.billMonthSettlement.upsert).not.toHaveBeenCalled();
    });

    it('upserts the settlement status for a valid month', async () => {
      fakePrisma.billMonthSettlement.upsert.mockResolvedValueOnce({
        month: '2026-04',
        settlementPaid: true,
      });

      const res = await request(buildApp())
        .patch('/api/bills/settlements/2026-04')
        .send({ settlementPaid: true });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ month: '2026-04', settlementPaid: true });
      expect(fakePrisma.billMonthSettlement.upsert).toHaveBeenCalledWith({
        where: { month: '2026-04' },
        create: { month: '2026-04', settlementPaid: true },
        update: { settlementPaid: true },
      });
    });
  });

  describe('POST /api/bills', () => {
    it('defaults billDate to the last calendar day of the month (including leap years) and resets settlement', async () => {
      fakePrisma.bill.create.mockResolvedValueOnce({
        id: 'b-leap',
        billDate: new Date('2024-02-29T00:00:00.000Z'),
      });

      const res = await request(buildApp())
        .post('/api/bills')
        .send({ ...basePayload, billMonth: '2024-02', detail: 'ignored for INTERNET' });

      expect(res.status).toBe(201);
      expect(fakePrisma.bill.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          amount: 120.5,
          type: 'INTERNET',
          detail: null,
          billDate: new Date('2024-02-29T00:00:00.000Z'),
          paidBy: 'HENRIQUE',
          responsibleBy: null,
          isPaid: true,
        }),
      });
      expect(fakePrisma.billMonthSettlement.updateMany).toHaveBeenCalledWith({
        where: { month: '2024-02', settlementPaid: true },
        data: { settlementPaid: false },
      });
    });

    it('preserves explicit billDate within the selected month and trimmed detail for OTHER', async () => {
      fakePrisma.bill.create.mockResolvedValueOnce({
        id: 'b-other',
        billDate: new Date('2026-04-12T00:00:00.000Z'),
      });

      const res = await request(buildApp()).post('/api/bills').send({
        ...basePayload,
        type: 'OTHER',
        detail: '  Plumber repair  ',
        billDate: '2026-04-12',
        responsibleBy: 'AMANDA',
      });

      expect(res.status).toBe(201);
      expect(fakePrisma.bill.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'OTHER',
          detail: 'Plumber repair',
          billDate: new Date('2026-04-12T00:00:00.000Z'),
          paidBy: 'HENRIQUE',
          responsibleBy: 'AMANDA',
        }),
      });
    });

    it('forces responsibleBy to null and preserves detail for RECEIVED bills', async () => {
      fakePrisma.bill.create.mockResolvedValueOnce({
        id: 'b-recv',
        billDate: new Date('2026-04-30T00:00:00.000Z'),
      });

      const res = await request(buildApp()).post('/api/bills').send({
        amount: 50,
        type: 'RECEIVED',
        detail: 'Shared cashback',
        billMonth: '2026-04',
        paidBy: 'HENRIQUE',
        responsibleBy: 'HENRIQUE',
        isPaid: true,
      });

      expect(res.status).toBe(201);
      expect(fakePrisma.bill.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: 'RECEIVED',
          detail: 'Shared cashback',
          paidBy: 'HENRIQUE',
          responsibleBy: null,
        }),
      });
    });

    it('rejects full-responsibility bills without a payer or with the same payer', async () => {
      const app = buildApp();
      const missingPayer = await request(app).post('/api/bills').send({
        ...basePayload,
        paidBy: null,
        responsibleBy: 'AMANDA',
      });
      const samePerson = await request(app).post('/api/bills').send({
        ...basePayload,
        paidBy: 'HENRIQUE',
        responsibleBy: 'HENRIQUE',
      });

      expect(missingPayer.status).toBe(400);
      expect(samePerson.status).toBe(400);
      expect(fakePrisma.bill.create).not.toHaveBeenCalled();
    });

    it('rejects impossible calendar dates and billDates outside billMonth', async () => {
      const app = buildApp();
      const impossibleDate = await request(app).post('/api/bills').send({
        ...basePayload,
        billMonth: '2026-02',
        billDate: '2026-02-30',
      });
      const wrongMonth = await request(app).post('/api/bills').send({
        ...basePayload,
        billMonth: '2026-04',
        billDate: '2026-05-01',
      });

      expect(impossibleDate.status).toBe(400);
      expect(wrongMonth.status).toBe(400);
      expect(fakePrisma.bill.create).not.toHaveBeenCalled();
    });
  });

  describe('PUT /api/bills/:id', () => {
    it('returns 404 when the bill does not exist', async () => {
      fakePrisma.bill.findUnique.mockResolvedValueOnce(null);

      const res = await request(buildApp()).put('/api/bills/missing').send(basePayload);

      expect(res.status).toBe(404);
      expect(fakePrisma.bill.update).not.toHaveBeenCalled();
    });

    it('resets settlement status for both old and new months when moving a bill', async () => {
      fakePrisma.bill.findUnique.mockResolvedValueOnce({
        id: 'b-1',
        billDate: new Date('2026-03-31T00:00:00.000Z'),
      });
      fakePrisma.bill.update.mockResolvedValueOnce({
        id: 'b-1',
        billDate: new Date('2026-04-30T00:00:00.000Z'),
      });

      const res = await request(buildApp()).put('/api/bills/b-1').send(basePayload);

      expect(res.status).toBe(200);
      expect(fakePrisma.billMonthSettlement.updateMany).toHaveBeenCalledWith({
        where: { month: '2026-03', settlementPaid: true },
        data: { settlementPaid: false },
      });
      expect(fakePrisma.billMonthSettlement.updateMany).toHaveBeenCalledWith({
        where: { month: '2026-04', settlementPaid: true },
        data: { settlementPaid: false },
      });
    });
  });

  describe('DELETE /api/bills/:id and PATCH /api/bills/:id/paid', () => {
    it('deletes a bill and resets settlement for its month', async () => {
      fakePrisma.bill.findUnique.mockResolvedValueOnce({
        id: 'b-1',
        billDate: new Date('2026-04-30T00:00:00.000Z'),
      });
      fakePrisma.bill.delete.mockResolvedValueOnce({ id: 'b-1' });

      const res = await request(buildApp()).delete('/api/bills/b-1');

      expect(res.status).toBe(204);
      expect(fakePrisma.bill.delete).toHaveBeenCalledWith({ where: { id: 'b-1' } });
      expect(fakePrisma.billMonthSettlement.updateMany).toHaveBeenCalledWith({
        where: { month: '2026-04', settlementPaid: true },
        data: { settlementPaid: false },
      });
    });

    it('returns 404 when deleting a missing bill', async () => {
      fakePrisma.bill.findUnique.mockResolvedValueOnce(null);

      const res = await request(buildApp()).delete('/api/bills/missing');

      expect(res.status).toBe(404);
      expect(fakePrisma.bill.delete).not.toHaveBeenCalled();
    });

    it('toggles paid status and resets settlement for that month', async () => {
      fakePrisma.bill.findUnique.mockResolvedValueOnce({
        id: 'b-1',
        billDate: new Date('2026-04-30T00:00:00.000Z'),
      });
      fakePrisma.bill.update.mockResolvedValueOnce({
        id: 'b-1',
        isPaid: false,
        billDate: new Date('2026-04-30T00:00:00.000Z'),
      });

      const res = await request(buildApp()).patch('/api/bills/b-1/paid').send({ isPaid: false });

      expect(res.status).toBe(200);
      expect(fakePrisma.bill.update).toHaveBeenCalledWith({
        where: { id: 'b-1' },
        data: { isPaid: false },
      });
      expect(fakePrisma.billMonthSettlement.updateMany).toHaveBeenCalledWith({
        where: { month: '2026-04', settlementPaid: true },
        data: { settlementPaid: false },
      });
    });

    it('rejects invalid paid payloads and returns 404 for unknown bill ids', async () => {
      const app = buildApp();
      const invalid = await request(app).patch('/api/bills/b-1/paid').send({ isPaid: 'nope' });
      expect(invalid.status).toBe(400);

      fakePrisma.bill.findUnique.mockResolvedValueOnce(null);
      const missing = await request(app).patch('/api/bills/missing/paid').send({ isPaid: true });
      expect(missing.status).toBe(404);
    });
  });
});
