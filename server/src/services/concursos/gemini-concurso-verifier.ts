import { z } from 'zod';
import type {
  AiVerificationResult,
  ConcursoCandidate,
  VerifiedConcursoDecision,
} from './types.js';
import { hasItKeyword, hasRemoteKeyword, normalizeForSearch } from './concurso-prefilter.js';

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_BATCH_SIZE = 6;
export const DEFAULT_INTER_BATCH_DELAY_MS = 5_000;
export const DEFAULT_PER_MINUTE_WAIT_MS = 65_000;
export const MAX_PER_MINUTE_WAITS_PER_BATCH = 2;
const GEMINI_REQUEST_TIMEOUT_MS = 45_000;

const isoDateOrNull = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable()
  .optional()
  .transform((value) => {
    if (!value) return null;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
      ? value
      : null;
  });

const safeUrlOrNull = z
  .string()
  .nullable()
  .optional()
  .transform((value) => {
    if (!value) return null;
    try {
      const parsed = new URL(value.trim());
      return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href.slice(0, 1000) : null;
    } catch {
      return null;
    }
  });

const decisionItemSchema = z.object({
  fingerprint: z.string().min(1),
  matches: z.boolean(),
  confidence: z.enum(['HIGH', 'MEDIUM', 'LOW']).default('MEDIUM'),
  status: z.enum(['OPEN', 'UPCOMING', 'CLOSED']).default('OPEN'),
  locationScope: z.enum(['SANTA_CATARINA', 'REMOTE', 'NACIONAL']).default('SANTA_CATARINA'),
  city: z.string().trim().max(120).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  state: z.string().trim().max(10).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  workMode: z.enum(['IN_PERSON', 'HYBRID', 'REMOTE', 'UNSPECIFIED']).default('UNSPECIFIED'),
  roles: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
  banca: z.string().trim().max(120).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  educationRequirement: z.string().trim().max(300).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  acceptsSistemasInformacao: z.boolean().default(true),
  salaryText: z.string().trim().max(120).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  vacanciesText: z.string().trim().max(120).nullable().optional().transform((v) => (v && v.length > 0 ? v : null)),
  registrationStart: isoDateOrNull,
  registrationEnd: isoDateOrNull,
  editalUrl: safeUrlOrNull,
  summary: z.string().trim().max(2000).default(''),
});

const geminiResponseEnvelopeSchema = z.object({
  decisions: z.array(decisionItemSchema),
});

export type GeminiRateLimitKind = 'PER_MINUTE' | 'DAILY';

export interface ParsedGeminiRateLimit {
  kind: GeminiRateLimitKind;
  retryDelayMs: number;
  reason: string;
}

/**
 * Inspects a Gemini 429 RESOURCE_EXHAUSTED response body to distinguish
 * per-minute limits (RPM/TPM — wait and retry same model) from daily limits
 * (RPD / PerDay — switch to fallback model immediately).
 */
