import type {
  ConcursoAiStatus,
  ConcursoLocationScope,
  ConcursoSourceStatus,
  ConcursoStatus,
  ConcursoWorkMode,
} from '../../generated/prisma/client.js';

export type AiConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'KEYWORD_ONLY';

/** Raw listing extracted directly from a concurso portal index page. */
export interface RawConcursoListing {
  sourceKey: string;
  sourceName: string;
  sourceUrl: string;
  title: string;
  organization: string;
  detailUrl: string;
  state: string | null;
  city: string | null;
  statusHint: 'OPEN' | 'UPCOMING';
  snippet: string;
  salaryText: string | null;
  vacanciesText: string | null;
  registrationEndHint: string | null; // YYYY-MM-DD when clearly parsed
  bancaHint: string | null;
}

/** Result of scraping a single configured portal URL. */
export interface SourceScrapeResult {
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
  items: RawConcursoListing[];
}

/** Deduplicated candidate ready for detail extraction and AI verification. */
export interface ConcursoCandidate {
  fingerprint: string;
  primarySourceKey: string;
  sourceKeys: string[];
  sourceName: string;
  sourceUrl: string;
  title: string;
  organization: string;
  state: string | null;
  city: string | null;
  statusHint: 'OPEN' | 'UPCOMING';
  snippet: string;
  salaryText: string | null;
  vacanciesText: string | null;
  registrationEndHint: string | null;
  bancaHint: string | null;
  detailText: string | null;
  editalUrl: string | null;
}

/** Final structured evaluation produced by Gemini (or keyword fallback). */
export interface VerifiedConcursoDecision {
  fingerprint: string;
  matches: boolean;
  confidence: AiConfidence;
  status: ConcursoStatus;
  locationScope: ConcursoLocationScope;
  city: string | null;
  state: string | null;
  workMode: ConcursoWorkMode;
  roles: string[];
  banca: string | null;
  educationRequirement: string | null;
  acceptsSistemasInformacao: boolean;
  salaryText: string | null;
  vacanciesText: string | null;
  registrationStart: string | null; // YYYY-MM-DD
  registrationEnd: string | null; // YYYY-MM-DD
  editalUrl: string | null;
  summary: string;
}

export interface AiVerificationResult {
  provider: string;
  modelUsed: string;
  aiStatus: ConcursoAiStatus;
  aiErrorMessage: string | null;
  limitations: string[];
  decisions: Map<string, VerifiedConcursoDecision>;
}

export interface ConcursoScraperOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}
