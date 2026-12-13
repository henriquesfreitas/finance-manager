import { describe, expect, it, vi } from 'vitest';
import { fetchProductPrice, sanitizeErrorMessage } from '../services/promotion-price-fetcher.js';

const publicLookup = vi.fn().mockResolvedValue([{ address: '52.94.236.248', family: 4 }]);

describe('promotion-price-fetcher', () => {
  it('returns direct price when store serves valid HTML', async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response(
        '<html><script type="application/ld+json">{"@type":"Offer","price":"459.90","availability":"https://schema.org/InStock"}</script></html>',
        { status: 200 },
      ),
    );

    const outcome = await fetchProductPrice(
      {
        url: 'https://www.magazineluiza.com.br/item/p/1234567/',
        store: 'MAGALU',
        externalId: '1234567',
      },
      { fetchFn: fetchFn as unknown as typeof fetch, dnsLookup: publicLookup, env: {} },
    );

    expect(outcome).toMatchObject({
      status: 'OK',
      price: 459.9,
      provider: 'direct',
    });
  });

  it('falls back to SerpApi for Amazon BR when direct fetch is blocked', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('<html><form action="/errors/validateCaptcha">Robot Check</form></html>', {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            product_results: { extracted_price: 599.9, stock: 'In Stock' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const outcome = await fetchProductPrice(
      {
        url: 'https://www.amazon.com.br/dp/B09TMN58KL',
        store: 'AMAZON_BR',
        externalId: 'B09TMN58KL',
      },
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        dnsLookup: publicLookup,
        env: { SERPAPI_API_KEY: 'super-secret-serp-key' },
      },
    );

    expect(outcome).toMatchObject({
      status: 'OK',
      price: 599.9,
      provider: 'serpapi',
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('falls back to ScraperAPI when direct fetch returns 403', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response('Forbidden', { status: 403 }))
      .mockResolvedValueOnce(
        new Response(
          '<html><script type="application/ld+json">{"@type":"Offer","price":"1299.00"}</script></html>',
          { status: 200 },
        ),
      );

    const outcome = await fetchProductPrice(
      {
        url: 'https://www.magazineluiza.com.br/tv/p/9998887/',
        store: 'MAGALU',
        externalId: '9998887',
      },
      {
        fetchFn: fetchFn as unknown as typeof fetch,
        dnsLookup: publicLookup,
        env: { SCRAPER_API_KEY: 'super-secret-scraper-key' },
      },
    );

    expect(outcome).toMatchObject({
      status: 'OK',
      price: 1299,
      provider: 'scraperapi',
    });
  });

  it('redacts API keys from error messages', () => {
    const clean = sanitizeErrorMessage(
      'Fetch failed for https://serpapi.com/search.json?api_key=abc123secret&asin=B01',
      ['abc123secret'],
    );
    expect(clean).not.toContain('abc123secret');
    expect(clean).toContain('[redacted]');
  });

  it('blocks unsafe redirect targets pointing to private IPs', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      }),
    );

    const outcome = await fetchProductPrice(
      {
        url: 'https://amzn.to/shortlink',
        store: 'AMAZON_BR',
        externalId: null,
      },
      { fetchFn: fetchFn as unknown as typeof fetch, dnsLookup: publicLookup, env: {} },
    );

    expect(outcome.status).toBe('ERROR');
    expect(outcome.errorMessage).toContain('public internet host');
  });
});
