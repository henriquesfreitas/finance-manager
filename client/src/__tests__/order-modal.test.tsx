import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderModal } from '@/components/OrderModal';
import type { InvestmentListItem } from '@/types/investment';

const createOrderMutate = vi.fn();
const updateOrderMutate = vi.fn();
const deleteOrderMutate = vi.fn();

const mockOrders = [
  {
    id: 'order-1',
    investmentId: 'inv-1',
    type: 'BUY' as const,
    quantity: '100',
    price: '49.72',
    orderDate: '2025-01-01',
    contractedRate: null,
    averagePriceAtSell: null,
    createdAt: '2025-01-01T12:00:00.000Z',
    updatedAt: '2025-01-01T12:00:00.000Z',
  },
];

vi.mock('@/hooks/useOrders', () => ({
  useOrders: () => ({ data: mockOrders, isLoading: false, isError: false, error: null }),
  useCreateOrder: () => ({ mutate: createOrderMutate, isPending: false }),
  useUpdateOrder: () => ({ mutate: updateOrderMutate, isPending: false }),
  useDeleteOrder: () => ({ mutate: deleteOrderMutate, isPending: false }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockInvestment: InvestmentListItem = {
  id: 'inv-1',
  ticker: 'AXIA7',
  type: 'STOCK',
  sector: 'Energia Elétrica',
  archivedAt: null,
  targetSellPrice: null,
  targetBuyPrice: null,
  targetBuyQuantity: null,
  targetSellQuantity: null,
  recommendation: null,
  currentValue: null,
  treasuryProductId: null,
  treasuryProductName: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  position: { quantity: '100.00000000', averagePrice: '49.72000000' },
  quote: null,
};

describe('OrderModal future order date confirmation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('bills_language', 'en');
  });

  it('asks for confirmation before creating an order with a future date', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={mockInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Quantity'), '34');
    await user.type(screen.getByLabelText('Unit Price (R$)'), '46.16');

    const dateInput = screen.getByLabelText('Order Date');
    await user.clear(dateInput);
    await user.type(dateInput, '2099-12-15');

    await user.click(screen.getByRole('button', { name: 'Add Order' }));

    // Should prompt before submitting
    expect(createOrderMutate).not.toHaveBeenCalled();
    const alert = screen.getByRole('alertdialog');
    expect(within(alert).getByText('Order date is in the future')).toBeInTheDocument();
    expect(within(alert).getByText(/15\/12\/2099/)).toBeInTheDocument();

    // Cancelling keeps the mutation uncalled
    await user.click(within(alert).getByRole('button', { name: 'Cancel' }));
    expect(createOrderMutate).not.toHaveBeenCalled();

    // Re-submitting and confirming proceeds with the future-dated order
    await user.click(screen.getByRole('button', { name: 'Add Order' }));
    const alertAgain = screen.getByRole('alertdialog');
    await user.click(within(alertAgain).getByRole('button', { name: 'Proceed anyway' }));

    expect(createOrderMutate).toHaveBeenCalledTimes(1);
    const [payload] = createOrderMutate.mock.calls[0];
    expect(payload.quantity).toBe(34);
    expect(payload.price).toBe(46.16);
    expect(payload.orderDate.toLocaleDateString('en-CA')).toBe('2099-12-15');
  });

  it('submits immediately without confirmation when order date is not in the future', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={mockInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Quantity'), '10');
    await user.type(screen.getByLabelText('Unit Price (R$)'), '50');
    await user.click(screen.getByRole('button', { name: 'Add Order' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(createOrderMutate).toHaveBeenCalledTimes(1);
  });

  it('asks for confirmation before updating an existing order to a future date', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={mockInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: /Edit order from/i }));

    const editForm = screen.getByRole('form', { name: 'Edit order' });
    const editDateInput = within(editForm).getByLabelText('Order date');
    await user.clear(editDateInput);
    await user.type(editDateInput, '2099-12-15');

    await user.click(within(editForm).getByRole('button', { name: 'Save order' }));

    expect(updateOrderMutate).not.toHaveBeenCalled();
    const alert = screen.getByRole('alertdialog');
    expect(within(alert).getByText('Order date is in the future')).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Proceed anyway' }));

    expect(updateOrderMutate).toHaveBeenCalledTimes(1);
    const [payload] = updateOrderMutate.mock.calls[0];
    expect(payload.orderId).toBe('order-1');
    expect(payload.data.orderDate.toLocaleDateString('en-CA')).toBe('2099-12-15');
  });
});

describe('OrderModal fixed income flows', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.setItem('bills_language', 'en');
  });

  const cdbInvestment: InvestmentListItem = {
    ...mockInvestment,
    id: 'inv-cdb',
    ticker: 'CDB-BANCO-INTER-DI',
    displayName: 'CDB Banco Inter DI',
    type: 'FIXED_INCOME',
    fixedIncomeType: 'CDB',
    sector: 'Renda Fixa — CDB',
    currentValue: '5500',
    position: { quantity: '5015', averagePrice: '1' },
  };

  const debentureInvestment: InvestmentListItem = {
    ...mockInvestment,
    id: 'inv-deb',
    ticker: 'PETR17',
    displayName: 'Debênture Petrobras',
    type: 'FIXED_INCOME',
    fixedIncomeType: 'DEBENTURE',
    sector: 'Renda Fixa — Debênture',
    currentValue: '1050',
    position: { quantity: '2', averagePrice: '1000' },
  };

  it('submits a principal-based CDB BUY with code, contractedRate, and maturityDate', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={cdbInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: 'CDB Banco Inter DI' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'BONUS' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'SPLIT' })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Amount Invested (R$)'), '2000');
    await user.type(screen.getByLabelText(/Code \/ Código/i), 'cdb52675207');
    await user.type(screen.getByLabelText(/Contracted Rate/i), '100');
    await user.type(screen.getByLabelText(/Maturity Date/i), '2028-05-02');
    await user.click(screen.getByRole('button', { name: 'Add Order' }));

    expect(createOrderMutate).toHaveBeenCalledTimes(1);
    const [payload] = createOrderMutate.mock.calls[0];
    expect(payload.type).toBe('BUY');
    expect(payload.quantity).toBe(2000);
    expect(payload.price).toBe(1);
    expect(payload.code).toBe('CDB52675207');
    expect(payload.contractedRate).toBe(100);
    expect(payload.maturityDate.toLocaleDateString('en-CA')).toBe('2028-05-02');
  });

  it('submits a principal-based CDB SELL deriving price = received / redeemedPrincipal', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={cdbInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    await user.selectOptions(screen.getByLabelText('Type'), 'SELL');
    await user.type(screen.getByLabelText('Redeemed Principal (R$)'), '2000');
    await user.type(screen.getByLabelText('Amount Received (R$)'), '2400');
    await user.type(screen.getByLabelText(/Code \/ Código/i), 'cdb52675207');
    await user.click(screen.getByRole('button', { name: 'Add Order' }));

    expect(createOrderMutate).toHaveBeenCalledTimes(1);
    const [payload] = createOrderMutate.mock.calls[0];
    expect(payload.type).toBe('SELL');
    expect(payload.quantity).toBe(2000);
    expect(payload.price).toBeCloseTo(1.2);
    expect(payload.code).toBe('CDB52675207');
  });

  it('submits a unit-based Debênture BUY deriving unit price from Total Invested / Quantity', async () => {
    const user = userEvent.setup();
    render(
      <OrderModal
        open={true}
        onOpenChange={vi.fn()}
        investment={debentureInvestment}
        onOpenTicker={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Quantity'), '2');
    await user.type(screen.getByLabelText('Total Invested (R$)'), '2100');
    await user.type(screen.getByLabelText(/Code \/ Código/i), 'petr17');
    await user.click(screen.getByRole('button', { name: 'Add Order' }));

    expect(createOrderMutate).toHaveBeenCalledTimes(1);
    const [payload] = createOrderMutate.mock.calls[0];
    expect(payload.type).toBe('BUY');
    expect(payload.quantity).toBe(2);
    expect(payload.price).toBeCloseTo(1050);
    expect(payload.code).toBe('PETR17');
  });
});
