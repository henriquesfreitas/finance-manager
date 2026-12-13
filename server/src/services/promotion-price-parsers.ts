import type { PromotionFetchStatus, PromotionStore } from '../generated/prisma/client.js';

export interface ParsedPriceResult {
  status: Extract<PromotionFetchStatus, 'OK' | 'OUT_OF_STOCK' | 'BLOCKED' | 'ERROR'>;
  price: number | null;
  errorMessage: string | null;
}

const MAX_VALID_PRICE = 1_000_000_000;

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parses Brazilian ("R$ 1.299,90", "89,90") and standard decimal ("1299.90", "1,299.90")
 * price representations into a positive 2-decimal number.
 */
export function parseBrlPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0 || raw >= MAX_VALID_PRICE) return null;
    return roundCents(raw);
  }
  if (typeof raw !== 'string') return null;

  const cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/R\$/gi, '')
    .replace(/BRL/gi, '')
    .trim();

  // Extract the first numeric token with optional thousand/decimal separators.
  const match = cleaned.match(/\d[\d.,]{0,20}/);
  if (!match) return null;
  const token = match[0];

  const lastComma = token.lastIndexOf(',');
  const lastDot = token.lastIndexOf('.');

  let normalized: string;
  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Brazilian format: 1.299,90
      normalized = token.replaceAll('.', '').replace(',', '.');
    } else {
      // US format: 1,299.90
      normalized = token.replaceAll(',', '');
    }
  } else if (lastComma !== -1) {
    const decimals = token.length - lastComma - 1;
    if (decimals === 1 || decimals === 2) {
      normalized = token.replaceAll(',', '.');
    } else {
      normalized = token.replaceAll(',', '');
    }
  } else if (lastDot !== -1) {
    const decimals = token.length - lastDot - 1;
    if (decimals === 1 || decimals === 2) {
      normalized = token;
    } else {
      normalized = token.replaceAll('.', '');
    }
  } else {
    normalized = token;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed >= MAX_VALID_PRICE) {
    return null;
  }
  return roundCents(parsed);
}

/**
 * Detects anti-bot challenges, CAPTCHAs, and WAF blocks without attempting to solve them.
 */
export function detectBlockedPage(httpStatus: number, html: string): string | null {
  if (httpStatus === 403 || httpStatus === 429 || httpStatus === 503) {
    return `Store restricted access (HTTP ${String(httpStatus)})`;
  }
  const lower = html.slice(0, 60_000).toLowerCase();
  if (
    lower.includes('errors/validatecaptcha') ||
    lower.includes('enter the characters you see below') ||
    lower.includes('digite os caracteres que você vê abaixo') ||
    lower.includes('digite os caracteres que voce ve abaixo') ||
    lower.includes('sorry, we just need to make sure you\'re not a robot') ||
    lower.includes('robot check')
  ) {
    return 'Store returned a CAPTCHA or bot verification page';
  }
  if (
    lower.includes('attention required! | cloudflare') ||
    lower.includes('cf-browser-verification') ||
    lower.includes('challenges.cloudflare.com') ||
    (lower.includes('just a moment...') && lower.includes('cloudflare'))
  ) {
    return 'Store returned a Cloudflare protection page';
  }
  if (lower.includes('access denied') && lower.includes('errors.edgesuite.net')) {
    return 'Store returned an Akamai access restriction page';
  }
  return null;
}

/**
 * Linearly extracts text bodies of <script ...> tags whose opening tag matches a predicate.
 * Avoids regex backtracking over large HTML pages.
 */
function extractScriptContents(
  html: string,
  tagPredicate: (openingTagLower: string) => boolean,
): string[] {
  const results: string[] = [];
  const lower = html.toLowerCase();
  let cursor = 0;

  while (cursor < html.length) {
    const start = lower.indexOf('<script', cursor);
    if (start === -1) break;
    const openEnd = html.indexOf('>', start);
    if (openEnd === -1) break;
    const closeStart = lower.indexOf('</script', openEnd + 1);
    if (closeStart === -1) break;

    const openingTag = lower.slice(start, openEnd + 1);
    if (tagPredicate(openingTag)) {
      results.push(html.slice(openEnd + 1, closeStart).trim());
    }
    cursor = closeStart + '</script'.length;
  }

  return results;
}

function isOutOfStockAvailability(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const lower = value.toLowerCase();
  return (
    lower.includes('outofstock') ||
    lower.includes('soldout') ||
    lower.includes('discontinued')
  );
}

function isInStockAvailability(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const lower = value.toLowerCase();
  return lower.includes('instock') || lower.includes('limitedavailability') || lower.includes('preorder');
}

interface StructuredOfferAccumulator {
  prices: number[];
  hasOutOfStock: boolean;
  hasInStock: boolean;
}

