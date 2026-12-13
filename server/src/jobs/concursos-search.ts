import 'dotenv/config';
import { resolve } from 'node:path';
import { createPrismaClient } from '../lib/create-prisma-client.js';
import { runConcursoSearch } from '../services/concursos/concurso-sync-service.js';
import { formatActiveConcursosStdout } from '../services/concursos/concurso-notification-service.js';
import { sendJobErrorEmail } from './job-error-email.js';

const prisma = createPrismaClient();
const printOnly = process.argv.includes('--stdout');

function log(message: string): void {
  if (printOnly) {
    console.error(message);
  } else {
    console.log(message);
  }
}

async function run(): Promise<void> {
  if (printOnly) {
    const [concursos, latestRun] = await Promise.all([
      prisma.concurso.findMany({
        where: {
          isDismissed: false,
          status: { in: ['OPEN', 'UPCOMING'] },
        },
        orderBy: [{ status: 'asc' }, { registrationEnd: 'asc' }, { firstSeenAt: 'desc' }],
      }),
      prisma.concursoSearchRun.findFirst({
        orderBy: { startedAt: 'desc' },
        select: {
          status: true,
          startedAt: true,
          sourcesCheckedCount: true,
          sourcesSucceededCount: true,
          limitations: true,
          errorMessage: true,
        },
      }),
    ]);

    console.log(formatActiveConcursosStdout(concursos, latestRun));
    return;
  }

  const startedAt = new Date();
  log(`[concursos] Scheduled search started at ${startedAt.toISOString()}`);

  const summary = await runConcursoSearch(prisma, {
    trigger: 'SCHEDULED',
    notifyTelegram: true,
    allowEmailFallback: true,
  });

  log(
    `[concursos] Finished run ${summary.runId}: status=${summary.status}, ` +
      `sources=${String(summary.sourcesSucceededCount)}/${String(summary.sourcesCheckedCount)}, ` +
      `scraped=${String(summary.itemsScrapedCount)}, evaluated=${String(summary.candidatesEvaluatedCount)}, ` +
      `new=${String(summary.newFoundCount)}, opened=${String(summary.reopenedOrOpenedCount)}, ` +
      `closed=${String(summary.closedCount)}, ai=${summary.aiStatus} (${summary.aiModel ?? 'none'}), ` +
      `telegramNotified=${String(summary.telegramNotified)}`,
  );

  if (summary.limitations.length > 0) {
    log(`[concursos] Limitations: ${summary.limitations.join(' | ')}`);
  }

  if (summary.status === 'FAILED') {
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(__filename)) {
  run()
    .catch(async (error: unknown) => {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      console.error(`[concursos] Job failed unexpectedly: ${message}`);
      if (!printOnly) {
        try {
          await sendJobErrorEmail('concursos search', error);
          console.log('[concursos] Failure email accepted by Resend.');
        } catch (emailError: unknown) {
          const emailMessage =
            emailError instanceof Error ? emailError.message : String(emailError);
          console.error(`[concursos] Could not send failure email: ${emailMessage}`);
        }
      }
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
