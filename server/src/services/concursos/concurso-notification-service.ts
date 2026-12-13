import type {
  ConcursoLocationScope,
  ConcursoRunStatus,
  ConcursoStatus,
  ConcursoWorkMode,
} from '../../generated/prisma/client.js';
import { sendJobErrorEmail } from '../../jobs/job-error-email.js';

const TELEGRAM_SAFE_CHUNK_LIMIT = 3_800;

export interface NotifiableConcurso {
  id: string;
  title: string;
  organization: string;
  status: ConcursoStatus;
  locationScope: ConcursoLocationScope;
  city: string | null;
  state: string | null;
  workMode: ConcursoWorkMode;
  salaryText: string | null;
  registrationEnd: Date | null;
  sourceUrl: string;
  aiSummary: string | null;
  aiConfidence: string | null;
}

export interface ConcursoNotificationPayload {
  runStatus: ConcursoRunStatus;
  newConcursos: readonly NotifiableConcurso[];
  openedFromUpcoming: readonly NotifiableConcurso[];
  closedCount: number;
  limitations: readonly string[];
  errorMessage: string | null;
  checkedAt?: Date;
}

export interface SendTelegramOptions {
  botToken?: string;
  chatId?: string;
  fetchImpl?: typeof fetch;
}

function formatDatePtBr(date: Date | null): string | null {
  if (!date) return null;
  const iso = date.toISOString().slice(0, 10);
  const [year, month, day] = iso.split('-');
  return day && month && year ? `${day}/${month}/${year}` : iso;
}

function formatLocationLabel(concurso: NotifiableConcurso): string {
  if (concurso.locationScope === 'SANTA_CATARINA') {
    return concurso.city ? `${concurso.city} - SC` : 'Santa Catarina (SC)';
  }
  if (concurso.locationScope === 'REMOTE') {
    return 'Remoto / Teletrabalho';
  }
  return concurso.workMode === 'REMOTE' ? 'Nacional (Remoto)' : 'Nacional';
}

