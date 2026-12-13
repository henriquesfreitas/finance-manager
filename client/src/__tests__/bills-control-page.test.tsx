import React from 'react';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bill } from '@/types/bill';
import { BillsControlPage } from '@/pages/BillsControlPage';

const mocks = vi.hoisted(() => ({
  bills: [] as Bill[],
  createBill: vi.fn(),
  updateBillPaid: vi.fn(),
  deleteBill: vi.fn(),
  setSettlementPaid: vi.fn(),
}));

vi.mock('@/hooks/useBills', () => ({
  useBills: () => ({ data: mocks.bills, isLoading: false, isError: false, refetch: vi.fn() }),
  useBillSettlements: () => ({ data: [], isLoading: false }),
  useCreateBill: () => ({ mutateAsync: mocks.createBill, isPending: false }),
  useUpdateBillPaid: () => ({ mutate: mocks.updateBillPaid, isPending: false }),
  useDeleteBill: () => ({ mutate: mocks.deleteBill, isPending: false }),
  useSetBillMonthSettlementPaid: () => ({ mutate: mocks.setSettlementPaid, isPending: false }),
}));

vi.mock('@/contexts/auth-context', () => ({
  useAuth: () => ({
    logout: vi.fn(),
    admin: { id: 'admin-1', username: 'Henrique', permissions: ['BILLS_CONTROL'] },
  }),
}));

vi.mock('@/components/EditBillDialog', () => ({ EditBillDialog: () => null }));
vi.mock('@/components/ThemeToggle', () => ({ ThemeToggle: () => null }));

function makeReceivedBill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'received-1',
    amount: '10.00',
    type: 'RECEIVED',
    detail: 'shared gift',
    billDate: '2026-10-31T00:00:00.000Z',
    paidBy: 'HENRIQUE',
    responsibleBy: null,
    isPaid: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  mocks.bills = [];
  mocks.createBill.mockReset().mockResolvedValue(undefined);
  mocks.updateBillPaid.mockReset();
  mocks.deleteBill.mockReset();
  mocks.setSettlementPaid.mockReset();
  window.localStorage.setItem('finance-manager:bills-language', 'en');
});

afterEach(() => cleanup());

