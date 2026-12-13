import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_FALLBACK_MODEL,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  parseGeminiRateLimitError,
  verifyCandidatesWithGemini,
} from '../services/concursos/gemini-concurso-verifier.js';
import type { ConcursoCandidate } from '../services/concursos/types.js';

function makeCandidate(index: number): ConcursoCandidate {
  return {
    fingerprint: `sc:org-${String(index)}`,
    primarySourceKey: 'pci_sc',
    sourceKeys: ['pci_sc'],
    sourceName: 'PCI Concursos — Santa Catarina',
    sourceUrl: `https://www.pciconcursos.com.br/noticias/org-${String(index)}`,
    title: `Órgão ${String(index)} - SC — Analista de TI`,
    organization: `Órgão ${String(index)}`,
    state: 'SC',
    city: 'Tubarão',
    statusHint: 'OPEN',
    snippet: 'Analista de Tecnologia da Informação — Nível Superior em Sistemas de Informação',
    salaryText: 'R$ 9.500,00',
    vacanciesText: '2 vagas',
    registrationEndHint: '2027-02-15',
    bancaHint: 'FEPESE',
    detailText: 'Aceita graduação em Sistemas de Informação. Lotação em Tubarão/SC.',
    editalUrl: null,
  };
}

function geminiOkResponse(decisions: unknown[]): Response {
  return new Response(
    JSON.stringify({
      candidates: [
        {
          content: {
            parts: [{ text: JSON.stringify({ decisions }) }],
          },
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

function decisionPayload(fingerprint: string) {
  return {
    fingerprint,
    matches: true,
    confidence: 'HIGH',
    status: 'OPEN',
    locationScope: 'SANTA_CATARINA',
    city: 'Tubarão',
    state: 'SC',
    workMode: 'IN_PERSON',
    roles: ['Analista de TI'],
    banca: 'FEPESE',
    educationRequirement: 'Superior em Sistemas de Informação ou áreas afins',
    acceptsSistemasInformacao: true,
    salaryText: 'R$ 9.500,00',
    vacanciesText: '2 vagas',
    registrationStart: '2027-01-10',
    registrationEnd: '2027-02-15',
    editalUrl: null,
    summary: 'Aceita Sistemas de Informação e tem lotação em Tubarão/SC.',
  };
}

describe('parseGeminiRateLimitError', () => {
  it('detects PerMinute limits and extracts RetryInfo delay with safety buffer', () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        message: 'Rate limit exceeded',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }],
          },
          {
            '@type': 'type.googleapis.com/google.rpc.RetryInfo',
            retryDelay: '18s',
          },
        ],
      },
    });

    const parsed = parseGeminiRateLimitError(body);
    expect(parsed.kind).toBe('PER_MINUTE');
    expect(parsed.retryDelayMs).toBe(20_000);
  });

  it('detects PerDay limits strictly as DAILY', () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        message: 'Daily quota exhausted',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
        ],
      },
    });

    const parsed = parseGeminiRateLimitError(body);
    expect(parsed.kind).toBe('DAILY');
  });
});

describe('verifyCandidatesWithGemini', () => {
  it('uses gemini-3.5-flash-lite by default, sends x-goog-api-key header (never in URL), and paces batches', async () => {
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const fetchImpl = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      expect(url).toContain(DEFAULT_GEMINI_PRIMARY_MODEL);
      expect(url).not.toContain('secret-key-123');
      expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('secret-key-123');

      const body = JSON.parse(String(init?.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
      const text = body.contents[0]!.parts[0]!.text;
      const fp = text.includes('sc:org-1') ? 'sc:org-1' : 'sc:org-2';
      return geminiOkResponse([decisionPayload(fp)]);
    });

    const result = await verifyCandidatesWithGemini([makeCandidate(1), makeCandidate(2)], {
      apiKey: 'secret-key-123',
      batchSize: 1,
      interBatchDelayMs: 4_000,
      fetchImpl,
      sleepImpl,
    });

    expect(result.aiStatus).toBe('OK');
    expect(result.modelUsed).toBe(DEFAULT_GEMINI_PRIMARY_MODEL);
    expect(result.decisions.size).toBe(2);
    expect(sleepImpl).toHaveBeenCalledTimes(1);
    expect(sleepImpl).toHaveBeenCalledWith(4_000);
  });

  it('delays and retries on gemini-3.5-flash-lite for PerMinute 429 without switching to 3.1', async () => {
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const urlsCalled: string[] = [];

    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      urlsCalled.push(url);
      if (urlsCalled.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                  violations: [{ quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }],
                },
                {
                  '@type': 'type.googleapis.com/google.rpc.RetryInfo',
                  retryDelay: '12s',
                },
              ],
            },
          }),
          { status: 429 },
        );
      }
      return geminiOkResponse([decisionPayload('sc:org-1')]);
    });

    const result = await verifyCandidatesWithGemini([makeCandidate(1)], {
      apiKey: 'test-key',
      interBatchDelayMs: 0,
      fetchImpl,
      sleepImpl,
    });

    expect(result.aiStatus).toBe('OK');
    expect(result.modelUsed).toBe(DEFAULT_GEMINI_PRIMARY_MODEL);
    expect(urlsCalled).toHaveLength(2);
    expect(urlsCalled.every((u) => u.includes(DEFAULT_GEMINI_PRIMARY_MODEL))).toBe(true);
    expect(urlsCalled.some((u) => u.includes(DEFAULT_GEMINI_FALLBACK_MODEL))).toBe(false);
    expect(sleepImpl).toHaveBeenCalledWith(14_000);
  });

  it('switches to gemini-3.1-flash-lite strictly when PerDay quota is reached on 3.5', async () => {
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const urlsCalled: string[] = [];

    const fetchImpl = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      urlsCalled.push(url);
      if (urlsCalled.length === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 429,
              details: [
                {
                  '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
                  violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
                },
              ],
            },
          }),
          { status: 429 },
        );
      }
      const body = JSON.parse(String(init?.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
      const text = body.contents[0]!.parts[0]!.text;
      const fp = text.includes('sc:org-1') ? 'sc:org-1' : 'sc:org-2';
      return geminiOkResponse([decisionPayload(fp)]);
    });

    const result = await verifyCandidatesWithGemini([makeCandidate(1), makeCandidate(2)], {
      apiKey: 'test-key',
      batchSize: 1,
      interBatchDelayMs: 0,
      fetchImpl,
      sleepImpl,
    });

    expect(result.aiStatus).toBe('OK');
    expect(result.modelUsed).toBe(`${DEFAULT_GEMINI_PRIMARY_MODEL} -> ${DEFAULT_GEMINI_FALLBACK_MODEL}`);
    expect(result.limitations[0]).toContain('Daily quota reached');
    expect(urlsCalled[0]).toContain(DEFAULT_GEMINI_PRIMARY_MODEL);
    expect(urlsCalled[1]).toContain(DEFAULT_GEMINI_FALLBACK_MODEL);
    expect(urlsCalled[2]).toContain(DEFAULT_GEMINI_FALLBACK_MODEL);
  });

  it('falls back to keyword classification with SKIPPED status when GEMINI_API_KEY is unset', async () => {
    const result = await verifyCandidatesWithGemini([makeCandidate(1)], {
      apiKey: '',
    });

    expect(result.aiStatus).toBe('SKIPPED');
    expect(result.limitations[0]).toContain('GEMINI_API_KEY is not configured');
    expect(result.decisions.get('sc:org-1')?.confidence).toBe('KEYWORD_ONLY');
    expect(result.decisions.get('sc:org-1')?.matches).toBe(true);
  });
});
