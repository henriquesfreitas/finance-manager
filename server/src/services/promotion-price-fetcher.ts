import type { PromotionFetchStatus, PromotionStore } from '../generated/prisma/client.js';
import {
  assertSafePublicUrl,
  detectStoreFromUrl,
  extractExternalId,
  type DnsLookupFn,
} from './promotion-url-service.js';
import { parseBrlPrice, parseStoreHtml } from './promotion-price-parsers.js';

export interface PriceFetchTarget {
  url: string;
  store: PromotionStore;
  externalId: string | null;
}

export interface PriceFetchOutcome {
  status: Extract<PromotionFetchStatus, 'OK' | 'OUT_OF_STOCK' | 'BLOCKED' | 'ERROR'>;
  price: number | null;
  provider: string;
  errorMessage: string | null;
  resolvedStore?: PromotionStore;
  resolvedExternalId?: string | null;
}

export interface PriceFetcherDeps {
  fetchFn?: typeof fetch;
  dnsLookup?: DnsLookupFn;
  env?: NodeJS.ProcessEnv;
}

const REQUEST_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_ERROR_LENGTH = 500;

const BROWSER_LIKE_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
};

export function sanitizeErrorMessage(raw: string, secrets: Array<string | undefined>): string {
  let clean = raw;
  for (const secret of secrets) {
    if (secret && secret.length > 0) {
      clean = clean.replaceAll(secret, '[redacted]');
    }
  }
  clean = clean.replace(/(api[_-]?key|token)\s*=\s*[^&\s]+/gi, '$1=[redacted]');
  return clean.trim().slice(0, MAX_ERROR_LENGTH) || 'Unexpected fetch error';
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, maxBytes);
  }
  const reader = response.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    for (;;) {
      const readResult = await reader.read();
      if (readResult.done) break;
      const value = readResult.value;
      const remaining = maxBytes - total;
      if (remaining <= 0) break;
      if (value.byteLength <= remaining) {
        chunks.push(value);
        total += value.byteLength;
      } else {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

async function fetchDirect(
  target: PriceFetchTarget,
  deps: PriceFetcherDeps,
): Promise<PriceFetchOutcome> {
  const fetchFn = deps.fetchFn ?? fetch;
  let currentUrl = target.url;
  let resolvedStore = target.store;
  let resolvedExternalId = target.externalId;

  try {
    let response: Response | null = null;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const safeUrl = await assertSafePublicUrl(currentUrl, deps.dnsLookup);
      const detectedStore = detectStoreFromUrl(safeUrl);
      if (detectedStore !== 'OTHER') {
        resolvedStore = detectedStore;
      }
      const detectedId = extractExternalId(safeUrl, resolvedStore);
      if (detectedId) {
        resolvedExternalId = detectedId;
      }

      response = await fetchFn(safeUrl.toString(), {
        method: 'GET',
        headers: BROWSER_LIKE_HEADERS,
        redirect: 'manual',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return {
            status: 'ERROR',
            price: null,
            provider: 'direct',
            errorMessage: `Redirect response (HTTP ${String(response.status)}) had no Location header`,
            resolvedStore,
            resolvedExternalId,
          };
        }
        if (hop === MAX_REDIRECTS) {
          return {
            status: 'ERROR',
            price: null,
            provider: 'direct',
            errorMessage: 'Too many redirects while fetching product page',
            resolvedStore,
            resolvedExternalId,
          };
        }
        currentUrl = new URL(location, safeUrl).toString();
        continue;
      }
      break;
    }

    if (!response) {
      return {
        status: 'ERROR',
        price: null,
        provider: 'direct',
        errorMessage: 'No HTTP response received from store',
      };
    }

    const html = await readBoundedText(response, MAX_BODY_BYTES);
    const parsed = parseStoreHtml(resolvedStore, response.status, html);
    return {
      ...parsed,
      provider: 'direct',
      resolvedStore,
      resolvedExternalId,
    };
  } catch (error: unknown) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      status: 'ERROR',
      price: null,
      provider: 'direct',
      errorMessage: sanitizeErrorMessage(raw, []),
      resolvedStore,
      resolvedExternalId,
    };
  }
}

