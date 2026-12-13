import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import type { AppPermission } from '../generated/prisma/client.js';

const fakePrisma = {
  adminUser: { findMany: vi.fn() },
  budget: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    deleteMany: vi.fn(),
  },
  budgetItem: {
    create: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
};

vi.mock('../lib/prisma-client.js', () => ({ prisma: fakePrisma }));

const { createBudgetRouter } = await import('../routes/budget-routes.js');
const { requirePermission } = await import('../middleware/permission-middleware.js');

function buildApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.adminId = req.header('x-admin-id') ?? 'admin-1';
    req.permissions = (req.header('x-permissions')?.split(',') ?? ['BUDGET']) as AppPermission[];
    next();
  });
  app.use('/api/budgets', requirePermission('BUDGET'));
  app.use('/api', createBudgetRouter());
  return app;
}

const itemPayload = {
  value: -12.5,
  itemDate: '2026-10-20',
  description: 'Refund',
  additionalInfo: 'Adjustment',
  isPaid: false,
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe('budget routes', () => {
  it('requires the BUDGET permission', async () => {
    const response = await request(buildApp()).get('/api/budgets').set('x-permissions', 'INVESTMENTS');
    expect(response.status).toBe(403);
    expect(fakePrisma.budget.findMany).not.toHaveBeenCalled();
  });

  it('lists budgets scoped to the authenticated owner', async () => {
    fakePrisma.budget.findMany.mockResolvedValueOnce([]);
    const response = await request(buildApp()).get('/api/budgets').set('x-admin-id', 'owner-2');
    expect(response.status).toBe(200);
    expect(fakePrisma.budget.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ownerId: 'owner-2' } }));
  });

  it('lists only users that have budgets for ADMIN users', async () => {
    fakePrisma.adminUser.findMany.mockResolvedValueOnce([{ id: 'owner-2', username: 'pedro', budgets: [{ id: 'budget-1' }] }]);
    const response = await request(buildApp()).get('/api/budgets/users').set('x-permissions', 'BUDGET,ADMIN');
    expect(response.status).toBe(200);
    expect(fakePrisma.adminUser.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { budgets: { some: {} } } }));
    expect(response.body).toEqual([{ id: 'owner-2', username: 'pedro', budgets: [{ id: 'budget-1' }] }]);
  });

  it('denies the user list to users without ADMIN permission', async () => {
    const response = await request(buildApp()).get('/api/budgets/users');
    expect(response.status).toBe(403);
    expect(fakePrisma.adminUser.findMany).not.toHaveBeenCalled();
  });

  it('creates a budget using the session owner and a trimmed name', async () => {
    fakePrisma.budget.create.mockResolvedValueOnce({ id: 'budget-1', name: 'Travel', ownerId: 'owner-2' });
    const response = await request(buildApp()).post('/api/budgets').set('x-admin-id', 'owner-2').send({ name: ' Travel ' });
    expect(response.status).toBe(201);
    expect(fakePrisma.budget.create).toHaveBeenCalledWith({ data: { name: 'Travel', ownerId: 'owner-2' } });
  });

  it('does not return a budget owned by someone else', async () => {
    fakePrisma.budget.findFirst.mockResolvedValueOnce(null);
    const response = await request(buildApp()).get('/api/budgets/private-budget').set('x-admin-id', 'owner-2');
    expect(response.status).toBe(404);
    expect(fakePrisma.budget.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'private-budget', ownerId: 'owner-2' } }));
  });

  it('allows ADMIN to view another owner budget', async () => {
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'shared-budget', ownerId: 'owner-2', items: [] });
    const response = await request(buildApp()).get('/api/budgets/shared-budget').set('x-permissions', 'BUDGET,ADMIN');
    expect(response.status).toBe(200);
    expect(fakePrisma.budget.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'shared-budget' } }));
  });

  it('creates signed item values under a budget owned by the session user', async () => {
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'budget-1' });
    fakePrisma.budgetItem.create.mockResolvedValueOnce({ id: 'item-1', budgetId: 'budget-1', ...itemPayload });
    const response = await request(buildApp()).post('/api/budgets/budget-1/items').set('x-admin-id', 'owner-2').send(itemPayload);
    expect(response.status).toBe(201);
    expect(fakePrisma.budget.findFirst).toHaveBeenCalledWith({ where: { id: 'budget-1', ownerId: 'owner-2' }, select: { id: true } });
    expect(fakePrisma.budgetItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ budgetId: 'budget-1', value: -12.5 }) }));
  });

  it('allows ADMIN to add, edit, and remove items in another user budget', async () => {
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'shared-budget' });
    fakePrisma.budgetItem.create.mockResolvedValueOnce({ id: 'new-item' });
    fakePrisma.budgetItem.findFirst.mockResolvedValue({ id: 'existing-item' });
    fakePrisma.budgetItem.update.mockResolvedValueOnce({ id: 'existing-item' });

    const app = buildApp();
    const create = await request(app).post('/api/budgets/shared-budget/items').set('x-permissions', 'BUDGET,ADMIN').send(itemPayload);
    const update = await request(app).put('/api/budgets/shared-budget/items/existing-item').set('x-permissions', 'BUDGET,ADMIN').send(itemPayload);
    const remove = await request(app).delete('/api/budgets/shared-budget/items/existing-item').set('x-permissions', 'BUDGET,ADMIN');

    expect(create.status).toBe(201);
    expect(update.status).toBe(200);
    expect(remove.status).toBe(204);
    expect(fakePrisma.budget.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'shared-budget' } }));
    expect(fakePrisma.budgetItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'existing-item', budgetId: 'shared-budget' } }));
  });

  it('defaults a new item to unpaid and rejects invalid precision and dates', async () => {
    fakePrisma.budget.findFirst.mockResolvedValue({ id: 'budget-1' });
    fakePrisma.budgetItem.create.mockResolvedValue({ id: 'item-1' });
    const app = buildApp();
    const defaultPaidResponse = await request(app).post('/api/budgets/budget-1/items').send({ value: 0, itemDate: '2026-10-20' });
    expect(defaultPaidResponse.status).toBe(201);
    expect(fakePrisma.budgetItem.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ isPaid: false }) }));
    const invalidValue = await request(app).post('/api/budgets/budget-1/items').send({ value: 1.234, itemDate: '2026-10-20' });
    const invalidDate = await request(app).post('/api/budgets/budget-1/items').send({ value: 1, itemDate: '2026-02-30' });
    expect(invalidValue.status).toBe(400);
    expect(invalidDate.status).toBe(400);
  });

  it('does not update or delete an item unless its budget belongs to the session user', async () => {
    fakePrisma.budgetItem.findFirst.mockResolvedValue(null);
    const app = buildApp();
    const update = await request(app).put('/api/budgets/budget-1/items/item-1').send(itemPayload);
    const remove = await request(app).delete('/api/budgets/budget-1/items/item-1');
    expect(update.status).toBe(404);
    expect(remove.status).toBe(404);
    expect(fakePrisma.budgetItem.update).not.toHaveBeenCalled();
    expect(fakePrisma.budgetItem.delete).not.toHaveBeenCalled();
  });

  it('renames a budget for its owner or an ADMIN and rejects blank names or non-owners', async () => {
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'budget-1' });
    fakePrisma.budget.update.mockResolvedValueOnce({ id: 'budget-1', name: 'Renamed' });
    const app = buildApp();

    const renamed = await request(app)
      .put('/api/budgets/budget-1')
      .set('x-admin-id', 'owner-2')
      .send({ name: '  Renamed  ' });
    expect(renamed.status).toBe(200);
    expect(fakePrisma.budget.findFirst).toHaveBeenCalledWith({
      where: { id: 'budget-1', ownerId: 'owner-2' },
      select: { id: true },
    });
    expect(fakePrisma.budget.update).toHaveBeenCalledWith({
      where: { id: 'budget-1' },
      data: { name: 'Renamed' },
    });

    const invalid = await request(app).put('/api/budgets/budget-1').send({ name: '   ' });
    expect(invalid.status).toBe(400);

    fakePrisma.budget.findFirst.mockResolvedValueOnce(null);
    const notFound = await request(app)
      .put('/api/budgets/private-budget')
      .set('x-admin-id', 'owner-2')
      .send({ name: 'Nope' });
    expect(notFound.status).toBe(404);
  });

  it('deletes an empty budget and blocks deletion with 409 when items exist or arrive concurrently', async () => {
    const app = buildApp();

    // Non-empty budget is rejected with 409 without calling deleteMany
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'budget-1', _count: { items: 2 } });
    const nonEmpty = await request(app).delete('/api/budgets/budget-1').set('x-admin-id', 'owner-2');
    expect(nonEmpty.status).toBe(409);
    expect(fakePrisma.budget.deleteMany).not.toHaveBeenCalled();

    // Race condition: empty on read, but an item was added before deleteMany ran
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'budget-1', _count: { items: 0 } });
    fakePrisma.budget.deleteMany.mockResolvedValueOnce({ count: 0 });
    const raced = await request(app).delete('/api/budgets/budget-1').set('x-admin-id', 'owner-2');
    expect(raced.status).toBe(409);

    // Empty budget owned by caller succeeds with 204
    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'budget-1', _count: { items: 0 } });
    fakePrisma.budget.deleteMany.mockResolvedValueOnce({ count: 1 });
    const deleted = await request(app).delete('/api/budgets/budget-1').set('x-admin-id', 'owner-2');
    expect(deleted.status).toBe(204);
    expect(fakePrisma.budget.deleteMany).toHaveBeenCalledWith({
      where: { id: 'budget-1', ownerId: 'owner-2', items: { none: {} } },
    });

    // Non-owner gets 404; ADMIN can delete another owner's empty budget
    fakePrisma.budget.findFirst.mockResolvedValueOnce(null);
    const forbidden = await request(app).delete('/api/budgets/other-budget').set('x-admin-id', 'owner-2');
    expect(forbidden.status).toBe(404);

    fakePrisma.budget.findFirst.mockResolvedValueOnce({ id: 'other-budget', _count: { items: 0 } });
    fakePrisma.budget.deleteMany.mockResolvedValueOnce({ count: 1 });
    const adminDeleted = await request(app)
      .delete('/api/budgets/other-budget')
      .set('x-permissions', 'BUDGET,ADMIN');
    expect(adminDeleted.status).toBe(204);
    expect(fakePrisma.budget.deleteMany).toHaveBeenLastCalledWith({
      where: { id: 'other-budget', items: { none: {} } },
    });
  });
});
