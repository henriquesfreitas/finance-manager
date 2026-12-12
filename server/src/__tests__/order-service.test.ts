import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createOrderService } from '../services/order-service.js';
import type { PrismaClient } from '../generated/prisma/client.js';

// ─── Prisma fake helpers ────────────────────────────────────────────────────

function makeDecimal(value: number) {
  return { toNumber: () => value, toString: () => value.toFixed(8) };
}

function makeOrderRow(overrides: Partial<{
  id: string;
  investmentId: string;
  type: string;
  quantity: number;
  price: number;
  code: string | null;
  maturityDate: Date | null;
  contractedRate: number | null;
  averagePriceAtSell: number | null;
  orderDate: Date;
  createdAt: Date;
  updatedAt: Date;
}> = {}) {
  const now = new Date('2026-01-15T12:00:00Z');
  return {
    id: overrides.id ?? 'order-1',
    investmentId: overrides.investmentId ?? 'inv-1',
    type: overrides.type ?? 'BUY',
    quantity: makeDecimal(overrides.quantity ?? 100),
    price: makeDecimal(overrides.price ?? 28.35),
    code: overrides.code ?? null,
    maturityDate: overrides.maturityDate ?? null,
    contractedRate: overrides.contractedRate == null ? null : makeDecimal(overrides.contractedRate),
    averagePriceAtSell: overrides.averagePriceAtSell == null ? null : makeDecimal(overrides.averagePriceAtSell),
    orderDate: overrides.orderDate ?? now,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now,
  };
}

function makeInvestmentRow(overrides: Partial<{
  id: string;
  ticker: string;
  archivedAt: Date | null;
  targetBuyQuantity: number | null;
  targetSellQuantity: number | null;
}> = {}) {
  return {
    id: overrides.id ?? 'inv-1',
    ticker: overrides.ticker ?? 'ITUB3',
    archivedAt: overrides.archivedAt ?? null,
    targetBuyQuantity: overrides.targetBuyQuantity == null
      ? null
      : makeDecimal(overrides.targetBuyQuantity),
    targetSellQuantity: overrides.targetSellQuantity == null
      ? null
      : makeDecimal(overrides.targetSellQuantity),
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
  };
}

