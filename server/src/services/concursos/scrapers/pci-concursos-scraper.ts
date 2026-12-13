import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import type { ConcursoScraperOptions, RawConcursoListing, SourceScrapeResult } from '../types.js';

export interface PciTarget {
  sourceKey: string;
  sourceName: string;
  sourceUrl: string;
  defaultStatus: 'OPEN' | 'UPCOMING';
  defaultState: string | null;
  onlyState?: string;
}

export const PCI_CONCURSOS_TARGETS: readonly PciTarget[] = [
  {
    sourceKey: 'pci_sc',
    sourceName: 'PCI Concursos — Santa Catarina',
    sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
    defaultStatus: 'OPEN',
    defaultState: 'SC',
    onlyState: 'SC',
  },
  {
    sourceKey: 'pci_nacional',
    sourceName: 'PCI Concursos — Nacional',
    sourceUrl: 'https://www.pciconcursos.com.br/concursos/nacional/',
    defaultStatus: 'OPEN',
    defaultState: 'BR',
  },
  {
    sourceKey: 'pci_previstos',
    sourceName: 'PCI Concursos — Previstos',
    sourceUrl: 'https://www.pciconcursos.com.br/concursos/previstos/',
    defaultStatus: 'UPCOMING',
    defaultState: null,
  },
  {
    sourceKey: 'pci_ti',
    sourceName: 'PCI Concursos — Informática / TI',
    sourceUrl: 'https://www.pciconcursos.com.br/cargos/informatica',
    defaultStatus: 'OPEN',
    defaultState: null,
  },
];

const USER_AGENT = 'Mozilla/5.0 (compatible; FinanceManagerConcursosBot/1.0)';
const DEFAULT_TIMEOUT_MS = 15_000;

export function safeResolveUrl(href: string | undefined, baseUrl: string): string | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:')) return null;
  try {
    const resolved = new URL(trimmed, baseUrl);
    return resolved.protocol === 'https:' || resolved.protocol === 'http:' ? resolved.href : null;
  } catch {
    return null;
  }
}

export function cleanWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Parses Brazilian DD/MM/YYYY or DD/MM dates into YYYY-MM-DD. */
export function parseBrazilianDate(text: string, referenceDate: Date = new Date()): string | null {
  const fullMatch = /\b([0-3]?\d)\/([01]?\d)\/(20\d{2})\b/.exec(text);
  if (fullMatch) {
    const day = Number.parseInt(fullMatch[1] ?? '', 10);
    const month = Number.parseInt(fullMatch[2] ?? '', 10);
    const year = Number.parseInt(fullMatch[3] ?? '', 10);
    return formatValidatedIsoDate(year, month, day);
  }

  const shortMatch = /\bat[eé]\s+([0-3]?\d)\/([01]?\d)\b/i.exec(text);
  if (shortMatch) {
    const day = Number.parseInt(shortMatch[1] ?? '', 10);
    const month = Number.parseInt(shortMatch[2] ?? '', 10);
    const currentYear = referenceDate.getUTCFullYear();
    const currentMonth = referenceDate.getUTCMonth() + 1;
    // If today is Nov/Dec and deadline is Jan/Feb, assume next calendar year.
    const year = currentMonth >= 10 && month <= 3 ? currentYear + 1 : currentYear;
    return formatValidatedIsoDate(year, month, day);
  }

  return null;
}

function formatValidatedIsoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${String(year)}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso) {
    return null;
  }
  return iso;
}

function extractSalaryText(text: string): string | null {
  const match = /(?:at[eé]\s+)?R\$\s*[\d.,]+(?:\s*(?:a|at[eé]|-)\s*R\$\s*[\d.,]+)?/i.exec(text);
  return match ? cleanWhitespace(match[0]).slice(0, 120) : null;
}

function extractVacanciesText(text: string): string | null {
  const match = /\b(\d+\s*vagas?(?:\s*\+\s*CR)?|cadastro\s+reserva|v[aá]rias\s+vagas)\b/i.exec(text);
  return match ? cleanWhitespace(match[0]).slice(0, 120) : null;
}

