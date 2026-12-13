export type ConcursoStatus = 'OPEN' | 'UPCOMING' | 'CLOSED';
export type ConcursoLocationScope = 'SANTA_CATARINA' | 'REMOTE' | 'NACIONAL';
export type ConcursoWorkMode = 'IN_PERSON' | 'HYBRID' | 'REMOTE' | 'UNSPECIFIED';
export type ConcursoRunTrigger = 'SCHEDULED' | 'MANUAL_UI' | 'TELEGRAM';
export type ConcursoRunStatus = 'RUNNING' | 'SUCCESS' | 'PARTIAL' | 'FAILED';
export type ConcursoAiStatus = 'OK' | 'PARTIAL' | 'FAILED' | 'SKIPPED';
export type ConcursoSourceStatus = 'OK' | 'WARNING' | 'ERROR';

export interface ConcursoItem {
  id: string;
  fingerprint: string;
  title: string;
  organization: string;
  banca: string | null;
  status: ConcursoStatus;
  locationScope: ConcursoLocationScope;
  city: string | null;
  state: string | null;
  workMode: ConcursoWorkMode;
  roles: string[];
  educationRequirement: string | null;
  acceptsSistemasInformacao: boolean;
  salaryText: string | null;
  vacanciesText: string | null;
  registrationStart: string | null;
  registrationEnd: string | null;
  sourceName: string;
  sourceUrl: string;
  editalUrl: string | null;
  aiSummary: string | null;
  aiConfidence: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  missedFullRunsCount: number;
  closedAt: string | null;
  notifiedOpenAt: string | null;
  notifiedUpcomingAt: string | null;
  isFavorite: boolean;
  isDismissed: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConcursoCounts {
  open: number;
  upcoming: number;
  closed: number;
  favorites: number;
  dismissed: number;
  totalActive: number;
}

export interface ActiveConcursoRun {
  id: string;
  status: ConcursoRunStatus;
  trigger: ConcursoRunTrigger;
  startedAt: string;
}

export interface ConcursosListResponse {
  items: ConcursoItem[];
  counts: ConcursoCounts;
  activeRun: ActiveConcursoRun | null;
}

export interface ConcursoSearchSourceLog {
  id: string;
  runId: string;
  sourceKey: string;
  sourceName: string;
  sourceUrl: string;
  status: ConcursoSourceStatus;
  httpStatus: number | null;
  itemsScraped: number;
  candidatesMatched: number;
  detailPagesFetched: number;
  detailPagesFailed: number;
  durationMs: number;
  warningMessage: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ConcursoSearchRun {
  id: string;
  trigger: ConcursoRunTrigger;
  status: ConcursoRunStatus;
  startedAt: string;
  finishedAt: string | null;
  sourcesCheckedCount: number;
  sourcesSucceededCount: number;
  itemsScrapedCount: number;
  candidatesEvaluatedCount: number;
  newFoundCount: number;
  reopenedOrOpenedCount: number;
  closedCount: number;
  aiProvider: string | null;
  aiModel: string | null;
  aiStatus: ConcursoAiStatus;
  aiErrorMessage: string | null;
  limitations: string[];
  errorMessage: string | null;
  telegramNotified: boolean;
  telegramError: string | null;
  sourceLogs: ConcursoSearchSourceLog[];
  createdAt: string;
  updatedAt: string;
}

export interface ConcursoRunsResponse {
  runs: ConcursoSearchRun[];
}

export interface TriggerConcursoRunResponse {
  run: ActiveConcursoRun;
}

export interface UpdateConcursoPayload {
  isFavorite?: boolean;
  isDismissed?: boolean;
  notes?: string | null;
  status?: ConcursoStatus;
}

export interface ListConcursosFilters {
  status?: ConcursoStatus | 'ALL';
  locationScope?: ConcursoLocationScope | 'ALL';
  includeDismissed?: boolean;
  favoritesOnly?: boolean;
  search?: string;
}
