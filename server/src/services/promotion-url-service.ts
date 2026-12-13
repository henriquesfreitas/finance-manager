import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { PromotionStore } from '../generated/prisma/client.js';

export interface ParsedProductUrl {
  normalizedUrl: string;
  store: PromotionStore;
  externalId: string | null;
}

export type DnsLookupFn = (
  hostname: string,
  options: { all: true },
) => Promise<Array<{ address: string; family: number }>>;

const MAX_URL_LENGTH = 2048;

const AMAZON_HOSTS = new Set(['amazon.com.br', 'amzn.to', 'a.co']);
const MAGALU_HOSTS = new Set(['magazineluiza.com.br', 'magalu.com', 'maga.lu']);

function matchesDomain(hostname: string, domains: Set<string>): boolean {
  const lower = hostname.toLowerCase();
  for (const domain of domains) {
    if (lower === domain || lower.endsWith(`.${domain}`)) {
      return true;
    }
  }
  return false;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

export function isPrivateIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const version = isIP(ip);
  if (version === 4) {
    return isPrivateIpv4(ip);
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (isIP(mapped) === 4) {
        return isPrivateIpv4(mapped);
      }
      // Hex IPv4-mapped form (e.g. ::ffff:7f00:1) — block conservatively.
      return true;
    }
    const firstPart = ip.split(':')[0] ?? '';
    const firstHextet = parseInt(firstPart !== '' ? firstPart : '0', 16);
    if (!Number.isFinite(firstHextet)) return true;
    // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

function isDisallowedHostname(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/\.$/, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.arpa')
  ) {
    return true;
  }
  const stripped = lower.replace(/^\[|\]$/g, '');
  if (isIP(stripped) !== 0) {
    return isPrivateIpAddress(stripped);
  }
  // Reject single-label hostnames (e.g. Docker service names like "postgres", "server", "nginx")
  if (!lower.includes('.')) {
    return true;
  }
  return false;
}

export function detectStoreFromUrl(url: URL): PromotionStore {
  if (matchesDomain(url.hostname, AMAZON_HOSTS)) {
    return 'AMAZON_BR';
  }
  if (matchesDomain(url.hostname, MAGALU_HOSTS)) {
    return 'MAGALU';
  }
  return 'OTHER';
}

export function extractExternalId(url: URL, store: PromotionStore): string | null {
  if (store === 'AMAZON_BR') {
    const match = url.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|product)\/([A-Za-z0-9]{10})(?:[/?]|$)/i);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
    return null;
  }
  if (store === 'MAGALU') {
    const match = url.pathname.match(/\/p\/([A-Za-z0-9]{6,20})(?:\/|$)/i);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
    return null;
  }
  return null;
}

export function parseProductUrl(rawUrl: string): ParsedProductUrl {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw new Error('Product URL must be between 1 and 2048 characters');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Product URL must be a valid HTTP or HTTPS URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Product URL must use HTTP or HTTPS');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Product URL must not contain credentials');
  }
  if (isDisallowedHostname(parsed.hostname)) {
    throw new Error('Product URL must point to a public internet host');
  }

  const store = detectStoreFromUrl(parsed);
  const externalId = extractExternalId(parsed, store);
  return {
    normalizedUrl: parsed.toString(),
    store,
    externalId,
  };
}

/**
 * Validates that a URL is HTTP/HTTPS, has a public hostname, and resolves only to public IPs.
 * Used before every outbound request and every redirect hop to prevent SSRF.
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = dnsLookup,
): Promise<URL> {
  const { normalizedUrl } = parseProductUrl(rawUrl);
  const parsed = new URL(normalizedUrl);
  const bareHost = parsed.hostname.replace(/^\[|\]$/g, '');

  if (isIP(bareHost) !== 0) {
    if (isPrivateIpAddress(bareHost)) {
      throw new Error('Product URL resolves to a private IP address');
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookupFn(bareHost, { all: true });
  } catch {
    throw new Error('Could not resolve product host');
  }

  if (records.length === 0) {
    throw new Error('Could not resolve product host');
  }

  for (const record of records) {
    if (isPrivateIpAddress(record.address)) {
      throw new Error('Product URL resolves to a private IP address');
    }
  }

  return parsed;
}