function extractStateFromText(text: string, fallback: string | null): string | null {
  const normalized = cleanWhitespace(text).toUpperCase();
  if (normalized === 'NACIONAL' || normalized === 'BR') return 'BR';
  if (/^[A-Z]{2}$/.test(normalized)) return normalized;
  const dashUf = /[-/]\s*(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/.exec(
    normalized,
  );
  if (dashUf?.[1]) return dashUf[1];
  if (/\bSANTA\s+CATARINA\b/.test(normalized)) return 'SC';
  if (/\bNACIONAL\b/.test(normalized)) return 'BR';
  return fallback;
}

function extractCityFromTitle(title: string, state: string | null): string | null {
  if (state !== 'SC') return null;
  const prefeituraMatch = /(?:Prefeitura|C[âa]mara|SAMAE|Funda[çc][ãa]o)\s+(?:Municipal\s+)?(?:de|do|da)\s+([A-ZÀ-Ú][A-Za-zÀ-ú\s'-]{2,45}?)(?:\s*[-–/(]|$)/i.exec(
    title,
  );
  if (prefeituraMatch?.[1]) {
    return cleanWhitespace(prefeituraMatch[1]);
  }
  const dashMatch = /\b([A-ZÀ-Ú][A-Za-zÀ-ú\s'-]{2,40})\s*[-/]\s*SC\b/.exec(title);
  if (dashMatch?.[1]) {
    const candidate = cleanWhitespace(dashMatch[1]);
    if (!/^(Prefeitura|Estado|Governo|Concurso|Processo)/i.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Parses PCI Concursos HTML into RawConcursoListing items.
 * Handles PCI's `.ca`/`.na`/`.da` cards (including state section headers like `#SC`)
 * as well as fallback news-list rows on `/concursos/previstos/` and `/cargos/informatica`.
 */
export function parsePciConcursosHtml(
  html: string,
  target: PciTarget,
  referenceDate: Date = new Date(),
): RawConcursoListing[] {
  const $ = cheerio.load(html);
  const listings: RawConcursoListing[] = [];
  const seenUrls = new Set<string>();

  let currentSectionState: string | null = target.defaultState;

  // Walk container children in document order so state headers (<div class="uf" id="SC">)
  // accurately scope subsequent `.ca` / `.na` / `.da` entries on regional pages like /sul/.
  const nodes = $('.uf, .ca, .na, .da, article.item, #noticias li');

  nodes.each((_index: number, element: AnyNode) => {
    const $el = $(element);

    if ($el.hasClass('uf')) {
      const idAttr = ($el.attr('id') ?? '').trim().toUpperCase();
      const textState = extractStateFromText($el.text(), null);
      currentSectionState = /^[A-Z]{2}$/.test(idAttr) ? idAttr : textState;
      return;
    }

    const linkEl = $el.find('.ca a[href], a[href*="/noticias/"], a[href*="/concursos/"]').first();
    const fallbackLink = linkEl.length > 0 ? linkEl : $el.find('a[href]').first();
    const detailUrl = safeResolveUrl(fallbackLink.attr('href'), target.sourceUrl);
    if (!detailUrl || seenUrls.has(detailUrl)) return;

    const rawTitle = cleanWhitespace(fallbackLink.attr('title') ?? fallbackLink.text());
    if (!rawTitle || rawTitle.length < 4) return;

    const ufCell = cleanWhitespace($el.find('.cc').first().text());
    const detailCell = cleanWhitespace($el.find('.cd').first().text());
    const dateCell = cleanWhitespace($el.find('.ce').first().text());
    const fullText = cleanWhitespace($el.text());

    const detectedState =
      extractStateFromText(ufCell, null) ??
      extractStateFromText(rawTitle, null) ??
      currentSectionState ??
      target.defaultState;

    if (target.onlyState && detectedState !== target.onlyState) {
      return;
    }

    const snippet = cleanWhitespace([rawTitle, detailCell, dateCell].filter(Boolean).join(' — ') || fullText).slice(
      0,
      800,
    );

    const statusHint: 'OPEN' | 'UPCOMING' =
      target.defaultStatus === 'UPCOMING' || /\b(previsto|autorizado|comiss[ãa]o formada|banca definida)\b/i.test(snippet)
        ? 'UPCOMING'
        : 'OPEN';

    seenUrls.add(detailUrl);
    listings.push({
      sourceKey: target.sourceKey,
      sourceName: target.sourceName,
      sourceUrl: target.sourceUrl,
      title: rawTitle.slice(0, 300),
      organization: rawTitle.slice(0, 200),
      detailUrl,
      state: detectedState,
      city: extractCityFromTitle(rawTitle, detectedState),
      statusHint,
      snippet,
      salaryText: extractSalaryText(detailCell || fullText),
      vacanciesText: extractVacanciesText(detailCell || fullText),
      registrationEndHint: parseBrazilianDate(dateCell || fullText, referenceDate),
      bancaHint: null,
    });
  });

  return listings;
}

export async function scrapePciTarget(
  target: PciTarget,
  options: ConcursoScraperOptions = {},
): Promise<SourceScrapeResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const startedAt = Date.now();

  try {
    const response = await fetchImpl(target.sourceUrl, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.5',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    const durationMs = Date.now() - startedAt;
    if (!response.ok) {
      return {
        sourceKey: target.sourceKey,
        sourceName: target.sourceName,
        sourceUrl: target.sourceUrl,
        status: 'ERROR',
        httpStatus: response.status,
        itemsScraped: 0,
        candidatesMatched: 0,
        detailPagesFetched: 0,
        detailPagesFailed: 0,
        durationMs,
        warningMessage: null,
        errorMessage: `HTTP ${String(response.status)} while fetching ${target.sourceName}`,
        items: [],
      };
    }

    const html = await response.text();
    const items = parsePciConcursosHtml(html, target);

    if (items.length === 0) {
      return {
        sourceKey: target.sourceKey,
        sourceName: target.sourceName,
        sourceUrl: target.sourceUrl,
        status: 'WARNING',
        httpStatus: response.status,
        itemsScraped: 0,
        candidatesMatched: 0,
        detailPagesFetched: 0,
        detailPagesFailed: 0,
        durationMs,
        warningMessage: 'Fetched page successfully (HTTP 200) but parsed 0 listings — HTML layout may have changed or access was challenged.',
        errorMessage: null,
        items: [],
      };
    }

    return {
      sourceKey: target.sourceKey,
      sourceName: target.sourceName,
      sourceUrl: target.sourceUrl,
      status: 'OK',
      httpStatus: response.status,
      itemsScraped: items.length,
      candidatesMatched: 0,
      detailPagesFetched: 0,
      detailPagesFailed: 0,
      durationMs,
      warningMessage: null,
      errorMessage: null,
      items,
    };
  } catch (error: unknown) {
    const durationMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    return {
      sourceKey: target.sourceKey,
      sourceName: target.sourceName,
      sourceUrl: target.sourceUrl,
      status: 'ERROR',
      httpStatus: null,
      itemsScraped: 0,
      candidatesMatched: 0,
      detailPagesFetched: 0,
      detailPagesFailed: 0,
      durationMs,
      warningMessage: null,
      errorMessage: `Request failed: ${message}`.slice(0, 500),
      items: [],
    };
  }
}
