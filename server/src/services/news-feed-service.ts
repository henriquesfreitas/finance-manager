/**
 * Fetches the public InfoMoney RSS feed, classifies every story against the
 * active category filter, and can return either structured data for the /news
 * page or the same feed XML with the excluded items removed and the channel
 * head rebranded to this server (see rebrandFeedChannel).
 *
 * Nothing is persisted: every request reads the feed as it currently exists.
 */

export const NEWS_FEED_URL = 'https://www.infomoney.com.br/feed/';

/**
 * Number of paginated InfoMoney RSS pages fetched per request (10 items/page).
 *
 * InfoMoney's default `/feed/` only exposes the latest 10 stories, which rolls
 * over in 15–40 minutes on busy market days. Low-subscriber feeds in readers
 * like Feedly are polled much less frequently (often every 1–3+ hours), so
 * fetching only page 1 silently drops any story that ages out between polls.
 * Fetching 10 pages (~100 stories) covers ~15–18 hours on peak weekdays and
 * >24 hours on weekends while keeping the XML compact enough for feed readers.
 */
export const NEWS_FEED_PAGES = 10;

/**
 * Category names excluded from the filtered feed, compared case-insensitively.
 * "Comsumo" is kept alongside "Consumo" because the request mentioned the
 * former spelling, which is likely a typo for the feed's real category.
 */
export const EXCLUDED_CATEGORIES: readonly string[] = [
  'Esportes',
  'Loterias',
  'Consumo',
  'Comsumo',
  'Day Trade',
];

const ITEM_PATTERN = /<item\b[^>]*>[\s\S]*?<\/item>/gi;
const SELF_LINK_PATTERN = /<atom:link\b[^>]*\brel="self"[^>]*>/i;
const CHANNEL_TITLE_PATTERN = /<title\b[^>]*>[\s\S]*?<\/title>/i;
const CHANNEL_LINK_PATTERN = /<link\b[^>]*>[\s\S]*?<\/link>/i;
const IMAGE_BLOCK_PATTERN = /<image\b[^>]*>[\s\S]*?<\/image>/i;
const GENERATOR_PATTERN = /<generator\b[^>]*>[\s\S]*?<\/generator>/i;
const WORDPRESS_SITE_PATTERN = /<site\b[^>]*>[\s\S]*?<\/site>/i;
const ITEM_START_PATTERN = /<item\b/i;
const CATEGORY_PATTERN = /<category\b[^>]*>([\s\S]*?)<\/category>/gi;
const DESCRIPTION_BLOCK_PATTERN = /<description\b[^>]*>[\s\S]*?<\/description>/i;
const CONTENT_ENCODED_BLOCK_PATTERN = /<content:encoded\b[^>]*>[\s\S]*?<\/content:encoded>/i;
const CLOSING_CHANNEL_PATTERN = /<\/channel>/i;
const CDATA_PATTERN = /^<!\[CDATA\[([\s\S]*?)\]\]>$/;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

export interface NewsFeedItem {
  id: string;
  title: string;
  link: string;
  publishedAt: string | null;
  categories: string[];
  summary: string;
}

export interface ExcludedNewsFeedItem extends NewsFeedItem {
  /** Feed categories that matched the active filter. */
  matchedCategories: string[];
}

export interface ClassifiedNewsFeed {
  title: string;
  lastBuildDate: string | null;
  filter: string[];
  included: NewsFeedItem[];
  excluded: ExcludedNewsFeedItem[];
}

export interface NewsFeedResponse extends ClassifiedNewsFeed {
  /** The filtered RSS document served by /news/feed. */
  xml: string;
}

/** Channel title and description advertised to feed readers. */
export const FEED_TITLE = 'Finance Manager News';
export const FEED_DESCRIPTION = 'Notícias de mercados e investimentos, filtradas automaticamente.';

export interface FeedChannelIdentity {
  /** Canonical URL of this server's feed endpoint (atom:link rel="self"). */
  selfUrl: string;
  /** Public site URL used as the channel link shown by feed readers. */
  siteUrl: string;
}

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function unwrapCdata(value: string): string {
  const cdataMatch = CDATA_PATTERN.exec(value.trim());
  return cdataMatch?.[1] ?? value;
}

