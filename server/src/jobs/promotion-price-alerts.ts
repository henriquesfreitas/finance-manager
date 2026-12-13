import 'dotenv/config';
import { resolve } from 'node:path';
import { createPrismaClient } from '../lib/create-prisma-client.js';
import { deliverTargetPriceAlerts } from '../services/target-price-alert-delivery-service.js';
import {
  createPromotionService,
  type PromotionCheckResult,
  type PromotionService,
  type PromotionWatchDto,
} from '../services/promotion-service.js';
import { sendJobErrorEmail } from './job-error-email.js';

export interface PromotionAlertEntry {
  watch: PromotionWatchDto;
  reason: 'FIRST_DROP' | 'LOWER_PRICE';
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatCurrency(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatStoreLabel(store: PromotionWatchDto['store']): string {
  if (store === 'AMAZON_BR') return 'Amazon BR';
  if (store === 'MAGALU') return 'Magalu';
  return 'Other';
}

function formatBrasiliaTimestamp(date: Date = new Date()): string {
  return date.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function buildPromotionAlertText(
  alerts: PromotionAlertEntry[],
  blockedCount = 0,
  now: Date = new Date(),
): string {
  const checkedAt = formatBrasiliaTimestamp(now);
  const lines = [
    `Finance Manager — promotion price alert (${checkedAt} Brasília time)`,
    ...alerts.flatMap(({ watch, reason }) => {
      const priceText = watch.currentPrice !== null ? formatCurrency(watch.currentPrice) : 'N/A';
      const badge = reason === 'LOWER_PRICE' ? 'New lower price!' : 'Target price reached!';
      return [
        '',
        `${watch.name} [${formatStoreLabel(watch.store)}]`,
        `${badge} Now ${priceText} (target ${formatCurrency(watch.targetPrice)})`,
        watch.url,
      ];
    }),
  ];

  if (blockedCount > 0) {
    lines.push(
      '',
      `Note: ${String(blockedCount)} active item(s) could not be checked due to store access restrictions.`,
    );
  }

  return lines.join('\n');
}

export function buildPromotionStdoutSummary(
  watches: PromotionWatchDto[],
  now: Date = new Date(),
): string {
  const active = watches.filter((watch) => watch.status === 'ACTIVE');
  if (active.length === 0) {
    return 'No active promotion watches configured.';
  }

  const reached = active.filter((watch) => watch.isTargetReached);
  const blockedOrFailed = active.filter(
    (watch) => watch.lastFetchStatus === 'BLOCKED' || watch.lastFetchStatus === 'ERROR',
  );
  const checkedAt = formatBrasiliaTimestamp(now);

  const lines = [`Finance Manager — promotions status (${checkedAt} Brasília time)`];

  if (reached.length === 0) {
    lines.push('', `No promotion targets currently reached (${String(active.length)} active watch(es)).`);
  } else {
    lines.push('', `Target reached (${String(reached.length)}/${String(active.length)}):`);
    for (const watch of reached) {
      const priceText = watch.currentPrice !== null ? formatCurrency(watch.currentPrice) : 'N/A';
      lines.push(
        '',
        `• ${watch.name} [${formatStoreLabel(watch.store)}]`,
        `  Now ${priceText} (target ${formatCurrency(watch.targetPrice)})`,
        `  ${watch.url}`,
      );
    }
  }

  if (blockedOrFailed.length > 0) {
    lines.push('', `Unavailable / blocked (${String(blockedOrFailed.length)}):`);
    for (const watch of blockedOrFailed) {
      lines.push(
        `• ${watch.name} [${formatStoreLabel(watch.store)}]: ${watch.lastFetchStatus}${watch.lastFetchError ? ` — ${watch.lastFetchError}` : ''}`,
      );
    }
  }

  return lines.join('\n');
}

async function sendPromotionAlertTelegram(
  alerts: PromotionAlertEntry[],
  blockedCount: number,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const botToken = env['TELEGRAM_BOT_TOKEN'];
  const chatId = env['TELEGRAM_CHAT_ID'];
  if (!botToken && !chatId) {
    throw new Error('Telegram is not configured');
  }
  if (!botToken || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must both be configured');
  }

  const text = buildPromotionAlertText(alerts, blockedCount);

  let response: Response;
  try {
    response = await fetchFn(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: text.slice(0, 3900),
        disable_web_page_preview: true,
      }),
    });
  } catch {
    // Never include fetch errors here: they can contain the token-bearing request URL.
    throw new Error('Telegram request failed before receiving a response');
  }