function formatConcursoLineBlock(concurso: NotifiableConcurso): string[] {
  const statusTag = concurso.status === 'OPEN' ? 'ABERTO' : 'PREVISTO';
  const deadline = formatDatePtBr(concurso.registrationEnd);
  const meta = [
    formatLocationLabel(concurso),
    concurso.salaryText,
    deadline ? `Inscrições até ${deadline}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const lines = [`• [${statusTag}] ${concurso.title}`];
  if (meta) lines.push(`  ${meta}`);
  if (concurso.aiSummary) {
    lines.push(`  ${concurso.aiSummary.slice(0, 220)}`);
  }
  lines.push(`  ${concurso.sourceUrl}`);
  return lines;
}

export function shouldSendConcursoTelegram(payload: ConcursoNotificationPayload): boolean {
  return (
    payload.newConcursos.length > 0 ||
    payload.openedFromUpcoming.length > 0 ||
    payload.runStatus === 'FAILED' ||
    payload.runStatus === 'PARTIAL'
  );
}

export function buildConcursoNotificationText(payload: ConcursoNotificationPayload): string {
  const checkedAt = (payload.checkedAt ?? new Date()).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  });

  const lines: string[] = [];

  if (payload.runStatus === 'FAILED') {
    lines.push(`⚠️ Finance Manager — Busca de Concursos FALHOU (${checkedAt} Brasília)`);
  } else if (payload.runStatus === 'PARTIAL') {
    lines.push(`⚠️ Finance Manager — Concursos TI (${checkedAt} Brasília — com limitações)`);
  } else {
    lines.push(`📢 Finance Manager — Concursos TI (${checkedAt} Brasília)`);
  }

  if (payload.openedFromUpcoming.length > 0) {
    lines.push('', `🟢 Abriram inscrições (${String(payload.openedFromUpcoming.length)}):`);
    for (const item of payload.openedFromUpcoming) {
      lines.push(...formatConcursoLineBlock(item));
    }
  }

  if (payload.newConcursos.length > 0) {
    lines.push('', `🆕 Novos concursos encontrados (${String(payload.newConcursos.length)}):`);
    for (const item of payload.newConcursos) {
      lines.push(...formatConcursoLineBlock(item));
    }
  }

  if (payload.closedCount > 0) {
    lines.push('', `ℹ️ ${String(payload.closedCount)} concurso(s) encerrado(s) nesta verificação.`);
  }

  if (payload.errorMessage) {
    lines.push('', `❌ Erro: ${payload.errorMessage}`);
  }

  if (payload.limitations.length > 0) {
    lines.push('', '⚠️ Avisos / limitações que podem ter afetado o resultado:');
    for (const limitation of payload.limitations.slice(0, 8)) {
      lines.push(`- ${limitation}`);
    }
  }

  return lines.join('\n');
}

/** Splits long Telegram messages safely on line boundaries under Telegram's 4096-char limit. */
export function chunkTelegramMessage(text: string, maxLength: number = TELEGRAM_SAFE_CHUNK_LIMIT): string[] {
  if (text.length <= maxLength) return [text];

  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';

  for (const rawLine of lines) {
    let line = rawLine;
    while (line.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(line.slice(0, maxLength));
      line = line.slice(maxLength);
    }

    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length > maxLength) {
      if (current) chunks.push(current);
      current = line;
    } else {
      current = candidate;
    }
  }

  if (current || chunks.length === 0) {
    chunks.push(current);
  }

  if (chunks.length === 1) return chunks;
  return chunks.map((chunk, idx) => `(${String(idx + 1)}/${String(chunks.length)})\n${chunk}`);
}

export async function sendTelegramMessage(
  text: string,
  options: SendTelegramOptions = {},
): Promise<void> {
  const botToken = options.botToken ?? process.env['TELEGRAM_BOT_TOKEN'];
  const chatId = options.chatId ?? process.env['TELEGRAM_CHAT_ID'];
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!botToken && !chatId) {
    throw new Error('Telegram is not configured');
  }
  if (!botToken || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID must both be configured');
  }

  const chunks = chunkTelegramMessage(text);
  for (const chunk of chunks) {
    let response: Response;
    try {
      response = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      // Never propagate fetch error directly — it can include the token-bearing URL.
      throw new Error('Telegram request failed before receiving a response');
    }

    if (!response.ok) {
      throw new Error(`Telegram message failed (HTTP ${String(response.status)})`);
    }
  }
}

export interface DeliverConcursoNotificationsOptions extends SendTelegramOptions {
  allowEmailFallback?: boolean;
  sendErrorEmailImpl?: typeof sendJobErrorEmail;
}

export interface DeliverConcursoNotificationsResult {
  attempted: boolean;
  notified: boolean;
  error: string | null;
}

export async function deliverConcursoNotifications(
  payload: ConcursoNotificationPayload,
  options: DeliverConcursoNotificationsOptions = {},
): Promise<DeliverConcursoNotificationsResult> {
  if (!shouldSendConcursoTelegram(payload)) {
    return { attempted: false, notified: false, error: null };
  }

  const message = buildConcursoNotificationText(payload);

  try {
    await sendTelegramMessage(message, options);
    return { attempted: true, notified: true, error: null };
  } catch (telegramError: unknown) {
    const errorMessage =
      telegramError instanceof Error ? telegramError.message : String(telegramError);
    if (options.allowEmailFallback) {
      const emailFn = options.sendErrorEmailImpl ?? sendJobErrorEmail;
      try {
        await emailFn(
          'concursos search alerts',
          new Error(`Telegram delivery failed (${errorMessage}).\n\n${message}`),
        );
      } catch {
        // Keep original Telegram error as primary diagnostic.
      }
    }
    return { attempted: true, notified: false, error: errorMessage.slice(0, 500) };
  }
}

export interface StdoutRunSummary {
  status: ConcursoRunStatus;
  startedAt: Date;
  sourcesCheckedCount: number;
  sourcesSucceededCount: number;
  limitations: string[];
  errorMessage: string | null;
}

/** Formats active concursos + last run health for `check-concursos.sh --stdout` (/show concursos). */
export function formatActiveConcursosStdout(
  concursos: readonly NotifiableConcurso[],
  latestRun: StdoutRunSummary | null,
): string {
  const lines: string[] = ['📋 Finance Manager — Concursos TI (SC / Remoto / Nacional)'];

  if (latestRun) {
    const when = latestRun.startedAt.toLocaleString('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      dateStyle: 'short',
      timeStyle: 'short',
    });
    const statusIcon =
      latestRun.status === 'SUCCESS'
        ? '✅'
        : latestRun.status === 'PARTIAL'
          ? '⚠️'
          : latestRun.status === 'FAILED'
            ? '❌'
            : '⏳';
    lines.push(
      `Última busca: ${when} — ${statusIcon} ${latestRun.status} (${String(latestRun.sourcesSucceededCount)}/${String(latestRun.sourcesCheckedCount)} sites OK)`,
    );
    if (latestRun.errorMessage) {
      lines.push(`Erro: ${latestRun.errorMessage}`);
    }
    if (latestRun.limitations.length > 0) {
      lines.push(`Avisos: ${latestRun.limitations.slice(0, 3).join('; ')}`);
    }
  } else {
    lines.push('Nenhuma busca de concursos foi executada ainda.');
  }

  const openItems = concursos.filter((item) => item.status === 'OPEN');
  const upcomingItems = concursos.filter((item) => item.status === 'UPCOMING');

  if (openItems.length === 0 && upcomingItems.length === 0) {
    lines.push('', 'Nenhum concurso aberto ou previsto no momento.');
    return lines.join('\n');
  }

  if (openItems.length > 0) {
    lines.push('', `🟢 Abertos (${String(openItems.length)}):`);
    for (const item of openItems.slice(0, 12)) {
      lines.push(...formatConcursoLineBlock(item));
    }
    if (openItems.length > 12) {
      lines.push(`... e mais ${String(openItems.length - 12)} aberto(s) no painel web.`);
    }
  }

  if (upcomingItems.length > 0) {
    lines.push('', `🟡 Previstos (${String(upcomingItems.length)}):`);
    for (const item of upcomingItems.slice(0, 10)) {
      lines.push(...formatConcursoLineBlock(item));
    }
    if (upcomingItems.length > 10) {
      lines.push(`... e mais ${String(upcomingItems.length - 10)} previsto(s) no painel web.`);
    }
  }

  return lines.join('\n');
}
