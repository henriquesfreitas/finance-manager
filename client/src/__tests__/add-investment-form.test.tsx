import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AddInvestmentForm } from '@/components/AddInvestmentForm';

const {
  createInvestment,
  createTreasuryInvestment,
  createFixedIncomeInvestment,
} = vi.hoisted(() => ({
  createInvestment: vi.fn(),
  createTreasuryInvestment: vi.fn(),
  createFixedIncomeInvestment: vi.fn(),
}));

vi.mock('@/hooks/useInvestments', () => ({
  useCreateInvestment: () => ({ mutate: createInvestment, isPending: false }),
  useCreateTreasuryInvestment: () => ({ mutate: createTreasuryInvestment, isPending: false }),
  useCreateFixedIncomeInvestment: () => ({ mutate: createFixedIncomeInvestment, isPending: false }),
  useTreasuryProducts: () => ({
    data: [{ id: 'prod-1', name: 'Tesouro IPCA+ 2026', slug: 'TESOURO-IPCA-2026', createdAt: '' }],
    isLoading: false,
  }),
}));

describe('AddInvestmentForm FII sectors', () => {
  beforeEach(() => {
    createInvestment.mockReset();
    createTreasuryInvestment.mockReset();
    createFixedIncomeInvestment.mockReset();
  });

  it.each(['FIIs — Tijolo', 'FIIs — Papel', 'FIIs — Misto'])(
    'submits a new investment with sector %s',
    async (sector) => {
      const user = userEvent.setup();
      render(<AddInvestmentForm />);

      const sectorSelect = screen.getByRole('combobox', { name: 'Sector' });
      expect(within(sectorSelect).queryByRole('option', { name: 'FIIs', exact: true })).not.toBeInTheDocument();
      expect(within(sectorSelect).queryByRole('option', { name: 'Renda Fixa', exact: true })).not.toBeInTheDocument();
      expect(within(sectorSelect).queryByRole('option', { name: 'Renda Fixa — CDB', exact: true })).not.toBeInTheDocument();

      await user.type(screen.getByLabelText('Ticker'), 'TEST11');
      await user.selectOptions(sectorSelect, sector);
      await user.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() => expect(createInvestment).toHaveBeenCalledWith({
        ticker: 'TEST11',
        sector,
      }, expect.any(Object)));
    },
  );
});

describe('AddInvestmentForm Renda Fixa taxonomy', () => {
  beforeEach(() => {
    createInvestment.mockReset();
    createTreasuryInvestment.mockReset();
    createFixedIncomeInvestment.mockReset();
  });

  it('submits Tesouro Direto under Renda Fixa', async () => {
    const user = userEvent.setup();
    render(<AddInvestmentForm />);

    await user.selectOptions(screen.getByLabelText('Investment type'), 'FIXED_INCOME');
    expect(screen.getByLabelText('Fixed income subtype')).toHaveValue('TREASURY');

    await user.selectOptions(screen.getByLabelText('Product'), 'prod-1');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(createTreasuryInvestment).toHaveBeenCalledWith('prod-1', expect.any(Object)));
  });

  it.each(['CDB', 'LCI', 'LCA'] as const)(
    'submits %s fixed income without custom ticker',
    async (subtype) => {
      const user = userEvent.setup();
      render(<AddInvestmentForm />);

      await user.selectOptions(screen.getByLabelText('Investment type'), 'FIXED_INCOME');
      await user.selectOptions(screen.getByLabelText('Fixed income subtype'), subtype);
      await user.type(screen.getByLabelText('Name'), `${subtype} Banco Inter DI`);
      await user.click(screen.getByRole('button', { name: 'Add' }));

      await waitFor(() => expect(createFixedIncomeInvestment).toHaveBeenCalledWith({
        fixedIncomeType: subtype,
        displayName: `${subtype} Banco Inter DI`,
      }, expect.any(Object)));
    },
  );

  it('submits Debênture with custom uppercase ticker', async () => {
    const user = userEvent.setup();
    render(<AddInvestmentForm />);

    await user.selectOptions(screen.getByLabelText('Investment type'), 'FIXED_INCOME');
    await user.selectOptions(screen.getByLabelText('Fixed income subtype'), 'DEBENTURE');
    await user.type(screen.getByLabelText('Name'), 'Debênture Petrobras');
    await user.type(screen.getByLabelText(/Code \/ Ticker/i), 'petr17');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(createFixedIncomeInvestment).toHaveBeenCalledWith({
      fixedIncomeType: 'DEBENTURE',
      displayName: 'Debênture Petrobras',
      ticker: 'PETR17',
    }, expect.any(Object)));
  });

  it('submits ETF Renda Fixa as STOCK with sector Renda Fixa — ETF', async () => {
    const user = userEvent.setup();
    render(<AddInvestmentForm />);

    await user.selectOptions(screen.getByLabelText('Investment type'), 'FIXED_INCOME');
    await user.selectOptions(screen.getByLabelText('Fixed income subtype'), 'ETF_RF');
    await user.type(screen.getByLabelText('Ticker'), 'gpca11');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(createInvestment).toHaveBeenCalledWith({
      ticker: 'GPCA11',
      sector: 'Renda Fixa — ETF',
    }, expect.any(Object)));
  });
});