export function parseGeminiRateLimitError(bodyText: string): ParsedGeminiRateLimit {
  let retryDelayMs = DEFAULT_PER_MINUTE_WAIT_MS;
  let kind: GeminiRateLimitKind = 'PER_MINUTE';
  let reason = 'Gemini rate limit reached (HTTP 429)';

  try {
    const parsed = JSON.parse(bodyText) as {
      error?: {
        message?: string;
        details?: Array<{
          '@type'?: string;
          retryDelay?: string;
          violations?: Array<{ quotaId?: string; quotaMetric?: string }>;
        }>;
      };
    };

    const message = parsed.error?.message ?? '';
    const details = parsed.error?.details ?? [];

    let sawPerDay = false;
    let sawPerMinute = false;

    for (const detail of details) {
      if (detail['@type']?.includes('QuotaFailure') && Array.isArray(detail.violations)) {
        for (const violation of detail.violations) {
          const id = `${violation.quotaId ?? ''} ${violation.quotaMetric ?? ''}`;
          if (/perday|per_day|daily/i.test(id)) {
            sawPerDay = true;
            reason = `Daily quota exceeded (${violation.quotaId ?? 'PerDay'})`;
          } else if (/perminute|per_minute|minute/i.test(id)) {
            sawPerMinute = true;
            reason = `Per-minute quota exceeded (${violation.quotaId ?? 'PerMinute'})`;
          }
        }
      }

      if (detail['@type']?.includes('RetryInfo') && typeof detail.retryDelay === 'string') {
        const secondsMatch = /^(\d+(?:\.\d+)?)s$/i.exec(detail.retryDelay.trim());
        if (secondsMatch?.[1]) {
          const parsedMs = Math.ceil(Number.parseFloat(secondsMatch[1]) * 1_000) + 2_000;
          retryDelayMs = Math.min(Math.max(parsedMs, 5_000), 120_000);
        }
      }
    }

    if (sawPerDay) {
      kind = 'DAILY';
    } else if (sawPerMinute) {
      kind = 'PER_MINUTE';
    } else if (/per\s+day|daily\s+quota|requests\s+per\s+day/i.test(message)) {
      kind = 'DAILY';
      reason = 'Daily quota exceeded';
    }
  } catch {
    if (/perday|per\s+day|daily/i.test(bodyText)) {
      kind = 'DAILY';
      reason = 'Daily quota exceeded';
    }
  }

  return { kind, retryDelayMs, reason };
}

/** Deterministic fallback used when GEMINI_API_KEY is unset or Gemini fails. */
export function evaluateCandidateWithKeywords(
  candidate: ConcursoCandidate,
): VerifiedConcursoDecision {
  const combined = `${candidate.title} ${candidate.organization} ${candidate.snippet} ${candidate.detailText ?? ''}`;
  const normalized = normalizeForSearch(combined);

  const isExplicitlyMedioOnly =
    /\b(?:apenas\s+nivel\s+medio|somente\s+nivel\s+medio|ensino\s+medio\s+completo)\b/.test(normalized) &&
    !/\bnivel\s+superior\b|\bgraduacao\b|\bbacharelado\b|\bsistemas\s+de\s+informacao\b/.test(normalized);

  const isIt = hasItKeyword(combined);
  const isRemote = hasRemoteKeyword(combined);
  const state = candidate.state?.toUpperCase() ?? null;

  const locationScope =
    state === 'SC'
      ? 'SANTA_CATARINA'
      : isRemote
        ? 'REMOTE'
        : 'NACIONAL';

  const matches = isIt && !isExplicitlyMedioOnly;

  return {
    fingerprint: candidate.fingerprint,
    matches,
    confidence: 'KEYWORD_ONLY',
    status: candidate.statusHint,
    locationScope,
    city: candidate.city,
    state: state ?? (locationScope === 'SANTA_CATARINA' ? 'SC' : 'BR'),
    workMode: isRemote ? 'REMOTE' : 'UNSPECIFIED',
    roles: [],
    banca: candidate.bancaHint,
    educationRequirement: null,
    acceptsSistemasInformacao: matches,
    salaryText: candidate.salaryText,
    vacanciesText: candidate.vacanciesText,
    registrationStart: null,
    registrationEnd: candidate.registrationEndHint,
    editalUrl: candidate.editalUrl,
    summary:
      'Classificado apenas por palavras-chave (verificação por IA indisponível neste ciclo). Confirme os requisitos de Sistemas de Informação e modalidade de trabalho no edital.',
  };
}

