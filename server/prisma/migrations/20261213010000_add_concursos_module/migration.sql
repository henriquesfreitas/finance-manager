-- CreateEnum
CREATE TYPE "ConcursoStatus" AS ENUM ('OPEN', 'UPCOMING', 'CLOSED');

-- CreateEnum
CREATE TYPE "ConcursoLocationScope" AS ENUM ('SANTA_CATARINA', 'REMOTE', 'NACIONAL');

-- CreateEnum
CREATE TYPE "ConcursoWorkMode" AS ENUM ('IN_PERSON', 'HYBRID', 'REMOTE', 'UNSPECIFIED');

-- CreateEnum
CREATE TYPE "ConcursoRunTrigger" AS ENUM ('SCHEDULED', 'MANUAL_UI', 'TELEGRAM');

-- CreateEnum
CREATE TYPE "ConcursoRunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "ConcursoAiStatus" AS ENUM ('OK', 'PARTIAL', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "ConcursoSourceStatus" AS ENUM ('OK', 'WARNING', 'ERROR');

-- CreateTable
CREATE TABLE "concursos" (
    "id" TEXT NOT NULL,
    "fingerprint" VARCHAR(255) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "organization" VARCHAR(200) NOT NULL,
    "banca" VARCHAR(120),
    "status" "ConcursoStatus" NOT NULL DEFAULT 'OPEN',
    "locationScope" "ConcursoLocationScope" NOT NULL,
    "city" VARCHAR(120),
    "state" VARCHAR(10),
    "workMode" "ConcursoWorkMode" NOT NULL DEFAULT 'UNSPECIFIED',
    "roles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "educationRequirement" VARCHAR(300),
    "acceptsSistemasInformacao" BOOLEAN NOT NULL DEFAULT true,
    "salaryText" VARCHAR(120),
    "vacanciesText" VARCHAR(120),
    "registrationStart" DATE,
    "registrationEnd" DATE,
    "sourceName" VARCHAR(100) NOT NULL,
    "sourceUrl" VARCHAR(1000) NOT NULL,
    "editalUrl" VARCHAR(1000),
    "aiSummary" VARCHAR(2000),
    "aiConfidence" VARCHAR(20),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "missedFullRunsCount" INTEGER NOT NULL DEFAULT 0,
    "closedAt" TIMESTAMP(3),
    "notifiedOpenAt" TIMESTAMP(3),
    "notifiedUpcomingAt" TIMESTAMP(3),
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "isDismissed" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(2000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "concursos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "concurso_search_runs" (
    "id" TEXT NOT NULL,
    "trigger" "ConcursoRunTrigger" NOT NULL,
    "status" "ConcursoRunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "sourcesCheckedCount" INTEGER NOT NULL DEFAULT 0,
    "sourcesSucceededCount" INTEGER NOT NULL DEFAULT 0,
    "itemsScrapedCount" INTEGER NOT NULL DEFAULT 0,
    "candidatesEvaluatedCount" INTEGER NOT NULL DEFAULT 0,
    "newFoundCount" INTEGER NOT NULL DEFAULT 0,
    "reopenedOrOpenedCount" INTEGER NOT NULL DEFAULT 0,
    "closedCount" INTEGER NOT NULL DEFAULT 0,
    "aiProvider" VARCHAR(50),
    "aiModel" VARCHAR(150),
    "aiStatus" "ConcursoAiStatus" NOT NULL DEFAULT 'SKIPPED',
    "aiErrorMessage" VARCHAR(1000),
    "limitations" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "errorMessage" VARCHAR(1000),
    "telegramNotified" BOOLEAN NOT NULL DEFAULT false,
    "telegramError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "concurso_search_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "concurso_search_source_logs" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "sourceKey" VARCHAR(80) NOT NULL,
    "sourceName" VARCHAR(150) NOT NULL,
    "sourceUrl" VARCHAR(500) NOT NULL,
    "status" "ConcursoSourceStatus" NOT NULL,
    "httpStatus" INTEGER,
    "itemsScraped" INTEGER NOT NULL DEFAULT 0,
    "candidatesMatched" INTEGER NOT NULL DEFAULT 0,
    "detailPagesFetched" INTEGER NOT NULL DEFAULT 0,
    "detailPagesFailed" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "warningMessage" VARCHAR(500),
    "errorMessage" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "concurso_search_source_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "concursos_fingerprint_key" ON "concursos"("fingerprint");

-- CreateIndex
CREATE INDEX "concursos_status_isDismissed_registrationEnd_idx" ON "concursos"("status", "isDismissed", "registrationEnd");

-- CreateIndex
CREATE INDEX "concursos_firstSeenAt_idx" ON "concursos"("firstSeenAt");

-- CreateIndex
CREATE INDEX "concurso_search_runs_startedAt_idx" ON "concurso_search_runs"("startedAt");

-- CreateIndex
CREATE INDEX "concurso_search_source_logs_runId_sourceKey_idx" ON "concurso_search_source_logs"("runId", "sourceKey");

-- AddForeignKey
ALTER TABLE "concurso_search_source_logs" ADD CONSTRAINT "concurso_search_source_logs_runId_fkey" FOREIGN KEY ("runId") REFERENCES "concurso_search_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Grant CONCURSOS permission initially to the admin_finance user only
UPDATE "admin_users"
SET "permissions" = array_append("permissions", 'CONCURSOS'::"AppPermission")
WHERE "username" = 'admin_finance'
  AND NOT ('CONCURSOS'::"AppPermission" = ANY("permissions"));
