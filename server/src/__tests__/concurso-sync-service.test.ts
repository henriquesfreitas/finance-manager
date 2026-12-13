import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../generated/prisma/client.js';
import { runConcursoSearch } from '../services/concursos/concurso-sync-service.js';
import type { SourceScrapeResult } from '../services/concursos/types.js';

interface StoredConcurso {
  id: string;
  fingerprint: string;
  title: string;
  organization: string;
  status: 'OPEN' | 'UPCOMING' | 'CLOSED';
  locationScope: 'SANTA_CATARINA' | 'REMOTE' | 'NACIONAL';
  city: string | null;
  state: string | null;
  workMode: 'IN_PERSON' | 'HYBRID' | 'REMOTE' | 'UNSPECIFIED';
  salaryText: string | null;
  registrationEnd: Date | null;
  sourceUrl: string;
  aiSummary: string | null;
  aiConfidence: string | null;
  missedFullRunsCount: number;
  closedAt: Date | null;
  notifiedOpenAt: Date | null;
  notifiedUpcomingAt: Date | null;
}

function makeFakeDb(initialConcursos: StoredConcurso[] = []) {
  const concursos = [...initialConcursos];
  let createdRunUpdate: Record<string, unknown> | null = null;
  const sourceLogsCreated: unknown[] = [];

  const db = {
    concursoSearchRun: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'run-1', startedAt: new Date('2026-12-14T12:00:00Z') }),
      update: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        createdRunUpdate = data;
        return { id: 'run-1', ...data };
      }),
    },
    concursoSearchSourceLog: {
      createMany: vi.fn().mockImplementation(async ({ data }: { data: unknown[] }) => {
        sourceLogsCreated.push(...data);
        return { count: data.length };
      }),
    },
    concurso: {
      findMany: vi.fn().mockImplementation(async (args?: { where?: { status?: string } }) => {
        if (args?.where?.status === 'OPEN') {
          return concursos.filter((c) => c.status === 'OPEN');
        }
        return concursos;
      }),
      create: vi.fn().mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
        const record: StoredConcurso = {
          id: `concurso-${String(concursos.length + 1)}`,
          fingerprint: String(data['fingerprint']),
          title: String(data['title']),
          organization: String(data['organization']),
          status: data['status'] as StoredConcurso['status'],
          locationScope: data['locationScope'] as StoredConcurso['locationScope'],
          city: (data['city'] as string | null) ?? null,
          state: (data['state'] as string | null) ?? null,
          workMode: (data['workMode'] as StoredConcurso['workMode']) ?? 'UNSPECIFIED',
          salaryText: (data['salaryText'] as string | null) ?? null,
          registrationEnd: (data['registrationEnd'] as Date | null) ?? null,
          sourceUrl: String(data['sourceUrl']),
          aiSummary: (data['aiSummary'] as string | null) ?? null,
          aiConfidence: (data['aiConfidence'] as string | null) ?? null,
          missedFullRunsCount: 0,
          closedAt: (data['closedAt'] as Date | null) ?? null,
          notifiedOpenAt: null,
          notifiedUpcomingAt: null,
        };
        concursos.push(record);
        return record;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }: { where: { id: string }; data: Partial<StoredConcurso> }) => {
        const target = concursos.find((c) => c.id === where.id)!;
        Object.assign(target, data);
        return target;
      }),
      updateMany: vi.fn().mockImplementation(async ({ where, data }: { where: Record<string, unknown>; data: Partial<StoredConcurso> }) => {
        let count = 0;
        for (const item of concursos) {
          if (where['status'] === 'OPEN' && where['registrationEnd']) {
            const ltDate = (where['registrationEnd'] as { lt: Date }).lt;
            if (item.status === 'OPEN' && item.registrationEnd && item.registrationEnd < ltDate) {
              Object.assign(item, data);
              count += 1;
            }
          } else if (where['id'] && typeof where['id'] === 'object' && 'in' in where['id']) {
            const ids = (where['id'] as { in: string[] }).in;
            if (ids.includes(item.id)) {
              Object.assign(item, data);
              count += 1;
            }
          }
        }
        return { count };
      }),
    },
  };

  return {
    db: db as unknown as PrismaClient,
    concursos,
    sourceLogsCreated,
    getRunUpdate: () => createdRunUpdate,
  };
}

