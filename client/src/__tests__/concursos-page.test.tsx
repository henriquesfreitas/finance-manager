import React from 'react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConcursosPage } from '../pages/ConcursosPage';
import * as concursoApi from '../services/concurso-api-client';
import type { ConcursoRunsResponse, ConcursosListResponse } from '../types/concurso';

vi.mock('../contexts/auth-context', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    admin: {
      id: 'admin-1',
      username: 'admin_finance',
      permissions: ['INVESTMENTS', 'BILLS_CONTROL', 'BUDGET', 'ADMIN', 'CONCURSOS'],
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

const sampleListResponse: ConcursosListResponse = {
  items: [
    {
      id: 'c-1',
      fingerprint: 'sc:prefeitura-tubarao',
      title: 'Prefeitura de Tubarão - SC — Analista de TI',
      organization: 'Prefeitura de Tubarão',
      banca: 'FEPESE',
      status: 'OPEN',
      locationScope: 'SANTA_CATARINA',
      city: 'Tubarão',
      state: 'SC',
      workMode: 'IN_PERSON',
      roles: ['Analista de TI'],
      educationRequirement: 'Superior em Sistemas de Informação ou áreas afins',
      acceptsSistemasInformacao: true,
      salaryText: 'R$ 8.500,00',
      vacanciesText: '2 vagas',
      registrationStart: '2026-12-01T00:00:00.000Z',
      registrationEnd: '2027-01-30T00:00:00.000Z',
      sourceName: 'PCI Concursos — Santa Catarina',
      sourceUrl: 'https://www.pciconcursos.com.br/noticias/tubarao',
      editalUrl: 'https://www.pciconcursos.com.br/edital-tubarao.pdf',
      aiSummary: 'Aceita graduação em Sistemas de Informação com lotação em Tubarão/SC.',
      aiConfidence: 'HIGH',
      firstSeenAt: '2026-12-13T12:00:00.000Z',
      lastSeenAt: '2026-12-13T12:00:00.000Z',
      missedFullRunsCount: 0,
      closedAt: null,
      notifiedOpenAt: null,
      notifiedUpcomingAt: null,
      isFavorite: false,
      isDismissed: false,
      notes: null,
      createdAt: '2026-12-13T12:00:00.000Z',
      updatedAt: '2026-12-13T12:00:00.000Z',
    },
  ],
  counts: {
    open: 1,
    upcoming: 2,
    closed: 3,
    favorites: 0,
    dismissed: 0,
    totalActive: 6,
  },
  activeRun: null,
};

const sampleRunsResponse: ConcursoRunsResponse = {
  runs: [
    {
      id: 'run-1',
      trigger: 'SCHEDULED',
      status: 'PARTIAL',
      startedAt: '2026-12-13T12:00:00.000Z',
      finishedAt: '2026-12-13T12:00:18.000Z',
      sourcesCheckedCount: 2,
      sourcesSucceededCount: 1,
      itemsScrapedCount: 40,
      candidatesEvaluatedCount: 4,
      newFoundCount: 1,
      reopenedOrOpenedCount: 0,
      closedCount: 0,
      aiProvider: 'gemini',
      aiModel: 'gemini-3.5-flash-lite -> gemini-3.1-flash-lite',
      aiStatus: 'OK',
      aiErrorMessage: null,
      limitations: [
        'Concursos no Brasil — Nacional: HTTP 503 while fetching Concursos no Brasil — Nacional',
        'Daily quota reached on gemini-3.5-flash-lite; switched to fallback model gemini-3.1-flash-lite.',
      ],
      errorMessage: null,
      telegramNotified: true,
      telegramError: null,
      createdAt: '2026-12-13T12:00:00.000Z',
      updatedAt: '2026-12-13T12:00:18.000Z',
      sourceLogs: [
        {
          id: 'log-1',
          runId: 'run-1',
          sourceKey: 'pci_sc',
          sourceName: 'PCI Concursos — Santa Catarina',
          sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
          status: 'OK',
          httpStatus: 200,
          itemsScraped: 40,
          candidatesMatched: 4,
          detailPagesFetched: 4,
          detailPagesFailed: 0,
          durationMs: 420,
          warningMessage: null,
          errorMessage: null,
          createdAt: '2026-12-13T12:00:05.000Z',
        },
        {
          id: 'log-2',
          runId: 'run-1',
          sourceKey: 'cnb_nacional',
          sourceName: 'Concursos no Brasil — Nacional',
          sourceUrl: 'https://concursosnobrasil.com/concursos/br/',
          status: 'ERROR',
          httpStatus: 503,
          itemsScraped: 0,
          candidatesMatched: 0,
          detailPagesFetched: 0,
          detailPagesFailed: 0,
          durationMs: 180,
          warningMessage: null,
          errorMessage: 'HTTP 503 while fetching Concursos no Brasil — Nacional',
          createdAt: '2026-12-13T12:00:06.000Z',
        },
      ],
    },
  ],
};

function renderPage(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ConcursosPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem('finance-manager:concursos-language', 'en');
  vi.spyOn(concursoApi, 'fetchConcursos').mockResolvedValue(sampleListResponse);
  vi.spyOn(concursoApi, 'fetchConcursoRuns').mockResolvedValue(sampleRunsResponse);
  vi.spyOn(concursoApi, 'triggerConcursoSearch').mockResolvedValue({
    run: {
      id: 'run-2',
      status: 'RUNNING',
      trigger: 'MANUAL_UI',
      startedAt: '2026-12-13T12:10:00.000Z',
    },
  });
  vi.spyOn(concursoApi, 'updateConcurso').mockResolvedValue({
    ...sampleListResponse.items[0]!,
    isFavorite: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ConcursosPage', () => {
  it('renders discovered concursos and automatically expands partial search log with sites checked and limitations', async () => {
    renderPage();

    expect(
      await screen.findByText('Prefeitura de Tubarão - SC — Analista de TI'),
    ).toBeInTheDocument();
    expect(screen.getByText('Near Tubarão / SC')).toBeInTheDocument();

    // Search run log auto-expanded because status is PARTIAL
    expect(screen.getByText('Completed with limitations')).toBeInTheDocument();
    expect(screen.getByText(/Daily quota reached on gemini-3\.5-flash-lite/)).toBeInTheDocument();
    expect(screen.getByText('PCI Concursos — Santa Catarina')).toBeInTheDocument();
    expect(screen.getByText('Concursos no Brasil — Nacional')).toBeInTheDocument();
  });

  it('triggers a manual search when clicking "Run search now"', async () => {
    renderPage();

    const button = await screen.findByRole('button', { name: /run search now/i });
    fireEvent.click(button);

    await waitFor(() => {
      expect(concursoApi.triggerConcursoSearch).toHaveBeenCalledOnce();
    });
  });

  it('allows toggling favorite status and switching language to Portuguese', async () => {
    renderPage();

    const favoriteBtn = await screen.findByRole('button', { name: 'Favorite' });
    fireEvent.click(favoriteBtn);

    await waitFor(() => {
      expect(concursoApi.updateConcurso).toHaveBeenCalledWith('c-1', { isFavorite: true });
    });

    const langSelect = screen.getByLabelText('Language');
    fireEvent.change(langSelect, { target: { value: 'pt' } });
    expect(await screen.findByText('Monitor de Concursos de TI')).toBeInTheDocument();
  });
});
