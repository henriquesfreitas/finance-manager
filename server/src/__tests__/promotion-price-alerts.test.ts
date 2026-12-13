import { describe, expect, it, vi } from 'vitest';
import {
  buildPromotionAlertText,
  buildPromotionStdoutSummary,
  runPromotionPriceAlertsJob,
} from '../jobs/promotion-price-alerts.js';
import type { PromotionService, PromotionWatchDto } from '../services/promotion-service.js';

function makeWatchDto(overrides: Partial<PromotionWatchDto> = {}): PromotionWatchDto {
  return {
    id: 'w-1',
    name: 'Kindle Paperwhite',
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
    lastAlertedPrice: null,
    lastAlertedAt: null,
    notes: null,
    status: 'ACTIVE',
    boughtAt: null,
    boughtPrice: null,
    archivedAt: null,
    createdAt: '2026-12-13T10:00:00.000Z',
    updatedAt: '2026-12-13T12:00:00.000Z',
    isTargetReached: true,
    ...overrides,
  };
}

function makeMockService(overrides: Partial<PromotionService> = {}): PromotionService {
  return {
    listWatches: vi.fn().mockResolvedValue([]),
    getWatchHistory: vi.fn().mockResolvedValue([]),
    createWatch: vi.fn(),
    updateWatch: vi.fn(),
    checkWatch: vi.fn(),
    checkAllActiveWatches: vi.fn().mockResolvedValue([]),
    recordAlertsDelivered: vi.fn().mockResolvedValue(undefined),
    markBought: vi.fn(),
    archiveWatch: vi.fn(),
    restoreWatch: vi.fn(),
    deleteWatch: vi.fn(),
    ...overrides,
  };
}

describe('promotion-price-alerts job', () => {
  it('formats Telegram alert messages and stdout summaries cleanly', () => {
    const watch = makeWatchDto();
    const alertText = buildPromotionAlertText([{ watch, reason: 'FIRST_DROP' }], 1);
    expect(alertText).toContain('Kindle Paperwhite [Amazon BR]');
    expect(alertText).toContain('Target price reached!');
    expect(alertText).toContain('1 active item(s) could not be checked');

    const stdout = buildPromotionStdoutSummary([watch]);
    expect(stdout).toContain('Target reached (1/1)');
    expect(stdout).toContain('Kindle Paperwhite');
  });

  it('supports --stdout mode without mutating alert state or sending notifications', async () => {
    const service = makeMockService({
      listWatches: vi.fn().mockResolvedValue([makeWatchDto()]),
    });
    const fetchFn = vi.fn();

    const summary = await runPromotionPriceAlertsJob({
      printOnly: true,
      service,
      fetchFn: fetchFn as unknown as typeof fetch,
      log: () => undefined,
    });

    expect(summary.delivery).toBe('stdout');
    expect(summary.stdoutText).toContain('Kindle Paperwhite');
    expect(service.checkAllActiveWatches).not.toHaveBeenCalled();
    expect(service.recordAlertsDelivered).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends Telegram alert and persists lastAlertedPrice only after delivery succeeds', async () => {
    const watch = makeWatchDto();
    const service = makeMockService({
      checkAllActiveWatches: vi.fn().mockResolvedValue([
        {
          watch,
          check: {
            id: 'c-1',
            watchId: watch.id,
            price: 549.9,
            status: 'OK',
            provider: 'direct',
            errorMessage: null,
            checkedAt: '2026-12-13T12:00:00.000Z',
          },
          alertEvaluation: {
            shouldAlert: true,
            reason: 'FIRST_DROP',
            nextLastAlertedPrice: 549.9,
            shouldResetAlertState: false,
          },
        },
      ]),
    });
    const fetchFn = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));

    const summary = await runPromotionPriceAlertsJob({
      service,
      env: { TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '12345' },
      fetchFn: fetchFn as unknown as typeof fetch,
      log: () => undefined,
    });

    expect(summary.delivery).toBe('telegram');
    expect(summary.alertedCount).toBe(1);
    expect(service.recordAlertsDelivered).toHaveBeenCalledWith([
      { watchId: 'w-1', price: 549.9 },
    ]);
  });

  it('falls back to Resend email when Telegram fails', async () => {
    const watch = makeWatchDto();
    const service = makeMockService({
      checkAllActiveWatches: vi.fn().mockResolvedValue([
        {
          watch,
          check: {
            id: 'c-1',
            watchId: watch.id,
            price: 549.9,
            status: 'OK',
            provider: 'direct',
            errorMessage: null,
            checkedAt: '2026-12-13T12:00:00.000Z',
          },
          alertEvaluation: {
            shouldAlert: true,
            reason: 'LOWER_PRICE',
            nextLastAlertedPrice: 549.9,
            shouldResetAlertState: false,
          },
        },
      ]),
    });
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }))
      .mockResolvedValueOnce(new Response('{"id":"email-1"}', { status: 200 }));

    const summary = await runPromotionPriceAlertsJob({
      service,
      env: {
        TELEGRAM_BOT_TOKEN: 'bot-token',
        TELEGRAM_CHAT_ID: '12345',
        BACKUP_NOTIFY_EMAIL: 'user@example.com',
        BACKUP_FROM_EMAIL: 'alerts@example.com',
        RESEND_API_KEY: 're_test',
      },
      fetchFn: fetchFn as unknown as typeof fetch,
      log: () => undefined,
    });

    expect(summary.delivery).toBe('email-fallback');
    expect(service.recordAlertsDelivered).toHaveBeenCalledOnce();
  });

  it('does not persist lastAlertedPrice if both Telegram and email fail', async () => {
    const watch = makeWatchDto();
    const service = makeMockService({
      checkAllActiveWatches: vi.fn().mockResolvedValue([
        {
          watch,
          check: {
            id: 'c-1',
            watchId: watch.id,
            price: 549.9,
            status: 'OK',
            provider: 'direct',
            errorMessage: null,
            checkedAt: '2026-12-13T12:00:00.000Z',
          },
          alertEvaluation: {
            shouldAlert: true,
            reason: 'FIRST_DROP',
            nextLastAlertedPrice: 549.9,
            shouldResetAlertState: false,
          },
        },
      ]),
    });
    const fetchFn = vi.fn().mockResolvedValue(new Response('Error', { status: 500 }));

    await expect(
      runPromotionPriceAlertsJob({
        service,
        env: {
          TELEGRAM_BOT_TOKEN: 'bot-token',
          TELEGRAM_CHAT_ID: '12345',
          BACKUP_NOTIFY_EMAIL: 'user@example.com',
          BACKUP_FROM_EMAIL: 'alerts@example.com',
          RESEND_API_KEY: 're_test',
        },
        fetchFn: fetchFn as unknown as typeof fetch,
        log: () => undefined,
      }),
    ).rejects.toThrow();

    expect(service.recordAlertsDelivered).not.toHaveBeenCalled();
  });
});
