import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { concursosCopy, type ConcursosLanguage } from '@/i18n/concursos';
import type { ConcursoRunStatus, ConcursoSearchRun, ConcursoSourceStatus } from '@/types/concurso';

interface ConcursoSearchLogPanelProps {
  runs: ConcursoSearchRun[];
  language: ConcursosLanguage;
}

function formatDateTime(iso: string, language: ConcursosLanguage): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1_000) return `${String(durationMs)}ms`;
  return `${(durationMs / 1_000).toFixed(1)}s`;
}

function runStatusBadgeClass(status: ConcursoRunStatus): string {
  if (status === 'SUCCESS') return 'bg-emerald-600 text-white hover:bg-emerald-600';
  if (status === 'PARTIAL') return 'bg-amber-500 text-black hover:bg-amber-500';
  if (status === 'FAILED') return 'bg-destructive text-destructive-foreground';
  return 'bg-blue-600 text-white hover:bg-blue-600';
}

function sourceStatusBadgeClass(status: ConcursoSourceStatus): string {
  if (status === 'OK') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
  if (status === 'WARNING') return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
  return 'bg-destructive/15 text-destructive border-destructive/30';
}

function RunStatusIcon({ status }: { status: ConcursoRunStatus }): React.JSX.Element {
  if (status === 'SUCCESS') return <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />;
  if (status === 'PARTIAL') return <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400" />;
  if (status === 'FAILED') return <XCircle className="h-5 w-5 text-destructive" />;
  return <Loader2 className="h-5 w-5 animate-spin text-blue-600 dark:text-blue-400" />;
}

export function ConcursoSearchLogPanel({
  runs,
  language,
}: ConcursoSearchLogPanelProps): React.JSX.Element {
  const copy = concursosCopy[language];
  const latestRun = runs[0] ?? null;
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [manualExpanded, setManualExpanded] = useState<boolean | null>(null);

  if (!latestRun) {
    return (
      <section className="rounded-xl border bg-card p-4 shadow-sm">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          <span>{copy.noRunsYet}</span>
        </div>
      </section>
    );
  }

  const selectedRun =
    (selectedRunId ? runs.find((run) => run.id === selectedRunId) : undefined) ?? latestRun;
  const defaultExpanded = selectedRun.status === 'PARTIAL' || selectedRun.status === 'FAILED';
  const expanded = manualExpanded ?? defaultExpanded;
  const hasIssues =
    selectedRun.status === 'PARTIAL' ||
    selectedRun.status === 'FAILED' ||
    selectedRun.limitations.length > 0 ||
    Boolean(selectedRun.errorMessage);
  const aiErrorMessage = selectedRun.aiErrorMessage;

  return (
    <section
      aria-label={copy.searchLogTitle}
      className={`rounded-xl border bg-card p-4 shadow-sm ${
        selectedRun.status === 'FAILED'
          ? 'border-destructive/50'
          : selectedRun.status === 'PARTIAL'
            ? 'border-amber-500/50'
            : ''
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 shrink-0">
            <RunStatusIcon status={selectedRun.status} />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold sm:text-base">{copy.searchLogTitle}</h2>
              <Badge className={runStatusBadgeClass(selectedRun.status)}>
                {copy.runStatusLabels[selectedRun.status]}
              </Badge>
              <span className="text-xs text-muted-foreground">
                {formatDateTime(selectedRun.startedAt, language)} · {copy.triggerLabels[selectedRun.trigger]}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span>
                {copy.sitesCheckedSummary(
                  selectedRun.sourcesSucceededCount,
                  selectedRun.sourcesCheckedCount,
                )}
              </span>
              <span>· {copy.newCountLabel(selectedRun.newFoundCount)}</span>
              {selectedRun.reopenedOrOpenedCount > 0 && (
                <span>· {copy.openedCountLabel(selectedRun.reopenedOrOpenedCount)}</span>
              )}
              {selectedRun.closedCount > 0 && (
                <span>· {copy.closedCountLabel(selectedRun.closedCount)}</span>
              )}
              <span>
                · {copy.aiStatusLabels[selectedRun.aiStatus]}
                {selectedRun.aiModel ? ` (${selectedRun.aiModel})` : ''}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {runs.length > 1 && (
            <select
              aria-label={copy.selectRun}
              value={selectedRun.id}
              onChange={(event) => {
                setSelectedRunId(event.target.value);
                setManualExpanded(true);
              }}
              className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
            >
              {runs.map((run) => (
                <option key={run.id} value={run.id}>
                  {formatDateTime(run.startedAt, language)} — {copy.runStatusLabels[run.status]}
                </option>
              ))}
            </select>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setManualExpanded(!expanded);
            }}
            className="gap-1 text-xs"
          >
            {expanded ? copy.hideDetails : copy.showDetails}
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      {hasIssues && (
        <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-950 dark:text-amber-100">
          <p className="font-semibold">{copy.limitationsHeading}:</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {selectedRun.errorMessage && <li>{selectedRun.errorMessage}</li>}
            {aiErrorMessage &&
              !selectedRun.limitations.some((l) => l.includes(aiErrorMessage)) && (
                <li>{aiErrorMessage}</li>
              )}
            {selectedRun.limitations.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </div>
      )}

      {expanded && (
        <div className="mt-4 space-y-3 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{copy.aiVerificationHeading}:</span>
            <span>{copy.aiStatusLabels[selectedRun.aiStatus]}</span>
            {selectedRun.aiModel && (
              <code className="rounded bg-muted px-1.5 py-0.5 text-[11px]">{selectedRun.aiModel}</code>
            )}
          </div>

          {selectedRun.sourceLogs.length > 0 && (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">{copy.siteColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.statusColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.httpColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.scrapedColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.matchedColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.detailsColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.durationColumn}</th>
                    <th className="px-3 py-2 font-medium">{copy.notesColumn}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {selectedRun.sourceLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2 font-medium">
                        <a
                          href={log.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          {log.sourceName}
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </td>
                      <td className="px-3 py-2">
                        <Badge variant="outline" className={sourceStatusBadgeClass(log.status)}>
                          {copy.sourceStatusLabels[log.status]}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {log.httpStatus !== null ? String(log.httpStatus) : '—'}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{log.itemsScraped}</td>
                      <td className="px-3 py-2 tabular-nums">{log.candidatesMatched}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {log.detailPagesFetched}
                        {log.detailPagesFailed > 0 && (
                          <span className="ml-1 text-destructive">
                            ({log.detailPagesFailed} err)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 tabular-nums">{formatDuration(log.durationMs)}</td>
                      <td className="max-w-xs px-3 py-2 text-muted-foreground">
                        {log.errorMessage ?? log.warningMessage ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
