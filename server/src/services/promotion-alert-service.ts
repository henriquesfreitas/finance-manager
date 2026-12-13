import type { PromotionFetchStatus, PromotionStatus } from '../generated/prisma/client.js';

export interface PromotionAlertEvaluationInput {
  watchStatus: PromotionStatus;
  targetPrice: number;
  fetchStatus: PromotionFetchStatus;
  fetchedPrice: number | null;
  lastAlertedPrice: number | null;
}

export type PromotionAlertReason = 'FIRST_DROP' | 'LOWER_PRICE' | 'NONE';

export interface PromotionAlertEvaluation {
  shouldAlert: boolean;
  reason: PromotionAlertReason;
  /**
   * The new value to persist to `lastAlertedPrice` if no alert is sent, or if an alert is
   * sent and delivery succeeds. When `shouldAlert` is true, callers should wait to persist
   * `nextLastAlertedPrice` until notification delivery succeeds so outages do not drop alerts.
   */
  nextLastAlertedPrice: number | null;
  /**
   * True when the price rebounded above target and `lastAlertedPrice` should be cleared
   * immediately to re-arm future alerts.
   */
  shouldResetAlertState: boolean;
}

/**
 * Evaluates whether a freshly checked promotion watch should send a notification:
 * - Only active watches with a successful (`OK`) fetch and `fetchedPrice <= targetPrice` alert.
 * - First drop (`lastAlertedPrice === null`): alert once.
 * - Already alerted: suppress while price stays at or above `lastAlertedPrice`; re-alert on a strictly lower price.
 * - Rebound above target (`fetchedPrice > targetPrice`): clear `lastAlertedPrice` to re-arm future alerts.
 * - Transient fetch failure or out of stock: preserve `lastAlertedPrice` and do not alert.
 */
export function evaluatePromotionAlert(
  input: PromotionAlertEvaluationInput,
): PromotionAlertEvaluation {
  if (input.watchStatus !== 'ACTIVE') {
    return {
      shouldAlert: false,
      reason: 'NONE',
      nextLastAlertedPrice: input.lastAlertedPrice,
      shouldResetAlertState: false,
    };
  }

  if (input.fetchStatus !== 'OK' || input.fetchedPrice === null || !Number.isFinite(input.fetchedPrice)) {
    return {
      shouldAlert: false,
      reason: 'NONE',
      nextLastAlertedPrice: input.lastAlertedPrice,
      shouldResetAlertState: false,
    };
  }

  if (input.fetchedPrice > input.targetPrice) {
    return {
      shouldAlert: false,
      reason: 'NONE',
      nextLastAlertedPrice: null,
      shouldResetAlertState: input.lastAlertedPrice !== null,
    };
  }

  if (input.lastAlertedPrice === null) {
    return {
      shouldAlert: true,
      reason: 'FIRST_DROP',
      nextLastAlertedPrice: input.fetchedPrice,
      shouldResetAlertState: false,
    };
  }

  if (input.fetchedPrice < input.lastAlertedPrice) {
    return {
      shouldAlert: true,
      reason: 'LOWER_PRICE',
      nextLastAlertedPrice: input.fetchedPrice,
      shouldResetAlertState: false,
    };
  }

  return {
    shouldAlert: false,
    reason: 'NONE',
    nextLastAlertedPrice: input.lastAlertedPrice,
    shouldResetAlertState: false,
  };
}