describe('runConcursoSearch', () => {
  it('persists new concursos, transitions UPCOMING->OPEN, closes expired ones, and records source logs', async () => {
    const upcomingExisting: StoredConcurso = {
      id: 'existing-upcoming',
      fingerprint: 'sc:ciasc',
      title: 'CIASC - SC',
      organization: 'CIASC',
      status: 'UPCOMING',
      locationScope: 'SANTA_CATARINA',
      city: 'Florianópolis',
      state: 'SC',
      workMode: 'HYBRID',
      salaryText: null,
      registrationEnd: null,
      sourceUrl: 'https://www.pciconcursos.com.br/noticias/ciasc',
      aiSummary: 'Previsto',
      aiConfidence: 'HIGH',
      missedFullRunsCount: 0,
      closedAt: null,
      notifiedOpenAt: null,
      notifiedUpcomingAt: new Date('2026-12-01T12:00:00Z'),
    };
    const expiredExisting: StoredConcurso = {
      id: 'existing-expired',
      fingerprint: 'sc:antigo',
      title: 'Antigo - SC',
      organization: 'Antigo',
      status: 'OPEN',
      locationScope: 'SANTA_CATARINA',
      city: 'Tubarão',
      state: 'SC',
      workMode: 'IN_PERSON',
      salaryText: null,
      registrationEnd: new Date('2026-12-10T00:00:00.000Z'),
      sourceUrl: 'https://www.pciconcursos.com.br/noticias/antigo',
      aiSummary: 'Aberto antes',
      aiConfidence: 'HIGH',
      missedFullRunsCount: 0,
      closedAt: null,
      notifiedOpenAt: new Date('2026-12-01T12:00:00Z'),
      notifiedUpcomingAt: null,
    };

    const { db, concursos, sourceLogsCreated } = makeFakeDb([upcomingExisting, expiredExisting]);

    const scrapeSourcesImpl = vi.fn<() => Promise<SourceScrapeResult[]>>().mockResolvedValue([
      {
        sourceKey: 'pci_sc',
        sourceName: 'PCI Concursos — Santa Catarina',
        sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
        status: 'OK',
        httpStatus: 200,
        itemsScraped: 2,
        candidatesMatched: 0,
        detailPagesFetched: 0,
        detailPagesFailed: 0,
        durationMs: 120,
        warningMessage: null,
        errorMessage: null,
        items: [
          {
            sourceKey: 'pci_sc',
            sourceName: 'PCI Concursos — Santa Catarina',
            sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
            title: 'CIASC - SC',
            organization: 'CIASC',
            detailUrl: 'https://www.pciconcursos.com.br/noticias/ciasc',
            state: 'SC',
            city: 'Florianópolis',
            statusHint: 'OPEN',
            snippet: 'Analista de TI - R$ 10.000,00',
            salaryText: 'R$ 10.000,00',
            vacanciesText: '4 vagas',
            registrationEndHint: '2027-01-20',
            bancaHint: 'FEPESE',
          },
          {
            sourceKey: 'pci_sc',
            sourceName: 'PCI Concursos — Santa Catarina',
            sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
            title: 'Prefeitura de Tubarão - SC',
            organization: 'Prefeitura de Tubarão',
            detailUrl: 'https://www.pciconcursos.com.br/noticias/tubarao',
            state: 'SC',
            city: 'Tubarão',
            statusHint: 'OPEN',
            snippet: 'Analista de Sistemas - Sistemas de Informação',
            salaryText: 'R$ 8.500,00',
            vacanciesText: '2 vagas',
            registrationEndHint: '2027-01-30',
            bancaHint: null,
          },
        ],
      },
    ]);

    const detailFetch = vi.fn().mockImplementation(async () =>
      new Response('<article>Edital TI Sistemas de Informação</article>', { status: 200 }),
    );
    const verifyCandidatesImpl = vi.fn().mockResolvedValue({
      provider: 'gemini',
      modelUsed: 'gemini-3.5-flash-lite',
      aiStatus: 'OK',
      aiErrorMessage: null,
      limitations: [],
      decisions: new Map([
        [
          'sc:ciasc',
          {
            fingerprint: 'sc:ciasc',
            matches: true,
            confidence: 'HIGH',
            status: 'OPEN',
            locationScope: 'SANTA_CATARINA',
            city: 'Florianópolis',
            state: 'SC',
            workMode: 'HYBRID',
            roles: ['Analista de TI'],
            banca: 'FEPESE',
            educationRequirement: 'Superior em TI / Sistemas de Informação',
            acceptsSistemasInformacao: true,
            salaryText: 'R$ 10.000,00',
            vacanciesText: '4 vagas',
            registrationStart: null,
            registrationEnd: '2027-01-20',
            editalUrl: null,
            summary: 'CIASC abriu inscrições.',
          },
        ],
        [
          'sc:prefeitura-tubarao',
          {
            fingerprint: 'sc:prefeitura-tubarao',
            matches: true,
            confidence: 'HIGH',
            status: 'OPEN',
            locationScope: 'SANTA_CATARINA',
            city: 'Tubarão',
            state: 'SC',
            workMode: 'IN_PERSON',
            roles: ['Analista de Sistemas'],
            banca: null,
            educationRequirement: 'Sistemas de Informação',
            acceptsSistemasInformacao: true,
            salaryText: 'R$ 8.500,00',
            vacanciesText: '2 vagas',
            registrationStart: null,
            registrationEnd: '2027-01-30',
            editalUrl: null,
            summary: 'Vaga em Tubarão/SC.',
          },
        ],
      ]),
    });

    const summary = await runConcursoSearch(db, {
      trigger: 'SCHEDULED',
      notifyTelegram: false,
      now: new Date('2026-12-14T12:00:00Z'),
      fetchImpl: detailFetch,
      scrapeSourcesImpl,
      verifyCandidatesImpl,
    });

    expect(summary.status).toBe('SUCCESS');
    expect(summary.newFoundCount).toBe(1);
    expect(summary.reopenedOrOpenedCount).toBe(1);
    expect(summary.closedCount).toBe(1);
    expect(sourceLogsCreated).toHaveLength(1);
    expect(concursos.find((c) => c.id === 'existing-upcoming')?.status).toBe('OPEN');
    expect(concursos.find((c) => c.id === 'existing-expired')?.status).toBe('CLOSED');
  });

  it('marks run as PARTIAL with explicit limitations when one source fails', async () => {
    const { db } = makeFakeDb();
    const scrapeSourcesImpl = vi.fn<() => Promise<SourceScrapeResult[]>>().mockResolvedValue([
      {
        sourceKey: 'pci_sc',
        sourceName: 'PCI Concursos — Santa Catarina',
        sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
        status: 'OK',
        httpStatus: 200,
        itemsScraped: 5,
        candidatesMatched: 0,
        detailPagesFetched: 0,
        detailPagesFailed: 0,
        durationMs: 100,
        warningMessage: null,
        errorMessage: null,
        items: [],
      },
      {
        sourceKey: 'cnb_sc',
        sourceName: 'Concursos no Brasil — Santa Catarina',
        sourceUrl: 'https://concursosnobrasil.com/concursos/sc/',
        status: 'ERROR',
        httpStatus: 503,
        itemsScraped: 0,
        candidatesMatched: 0,
        detailPagesFetched: 0,
        detailPagesFailed: 0,
        durationMs: 250,
        warningMessage: null,
        errorMessage: 'HTTP 503 while fetching Concursos no Brasil — Santa Catarina',
        items: [],
      },
    ]);

    const summary = await runConcursoSearch(db, {
      trigger: 'MANUAL_UI',
      notifyTelegram: false,
      scrapeSourcesImpl,
      verifyCandidatesImpl: vi.fn().mockResolvedValue({
        provider: 'gemini',
        modelUsed: 'gemini-3.5-flash-lite',
        aiStatus: 'OK',
        aiErrorMessage: null,
        limitations: [],
        decisions: new Map(),
      }),
    });

    expect(summary.status).toBe('PARTIAL');
    expect(summary.sourcesCheckedCount).toBe(2);
    expect(summary.sourcesSucceededCount).toBe(1);
    expect(summary.limitations[0]).toContain('HTTP 503');
  });
});
