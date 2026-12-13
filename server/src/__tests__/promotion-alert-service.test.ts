import { describe, expect, it } from 'vitest';
import { evaluatePromotionAlert } from '../services/promotion-alert-service.js';

describe('evaluatePromotionAlert', () => {
  it('triggers FIRST_DROP when active item drops to or below target and has never alerted', () => {
    const result = evaluatePromotionAlert({
      watchStatus: 'ACTIVE',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 480,
      lastAlertedPrice: null,
    });
    expect(result).toEqual({
      shouldAlert: true,
      reason: 'FIRST_DROP',
      nextLastAlertedPrice: 480,
      shouldResetAlertState: false,
    });
  });

  it('suppresses duplicate alerts when price stays at or above lastAlertedPrice while below target', () => {
    const samePrice = evaluatePromotionAlert({
      watchStatus: 'ACTIVE',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 480,
      lastAlertedPrice: 480,
    });
    expect(samePrice.shouldAlert).toBe(false);
    expect(samePrice.shouldResetAlertState).toBe(false);

    const slightlyHigherStillUnderTarget = evaluatePromotionAlert({
      watchStatus: 'ACTIVE',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 495,
      lastAlertedPrice: 480,
    });
    expect(slightlyHigherStillUnderTarget.shouldAlert).toBe(false);
    expect(slightlyHigherStillUnderTarget.shouldResetAlertState).toBe(false);
  });

  it('re-alerts with LOWER_PRICE when price drops strictly below lastAlertedPrice', () => {
    const result = evaluatePromotionAlert({
      watchStatus: 'ACTIVE',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 449.9,
      lastAlertedPrice: 480,
    });
    expect(result).toEqual({
      shouldAlert: true,
      reason: 'LOWER_PRICE',
      nextLastAlertedPrice: 449.9,
      shouldResetAlertState: false,
    });
  });

  it('re-arms alert state when price rebounds above target', () => {
    const result = evaluatePromotionAlert({
      watchStatus: 'ACTIVE',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 520,
      lastAlertedPrice: 480,
    });
    expect(result).toEqual({
      shouldAlert: false,
      reason: 'NONE',
      nextLastAlertedPrice: null,
      shouldResetAlertState: true,
    });
  });

  it('does not alert or reset state on BLOCKED, ERROR, OUT_OF_STOCK, or non-ACTIVE items', () => {
    for (const fetchStatus of ['BLOCKED', 'ERROR', 'OUT_OF_STOCK'] as const) {
      const result = evaluatePromotionAlert({
        watchStatus: 'ACTIVE',
        targetPrice: 500,
        fetchStatus,
        fetchedPrice: null,
        lastAlertedPrice: 480,
      });
      expect(result.shouldAlert).toBe(false);
      expect(result.shouldResetAlertState).toBe(false);
      expect(result.nextLastAlertedPrice).toBe(480);
    }

    const bought = evaluatePromotionAlert({
      watchStatus: 'BOUGHT',
      targetPrice: 500,
      fetchStatus: 'OK',
      fetchedPrice: 400,
      lastAlertedPrice: null,
    });
    expect(bought.shouldAlert).toBe(false);
  });
});
