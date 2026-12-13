import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PromotionsPage } from '../pages/PromotionsPage';
import * as promoApi from '../services/promotion-api-client';
import type { PromotionWatch } from '../types/promotion';

vi.mock('../contexts/auth-context', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    admin: {
      id: 'admin-1',
      username: 'admin_finance',
      permissions: ['INVESTMENTS', 'BILLS_CONTROL', 'BUDGET', 'ADMIN', 'CONCURSOS', 'PROMOTIONS'],
    },
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('../contexts/theme-context', () => ({
  useTheme: () => ({ theme: 'light', setTheme: vi.fn(), toggleTheme: vi.fn() }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const sampleWatches: PromotionWatch[] = [
  {
    id: 'w-1',
    name: 'Kindle Paperwhite 16GB',
    url: 'https://www.amazon.com.br/dp/B09TMN58KL',
    store: 'AMAZON_BR',
    externalId: 'B09TMN58KL',
    targetPrice: 600,
    currentPrice: 549.9,
    lowestPrice: 549.9,
    lowestPriceAt: '2026-12-13T12:00:00.000Z',
    lastCheckedAt: '2026-12-13T12:00:00.000Z',
    lastFetchStatus: 'OK',
    lastFetchProvider: 'direct',
    lastFetchError: null,
    lastAlertedPrice: 549.9,
    lastAlertedAt: '2026-12-13T12:00:00.000Z',
    notes: 'Black version',
    status: 'ACTIVE',
    boughtAt: null,
    boughtPrice: null,
    archivedAt: null,
    createdAt: '2026-12-12T10:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    isTargetReached: true,
  },
  {
    id: 'w-2',
    name: 'Smart TV 50 4K',
    url: 'https://www.magazineluiza.com.br/smart-tv/p/1234567/',
    store: 'MAGALU',
    externalId: '1234567',
    targetPrice: 1800,
    currentPrice: null,
    lowestPrice: null,
    lowestPriceAt: null,
    lastCheckedAt: '2026-12-13T12:00:00.000Z',
    lastFetchStatus: 'BLOCKED',
    lastFetchProvider: 'direct',
    lastFetchError: 'Store restricted access (HTTP 403)',
    lastAlertedPrice: null,
    lastAlertedAt: null,
    notes: null,
    status: 'ACTIVE',
    boughtAt: null,
    boughtPrice: null,
    archivedAt: null,
    createdAt: '2026-12-12T11:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    isTargetReached: false,
  },
];

function renderPage() {
  window.localStorage.setItem('finance-manager:promotions-language', 'en');
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <PromotionsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(promoApi, 'fetchPromotions').mockResolvedValue(sampleWatches);
});

afterEach(() => {
  cleanup();
});

describe('PromotionsPage', () => {
  it('renders active watches, target-reached alert banner, and blocked status hint', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Kindle Paperwhite 16GB')).toBeInTheDocument();
    });

    expect(screen.getByText('1 product reached your target price!')).toBeInTheDocument();
    expect(screen.getByText('Smart TV 50 4K')).toBeInTheDocument();
    expect(screen.getByText('Amazon BR')).toBeInTheDocument();
    expect(screen.getByText('Magalu')).toBeInTheDocument();
    expect(screen.getByText('Restricted')).toBeInTheDocument();
  });

  it('submits a new watch via the form and calls createPromotion', async () => {
    const createSpy = vi.spyOn(promoApi, 'createPromotion').mockResolvedValue(sampleWatches[0]!);
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Kindle Paperwhite 16GB')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Product name'), {
      target: { value: 'Echo Dot 5' },
    });
    fireEvent.change(screen.getByLabelText(/Direct product URL/i), {
      target: { value: 'https://www.amazon.com.br/dp/B09B8V1LZ3' },
    });
    fireEvent.change(screen.getByLabelText('Target price (R$)'), {
      target: { value: '250' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Add watch/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Echo Dot 5',
        url: 'https://www.amazon.com.br/dp/B09B8V1LZ3',
        targetPrice: 250,
        notes: null,
        checkImmediately: true,
      });
    });
  });

  it('triggers on-demand price check and opens price history dialog', async () => {
    const checkSpy = vi.spyOn(promoApi, 'checkPromotion').mockResolvedValue({
      watch: sampleWatches[0]!,
      check: {
        id: 'chk-1',
        watchId: 'w-1',
        price: 549.9,
        status: 'OK',
        provider: 'direct',
        errorMessage: null,
        checkedAt: '2026-12-13T12:00:00.000Z',
      },
    });
    const historySpy = vi.spyOn(promoApi, 'fetchPromotionHistory').mockResolvedValue([
      {
        id: 'chk-1',
        watchId: 'w-1',
        price: 549.9,
        status: 'OK',
        provider: 'direct',
        errorMessage: null,
        checkedAt: '2026-12-13T12:00:00.000Z',
      },
    ]);

    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Kindle Paperwhite 16GB')).toBeInTheDocument();
    });

    const checkButtons = screen.getAllByRole('button', { name: /Check now/i });
    fireEvent.click(checkButtons[0]!);
    await waitFor(() => {
      expect(checkSpy).toHaveBeenCalledWith('w-1');
    });

    const historyButtons = screen.getAllByRole('button', { name: /History/i });
    fireEvent.click(historyButtons[0]!);
    await waitFor(() => {
      expect(historySpy).toHaveBeenCalledWith('w-1');
      expect(screen.getByText('Price check history')).toBeInTheDocument();
    });
  });

  it('switches UI copy between English and Portuguese', async () => {
    renderPage();

    await waitFor(() => {
      expect(screen.getByText('Promotion Price Alerts')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'pt' } });
    expect(screen.getByText('Alertas de Promoções')).toBeInTheDocument();
    expect(screen.getByText('Verificar todos agora')).toBeInTheDocument();
  });
});