async function fetchViaSerpApiAmazonBr(
  asin: string,
  apiKey: string,
  deps: PriceFetcherDeps,
): Promise<PriceFetchOutcome> {
  const fetchFn = deps.fetchFn ?? fetch;
  const params = new URLSearchParams({
    engine: 'amazon_product',
    amazon_domain: 'amazon.com.br',
    asin,
    api_key: apiKey,
  });

  try {
    const response = await fetchFn(`https://serpapi.com/search.json?${params.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return {
        status: response.status === 429 ? 'BLOCKED' : 'ERROR',
        price: null,
        provider: 'serpapi',
        errorMessage: `SerpApi request failed (HTTP ${String(response.status)})`,
      };
    }

    const payload = (await response.json()) as Record<string, unknown>;
    if (typeof payload['error'] === 'string') {
      return {
        status: 'ERROR',
        price: null,
        provider: 'serpapi',
        errorMessage: sanitizeErrorMessage(payload['error'], [apiKey]),
      };
    }

    const product = payload['product_results'] as Record<string, unknown> | undefined;
    const buybox = payload['buybox_results'] as Record<string, unknown> | undefined;
    const candidates = [
      product?.['extracted_price'],
      product?.['price'],
      buybox?.['extracted_price'],
      buybox?.['price'],
    ];

    for (const candidate of candidates) {
      const price = parseBrlPrice(candidate);
      if (price !== null) {
        return {
          status: 'OK',
          price,
          provider: 'serpapi',
          errorMessage: null,
        };
      }
    }

    const rawStock = product?.['stock'] ?? buybox?.['stock'];
    const stockText = typeof rawStock === 'string' ? rawStock.toLowerCase() : '';
    if (
      stockText.includes('unavailable') ||
      stockText.includes('out of stock') ||
      stockText.includes('indisponível') ||
      stockText.includes('indisponivel')
    ) {
      return {
        status: 'OUT_OF_STOCK',
        price: null,
        provider: 'serpapi',
        errorMessage: 'Product is currently unavailable on Amazon',
      };
    }

    return {
      status: 'ERROR',
      price: null,
      provider: 'serpapi',
      errorMessage: 'SerpApi did not return a price for this Amazon product',
    };
  } catch (error: unknown) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      status: 'ERROR',
      price: null,
      provider: 'serpapi',
      errorMessage: sanitizeErrorMessage(raw, [apiKey]),
    };
  }
}

async function fetchViaScraperApi(
  target: PriceFetchTarget,
  apiKey: string,
  deps: PriceFetcherDeps,
): Promise<PriceFetchOutcome> {
  const fetchFn = deps.fetchFn ?? fetch;
  try {
    // Ensure target URL itself is still safe before forwarding to ScraperAPI.
    await assertSafePublicUrl(target.url, deps.dnsLookup);
  } catch (error: unknown) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      status: 'ERROR',
      price: null,
      provider: 'scraperapi',
      errorMessage: sanitizeErrorMessage(raw, [apiKey]),
    };
  }

  const params = new URLSearchParams({
    api_key: apiKey,
    url: target.url,
    country_code: 'br',
  });

  try {
    const response = await fetchFn(`https://api.scraperapi.com/?${params.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS * 2),
    });

    const html = await readBoundedText(response, MAX_BODY_BYTES);
    const parsed = parseStoreHtml(target.store, response.status, html);
    return {
      ...parsed,
      provider: 'scraperapi',
      errorMessage: parsed.errorMessage ? sanitizeErrorMessage(parsed.errorMessage, [apiKey]) : null,
    };
  } catch (error: unknown) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      status: 'ERROR',
      price: null,
      provider: 'scraperapi',
      errorMessage: sanitizeErrorMessage(raw, [apiKey]),
    };
  }
}

/**
 * Fetches the current product price using a hybrid strategy:
 * - Default ("direct-first"): tries direct HTTP fetch + store parsers, then falls back
 *   to configured optional providers (SerpApi for Amazon BR ASINs, ScraperAPI for any URL)
 *   when direct fetch is blocked or fails.
 * - "provider-first": tries configured API providers first for Amazon BR / Magalu.
 */
export async function fetchProductPrice(
  target: PriceFetchTarget,
  deps: PriceFetcherDeps = {},
): Promise<PriceFetchOutcome> {
  const env = deps.env ?? process.env;
  const rawSerpKey = env['SERPAPI_API_KEY']?.trim() ?? '';
  const rawScraperKey = env['SCRAPER_API_KEY']?.trim() ?? '';
  const rawMode = (env['PROMO_FETCH_MODE']?.trim() ?? '').toLowerCase();
  const serpApiKey = rawSerpKey !== '' ? rawSerpKey : undefined;
  const scraperApiKey = rawScraperKey !== '' ? rawScraperKey : undefined;
  const mode = rawMode === 'provider-first' ? 'provider-first' : 'direct-first';

  const runProviders = async (currentTarget: PriceFetchTarget): Promise<PriceFetchOutcome | null> => {
    let lastOutcome: PriceFetchOutcome | null = null;

    if (serpApiKey && currentTarget.store === 'AMAZON_BR' && currentTarget.externalId) {
      const serpOutcome = await fetchViaSerpApiAmazonBr(currentTarget.externalId, serpApiKey, deps);
      if (serpOutcome.status === 'OK' || serpOutcome.status === 'OUT_OF_STOCK') {
        return serpOutcome;
      }
      lastOutcome = serpOutcome;
    }

    if (scraperApiKey) {
      const scraperOutcome = await fetchViaScraperApi(currentTarget, scraperApiKey, deps);
      if (scraperOutcome.status === 'OK' || scraperOutcome.status === 'OUT_OF_STOCK') {
        return scraperOutcome;
      }
      lastOutcome = scraperOutcome;
    }

    return lastOutcome;
  };

  if (mode === 'provider-first' && (target.store === 'AMAZON_BR' || target.store === 'MAGALU')) {
    const providerOutcome = await runProviders(target);
    if (providerOutcome && (providerOutcome.status === 'OK' || providerOutcome.status === 'OUT_OF_STOCK')) {
      return providerOutcome;
    }
    const directOutcome = await fetchDirect(target, deps);
    if (directOutcome.status === 'OK' || directOutcome.status === 'OUT_OF_STOCK') {
      return directOutcome;
    }
    return providerOutcome ?? directOutcome;
  }

  const directOutcome = await fetchDirect(target, deps);
  if (directOutcome.status === 'OK' || directOutcome.status === 'OUT_OF_STOCK') {
    return directOutcome;
  }

  const enrichedTarget: PriceFetchTarget = {
    url: target.url,
    store: directOutcome.resolvedStore ?? target.store,
    externalId: directOutcome.resolvedExternalId ?? target.externalId,
  };

  const fallbackOutcome = await runProviders(enrichedTarget);
  if (fallbackOutcome) {
    return {
      ...fallbackOutcome,
      resolvedStore: enrichedTarget.store,
      resolvedExternalId: enrichedTarget.externalId,
    };
  }

  return directOutcome;
}