function collectJsonLdOffers(node: unknown, acc: StructuredOfferAccumulator, depth = 0): void {
  if (depth > 12 || node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectJsonLdOffers(item, acc, depth + 1);
    }
    return;
  }
  if (typeof node !== 'object') return;

  const obj = node as Record<string, unknown>;
  const rawType = obj['@type'];
  const types = Array.isArray(rawType)
    ? rawType.filter((t): t is string => typeof t === 'string').map((t) => t.toLowerCase())
    : typeof rawType === 'string'
      ? [rawType.toLowerCase()]
      : [];

  const isOffer = types.some((t) => t === 'offer' || t === 'aggregateoffer');
  if (isOffer) {
    if (isOutOfStockAvailability(obj['availability'])) {
      acc.hasOutOfStock = true;
    } else if (isInStockAvailability(obj['availability'])) {
      acc.hasInStock = true;
    }

    const candidates = [
      obj['lowPrice'],
      obj['price'],
      (obj['priceSpecification'] as Record<string, unknown> | undefined)?.['price'],
    ];
    for (const candidate of candidates) {
      const parsed = parseBrlPrice(candidate);
      if (parsed !== null) {
        acc.prices.push(parsed);
        break;
      }
    }
  }

  if (obj['@graph']) {
    collectJsonLdOffers(obj['@graph'], acc, depth + 1);
  }
  if (obj['offers']) {
    collectJsonLdOffers(obj['offers'], acc, depth + 1);
  }
  if (obj['mainEntity']) {
    collectJsonLdOffers(obj['mainEntity'], acc, depth + 1);
  }
}

function extractMetaPrice(html: string): number | null {
  const lower = html.toLowerCase();
  let cursor = 0;

  while (cursor < html.length) {
    const start = lower.indexOf('<meta', cursor);
    if (start === -1) break;
    const end = html.indexOf('>', start);
    if (end === -1) break;
    cursor = end + 1;

    const tag = html.slice(start, end + 1);
    const tagLower = tag.toLowerCase();
    const isPriceMeta =
      tagLower.includes('product:price:amount') ||
      tagLower.includes('og:price:amount') ||
      tagLower.includes('itemprop="price"') ||
      tagLower.includes("itemprop='price'");

    if (!isPriceMeta) continue;

    const contentMatch = tag.match(/content\s*=\s*(?:"([^"]{1,40})"|'([^']{1,40})')/i);
    const rawValue = contentMatch?.[1] ?? contentMatch?.[2];
    const parsed = parseBrlPrice(rawValue);
    if (parsed !== null) {
      return parsed;
    }
  }

  return null;
}

export function parseGenericStructuredData(html: string): ParsedPriceResult {
  const jsonLdBlocks = extractScriptContents(html, (tag) => tag.includes('application/ld+json'));
  const acc: StructuredOfferAccumulator = {
    prices: [],
    hasOutOfStock: false,
    hasInStock: false,
  };

  for (const block of jsonLdBlocks) {
    if (!block) continue;
    try {
      const parsed = JSON.parse(block) as unknown;
      collectJsonLdOffers(parsed, acc);
    } catch {
      // Ignore malformed JSON-LD blocks and continue checking others.
    }
  }

  if (acc.hasOutOfStock && !acc.hasInStock) {
    return { status: 'OUT_OF_STOCK', price: null, errorMessage: 'Product appears to be out of stock' };
  }

  if (acc.prices.length > 0) {
    return { status: 'OK', price: Math.min(...acc.prices), errorMessage: null };
  }

  const metaPrice = extractMetaPrice(html);
  if (metaPrice !== null) {
    return { status: 'OK', price: metaPrice, errorMessage: null };
  }

  return { status: 'ERROR', price: null, errorMessage: 'Could not extract product price from page' };
}

function extractWindowAroundId(html: string, id: string, windowSize = 12_000): string | null {
  const doubleQuoted = `id="${id}"`;
  const singleQuoted = `id='${id}'`;
  const index = html.indexOf(doubleQuoted) !== -1 ? html.indexOf(doubleQuoted) : html.indexOf(singleQuoted);
  if (index === -1) return null;
  return html.slice(index, index + windowSize);
}

function extractAmazonPriceFromFragment(fragment: string): number | null {
  // Match primary visible offscreen price, skipping strikethrough list prices (.a-text-price)
  const offscreenRegex = /class="[^"]*\ba-price\b[^"]*"[^>]*>[\s\S]{0,400}?<span[^>]*class="[^"]*\ba-offscreen\b[^"]*"[^>]*>([^<]{1,40})<\/span>/gi;
  let match: RegExpExecArray | null;
  while ((match = offscreenRegex.exec(fragment)) !== null) {
    const fullMatch = match[0];
    if (fullMatch.includes('a-text-price')) continue;
    const price = parseBrlPrice(match[1]);
    if (price !== null) return price;
  }

  // Fallback: split whole + fraction spans
  const wholeMatch = fragment.match(/class="[^"]*\ba-price-whole\b[^"]*"[^>]*>([\d.]{1,12})/i);
  if (wholeMatch?.[1]) {
    const fractionMatch = fragment.match(/class="[^"]*\ba-price-fraction\b[^"]*"[^>]*>(\d{1,2})/i);
    const combined = fractionMatch?.[1] ? `${wholeMatch[1]},${fractionMatch[1]}` : wholeMatch[1];
    const price = parseBrlPrice(combined);
    if (price !== null) return price;
  }

  return null;
}