describe('BillsControlPage received amounts', () => {
  it('shows details, receiver, fixed equal split, and the received amount action', async () => {
    const user = userEvent.setup();
    render(<BillsControlPage />);

    await user.selectOptions(screen.getByLabelText('Type'), 'RECEIVED');

    expect(screen.getByLabelText(/Who received/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Details/)).toBeInTheDocument();
    expect(screen.getByText('Amount split')).toBeInTheDocument();
    expect(screen.getByText('Split equally')).toBeInTheDocument();
    expect(screen.queryByLabelText('Bill responsibility')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add received amount' })).toBeInTheDocument();
  });

  it('submits a received amount with details, receiver, and equal responsibility', async () => {
    const user = userEvent.setup();
    render(<BillsControlPage />);

    await user.type(screen.getByLabelText('Amount (R$)'), '10');
    await user.selectOptions(screen.getByLabelText('Type'), 'RECEIVED');
    await user.type(screen.getByLabelText(/Details/), 'wedding gift');
    await user.selectOptions(screen.getByLabelText(/Who received/), 'HENRIQUE');
    await user.click(screen.getByRole('button', { name: 'Add received amount' }));

    await waitFor(() => expect(mocks.createBill).toHaveBeenCalledOnce());
    expect(mocks.createBill).toHaveBeenCalledWith(expect.objectContaining({
      amount: 10,
      type: 'RECEIVED',
      detail: 'wedding gift',
      paidBy: 'HENRIQUE',
      responsibleBy: null,
      isPaid: true,
    }));
  });

  it('excludes received amounts from monthly expenses and settles them opposite to expenses', () => {
    mocks.bills = [makeReceivedBill()];
    render(<BillsControlPage />);

    const month = screen.getByRole('heading', { name: 'October 2026' }).closest('section');
    expect(month).not.toBeNull();
    expect(within(month!).getByText('Monthly bill total').parentElement).toHaveTextContent(/R\$\s*0\.00/);
    expect(within(month!).getByText('Henrique pays Amanda R$5.00 to balance paid bills.')).toBeInTheDocument();
    expect(within(month!).getAllByText('Received by:')).toHaveLength(2);
    expect(within(month!).getAllByText('shared gift')).toHaveLength(2);
  });
});

describe('BillsControlPage settlement, defaults, and duplicate protection', () => {
  it('computes equal-split, full-responsibility, unpaid, unassigned, and odd-cent rounding correctly', () => {
    mocks.bills = [
      // Equal split paid by Henrique: R$ 100.01 → half is 50.005 (rounds to 50.01)
      {
        id: 'bill-1',
        amount: '100.01',
        type: 'INTERNET',
        detail: null,
        billDate: '2026-10-31T00:00:00.000Z',
        paidBy: 'HENRIQUE',
        responsibleBy: null,
        isPaid: true,
        createdAt: '2026-10-01T00:00:00.000Z',
      },
      // Full responsibility Amanda, paid by Henrique: R$ 40.00 → Amanda reimburses full 40.00
      {
        id: 'bill-2',
        amount: '40.00',
        type: 'CARD',
        detail: null,
        billDate: '2026-10-31T00:00:00.000Z',
        paidBy: 'HENRIQUE',
        responsibleBy: 'AMANDA',
        isPaid: true,
        createdAt: '2026-10-02T00:00:00.000Z',
      },
      // Unpaid bill: included in monthly total (20.00), excluded from settlement
      {
        id: 'bill-3',
        amount: '20.00',
        type: 'ENERGY',
        detail: null,
        billDate: '2026-10-31T00:00:00.000Z',
        paidBy: 'AMANDA',
        responsibleBy: null,
        isPaid: false,
        createdAt: '2026-10-03T00:00:00.000Z',
      },
      // Paid without payer: included in monthly total (15.00), excluded from settlement with warning
      {
        id: 'bill-4',
        amount: '15.00',
        type: 'CLEANING',
        detail: null,
        billDate: '2026-10-31T00:00:00.000Z',
        paidBy: null,
        responsibleBy: null,
        isPaid: true,
        createdAt: '2026-10-04T00:00:00.000Z',
      },
    ];

    render(<BillsControlPage />);
    const month = screen.getByRole('heading', { name: 'October 2026' }).closest('section')!;

    // Monthly total = 100.01 + 40.00 + 20.00 + 15.00 = 175.01
    expect(within(month).getByText('Monthly bill total').parentElement).toHaveTextContent(/R\$\s*175\.01/);
    // Settlement = 50.005 + 40.00 = 90.005 → rounds to R$ 90.01 owed by Amanda to Henrique
    expect(within(month).getByText('Amanda pays Henrique R$90.01 to balance paid bills.')).toBeInTheDocument();
    // Unassigned paid warning
    expect(within(month).getByText(/R\$15\.00.*excluded from settlement/i)).toBeInTheDocument();
  });

  it('defaults the form month to the previous month through day 10 and current month from day 11', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12, 0, 0)); // May 10, 2026
      const { unmount } = render(<BillsControlPage />);
      expect(screen.getByLabelText('Month')).toHaveValue('2026-04');
      unmount();

      vi.setSystemTime(new Date(2026, 4, 11, 12, 0, 0)); // May 11, 2026
      render(<BillsControlPage />);
      expect(screen.getByLabelText('Month')).toHaveValue('2026-05');
    } finally {
      vi.useRealTimers();
    }
  });

  it('blocks full-responsibility submission when payer is missing or equals responsible person', async () => {
    const user = userEvent.setup();
    render(<BillsControlPage />);

    await user.type(screen.getByLabelText('Amount (R$)'), '80');
    await user.selectOptions(screen.getByLabelText('Type'), 'CARD');
    await user.selectOptions(screen.getByLabelText('Bill responsibility'), 'HENRIQUE');

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add bill' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText(/Who paid/), 'HENRIQUE');
    expect(screen.getByRole('button', { name: 'Add bill' })).toBeDisabled();

    await user.selectOptions(screen.getByLabelText(/Who paid/), 'AMANDA');
    expect(screen.getByRole('button', { name: 'Add bill' })).toBeEnabled();
  });

  it('asks for confirmation before adding a duplicate INTERNET bill in the same month', async () => {
    const user = userEvent.setup();
    mocks.bills = [{
      id: 'existing-net',
      amount: '120.00',
      type: 'INTERNET',
      detail: null,
      billDate: '2026-10-31T00:00:00.000Z',
      paidBy: 'HENRIQUE',
      responsibleBy: null,
      isPaid: true,
      createdAt: '2026-10-01T00:00:00.000Z',
    }];
    render(<BillsControlPage />);

    await user.type(screen.getByLabelText('Amount (R$)'), '130');
    await user.selectOptions(screen.getByLabelText('Type'), 'INTERNET');
    const monthInput = screen.getByLabelText('Month');
    await user.clear(monthInput);
    await user.type(monthInput, '2026-10');
    await user.click(screen.getByRole('button', { name: 'Add bill' }));

    expect(mocks.createBill).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(mocks.createBill).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Add bill' }));
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Add anyway' }));
    await waitFor(() => expect(mocks.createBill).toHaveBeenCalledOnce());
    expect(mocks.createBill).toHaveBeenCalledWith(expect.objectContaining({
      amount: 130,
      type: 'INTERNET',
      billMonth: '2026-10',
    }));
  });

  it('toggles settlement paid status for a month', async () => {
    const user = userEvent.setup();
    mocks.bills = [makeReceivedBill()];
    render(<BillsControlPage />);

    const checkbox = screen.getByRole('checkbox', { name: /october 2026 settlement paid/i });
    await user.click(checkbox);

    expect(mocks.setSettlementPaid).toHaveBeenCalledWith(
      { month: '2026-10', settlementPaid: true },
      expect.any(Object),
    );
  });
});
