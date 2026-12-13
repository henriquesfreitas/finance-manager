import React, { useState } from 'react';
import {
  Archive,
  Briefcase,
  Calendar,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  FileText,
  GraduationCap,
  MapPin,
  RotateCcw,
  Star,
  StickyNote,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { concursosCopy, type ConcursosLanguage } from '@/i18n/concursos';
import type { ConcursoItem, UpdateConcursoPayload } from '@/types/concurso';

interface ConcursoCardProps {
  concurso: ConcursoItem;
  language: ConcursosLanguage;
  isUpdating: boolean;
  onUpdate: (id: string, payload: UpdateConcursoPayload) => Promise<void>;
}

const SUL_SC_CITIES = [
  'tubarao',
  'tubarão',
  'laguna',
  'capivari de baixo',
  'braço do norte',
  'braco do norte',
  'imbituba',
  'criciuma',
  'criciúma',
  'içara',
  'icara',
  'ararangua',
  'araranguá',
  'jaguaruna',
  'orleans',
  'gravatal',
];

function isNearTubarao(city: string | null): boolean {
  if (!city) return false;
  const normalized = city.trim().toLowerCase();
  return SUL_SC_CITIES.some((target) => normalized.includes(target));
}

function formatIsoDate(iso: string | null, language: ConcursosLanguage): string | null {
  if (!iso) return null;
  const datePart = iso.slice(0, 10);
  const date = new Date(`${datePart}T12:00:00`);
  if (Number.isNaN(date.getTime())) return datePart;
  return new Intl.DateTimeFormat(language === 'pt' ? 'pt-BR' : 'en-US', {
    dateStyle: 'medium',
  }).format(date);
}

function computeDaysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const target = new Date(`${iso.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

function isRecentlyDiscovered(firstSeenAt: string): boolean {
  const seen = new Date(firstSeenAt);
  if (Number.isNaN(seen.getTime())) return false;
  return Date.now() - seen.getTime() <= 7 * 24 * 60 * 60 * 1000;
}

export function ConcursoCard({
  concurso,
  language,
  isUpdating,
  onUpdate,
}: ConcursoCardProps): React.JSX.Element {
  const copy = concursosCopy[language];
  const [notesOpen, setNotesOpen] = useState(false);
  const [notesDraft, setNotesDraft] = useState(concurso.notes ?? '');

  const deadlineFormatted = formatIsoDate(concurso.registrationEnd, language);
  const closedFormatted = formatIsoDate(concurso.closedAt, language);
  const foundFormatted = formatIsoDate(concurso.firstSeenAt, language);
  const daysLeft = concurso.status === 'OPEN' ? computeDaysUntil(concurso.registrationEnd) : null;
  const isNew = concurso.status !== 'CLOSED' && isRecentlyDiscovered(concurso.firstSeenAt);
  const nearTubarao = concurso.locationScope === 'SANTA_CATARINA' && isNearTubarao(concurso.city);

  const statusBadgeClass =
    concurso.status === 'OPEN'
      ? 'bg-emerald-600 text-white hover:bg-emerald-600'
      : concurso.status === 'UPCOMING'
        ? 'bg-amber-500 text-black hover:bg-amber-500'
        : 'bg-muted text-muted-foreground';

  const confidenceKey = (
    concurso.aiConfidence === 'HIGH' ||
    concurso.aiConfidence === 'MEDIUM' ||
    concurso.aiConfidence === 'LOW' ||
    concurso.aiConfidence === 'KEYWORD_ONLY'
      ? concurso.aiConfidence
      : null
  );

  async function handleSaveNotes(): Promise<void> {
    await onUpdate(concurso.id, { notes: notesDraft.trim() || null });
    setNotesOpen(false);
  }

  return (
    <article
      className={`rounded-xl border bg-card p-4 shadow-sm transition-colors sm:p-5 ${
        concurso.isFavorite ? 'border-amber-400/70 ring-1 ring-amber-400/30' : ''
      } ${concurso.status === 'CLOSED' ? 'opacity-85' : ''}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge className={statusBadgeClass}>{copy.statusLabels[concurso.status]}</Badge>
            {isNew && (
              <Badge variant="secondary" className="bg-blue-600/15 text-blue-700 dark:text-blue-300">
                {copy.newBadge}
              </Badge>
            )}
            <Badge variant="outline" className="gap-1">
              <MapPin className="h-3 w-3" />
              {concurso.locationScope === 'SANTA_CATARINA' && concurso.city
                ? `${concurso.city} - SC`
                : copy.locations[concurso.locationScope]}
            </Badge>
            {nearTubarao && (
              <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                {copy.tubaraoRegionBadge}
              </Badge>
            )}
            {concurso.workMode !== 'UNSPECIFIED' && (
              <Badge variant="outline">{copy.workModes[concurso.workMode]}</Badge>
            )}
            {confidenceKey && (
              <Badge
                variant="outline"
                className={
                  confidenceKey === 'KEYWORD_ONLY'
                    ? 'border-amber-500/50 text-amber-700 dark:text-amber-300'
                    : 'text-muted-foreground'
                }
              >
                {copy.confidenceLabels[confidenceKey]}
              </Badge>
            )}
          </div>

          <h3 className="text-base font-semibold leading-snug text-foreground sm:text-lg">
            {concurso.title}
          </h3>
          {concurso.organization && concurso.organization !== concurso.title && (
            <p className="text-sm text-muted-foreground">{concurso.organization}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
          <Button
            type="button"
            variant={concurso.isFavorite ? 'default' : 'outline'}
            size="sm"
            disabled={isUpdating}
            aria-label={concurso.isFavorite ? copy.unfavorite : copy.favorite}
            onClick={() => void onUpdate(concurso.id, { isFavorite: !concurso.isFavorite })}
            className={
              concurso.isFavorite
                ? 'bg-amber-500 text-black hover:bg-amber-600'
                : ''
            }
          >
            <Star className={`h-4 w-4 ${concurso.isFavorite ? 'fill-current' : ''}`} />
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUpdating}
            onClick={() => {
              setNotesDraft(concurso.notes ?? '');
              setNotesOpen(true);
            }}
            className="gap-1.5 text-xs"
          >
            <StickyNote className="h-3.5 w-3.5" />
            {copy.notesButton}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isUpdating}
            onClick={() =>
              void onUpdate(concurso.id, {
                status: concurso.status === 'CLOSED' ? 'OPEN' : 'CLOSED',
              })
            }
            className="gap-1.5 text-xs"
          >
            {concurso.status === 'CLOSED' ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                {copy.reopen}
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" />
                {copy.markClosed}
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isUpdating}
            onClick={() => void onUpdate(concurso.id, { isDismissed: !concurso.isDismissed })}
            className="gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {concurso.isDismissed ? (
              <>
                <RotateCcw className="h-3.5 w-3.5" />
                {copy.restore}
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                {copy.dismiss}
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Metadata grid */}
      <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
        {concurso.salaryText && (
          <div className="flex items-center gap-1.5">
            <Briefcase className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">{copy.salaryLabel}:</strong> {concurso.salaryText}
            </span>
          </div>
        )}
        {concurso.vacanciesText && (
          <div className="flex items-center gap-1.5">
            <Briefcase className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">{copy.vacanciesLabel}:</strong> {concurso.vacanciesText}
            </span>
          </div>
        )}
        {concurso.banca && (
          <div className="flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">{copy.bancaLabel}:</strong> {concurso.banca}
            </span>
          </div>
        )}
        {deadlineFormatted && (
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              <strong className="text-foreground">{copy.deadlineLabel}:</strong> {deadlineFormatted}
              {daysLeft !== null && daysLeft >= 0 && (
                <span className="ml-1 font-medium text-emerald-700 dark:text-emerald-400">
                  ({copy.daysRemaining(daysLeft)})
                </span>
              )}
            </span>
          </div>
        )}
        {concurso.status === 'CLOSED' && closedFormatted && (
          <div className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>
              <strong className="text-foreground">{copy.closedOnLabel}:</strong> {closedFormatted}
            </span>
          </div>
        )}
      </div>

      {concurso.roles.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {concurso.roles.map((role) => (
            <Badge key={role} variant="secondary" className="text-xs font-normal">
              {role}
            </Badge>
          ))}
        </div>
      )}

      {concurso.educationRequirement && (
        <p className="mt-2.5 flex items-start gap-1.5 text-xs text-muted-foreground">
          <GraduationCap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            <strong className="text-foreground">{copy.educationLabel}:</strong> {concurso.educationRequirement}
          </span>
        </p>
      )}

      {concurso.aiSummary && (
        <p className="mt-2.5 rounded-lg bg-muted/40 p-2.5 text-xs leading-relaxed text-foreground/90">
          {concurso.aiSummary}
        </p>
      )}

      {concurso.notes && (
        <p className="mt-2.5 rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-xs text-foreground">
          <strong className="mr-1">{copy.notesButton}:</strong>
          {concurso.notes}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-xs">
        <span className="text-muted-foreground">
          {concurso.sourceName}
          {foundFormatted ? ` · ${copy.foundOnLabel} ${foundFormatted}` : ''}
        </span>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={concurso.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
          >
            {copy.sourceLink}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          {concurso.editalUrl && (
            <a
              href={concurso.editalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              {copy.editalLink}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      <Dialog open={notesOpen} onOpenChange={setNotesOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{copy.notesDialogTitle}</DialogTitle>
          </DialogHeader>
          <textarea
            rows={5}
            maxLength={2000}
            value={notesDraft}
            onChange={(event) => {
              setNotesDraft(event.target.value);
            }}
            placeholder={copy.notesPlaceholder}
            className="w-full rounded-md border bg-background p-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setNotesOpen(false);
              }}
            >
              {copy.cancel}
            </Button>
            <Button
              type="button"
              disabled={isUpdating}
              onClick={() => void handleSaveNotes()}
            >
              {copy.saveNotes}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  );
}