export function parseAmazonBrHtml(html: string): ParsedPriceResult {
  const outOfStockSection = extractWindowAroundId(html, 'outOfStock', 2000);
  const availabilitySection = extractWindowAroundId(html, 'availability', 1500);
  const availabilityText = `${outOfStockSection ?? ''}\n${availabilitySection ?? ''}`.toLowerCase();

  const buyboxIds = [
    'corePriceDisplay_desktop_feature_div',
    'corePrice_feature_div',
    'apex_desktop',
    'tp_price_block_total_price_ww',
    'priceblock_dealprice',
    'priceblock_ourprice',
  ];

  for (const id of buyboxIds) {
    const fragment = extractWindowAroundId(html, id);
    if (!fragment) continue;
    const price = extractAmazonPriceFromFragment(fragment);
    if (price !== null) {
      return { status: 'OK', price, errorMessage: null };
    }
    // Plain span directly containing the price (e.g. #priceblock_ourprice)
    const directText = fragment.match(/>([^<]*R\$[^<]{1,30})</i);
    if (directText?.[1]) {
      const directPrice = parseBrlPrice(directText[1]);
      if (directPrice !== null) {
        return { status: 'OK', price: directPrice, errorMessage: null };
      }
    }
  }

  if (
    availabilityText.includes('não disponível') ||
    availabilityText.includes('nao disponivel') ||
    availabilityText.includes('temporariamente indisponível') ||
    availabilityText.includes('currently unavailable')
  ) {
    return { status: 'OUT_OF_STOCK', price: null, errorMessage: 'Product is currently unavailable on Amazon' };
  }

  return parseGenericStructuredData(html);
}

interface MagaluNextDataExtraction {
  prices: number[];
  outOfStock: boolean;
}

function inspectMagaluNextData(node: unknown, acc: MagaluNextDataExtraction, depth = 0): void {
  if (depth > 10 || node === null || node === undefined) return;
  if (Array.isArray(node)) {
    for (const item of node) {
      inspectMagaluNextData(item, acc, depth + 1);
    }
    return;
  }
  if (typeof node !== 'object') return;

  const obj = node as Record<string, unknown>;
  if (obj['available'] === false || obj['inStock'] === false) {
    acc.outOfStock = true;
  }

  const priceBlock = obj['price'];
  if (priceBlock && typeof priceBlock === 'object' && !Array.isArray(priceBlock)) {
    const p = priceBlock as Record<string, unknown>;
    const candidates = [p['bestPrice'], p['pixPrice'], p['cashPrice'], p['price']];
    for (const candidate of candidates) {
      const parsed = parseBrlPrice(candidate);
      if (parsed !== null) {
        acc.prices.push(parsed);
      }
    }
  }

  for (const key of ['props', 'pageProps', 'data', 'product']) {
    if (key in obj) {
      inspectMagaluNextData(obj[key], acc, depth + 1);
    }
  }
}

export function parseMagaluHtml(html: string): ParsedPriceResult {
  const genericResult = parseGenericStructuredData(html);
  if (genericResult.status === 'OK' || genericResult.status === 'OUT_OF_STOCK') {
    return genericResult;
  }

  const nextDataBlocks = extractScriptContents(
    html,
    (tag) => tag.includes('id="__next_data__"') || tag.includes("id='__next_data__'"),
  );

  for (const block of nextDataBlocks) {
    if (!block) continue;
    try {
      const payload = JSON.parse(block) as unknown;
      const acc: MagaluNextDataExtraction = { prices: [], outOfStock: false };
      inspectMagaluNextData(payload, acc);
      if (acc.prices.length > 0) {
        return { status: 'OK', price: Math.min(...acc.prices), errorMessage: null };
      }
      if (acc.outOfStock) {
        return { status: 'OUT_OF_STOCK', price: null, errorMessage: 'Product is out of stock on Magalu' };
      }
    } catch {
      // Ignore malformed __NEXT_DATA__ payload.
    }
  }

  return { status: 'ERROR', price: null, errorMessage: 'Could not extract product price from Magalu page' };
}

export function parseStoreHtml(
  store: PromotionStore,
  httpStatus: number,
  html: string,
): ParsedPriceResult {
  const blockedReason = detectBlockedPage(httpStatus, html);
  if (blockedReason) {
    return { status: 'BLOCKED', price: null, errorMessage: blockedReason };
  }

  if (httpStatus < 200 || httpStatus >= 400) {
    return { status: 'ERROR', price: null, errorMessage: `Store returned HTTP ${String(httpStatus)}` };
  }

  if (store === 'AMAZON_BR') {
    return parseAmazonBrHtml(html);
  }
  if (store === 'MAGALU') {
    return parseMagaluHtml(html);
  }
  return parseGenericStructuredData(html);
}