function buildVerificationPrompt(candidates: readonly ConcursoCandidate[], todayIso: string): string {
  const serialized = candidates.map((candidate) => ({
    fingerprint: candidate.fingerprint,
    title: candidate.title,
    organization: candidate.organization,
    sourceName: candidate.sourceName,
    sourceUrl: candidate.sourceUrl,
    stateHint: candidate.state,
    cityHint: candidate.city,
    statusHint: candidate.statusHint,
    salaryHint: candidate.salaryText,
    vacanciesHint: candidate.vacanciesText,
    registrationEndHint: candidate.registrationEndHint,
    snippet: candidate.snippet,
    detailText: candidate.detailText?.slice(0, 3200) ?? null,
    editalUrlHint: candidate.editalUrl,
  }));

  return [
    `Hoje é ${todayIso} (horário de Brasília).`,
    'Você é um especialista em concursos públicos brasileiros na área de Tecnologia da Informação.',
    'Avalie CADA candidato do array JSON abaixo segundo TODAS as regras:',
    '1. Área e formação: deve possuir ao menos um cargo de NÍVEL SUPERIOR na área de TI que aceite graduação em "Sistemas de Informação" (inclui editais que aceitam "Sistemas de Informação", "qualquer curso superior na área de TI / Informática / Computação / áreas afins" ou concursos previstos de órgãos com área de TI onde o cargo de nível superior em TI é esperado). Rejeite (matches=false) concursos exclusivamente de nível médio/técnico ou sem cargos de TI.',
    '2. Localização / Trabalho remoto: aceite se for em Santa Catarina (locationScope="SANTA_CATARINA"), se permitir trabalho remoto/teletrabalho em qualquer estado (locationScope="REMOTE"), OU se for concurso de âmbito Nacional / federal de TI que possa oferecer lotação em SC ou teletrabalho (locationScope="NACIONAL"). Rejeite concursos presenciais restritos a outros estados que não sejam SC.',
    '3. Status: "OPEN" se inscrições abertas ou com data de encerramento >= hoje; "UPCOMING" se previsto, autorizado, comissão formada, banca definida ou com inscrições futuras; "CLOSED" se as inscrições já encerraram antes de hoje.',
    '4. Extraia campos estruturados com precisão (não invente datas ou salários ausentes; use null quando não souber).',
    '5. Escreva "summary" em português do Brasil (1-3 frases objetivas) explicando por que se encaixa (ou não), mencionando aceitação de Sistemas de Informação e situação de SC/remoto/Nacional.',
    '',
    'Responda ESTRITAMENTE com JSON válido no formato:',
    '{"decisions":[{"fingerprint":"...","matches":true,"confidence":"HIGH|MEDIUM|LOW","status":"OPEN|UPCOMING|CLOSED","locationScope":"SANTA_CATARINA|REMOTE|NACIONAL","city":null,"state":"SC","workMode":"IN_PERSON|HYBRID|REMOTE|UNSPECIFIED","roles":["Analista de TI"],"banca":null,"educationRequirement":"...","acceptsSistemasInformacao":true,"salaryText":null,"vacanciesText":null,"registrationStart":null,"registrationEnd":null,"editalUrl":null,"summary":"..."}]}',
    '',
    'Candidatos:',
    JSON.stringify(serialized),
  ].join('\n');
}

function sanitizeAiError(error: unknown, apiKey: string | undefined): string {
  const raw = error instanceof Error ? error.message : String(error);
  const redacted = apiKey ? raw.replaceAll(apiKey, '[redacted]') : raw;
  return redacted.slice(0, 900);
}

export interface VerifyCandidatesOptions {
  apiKey?: string;
  primaryModel?: string;
  fallbackModel?: string;
  batchSize?: number;
  interBatchDelayMs?: number;
  maxPerMinuteWaitsPerBatch?: number;
  todayIso?: string;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function extractGeminiJsonText(payload: unknown): string {
  const candidates = (payload as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  } | null)?.candidates;
  const text = candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim();
  if (!text) {
    throw new Error('Gemini returned an empty response payload');
  }
  // Strip accidental markdown code fences if present.
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
}

/**
 * Verifies deduplicated candidates using Gemini 3.5 Flash-Lite, pacing requests
 * and waiting on per-minute 429s, and switching to Gemini 3.1 Flash-Lite ONLY
 * when the daily quota (PerDay) is reached.
 */
