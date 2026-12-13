import type {
  ConcursoAiStatus,
  ConcursoRunStatus,
  ConcursoRunTrigger,
  PrismaClient,
} from '../../generated/prisma/client.js';
import type {
  AiVerificationResult,
  ConcursoCandidate,
  SourceScrapeResult,
} from './types.js';
import {
  PCI_CONCURSOS_TARGETS,
  scrapePciTarget,
} from './scrapers/pci-concursos-scraper.js';
import {
  CONCURSOS_NO_BRASIL_TARGETS,
  scrapeConcursosNoBrasilTarget,
} from './scrapers/concursos-no-brasil-scraper.js';
import {
  enrichCandidatesWithDetailPages,
  prefilterAndDeduplicate,
} from './concurso-prefilter.js';
import {
  DEFAULT_GEMINI_PRIMARY_MODEL,
  verifyCandidatesWithGemini,
  type VerifyCandidatesOptions,
} from './gemini-concurso-verifier.js';
import {
  deliverConcursoNotifications,
  type DeliverConcursoNotificationsOptions,
  type NotifiableConcurso,
} from './concurso-notification-service.js';

const STALE_RUNNING_RUN_MS = 15 * 60 * 1_000;
const MISSED_FULL_RUNS_TO_CLOSE = 2;

export class ConcursoSearchAlreadyRunningError extends Error {
  readonly activeRunId: string;

  constructor(activeRunId: string) {
    super('A concurso search run is already in progress');
    this.name = 'ConcursoSearchAlreadyRunningError';
    this.activeRunId = activeRunId;
  }
}

