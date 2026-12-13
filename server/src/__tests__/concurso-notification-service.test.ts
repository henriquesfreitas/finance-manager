import { describe, expect, it, vi } from 'vitest';
import {
  buildConcursoNotificationText,
  chunkTelegramMessage,
  deliverConcursoNotifications,
  formatActiveConcursosStdout,
  shouldSendConcursoTelegram,
  type NotifiableConcurso,
} from '../services/concursos/concurso-notification-service.js';

const sampleConcurso: NotifiableConcurso = {
  id: 'c-1',
  title: 'Prefeitura de Tubarão - SC — Analista de TI',
  organization: 'Prefeitura de Tubarão',
  status: 'OPEN',
  locationScope: 'SANTA_CATARINA',
  city: 'Tubarão',
  state: 'SC',
  workMode: 'IN_PERSON',
  salaryText: 'R$ 8.500,00',
  registrationEnd: new Date('2027-01-30T00:00:00.000Z'),
  sourceUrl: 'https://www.pciconcursos.com.br/noticias/tubarao',
  aiSummary: 'Aceita Sistemas de Informação em Tubarão/SC.',
  aiConfidence: 'HIGH',
};

describe('concurso notification service', () => {
  it('stays quiet on clean SUCCESS runs with no new or newly-opened concursos', async () => {
    const fetchImpl = vi.fn();
    const result = await deliverConcursoNotifications(
      {
        runStatus: 'SUCCESS',
        newConcursos: [],
        openedFromUpcoming: [],
        closedCount: 0,
        limitations: [],
        errorMessage: null,
      },
      { botToken: 'tok', chatId: '123', fetchImpl },
    );

    expect(result).toEqual({ attempted: false, notified: false, error: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends Telegram alert when new concursos are found or an upcoming one opens', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const payload = {
      runStatus: 'SUCCESS' as const,
      newConcursos: [sampleConcurso],
      openedFromUpcoming: [],
      closedCount: 1,
      limitations: [],
      errorMessage: null,
      checkedAt: new Date('2026-12-14T12:00:00Z'),
    };

    expect(shouldSendConcursoTelegram(payload)).toBe(true);
    const text = buildConcursoNotificationText(payload);
    expect(text).toContain('Prefeitura de Tubarão');
    expect(text).toContain('Tubarão - SC');
    expect(text).toContain('30/01/2027');

    const result = await deliverConcursoNotifications(payload, {
      botToken: 'tok',
      chatId: '123',
      fetchImpl,
    });
    expect(result).toEqual({ attempted: true, notified: true, error: null });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('sends Telegram notice on PARTIAL / FAILED runs and triggers email fallback if Telegram fails', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 }));
    const sendErrorEmailImpl = vi.fn().mockResolvedValue(undefined);

    const result = await deliverConcursoNotifications(
      {
        runStatus: 'PARTIAL',
        newConcursos: [],
        openedFromUpcoming: [],
        closedCount: 0,
        limitations: ['PCI Concursos — Previstos: HTTP 503'],
        errorMessage: null,
      },
      {
        botToken: 'tok',
        chatId: '123',
        fetchImpl,
        allowEmailFallback: true,
        sendErrorEmailImpl,
      },
    );

    expect(result.attempted).toBe(true);
    expect(result.notified).toBe(false);
    expect(result.error).toContain('HTTP 502');
    expect(sendErrorEmailImpl).toHaveBeenCalledOnce();
  });

  it('chunks long Telegram messages cleanly under the character limit', () => {
    const longText = Array.from({ length: 120 }, (_, i) => `Line ${String(i)} — ${'x'.repeat(50)}`).join('\n');
    const chunks = chunkTelegramMessage(longText, 500);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks[0]).toMatch(/^\(1\/\d+\)\n/);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(520);
    }
  });

  it('formats active concursos stdout report for Telegram /show concursos', () => {
    const output = formatActiveConcursosStdout([sampleConcurso], {
      status: 'PARTIAL',
      startedAt: new Date('2026-12-14T12:00:00Z'),
      sourcesCheckedCount: 6,
      sourcesSucceededCount: 5,
      limitations: ['Concursos no Brasil — Nacional: HTTP 503'],
      errorMessage: null,
    });

    expect(output).toContain('5/6 sites OK');
    expect(output).toContain('Prefeitura de Tubarão');
    expect(output).toContain('HTTP 503');
  });
});