/** Normalizes a `<category>` payload (CDATA, entities, casing, whitespace). */
export function normalizeCategory(raw: string): string {
  return decodeXmlEntities(unwrapCdata(raw)).replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Reads and decodes the text of the first matching tag, or null if absent. */
function tagText(xml: string, tag: string): string | null {
  const pattern = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const match = pattern.exec(xml);
  return match ? decodeXmlEntities(unwrapCdata(match[1] ?? '')).trim() : null;
}

function safeHttpLink(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** XML-escapes a value used inside a double-quoted attribute. */
function escapeXmlAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/** XML-escapes a value used as element text. */
function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Points the channel's `atom:link rel="self"` at this server's feed URL.
 *
 * Feed readers such as Feedly use that link as the feed's canonical identity:
 * leaving the upstream InfoMoney URL there makes them treat the proxy as the
 * original feed instead of accepting the filtered one.
 */
export function rewriteChannelSelfLink(xml: string, selfUrl: string): string {
  if (!SELF_LINK_PATTERN.test(xml)) return xml;
  return xml.replace(SELF_LINK_PATTERN, (tag) =>
    tag.replace(/\bhref="[^"]*"/i, `href="${escapeXmlAttribute(selfUrl)}"`),
  );
}

/**
 * Replaces the channel metadata that identifies the upstream InfoMoney feed —
 * title, link, description, favicon, generator, WordPress site marker, and the
 * atom:link self URL — with this server's own identity.
 *
 * Only the channel head (everything before the first `<item>`) is rewritten;
 * item titles, links, and dates stay untouched so readers keep the real
 * article data. Feedly requires the channel title, link, and description plus
 * item title/link/guid/pubDate — all of which remain valid after the rewrite.
 */
export function rebrandFeedChannel(xml: string, identity: FeedChannelIdentity): string {
  const firstItemIndex = xml.search(ITEM_START_PATTERN);
  const head = firstItemIndex >= 0 ? xml.slice(0, firstItemIndex) : xml;
  const rest = firstItemIndex >= 0 ? xml.slice(firstItemIndex) : '';

  const headWithoutBranding = head
    .replace(IMAGE_BLOCK_PATTERN, '')
    .replace(GENERATOR_PATTERN, '')
    .replace(WORDPRESS_SITE_PATTERN, '')
    .replace(CHANNEL_TITLE_PATTERN, `<title>${escapeXmlText(FEED_TITLE)}</title>`)
    .replace(CHANNEL_LINK_PATTERN, `<link>${escapeXmlText(identity.siteUrl)}</link>`)
    .replace(
      DESCRIPTION_BLOCK_PATTERN,
      `<description>${escapeXmlText(FEED_DESCRIPTION)}</description>`,
    );

  return rewriteChannelSelfLink(headWithoutBranding + rest, identity.selfUrl);
}

/** Strips full HTML body tags so metadata regexes only inspect item headers. */
function stripBodyBlocks(itemXml: string): string {
  return itemXml
    .replace(DESCRIPTION_BLOCK_PATTERN, '')
    .replace(CONTENT_ENCODED_BLOCK_PATTERN, '');
}

/** Feed categories with their original display text (metadata only). */
function itemCategories(itemXml: string): string[] {
  const metadataXml = stripBodyBlocks(itemXml);
  return Array.from(metadataXml.matchAll(CATEGORY_PATTERN))
    .map((match) =>
      decodeXmlEntities(unwrapCdata(match[1] ?? ''))
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
}

/** Stable identifier used to deduplicate items that shift across page boundaries. */
function itemDedupKey(itemXml: string): string {
  const metadataXml = stripBodyBlocks(itemXml);
  return tagText(metadataXml, 'guid') ?? safeHttpLink(tagText(metadataXml, 'link')) ?? itemXml;
}

function matchedCategories(itemXml: string, excluded: ReadonlySet<string>): string[] {
  return itemCategories(itemXml).filter((category) => excluded.has(normalizeCategory(category)));
}

function htmlToText(html: string): string {
  if (!html) return '';
  return decodeXmlEntities(html.replace(/<[^>]*>/g, ' '))
    .replace(/The post .+? appeared first on .+?\./i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toFeedItem(itemXml: string): NewsFeedItem | null {
  const metadataXml = stripBodyBlocks(itemXml);
  const title = tagText(metadataXml, 'title');
  const link = safeHttpLink(tagText(metadataXml, 'link'));
  if (!title || !link) return null;

  return {
    id: tagText(metadataXml, 'guid') ?? link,
    title,
    link,
    publishedAt: tagText(metadataXml, 'pubDate'),
    categories: itemCategories(itemXml),
    summary: htmlToText(tagText(itemXml, 'description') ?? ''),
  };
}

/**
 * Removes every `<item>` whose categories include one of `excluded`.
 * Everything else in the document is returned untouched.
 */
export function filterFeedXml(
  xml: string,
  excluded: readonly string[] = EXCLUDED_CATEGORIES,
): string {
  const excludedSet = new Set(excluded.map((category) => normalizeCategory(category)));
  return xml.replace(ITEM_PATTERN, (itemXml) =>
    matchedCategories(itemXml, excludedSet).length > 0 ? '' : itemXml,
  );
}

/** Splits every item in the feed into included and excluded lists. */
export function classifyNewsFeed(
  xml: string,
  excluded: readonly string[] = EXCLUDED_CATEGORIES,
): ClassifiedNewsFeed {
  const excludedSet = new Set(excluded.map((category) => normalizeCategory(category)));
  const firstItemIndex = xml.search(ITEM_START_PATTERN);
  const channelXml = firstItemIndex >= 0 ? xml.slice(0, firstItemIndex) : xml;

  const included: NewsFeedItem[] = [];
  const excludedItems: ExcludedNewsFeedItem[] = [];

  for (const match of xml.matchAll(ITEM_PATTERN)) {
    const itemXml = match[0];
    const item = toFeedItem(itemXml);
    if (!item) continue;

    const matched = matchedCategories(itemXml, excludedSet);
    if (matched.length > 0) {
      excludedItems.push({ ...item, matchedCategories: matched });
    } else {
      included.push(item);
    }
  }

  return {
    title: tagText(channelXml, 'title') ?? 'InfoMoney',
    lastBuildDate: tagText(channelXml, 'lastBuildDate'),
    filter: [...excluded],
    included,
    excluded: excludedItems,
  };
}

/**
 * Merges paginated RSS documents into a single RSS document using the first
 * page as the channel envelope and appending deduplicated `<item>` blocks from
 * subsequent pages in order.
 */
export function mergeFeedPages(pages: readonly string[]): string {
  const firstPage = pages[0];
  if (!firstPage) return '';
  if (pages.length === 1) return firstPage;

  const seen = new Set<string>();
  for (const match of firstPage.matchAll(ITEM_PATTERN)) {
    seen.add(itemDedupKey(match[0]));
  }

  const extraItems: string[] = [];
  for (const pageXml of pages.slice(1)) {
    for (const match of pageXml.matchAll(ITEM_PATTERN)) {
      const itemXml = match[0];
      const key = itemDedupKey(itemXml);
      if (seen.has(key)) continue;
      seen.add(key);
      extraItems.push(itemXml);
    }
  }

  if (extraItems.length === 0) return firstPage;

  const closingChannelIndex = firstPage.search(CLOSING_CHANNEL_PATTERN);
  if (closingChannelIndex < 0) return firstPage;

  return `${firstPage.slice(0, closingChannelIndex)}\n${extraItems.join('\n')}\n${firstPage.slice(closingChannelIndex)}`;
}

export interface GetNewsFeedOptions {
  /** Injectable fetch implementation for tests. Defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Number of paginated upstream feed pages to fetch. Defaults to NEWS_FEED_PAGES. */
  pages?: number;
}

function feedPageUrl(page: number): string {
  return page <= 1 ? NEWS_FEED_URL : `${NEWS_FEED_URL}?paged=${String(page)}`;
}

async function fetchFeedPage(url: string, fetchImpl: typeof fetch): Promise<string> {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8',
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`News feed request failed with status ${String(response.status)}`);
  }

  const xml = await response.text();
  if (!xml.includes('<rss') || !xml.includes('<channel')) {
    throw new Error('News feed returned an unexpected payload');
  }

  return xml;
}

async function fetchOriginalNewsFeed(options: GetNewsFeedOptions = {}): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const pageCount = Math.max(1, Math.floor(options.pages ?? NEWS_FEED_PAGES));

  if (pageCount === 1) {
    return fetchFeedPage(feedPageUrl(1), fetchImpl);
  }

  const pageNumbers = Array.from({ length: pageCount }, (_, index) => index + 1);
  const results = await Promise.allSettled(
    pageNumbers.map((page) => fetchFeedPage(feedPageUrl(page), fetchImpl)),
  );

  const firstResult = results[0];
  if (!firstResult || firstResult.status === 'rejected') {
    throw firstResult?.reason ?? new Error('News feed request failed');
  }

  const fulfilledPages: string[] = [firstResult.value];
  for (let index = 1; index < results.length; index += 1) {
    const result = results[index];
    if (result?.status === 'fulfilled') {
      fulfilledPages.push(result.value);
    } else if (result?.status === 'rejected') {
      console.warn(
        JSON.stringify({
          level: 'warn',
          message: 'Failed to load paginated news feed page',
          page: index + 1,
          error: result.reason instanceof Error ? result.reason.message : String(result.reason),
        }),
      );
    }
  }

  return mergeFeedPages(fulfilledPages);
}

/** Returns the filtered, rebranded RSS document without caching. */
export async function getFilteredNewsFeed(
  options: GetNewsFeedOptions = {},
  identity: FeedChannelIdentity,
): Promise<string> {
  const xml = await fetchOriginalNewsFeed(options);
  return rebrandFeedChannel(filterFeedXml(xml), identity);
}

/** Returns included/excluded stories, the active filter, and the filtered XML. */
export async function getClassifiedNewsFeed(
  options: GetNewsFeedOptions = {},
  identity: FeedChannelIdentity,
): Promise<NewsFeedResponse> {
  const rebranded = rebrandFeedChannel(await fetchOriginalNewsFeed(options), identity);
  return {
    ...classifyNewsFeed(rebranded),
    xml: filterFeedXml(rebranded),
  };
}