/** Returns YYYY-MM-DD in America/Sao_Paulo timezone. */
export function getTodaySaoPauloIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function isoDateToUtcDate(iso: string | null): Date | null {
  if (!iso) return null;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export interface RunConcursoSearchOptions {
  trigger: ConcursoRunTrigger;
  existingRunId?: string;
  notifyTelegram?: boolean;
  allowEmailFallback?: boolean;
  now?: Date;
  fetchImpl?: typeof fetch;
  scrapeSourcesImpl?: () => Promise<SourceScrapeResult[]>;
  verifyCandidatesImpl?: (
    candidates: readonly ConcursoCandidate[],
    options: VerifyCandidatesOptions,
  ) => Promise<AiVerificationResult>;
  verifyOptions?: VerifyCandidatesOptions;
  notificationOptions?: DeliverConcursoNotificationsOptions;
}

export interface ConcursoSearchRunSummary {
  runId: string;
  status: ConcursoRunStatus;
  sourcesCheckedCount: number;
  sourcesSucceededCount: number;
  itemsScrapedCount: number;
  candidatesEvaluatedCount: number;
  newFoundCount: number;
  reopenedOrOpenedCount: number;
  closedCount: number;
  aiStatus: ConcursoAiStatus;
  aiModel: string | null;
  limitations: string[];
  errorMessage: string | null;
  telegramNotified: boolean;
  telegramError: string | null;
}

/** Marks any RUNNING search older than 15 minutes as FAILED (e.g. after a crash/restart). */
export async function recoverStaleRunningRuns(
  db: PrismaClient,
  now: Date = new Date(),
): Promise<void> {
  const cutoff = new Date(now.getTime() - STALE_RUNNING_RUN_MS);
  await db.concursoSearchRun.updateMany({
    where: {
      status: 'RUNNING',
      startedAt: { lt: cutoff },
    },
    data: {
      status: 'FAILED',
      finishedAt: now,
      errorMessage: 'Run exceeded maximum execution window and was marked failed.',
    },
  });
}

/** Reserves a RUNNING ConcursoSearchRun row, throwing if another run is active. */
export async function reserveConcursoSearchRun(
  db: PrismaClient,
  trigger: ConcursoRunTrigger,
  now: Date = new Date(),
): Promise<{ id: string; startedAt: Date }> {
  await recoverStaleRunningRuns(db, now);
  const active = await db.concursoSearchRun.findFirst({
    where: { status: 'RUNNING' },
    select: { id: true },
  });
  if (active) {
    throw new ConcursoSearchAlreadyRunningError(active.id);
  }

  return db.concursoSearchRun.create({
    data: {
      trigger,
      status: 'RUNNING',
      startedAt: now,
      aiProvider: 'gemini',
      aiModel: process.env['GEMINI_MODEL'] ?? DEFAULT_GEMINI_PRIMARY_MODEL,
      aiStatus: 'SKIPPED',
    },
    select: { id: true, startedAt: true },
  });
}

async function scrapeAllConfiguredSources(
  fetchImpl?: typeof fetch,
): Promise<SourceScrapeResult[]> {
  const results: SourceScrapeResult[] = [];
  const scraperOptions = fetchImpl ? { fetchImpl } : {};

  for (const target of PCI_CONCURSOS_TARGETS) {
    results.push(await scrapePciTarget(target, scraperOptions));
  }

  for (const target of CONCURSOS_NO_BRASIL_TARGETS) {
    results.push(await scrapeConcursosNoBrasilTarget(target, scraperOptions));
  }

  return results;
}

/**
 * Executes a complete scrape -> pre-filter -> detail fetch -> Gemini verification
 * -> DB sync & closure detection -> Telegram notification cycle.
 */
export async function runConcursoSearch(
  db: PrismaClient,
  options: RunConcursoSearchOptions,
): Promise<ConcursoSearchRunSummary> {
  const now = options.now ?? new Date();
  const todayIso = getTodaySaoPauloIso(now);

  let runId = options.existingRunId;
  if (!runId) {
    const reserved = await reserveConcursoSearchRun(db, options.trigger, now);
    runId = reserved.id;
  }

  const limitations: string[] = [];

  try {
    const sourceResults = options.scrapeSourcesImpl
      ? await options.scrapeSourcesImpl()
      : await scrapeAllConfiguredSources(options.fetchImpl);

    const sourcesCheckedCount = sourceResults.length;
    const sourcesSucceededCount = sourceResults.filter((s) => s.status === 'OK').length;
    const allRawListings = sourceResults.flatMap((s) => s.items);
    const itemsScrapedCount = allRawListings.length;

    const { candidates, matchedCountBySource } = prefilterAndDeduplicate(allRawListings);

    for (const sourceResult of sourceResults) {
      sourceResult.candidatesMatched = matchedCountBySource.get(sourceResult.sourceKey) ?? 0;
      if (sourceResult.status === 'ERROR' && sourceResult.errorMessage) {
        limitations.push(`${sourceResult.sourceName}: ${sourceResult.errorMessage}`);
      } else if (sourceResult.status === 'WARNING' && sourceResult.warningMessage) {
        limitations.push(`${sourceResult.sourceName}: ${sourceResult.warningMessage}`);
      }
    }

    // Load existing persisted concursos to skip unnecessary re-verification of
    // already-verified OPEN entries while still re-checking UPCOMING & KEYWORD_ONLY ones.
    const existingRows = await db.concurso.findMany({
      select: {
        id: true,
        fingerprint: true,
        status: true,
        registrationEnd: true,
        aiConfidence: true,
        aiSummary: true,
        missedFullRunsCount: true,
        notifiedOpenAt: true,
        notifiedUpcomingAt: true,
      },
    });
    const existingByFingerprint = new Map(existingRows.map((row) => [row.fingerprint, row]));
    const seenFingerprints = new Set<string>(candidates.map((c) => c.fingerprint));

    const candidatesToVerify: ConcursoCandidate[] = [];
    const seenAlreadyVerifiedOpenIds: string[] = [];

    for (const candidate of candidates) {
      const existing = existingByFingerprint.get(candidate.fingerprint);
      const alreadyVerifiedOpen =
        existing !== undefined &&
        existing.status === 'OPEN' &&
        existing.aiConfidence !== null &&
        existing.aiConfidence !== 'KEYWORD_ONLY' &&
        candidate.statusHint === 'OPEN';

      if (alreadyVerifiedOpen) {
        seenAlreadyVerifiedOpenIds.push(existing.id);
      } else {
        candidatesToVerify.push(candidate);
      }
    }

    // Refresh lastSeenAt and reset missedFullRunsCount on already-verified open items.
    if (seenAlreadyVerifiedOpenIds.length > 0) {
      await db.concurso.updateMany({
        where: { id: { in: seenAlreadyVerifiedOpenIds } },
        data: { lastSeenAt: now, missedFullRunsCount: 0 },
      });
    }

    // Fetch detail pages for candidates requiring verification.
    if (candidatesToVerify.length > 0) {
      const detailStats = await enrichCandidatesWithDetailPages(
        candidatesToVerify,
        options.fetchImpl ? { fetchImpl: options.fetchImpl } : {},
      );

      for (const sourceResult of sourceResults) {
        const fetched = detailStats.fetchedBySource.get(sourceResult.sourceKey) ?? 0;
        const failed = detailStats.failedBySource.get(sourceResult.sourceKey) ?? 0;
        sourceResult.detailPagesFetched = fetched;
        sourceResult.detailPagesFailed = failed;

        if (failed > 0 && sourceResult.status === 'OK') {
          sourceResult.status = 'WARNING';
          sourceResult.warningMessage = `${String(failed)} of ${String(fetched + failed)} detail page(s) could not be fetched.`;
        }
      }

      if (detailStats.failedUrls.length > 0) {
        limitations.push(
          `Could not fetch ${String(detailStats.failedUrls.length)} concurso detail page(s); verification relied on listing summaries for those items.`,
        );
      }
    }

    // Persist per-source logs so the UI displays every checked site regardless of downstream outcomes.
    if (sourceResults.length > 0) {
      await db.concursoSearchSourceLog.createMany({
        data: sourceResults.map((source) => ({
          runId,
          sourceKey: source.sourceKey,
          sourceName: source.sourceName,
          sourceUrl: source.sourceUrl,
          status: source.status,
          httpStatus: source.httpStatus,
          itemsScraped: source.itemsScraped,
          candidatesMatched: source.candidatesMatched,
          detailPagesFetched: source.detailPagesFetched,
          detailPagesFailed: source.detailPagesFailed,
          durationMs: source.durationMs,
          warningMessage: source.warningMessage,
          errorMessage: source.errorMessage,
        })),
      });
    }

    // AI verification stage (Gemini 3.5 Flash-Lite -> wait on PerMinute -> 3.1 Flash-Lite on PerDay).
    const verifyFn = options.verifyCandidatesImpl ?? verifyCandidatesWithGemini;
    const effectiveFetchImpl = options.verifyOptions?.fetchImpl ?? options.fetchImpl;
    const aiResult = await verifyFn(candidatesToVerify, {
      ...options.verifyOptions,
      todayIso,
      ...(effectiveFetchImpl ? { fetchImpl: effectiveFetchImpl } : {}),
    });
    limitations.push(...aiResult.limitations);

    const newConcursos: NotifiableConcurso[] = [];
    const openedFromUpcoming: NotifiableConcurso[] = [];

    for (const candidate of candidatesToVerify) {
      const decision = aiResult.decisions.get(candidate.fingerprint);
      if (!decision || !decision.matches) continue;

      const regStart = isoDateToUtcDate(decision.registrationStart);
      const regEnd = isoDateToUtcDate(decision.registrationEnd);

      // Enforce date-based closure if registrationEnd is already strictly before today.
      const effectiveStatus =
        decision.status === 'OPEN' && decision.registrationEnd && decision.registrationEnd < todayIso
          ? 'CLOSED'
          : decision.status;

      const existing = existingByFingerprint.get(candidate.fingerprint);

      if (!existing) {
        const created = await db.concurso.create({
          data: {
            fingerprint: candidate.fingerprint,
            title: candidate.title.slice(0, 300),
            organization: candidate.organization.slice(0, 200),
            banca: decision.banca,
            status: effectiveStatus,
            locationScope: decision.locationScope,
            city: decision.city,
            state: decision.state,
            workMode: decision.workMode,
            roles: decision.roles,
            educationRequirement: decision.educationRequirement,
            acceptsSistemasInformacao: decision.acceptsSistemasInformacao,
            salaryText: decision.salaryText,
            vacanciesText: decision.vacanciesText,
            registrationStart: regStart,
            registrationEnd: regEnd,
            sourceName: candidate.sourceName.slice(0, 100),
            sourceUrl: candidate.sourceUrl.slice(0, 1000),
            editalUrl: decision.editalUrl,
            aiSummary: decision.summary || null,
            aiConfidence: decision.confidence,
            firstSeenAt: now,
            lastSeenAt: now,
            missedFullRunsCount: 0,
            closedAt: effectiveStatus === 'CLOSED' ? now : null,
          },
        });

        if (created.status === 'OPEN' || created.status === 'UPCOMING') {
          newConcursos.push(created);
        }
      } else {
        const transitionedToOpen =
          existing.status === 'UPCOMING' &&
          effectiveStatus === 'OPEN' &&
          existing.notifiedOpenAt === null;

        const updated = await db.concurso.update({
          where: { id: existing.id },
          data: {
            title: candidate.title.slice(0, 300),
            organization: candidate.organization.slice(0, 200),
            banca: decision.banca,
            status: effectiveStatus,
            locationScope: decision.locationScope,
            city: decision.city,
            state: decision.state,
            workMode: decision.workMode,
            roles: decision.roles,
            educationRequirement: decision.educationRequirement,
            acceptsSistemasInformacao: decision.acceptsSistemasInformacao,
            salaryText: decision.salaryText,
            vacanciesText: decision.vacanciesText,
            registrationStart: regStart,
            registrationEnd: regEnd,
            sourceName: candidate.sourceName.slice(0, 100),
            sourceUrl: candidate.sourceUrl.slice(0, 1000),
            editalUrl: decision.editalUrl,
            aiSummary: decision.summary || null,
            aiConfidence: decision.confidence,
            lastSeenAt: now,
            missedFullRunsCount: 0,
            closedAt: effectiveStatus === 'CLOSED' ? now : null,
          },
        });

        if (transitionedToOpen) {
          openedFromUpcoming.push(updated);
        }
      }
    }

    // Automatic closure detection:
    // 1. Any stored OPEN concurso whose registrationEnd < todaySaoPaulo becomes CLOSED.
    let closedCount = 0;
    const todayUtcStart = isoDateToUtcDate(todayIso) ?? new Date(`${todayIso}T00:00:00.000Z`);

    const expiredResult = await db.concurso.updateMany({
      where: {
        status: 'OPEN',
        registrationEnd: { lt: todayUtcStart },
      },
      data: {
        status: 'CLOSED',
        closedAt: now,
      },
    });
    closedCount += expiredResult.count;

    // 2. If all sources succeeded cleanly and AI didn't hard-fail, track OPEN concursos
    //    without a future deadline that disappeared from active listings.
    const allSourcesClean =
      sourcesCheckedCount > 0 && sourcesSucceededCount === sourcesCheckedCount;
    if (allSourcesClean && aiResult.aiStatus !== 'FAILED') {
      const remainingOpen = await db.concurso.findMany({
        where: {
          status: 'OPEN',
          OR: [{ registrationEnd: null }, { registrationEnd: { lt: todayUtcStart } }],
        },
        select: {
          id: true,
          fingerprint: true,
          missedFullRunsCount: true,
        },
      });

      for (const row of remainingOpen) {
        if (seenFingerprints.has(row.fingerprint)) continue;
        const nextMissed = row.missedFullRunsCount + 1;
        if (nextMissed >= MISSED_FULL_RUNS_TO_CLOSE) {
          await db.concurso.update({
            where: { id: row.id },
            data: {
              status: 'CLOSED',
              closedAt: now,
              missedFullRunsCount: nextMissed,
            },
          });
          closedCount += 1;
        } else {
          await db.concurso.update({
            where: { id: row.id },
            data: { missedFullRunsCount: nextMissed },
          });
        }
      }
    }

    const hasSourceIssues = sourceResults.some((s) => s.status !== 'OK');
    let finalStatus: ConcursoRunStatus;
    let runErrorMessage: string | null = null;

    if (sourcesCheckedCount > 0 && sourcesSucceededCount === 0) {
      finalStatus = 'FAILED';
      runErrorMessage = 'All configured concurso sources failed or returned no listings.';
    } else if (hasSourceIssues || aiResult.aiStatus !== 'OK' || limitations.length > 0) {
      finalStatus = 'PARTIAL';
    } else {
      finalStatus = 'SUCCESS';
    }

    let telegramNotified = false;
    let telegramError: string | null = null;

    if (options.notifyTelegram) {
      const delivery = await deliverConcursoNotifications(
        {
          runStatus: finalStatus,
          newConcursos,
          openedFromUpcoming,
          closedCount,
          limitations,
          errorMessage: runErrorMessage,
          checkedAt: now,
        },
        {
          ...options.notificationOptions,
          ...(options.allowEmailFallback !== undefined
            ? { allowEmailFallback: options.allowEmailFallback }
            : {}),
        },
      );
      telegramNotified = delivery.notified;
      telegramError = delivery.error;

      if (delivery.notified) {
        const notifiedOpenIds = [
          ...newConcursos.filter((c) => c.status === 'OPEN').map((c) => c.id),
          ...openedFromUpcoming.map((c) => c.id),
        ];
        const notifiedUpcomingIds = newConcursos
          .filter((c) => c.status === 'UPCOMING')
          .map((c) => c.id);

        if (notifiedOpenIds.length > 0) {
          await db.concurso.updateMany({
            where: { id: { in: notifiedOpenIds } },
            data: { notifiedOpenAt: now },
          });
        }
        if (notifiedUpcomingIds.length > 0) {
          await db.concurso.updateMany({
            where: { id: { in: notifiedUpcomingIds } },
            data: { notifiedUpcomingAt: now },
          });
        }
      } else if (delivery.error) {
        limitations.push(`Telegram notification failed: ${delivery.error}`);
      }
    }

    const finishedAt = new Date();
    await db.concursoSearchRun.update({
      where: { id: runId },
      data: {
        status: finalStatus,
        finishedAt,
        sourcesCheckedCount,
        sourcesSucceededCount,
        itemsScrapedCount,
        candidatesEvaluatedCount: candidatesToVerify.length,
        newFoundCount: newConcursos.length,
        reopenedOrOpenedCount: openedFromUpcoming.length,
        closedCount,
        aiProvider: aiResult.provider,
        aiModel: aiResult.modelUsed.slice(0, 150),
        aiStatus: aiResult.aiStatus,
        aiErrorMessage: aiResult.aiErrorMessage?.slice(0, 1000) ?? null,
        limitations,
        errorMessage: runErrorMessage,
        telegramNotified,
        telegramError,
      },
    });

    return {
      runId,
      status: finalStatus,
      sourcesCheckedCount,
      sourcesSucceededCount,
      itemsScrapedCount,
      candidatesEvaluatedCount: candidatesToVerify.length,
      newFoundCount: newConcursos.length,
      reopenedOrOpenedCount: openedFromUpcoming.length,
      closedCount,
      aiStatus: aiResult.aiStatus,
      aiModel: aiResult.modelUsed,
      limitations,
      errorMessage: runErrorMessage,
      telegramNotified,
      telegramError,
    };
  } catch (error: unknown) {
    const errorMessage = (error instanceof Error ? error.message : String(error)).slice(0, 1000);
    let telegramNotified = false;
    let telegramError: string | null = null;

    if (options.notifyTelegram) {
      const delivery = await deliverConcursoNotifications(
        {
          runStatus: 'FAILED',
          newConcursos: [],
          openedFromUpcoming: [],
          closedCount: 0,
          limitations,
          errorMessage,
          checkedAt: now,
        },
        {
          ...options.notificationOptions,
          ...(options.allowEmailFallback !== undefined
            ? { allowEmailFallback: options.allowEmailFallback }
            : {}),
        },
      );
      telegramNotified = delivery.notified;
      telegramError = delivery.error;
    }

    await db.concursoSearchRun
      .update({
        where: { id: runId },
        data: {
          status: 'FAILED',
          finishedAt: new Date(),
          limitations,
          errorMessage,
          telegramNotified,
          telegramError,
        },
      })
      .catch(() => {
        // Preserve original error even if run status persistence fails.
      });

    throw error;
  }
}