function makeFakePrisma(overrides: {
  investmentFindUnique?: ReturnType<typeof vi.fn>;
  orderFindMany?: ReturnType<typeof vi.fn>;
  orderFindUnique?: ReturnType<typeof vi.fn>;
  orderCreate?: ReturnType<typeof vi.fn>;
  orderUpdate?: ReturnType<typeof vi.fn>;
  investmentUpdate?: ReturnType<typeof vi.fn>;
} = {}) {
  return {
    investment: {
      findUnique: overrides.investmentFindUnique ?? vi.fn().mockResolvedValue(null),
      update: overrides.investmentUpdate ?? vi.fn().mockResolvedValue({}),
    },
    order: {
      findMany: overrides.orderFindMany ?? vi.fn().mockResolvedValue([]),
      findUnique: overrides.orderFindUnique ?? vi.fn().mockResolvedValue(null),
      create: overrides.orderCreate ?? vi.fn().mockResolvedValue({}),
      update: overrides.orderUpdate ?? vi.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaClient;
}

// ─── createOrder ────────────────────────────────────────────────────────────

describe('createOrder', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a BUY order and returns the computed position', async () => {
    const investment = makeInvestmentRow();
    const newOrder = makeOrderRow({ quantity: 100, price: 28.35 });
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate: vi.fn().mockResolvedValue(newOrder),
      orderFindMany: vi.fn().mockResolvedValue([newOrder]),
    });

    const svc = createOrderService(db);
    const result = await svc.createOrder('inv-1', {
      type: 'BUY',
      quantity: 100,
      price: 28.35,
      orderDate: '2025-01-15',
    });

    expect(result.quantity).toBe('100');
    expect(result.averagePrice).toBe('28.35');
    expect(db.order.create).toHaveBeenCalled();
  });

  it('decreases the remaining target buy quantity after a BUY', async () => {
    const investment = makeInvestmentRow({ targetBuyQuantity: 100 });
    const newOrder = makeOrderRow({ quantity: 30, price: 28.35 });
    const investmentUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      investmentUpdate,
      orderCreate: vi.fn().mockResolvedValue(newOrder),
      orderFindMany: vi.fn().mockResolvedValue([newOrder]),
    });

    await createOrderService(db).createOrder('inv-1', {
      type: 'BUY',
      quantity: 30,
      price: 28.35,
      orderDate: '2025-01-15',
    });

    expect(investmentUpdate).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { targetBuyQuantity: 70 },
    });
  });

  it('does not let the remaining target buy quantity go below zero', async () => {
    const investment = makeInvestmentRow({ targetBuyQuantity: 25 });
    const newOrder = makeOrderRow({ quantity: 30, price: 28.35 });
    const investmentUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      investmentUpdate,
      orderCreate: vi.fn().mockResolvedValue(newOrder),
      orderFindMany: vi.fn().mockResolvedValue([newOrder]),
    });

    await createOrderService(db).createOrder('inv-1', {
      type: 'BUY',
      quantity: 30,
      price: 28.35,
      orderDate: '2025-01-15',
    });

    expect(investmentUpdate).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { targetBuyQuantity: 0 },
    });
  });

  it('decreases the remaining target sell quantity after a SELL', async () => {
    const investment = makeInvestmentRow({ targetSellQuantity: 100 });
    const existingBuy = makeOrderRow({ type: 'BUY', quantity: 100, price: 20 });
    const sellOrder = makeOrderRow({ type: 'SELL', quantity: 30, price: 25 });
    const investmentUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      investmentUpdate,
      orderFindMany: vi.fn().mockResolvedValue([existingBuy]),
      orderCreate: vi.fn().mockResolvedValue(sellOrder),
    });

    await createOrderService(db).createOrder('inv-1', {
      type: 'SELL', quantity: 30, price: 25, orderDate: '2025-01-15',
    });

    expect(investmentUpdate).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { targetSellQuantity: 70 },
    });
  });

  it('does not let the remaining target sell quantity go below zero', async () => {
    const investment = makeInvestmentRow({ targetSellQuantity: 25 });
    const existingBuy = makeOrderRow({ type: 'BUY', quantity: 100, price: 20 });
    const sellOrder = makeOrderRow({ type: 'SELL', quantity: 30, price: 25 });
    const investmentUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      investmentUpdate,
      orderFindMany: vi.fn().mockResolvedValue([existingBuy]),
      orderCreate: vi.fn().mockResolvedValue(sellOrder),
    });

    await createOrderService(db).createOrder('inv-1', {
      type: 'SELL', quantity: 30, price: 25, orderDate: '2025-01-15',
    });

    expect(investmentUpdate).toHaveBeenCalledWith({
      where: { id: 'inv-1' },
      data: { targetSellQuantity: 0 },
    });
  });

  it('does not consume target sell quantity for non-SELL orders', async () => {
    const investment = makeInvestmentRow({ targetSellQuantity: 100 });
    const buyOrder = makeOrderRow({ type: 'BUY', quantity: 30, price: 25 });
    const investmentUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      investmentUpdate,
      orderCreate: vi.fn().mockResolvedValue(buyOrder),
      orderFindMany: vi.fn().mockResolvedValue([buyOrder]),
    });

    await createOrderService(db).createOrder('inv-1', {
      type: 'BUY', quantity: 30, price: 25, orderDate: '2025-01-15',
    });

    expect(investmentUpdate).not.toHaveBeenCalled();
  });

  it('throws when the investment does not exist', async () => {
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(null),
    });

    const svc = createOrderService(db);
    await expect(
      svc.createOrder('nonexistent', {
        type: 'BUY',
        quantity: 100,
        price: 10,
        orderDate: '2025-01-01',
      }),
    ).rejects.toThrow('not found');
  });

  it('throws when the investment is archived', async () => {
    const archived = makeInvestmentRow({ archivedAt: new Date('2026-01-01') });
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(archived),
    });

    const svc = createOrderService(db);
    await expect(
      svc.createOrder('inv-1', {
        type: 'BUY',
        quantity: 100,
        price: 10,
        orderDate: '2025-01-01',
      }),
    ).rejects.toThrow('archived');
  });

  it('throws when SELL quantity exceeds current position', async () => {
    const investment = makeInvestmentRow();
    const existingOrder = makeOrderRow({ quantity: 50, price: 10 });
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderFindMany: vi.fn().mockResolvedValue([existingOrder]),
    });

    const svc = createOrderService(db);
    await expect(
      svc.createOrder('inv-1', {
        type: 'SELL',
        quantity: 100,
        price: 15,
        orderDate: '2025-06-01',
      }),
    ).rejects.toThrow('exceeds');
  });

  it('allows SELL when quantity equals current position', async () => {
    const investment = makeInvestmentRow();
    const existingBuy = makeOrderRow({ quantity: 100, price: 10 });
    const afterSell = [
      makeOrderRow({ type: 'BUY', quantity: 100, price: 10 }),
      makeOrderRow({ id: 'order-2', type: 'SELL', quantity: 100, price: 15 }),
    ];
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate: vi.fn().mockResolvedValue({}),
      orderFindMany: vi.fn()
        .mockResolvedValueOnce([existingBuy]) // for SELL validation
        .mockResolvedValueOnce(afterSell),     // for position computation
    });

    const svc = createOrderService(db);
    const result = await svc.createOrder('inv-1', {
      type: 'SELL',
      quantity: 100,
      price: 15,
      orderDate: '2025-06-01',
    });

    expect(result.quantity).toBe('0');
    expect(result.averagePrice).toBe('0');
  });

  it('auto-populates averagePriceAtSell from computed position on SELL create', async () => {
    const investment = makeInvestmentRow();
    // Two BUY orders: avg = (100*10 + 100*20) / 200 = 15
    const existingOrders = [
      makeOrderRow({ id: 'o1', type: 'BUY', quantity: 100, price: 10 }),
      makeOrderRow({ id: 'o2', type: 'BUY', quantity: 100, price: 20 }),
    ];
    const afterSellOrders = [
      ...existingOrders,
      makeOrderRow({ id: 'o3', type: 'SELL', quantity: 50, price: 25 }),
    ];
    const orderCreate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate,
      orderFindMany: vi.fn()
        .mockResolvedValueOnce(existingOrders)  // for SELL validation + PM computation
        .mockResolvedValueOnce(afterSellOrders), // for updated position
    });

    const svc = createOrderService(db);
    await svc.createOrder('inv-1', {
      type: 'SELL',
      quantity: 50,
      price: 25,
      orderDate: '2025-06-01',
    });

    // averagePriceAtSell should be the weighted average: 15
    const createCall = orderCreate.mock.calls[0]?.[0] as { data: { averagePriceAtSell: number } };
    expect(createCall.data.averagePriceAtSell).toBeCloseTo(15);
  });

  it('uses caller-supplied averagePriceAtSell when provided on SELL create', async () => {
    const investment = makeInvestmentRow();
    const existingBuy = makeOrderRow({ quantity: 100, price: 10 });
    const afterSell = [existingBuy, makeOrderRow({ id: 'o2', type: 'SELL', quantity: 50, price: 15 })];
    const orderCreate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate,
      orderFindMany: vi.fn()
        .mockResolvedValueOnce([existingBuy])
        .mockResolvedValueOnce(afterSell),
    });

    const svc = createOrderService(db);
    await svc.createOrder('inv-1', {
      type: 'SELL',
      quantity: 50,
      price: 15,
      orderDate: '2025-06-01',
      averagePriceAtSell: 9.99, // user override
    });

    const createCall = orderCreate.mock.calls[0]?.[0] as { data: { averagePriceAtSell: number } };
    expect(createCall.data.averagePriceAtSell).toBeCloseTo(9.99);
  });

  it('sets averagePriceAtSell to null for BUY orders', async () => {
    const investment = makeInvestmentRow();
    const newOrder = makeOrderRow({ quantity: 100, price: 28.35 });
    const orderCreate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate,
      orderFindMany: vi.fn().mockResolvedValue([newOrder]),
    });

    const svc = createOrderService(db);
    await svc.createOrder('inv-1', {
      type: 'BUY',
      quantity: 100,
      price: 28.35,
      orderDate: '2025-01-15',
    });

    const createCall = orderCreate.mock.calls[0]?.[0] as { data: { averagePriceAtSell: null } };
    expect(createCall.data.averagePriceAtSell).toBeNull();
  });

  it('rejects invalid input (e.g. negative quantity)', async () => {
    const db = makeFakePrisma();
    const svc = createOrderService(db);

    await expect(
      svc.createOrder('inv-1', {
        type: 'BUY',
        quantity: -5,
        price: 10,
        orderDate: '2025-01-01',
      }),
    ).rejects.toThrow();
  });

  it('persists code and maturityDate and preserves exact remaining principal on partial CDB redemption', async () => {
    const investment = makeInvestmentRow({ ticker: 'CDB-BANCO-INTER-DI' });
    const buy1 = makeOrderRow({ id: 'o1', type: 'BUY', quantity: 2000, price: 1, code: 'CDB52675207' });
    const buy2 = makeOrderRow({ id: 'o2', type: 'BUY', quantity: 3015, price: 1, code: 'CDB426AJJJ3' });
    const sell1 = makeOrderRow({ id: 'o3', type: 'SELL', quantity: 2000, price: 1.2, code: 'CDB52675207' });
    const orderCreate = vi.fn().mockResolvedValue(sell1);
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderCreate,
      orderFindMany: vi.fn()
        .mockResolvedValueOnce([buy1, buy2])
        .mockResolvedValueOnce([buy1, buy2, sell1]),
    });

    const result = await createOrderService(db).createOrder('inv-1', {
      type: 'SELL',
      quantity: 2000,
      price: 1.2,
      orderDate: '2026-05-02',
      code: ' cdb52675207 ',
      maturityDate: '2028-05-02',
    });

    const createCall = orderCreate.mock.calls[0]?.[0] as {
      data: { code: string; maturityDate: Date; averagePriceAtSell: number };
    };
    expect(createCall.data.code).toBe('CDB52675207');
    expect(createCall.data.maturityDate.toISOString().slice(0, 10)).toBe('2028-05-02');
    expect(createCall.data.averagePriceAtSell).toBeCloseTo(1);
    expect(result.quantity).toBe('3015');
    expect(result.averagePrice).toBe('1');
  });
});