export async function verifyCandidatesWithGemini(
  candidates: readonly ConcursoCandidate[],
  options: VerifyCandidatesOptions = {},
): Promise<AiVerificationResult> {
  const apiKey = (options.apiKey ?? process.env['GEMINI_API_KEY'] ?? '').trim();
  const primaryModel = (
    options.primaryModel ??
    process.env['GEMINI_MODEL'] ??
    DEFAULT_GEMINI_PRIMARY_MODEL
  ).trim();
  const fallbackModel = (
    options.fallbackModel ??
    process.env['GEMINI_FALLBACK_MODEL'] ??
    DEFAULT_GEMINI_FALLBACK_MODEL
  ).trim();
  const batchSize = Math.max(1, options.batchSize ?? DEFAULT_BATCH_SIZE);
  const interBatchDelayMs = Math.max(0, options.interBatchDelayMs ?? DEFAULT_INTER_BATCH_DELAY_MS);
  const maxPerMinuteWaitsPerBatch = Math.max(
    0,
    options.maxPerMinuteWaitsPerBatch ?? MAX_PER_MINUTE_WAITS_PER_BATCH,
  );
  const todayIso = options.todayIso ?? new Date().toISOString().slice(0, 10);
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? defaultSleep;

  const decisions = new Map<string, VerifiedConcursoDecision>();

  if (candidates.length === 0) {
    return {
      provider: 'gemini',
      modelUsed: primaryModel,
      aiStatus: 'OK',
      aiErrorMessage: null,
      limitations: [],
      decisions,
    };
  }

  if (!apiKey) {
    for (const candidate of candidates) {
      decisions.set(candidate.fingerprint, evaluateCandidateWithKeywords(candidate));
    }
    return {
      provider: 'gemini',
      modelUsed: primaryModel,
      aiStatus: 'SKIPPED',
      aiErrorMessage: 'GEMINI_API_KEY is not configured',
      limitations: [
        'GEMINI_API_KEY is not configured — candidates were filtered using keyword rules only (lower accuracy for Sistemas de Informação and remote-work rules).',
      ],
      decisions,
    };
  }

  const limitations: string[] = [];
  let activeModel = primaryModel;
  let switchedToFallback = false;
  let succeededBatches = 0;
  let failedBatches = 0;
  let lastError: string | null = null;
  let hasMadeRequest = false;

  const batches: ConcursoCandidate[][] = [];
  for (let i = 0; i < candidates.length; i += batchSize) {
    batches.push(candidates.slice(i, i + batchSize));
  }

  for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
    const batch = batches[batchIndex];
    if (!batch) continue;
    let minuteWaits = 0;
    let transientRetries = 0;
    let batchResolved = false;

    while (!batchResolved) {
      if (hasMadeRequest && interBatchDelayMs > 0) {
        await sleepImpl(interBatchDelayMs);
      }
      hasMadeRequest = true;

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent`;
      let response: Response;

      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [{ text: buildVerificationPrompt(batch, todayIso) }],
              },
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(GEMINI_REQUEST_TIMEOUT_MS),
        });
      } catch (error: unknown) {
        if (transientRetries < 1) {
          transientRetries += 1;
          await sleepImpl(3_000);
          continue;
        }
        lastError = `Gemini network error on ${activeModel}: ${sanitizeAiError(error, apiKey)}`;
        break;
      }

      if (response.status === 429) {
        const bodyText = await response.text().catch(() => '');
        const rateLimit = parseGeminiRateLimitError(bodyText);

        if (rateLimit.kind === 'DAILY') {
          if (activeModel === primaryModel && fallbackModel && fallbackModel !== primaryModel) {
            switchedToFallback = true;
            activeModel = fallbackModel;
            minuteWaits = 0;
            transientRetries = 0;
            limitations.push(
              `Daily quota reached on ${primaryModel}; switched to fallback model ${fallbackModel}.`,
            );
            continue;
          }

          lastError = `${rateLimit.reason} on ${activeModel}`;
          break;
        }

        // Per-minute rate limit: wait and retry on the SAME model (do NOT switch models).
        if (minuteWaits < maxPerMinuteWaitsPerBatch) {
          minuteWaits += 1;
          await sleepImpl(rateLimit.retryDelayMs);
          continue;
        }

        lastError = `${rateLimit.reason} on ${activeModel} after ${String(minuteWaits)} wait(s)`;
        break;
      }

      if (response.status >= 500) {
        if (transientRetries < 1) {
          transientRetries += 1;
          await sleepImpl(3_000);
          continue;
        }
        lastError = `Gemini returned HTTP ${String(response.status)} on ${activeModel}`;
        break;
      }

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        lastError = `Gemini returned HTTP ${String(response.status)} on ${activeModel}${errorText ? `: ${sanitizeAiError(errorText, apiKey).slice(0, 200)}` : ''}`;
        break;
      }

      try {
        const rawPayload: unknown = await response.json();
        const jsonText = extractGeminiJsonText(rawPayload);
        const parsedJson: unknown = JSON.parse(jsonText);
        const validated = geminiResponseEnvelopeSchema.parse(parsedJson);

        const batchByFingerprint = new Map(batch.map((c) => [c.fingerprint, c]));
        for (const item of validated.decisions) {
          const original = batchByFingerprint.get(item.fingerprint);
          if (!original) continue;
          decisions.set(item.fingerprint, {
            ...item,
            salaryText: item.salaryText ?? original.salaryText,
            vacanciesText: item.vacanciesText ?? original.vacanciesText,
            registrationEnd: item.registrationEnd ?? original.registrationEndHint,
            editalUrl: item.editalUrl ?? original.editalUrl,
            city: item.city ?? original.city,
            state: item.state ?? original.state,
          });
        }

        // Any candidate omitted by Gemini gets a safe keyword fallback so nothing is silently lost.
        for (const candidate of batch) {
          if (!decisions.has(candidate.fingerprint)) {
            decisions.set(candidate.fingerprint, evaluateCandidateWithKeywords(candidate));
            limitations.push(`AI omitted evaluation for "${candidate.title}" — used keyword fallback.`);
          }
        }

        succeededBatches += 1;
        batchResolved = true;
      } catch (error: unknown) {
        lastError = `Invalid Gemini response format on ${activeModel}: ${sanitizeAiError(error, apiKey)}`;
        break;
      }
    }

    if (!batchResolved) {
      failedBatches += 1;
      for (const candidate of batch) {
        decisions.set(candidate.fingerprint, evaluateCandidateWithKeywords(candidate));
      }
      // If daily quota was exhausted even on fallback, don't hammer remaining batches.
      if (lastError && /daily quota|PerDay/i.test(lastError)) {
        for (let remaining = batchIndex + 1; remaining < batches.length; remaining += 1) {
          const remainingBatch = batches[remaining];
          if (!remainingBatch) continue;
          failedBatches += 1;
          for (const candidate of remainingBatch) {
            decisions.set(candidate.fingerprint, evaluateCandidateWithKeywords(candidate));
          }
        }
        break;
      }
    }
  }

  const modelUsed = switchedToFallback ? `${primaryModel} -> ${fallbackModel}` : activeModel;

  if (failedBatches > 0) {
    limitations.push(
      `AI verification failed for ${String(failedBatches)} of ${String(batches.length)} batch(es) (${lastError ?? 'unknown error'}) — fell back to keyword matching for affected candidates.`,
    );
  }

  const aiStatus =
    failedBatches === 0
      ? 'OK'
      : succeededBatches > 0
        ? 'PARTIAL'
        : 'FAILED';

  return {
    provider: 'gemini',
    modelUsed,
    aiStatus,
    aiErrorMessage: lastError,
    limitations,
    decisions,
  };
}
