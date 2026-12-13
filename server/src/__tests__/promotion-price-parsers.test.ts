import { describe, expect, it } from 'vitest';
import {
  detectBlockedPage,
  parseAmazonBrHtml,
  parseBrlPrice,
  parseGenericStructuredData,
  parseMagaluHtml,
  parseStoreHtml,
} from '../services/promotion-price-parsers.js';

describe('promotion-price-parsers', () => {
  describe('parseBrlPrice', () => {
    it('parses Brazilian and US formatted prices accurately', () => {
      expect(parseBrlPrice('R$ 1.299,90')).toBe(1299.9);
      expect(parseBrlPrice('R$\u00a089,90')).toBe(89.9);
      expect(parseBrlPrice('1299.90')).toBe(1299.9);
      expect(parseBrlPrice('1,299.90')).toBe(1299.9);
      expect(parseBrlPrice('1.299')).toBe(1299);
      expect(parseBrlPrice(499.95)).toBe(499.95);
    });

    it('returns null for invalid or non-positive values', () => {
      expect(parseBrlPrice(0)).toBeNull();
      expect(parseBrlPrice(-10)).toBeNull();
      expect(parseBrlPrice('indisponível')).toBeNull();
      expect(parseBrlPrice(null)).toBeNull();
    });
  });

  describe('detectBlockedPage', () => {
    it('flags HTTP 403/429/503 and CAPTCHA HTML pages as blocked', () => {
      expect(detectBlockedPage(503, '<html>Service Unavailable</html>')).toContain('HTTP 503');
      expect(
        detectBlockedPage(
          200,
          '<html><form action="/errors/validateCaptcha">Enter the characters you see below</form></html>',
        ),
      ).toContain('CAPTCHA');
      expect(
        detectBlockedPage(200, '<html><title>Attention Required! | Cloudflare</title></html>'),
      ).toContain('Cloudflare');
      expect(detectBlockedPage(200, '<html><body>Normal product page</body></html>')).toBeNull();
    });
  });

  describe('parseAmazonBrHtml', () => {
    it('extracts buybox price while skipping strikethrough list price', () => {
      const html = `
        <html><body>
          <div id="corePriceDisplay_desktop_feature_div">
            <span class="a-price a-text-price"><span class="a-offscreen">R$ 899,00</span></span>
            <span class="a-price aok-align-center"><span class="a-offscreen">R$ 649,90</span></span>
          </div>
        </body></html>
      `;
      expect(parseAmazonBrHtml(html)).toEqual({
        status: 'OK',
        price: 649.9,
        errorMessage: null,
      });
    });

    it('detects Amazon BR out-of-stock pages', () => {
      const html = `
        <html><body>
          <div id="availability"><span>Não disponível. Não sabemos quando este item estará disponível novamente.</span></div>
        </body></html>
      `;
      expect(parseAmazonBrHtml(html).status).toBe('OUT_OF_STOCK');
    });
  });

  describe('parseMagaluHtml', () => {
    it('extracts price from JSON-LD structured data', () => {
      const html = `
        <html><head>
          <script type="application/ld+json">
            {"@context":"https://schema.org","@type":"Product","name":"TV 50","offers":{"@type":"Offer","price":"2199.90","priceCurrency":"BRL","availability":"https://schema.org/InStock"}}
          </script>
        </head></html>
      `;
      expect(parseMagaluHtml(html)).toEqual({
        status: 'OK',
        price: 2199.9,
        errorMessage: null,
      });
    });

    it('falls back to __NEXT_DATA__ when JSON-LD is absent', () => {
      const html = `
        <html><body>
          <script id="__NEXT_DATA__" type="application/json">
            {"props":{"pageProps":{"data":{"product":{"available":true,"price":{"price":"1499.00","bestPrice":"1349.10"}}}}}}
          </script>
        </body></html>
      `;
      expect(parseMagaluHtml(html)).toEqual({
        status: 'OK',
        price: 1349.1,
        errorMessage: null,
      });
    });

    it('detects out-of-stock products in __NEXT_DATA__', () => {
      const html = `
        <html><body>
          <script id="__NEXT_DATA__" type="application/json">
            {"props":{"pageProps":{"data":{"product":{"available":false}}}}}
          </script>
        </body></html>
      `;
      expect(parseMagaluHtml(html).status).toBe('OUT_OF_STOCK');
    });
  });

  describe('parseGenericStructuredData & parseStoreHtml', () => {
    it('extracts OpenGraph meta price when JSON-LD is absent', () => {
      const html = `<html><head><meta property="product:price:amount" content="329,90" /></head></html>`;
      expect(parseGenericStructuredData(html)).toEqual({
        status: 'OK',
        price: 329.9,
        errorMessage: null,
      });
    });

    it('returns BLOCKED from parseStoreHtml before attempting to parse', () => {
      const result = parseStoreHtml(
        'AMAZON_BR',
        200,
        '<html><form action="/errors/validateCaptcha">Robot Check</form></html>',
      );
      expect(result.status).toBe('BLOCKED');
      expect(result.price).toBeNull();
    });
  });
});