// ─── listOrders ─────────────────────────────────────────────────────────────

describe('listOrders', () => {
  it('returns serialised order records sorted by date DESC', async () => {
    const orders = [
      makeOrderRow({ id: 'o2', orderDate: new Date('2025-06-01T12:00:00Z') }),
      makeOrderRow({ id: 'o1', orderDate: new Date('2025-01-01T12:00:00Z') }),
    ];
    const db = makeFakePrisma({
      orderFindMany: vi.fn().mockResolvedValue(orders),
    });

    const svc = createOrderService(db);
    const result = await svc.listOrders('inv-1');

    expect(result).toHaveLength(2);
    expect(result[0]?.id).toBe('o2');
    expect(result[0]?.orderDate).toBe('2025-06-01');
  });

  it('returns empty array when no orders exist', async () => {
    const db = makeFakePrisma({ orderFindMany: vi.fn().mockResolvedValue([]) });
    const svc = createOrderService(db);

    const result = await svc.listOrders('inv-1');
    expect(result).toEqual([]);
  });
});

// ─── listAllOrders ──────────────────────────────────────────────────────────

describe('listAllOrders', () => {
  it('returns orders enriched with ticker from investment', async () => {
    const orderWithInvestment = {
      ...makeOrderRow({ code: 'CDB52675207', maturityDate: new Date('2028-05-02T12:00:00Z') }),
      investment: { ticker: 'PETR4', displayName: null, sector: 'Petróleo e Gás', treasuryProduct: null },
    };
    const fixedIncomeOrder = {
      ...makeOrderRow({ id: 'order-2', code: 'CDB52675207' }),
      investment: {
        ticker: 'CDB-BANCO-INTER-DI',
        displayName: 'CDB Banco Inter DI',
        sector: 'Renda Fixa — CDB',
        treasuryProduct: null,
      },
    };
    const db = makeFakePrisma({
      orderFindMany: vi.fn().mockResolvedValue([orderWithInvestment, fixedIncomeOrder]),
    });

    const svc = createOrderService(db);
    const result = await svc.listAllOrders();

    expect(result).toHaveLength(2);
    expect(result[0]?.ticker).toBe('PETR4');
    expect(result[0]?.sector).toBe('Petróleo e Gás');
    expect(result[0]?.code).toBe('CDB52675207');
    expect(result[0]?.maturityDate).toBe('2028-05-02');
    expect(result[1]?.ticker).toBe('CDB Banco Inter DI');
    expect(db.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          investment: {
            select: {
              ticker: true,
              displayName: true,
              sector: true,
              treasuryProduct: { select: { name: true } },
            },
          },
        },
      }),
    );
  });
});