  if (!response.ok) {
    throw new Error(`Telegram message failed (HTTP ${String(response.status)})`);
  }
  console.log(`[promotion-alerts] Telegram accepted the message for ${String(alerts.length)} item(s).`);
}

async function sendPromotionAlertEmail(
  alerts: PromotionAlertEntry[],
  telegramError: unknown,
  blockedCount: number,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const recipient = env['BACKUP_NOTIFY_EMAIL'];
  const sender = env['BACKUP_FROM_EMAIL'];
  const apiKey = env['RESEND_API_KEY'];
  if (!recipient || !sender || !apiKey) {
    throw new Error('BACKUP_NOTIFY_EMAIL, BACKUP_FROM_EMAIL, and RESEND_API_KEY must be configured');
  }

  const rows = alerts
    .map(({ watch, reason }) => {
      const priceText = watch.currentPrice !== null ? formatCurrency(watch.currentPrice) : 'N/A';
      const label = reason === 'LOWER_PRICE' ? 'New lower price' : 'Target reached';
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb">
          <a href="${escapeHtml(watch.url)}" style="color:#2563eb;text-decoration:none;font-weight:bold">${escapeHtml(watch.name)}</a>
          <div style="color:#6b7280;font-size:12px">${escapeHtml(formatStoreLabel(watch.store))} — ${escapeHtml(label)}</div>
        </td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb">${priceText}</td>
        <td style="padding:10px;border-bottom:1px solid #e5e7eb">${formatCurrency(watch.targetPrice)}</td>
      </tr>`;
    })
    .join('');

  const checkedAt = formatBrasiliaTimestamp();
  const telegramErrorMessage =
    telegramError instanceof Error ? telegramError.message : String(telegramError);
  const blockedNote =
    blockedCount > 0
      ? `<p style="color:#b45309;font-size:13px">${String(blockedCount)} active item(s) could not be checked due to store access restrictions.</p>`
      : '';

  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#222">
    <h2>Finance Manager — promotion price alert</h2>
    <p>Checked ${escapeHtml(checkedAt)} (Brasília time). These tracked products reached your target price:</p>
    <p>Telegram could not deliver this alert, so it is being sent by email instead. Error: ${escapeHtml(telegramErrorMessage)}</p>
    <table style="border-collapse:collapse;width:100%;text-align:left">
      <thead><tr style="background:#f3f4f6">
        <th style="padding:10px">Product</th><th style="padding:10px">Price now</th><th style="padding:10px">Target</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${blockedNote}
    <p style="color:#6b7280;font-size:12px">You will only be alerted again for an item if its price drops further or rebounds above target first.</p>
  </body></html>`;

  const response = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `Finance Manager <${sender}>`,
      to: [recipient],
      subject: '[Finance Manager] Promotion price alert (Telegram delivery failed)',
      html,
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Resend email failed (HTTP ${String(response.status)}): ${details}`);
  }
  console.log(`[promotion-alerts] Resend accepted the email fallback (HTTP ${String(response.status)}).`);
}

export interface PromotionAlertsJobOptions {
  printOnly?: boolean;
  service: PromotionService;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
  log?: (message: string) => void;
  sendErrorEmail?: (jobName: string, error: unknown) => Promise<void>;
}

export interface PromotionAlertsJobSummary {
  checkedCount: number;
  alertedCount: number;
  blockedCount: number;
  delivery: 'none' | 'stdout' | 'telegram' | 'email-fallback';
  stdoutText?: string;
}

export async function runPromotionPriceAlertsJob(
  options: PromotionAlertsJobOptions,
): Promise<PromotionAlertsJobSummary> {
  const {
    printOnly = false,
    service,
    env = process.env,
    fetchFn = fetch,
    sendErrorEmail = sendJobErrorEmail,
  } = options;
  const log =
    options.log ??
    ((message: string) => {
      if (printOnly) {
        console.error(message);
      } else {
        console.log(message);
      }
    });

  const emailState = { fallbackAttempted: false };
  log(`[promotion-alerts] Started at ${new Date().toISOString()}`);

  try {
    if (printOnly) {
      const watches = await service.listWatches();
      const stdoutText = buildPromotionStdoutSummary(watches);
      return {
        checkedCount: 0,
        alertedCount: watches.filter((watch) => watch.isTargetReached).length,
        blockedCount: watches.filter((watch) => watch.status === 'ACTIVE' && watch.lastFetchStatus === 'BLOCKED').length,
        delivery: 'stdout',
        stdoutText,
      };
    }

    const results: PromotionCheckResult[] = await service.checkAllActiveWatches();
    const blockedCount = results.filter((entry) => entry.check.status === 'BLOCKED').length;
    const alerts: PromotionAlertEntry[] = results
      .filter(
        (entry): entry is PromotionCheckResult & {
          alertEvaluation: { shouldAlert: true; reason: 'FIRST_DROP' | 'LOWER_PRICE' };
        } =>
          entry.alertEvaluation.shouldAlert &&
          (entry.alertEvaluation.reason === 'FIRST_DROP' ||
            entry.alertEvaluation.reason === 'LOWER_PRICE'),
      )
      .map((entry) => ({
        watch: entry.watch,
        reason: entry.alertEvaluation.reason,
      }));

    log(
      `[promotion-alerts] Checked ${String(results.length)} active watch(es); ${String(alerts.length)} alert(s) triggered; ${String(blockedCount)} blocked.`,
    );

    if (alerts.length === 0) {
      log('[promotion-alerts] No new promotion alerts triggered; no notification sent.');
      return {
        checkedCount: results.length,
        alertedCount: 0,
        blockedCount,
        delivery: 'none',
      };
    }

    const delivery = await deliverTargetPriceAlerts(
      () => sendPromotionAlertTelegram(alerts, blockedCount, env, fetchFn),
      async (telegramError) => {
        emailState.fallbackAttempted = true;
        await sendPromotionAlertEmail(alerts, telegramError, blockedCount, env, fetchFn);
      },
    );

    await service.recordAlertsDelivered(
      alerts.flatMap((entry) =>
        entry.watch.currentPrice !== null
          ? [{ watchId: entry.watch.id, price: entry.watch.currentPrice }]
          : [],
      ),
    );

    if (delivery === 'email-fallback') {
      console.log('[promotion-alerts] Telegram failed; Resend accepted the email fallback.');
    }

    return {
      checkedCount: results.length,
      alertedCount: alerts.length,
      blockedCount,
      delivery,
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    console.error(`[promotion-alerts] Failed at ${new Date().toISOString()}: ${message}`);
    if (!emailState.fallbackAttempted && !printOnly) {
      try {
        await sendErrorEmail('promotion price alerts', error);
        console.log('[promotion-alerts] Failure email accepted by Resend.');
      } catch (emailError: unknown) {
        const emailMessage = emailError instanceof Error ? emailError.message : String(emailError);
        console.error(`[promotion-alerts] Could not send failure email: ${emailMessage}`);
      }
    }
    throw error;
  }
}

async function main(): Promise<void> {
  const prisma = createPrismaClient();
  const printOnly = process.argv.includes('--stdout');
  try {
    const service = createPromotionService({ db: prisma });
    const summary = await runPromotionPriceAlertsJob({ printOnly, service });
    if (printOnly && summary.stdoutText) {
      console.log(summary.stdoutText);
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  main().catch((error: unknown) => {
    console.error('Promotion alert job failed:', error);
    process.exitCode = 1;
  });
}