// ─── updateOrder ────────────────────────────────────────────────────────────

describe('updateOrder', () => {
  beforeEach(() => vi.clearAllMocks());

  it('updates the order and returns the new position', async () => {
    const investment = makeInvestmentRow();
    const existingOrder = makeOrderRow({ quantity: 100, price: 28.35 });
    const updatedOrder = makeOrderRow({ quantity: 100, price: 30 });
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderFindUnique: vi.fn().mockResolvedValue({ ...existingOrder, investmentId: 'inv-1' }),
      orderUpdate: vi.fn().mockResolvedValue(updatedOrder),
      orderFindMany: vi.fn().mockResolvedValue([updatedOrder]),
    });

    const svc = createOrderService(db);
    const result = await svc.updateOrder('inv-1', 'order-1', { price: 30 });

    expect(result.quantity).toBe('100');
    expect(result.averagePrice).toBe('30');
    expect(db.order.update).toHaveBeenCalled();
  });

  it('throws when the order is not found', async () => {
    const db = makeFakePrisma({
      orderFindUnique: vi.fn().mockResolvedValue(null),
    });

    const svc = createOrderService(db);
    await expect(
      svc.updateOrder('inv-1', 'nonexistent', { price: 30 }),
    ).rejects.toThrow('not found');
  });

  it('throws when the investment is archived', async () => {
    const archived = makeInvestmentRow({ archivedAt: new Date() });
    const order = { ...makeOrderRow(), investmentId: 'inv-1' };
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(archived),
      orderFindUnique: vi.fn().mockResolvedValue(order),
    });

    const svc = createOrderService(db);
    await expect(
      svc.updateOrder('inv-1', 'order-1', { price: 30 }),
    ).rejects.toThrow('archived');
  });

  it('rolls back and throws when edit would result in negative position', async () => {
    const investment = makeInvestmentRow();
    const originalOrder = {
      ...makeOrderRow({ type: 'BUY', quantity: 100, price: 10 }),
      investmentId: 'inv-1',
    };
    // After update, the order becomes a SELL of 200, but there's nothing to sell
    const afterUpdateOrders = [
      makeOrderRow({ id: 'order-1', type: 'SELL', quantity: 200, price: 15 }),
    ];

    const orderUpdate = vi.fn().mockResolvedValue({});
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderFindUnique: vi.fn().mockResolvedValue(originalOrder),
      orderUpdate,
      orderFindMany: vi.fn().mockResolvedValue(afterUpdateOrders),
    });

    const svc = createOrderService(db);
    await expect(
      svc.updateOrder('inv-1', 'order-1', { type: 'SELL', quantity: 200 }),
    ).rejects.toThrow('negative position');

    // Should have been called twice: once for the update, once for the rollback
    expect(orderUpdate).toHaveBeenCalledTimes(2);
  });

  it('updates and clears code and maturityDate', async () => {
    const investment = makeInvestmentRow();
    const existingOrder = makeOrderRow({
      quantity: 2000,
      price: 1,
      code: 'CDB52675207',
      maturityDate: new Date('2028-05-02T12:00:00Z'),
    });
    const orderUpdate = vi.fn().mockResolvedValue(existingOrder);
    const db = makeFakePrisma({
      investmentFindUnique: vi.fn().mockResolvedValue(investment),
      orderFindUnique: vi.fn().mockResolvedValue(existingOrder),
      orderUpdate,
      orderFindMany: vi.fn().mockResolvedValue([existingOrder]),
    });

    await createOrderService(db).updateOrder('inv-1', 'order-1', {
      code: '',
      maturityDate: null,
    });

    expect(orderUpdate).toHaveBeenCalledWith({
      where: { id: 'order-1' },
      data: {
        code: null,
        maturityDate: null,
      },
    });
  });
});
