import { describe, expect, it, vi } from 'vitest';
import {
  assertSafePublicUrl,
  isPrivateIpAddress,
  parseProductUrl,
} from '../services/promotion-url-service.js';

describe('promotion-url-service', () => {
  describe('parseProductUrl', () => {
    it('detects Amazon BR and extracts ASIN from /dp/ URLs', () => {
      const parsed = parseProductUrl(
        'https://www.amazon.com.br/Kindle-Paperwhite/dp/B09TMN58KL/ref=sr_1_1',
      );
      expect(parsed.store).toBe('AMAZON_BR');
      expect(parsed.externalId).toBe('B09TMN58KL');
    });

    it('detects Amazon BR from /gp/product/ URLs', () => {
      const parsed = parseProductUrl('https://amazon.com.br/gp/product/b0cph9x123?th=1');
      expect(parsed.store).toBe('AMAZON_BR');
      expect(parsed.externalId).toBe('B0CPH9X123');
    });

    it('detects Magalu and extracts product code from /p/ URLs', () => {
      const parsed = parseProductUrl(
        'https://www.magazineluiza.com.br/smart-tv-50-4k/p/237123400/et/el4k/',
      );
      expect(parsed.store).toBe('MAGALU');
      expect(parsed.externalId).toBe('237123400');
    });

    it('marks unknown public domains as OTHER', () => {
      const parsed = parseProductUrl('https://www.kabum.com.br/produto/123456/ssd-1tb');
      expect(parsed.store).toBe('OTHER');
      expect(parsed.externalId).toBeNull();
    });

    it('rejects non-HTTP protocols, credentials, localhost, and private hosts', () => {
      expect(() => parseProductUrl('file:///etc/passwd')).toThrow();
      expect(() => parseProductUrl('javascript:alert(1)')).toThrow();
      expect(() => parseProductUrl('https://user:pass@amazon.com.br/dp/B09TMN58KL')).toThrow();
      expect(() => parseProductUrl('http://localhost:3000/health')).toThrow();
      expect(() => parseProductUrl('http://postgres:5432/')).toThrow();
      expect(() => parseProductUrl('http://127.0.0.1/admin')).toThrow();
      expect(() => parseProductUrl('http://169.254.169.254/latest/meta-data/')).toThrow();
      expect(() => parseProductUrl('http://192.168.1.1/')).toThrow();
      expect(() => parseProductUrl('http://[::1]/')).toThrow();
    });
  });

  describe('isPrivateIpAddress', () => {
    it('identifies private, loopback, link-local, and metadata IPs', () => {
      expect(isPrivateIpAddress('127.0.0.1')).toBe(true);
      expect(isPrivateIpAddress('10.0.0.5')).toBe(true);
      expect(isPrivateIpAddress('172.16.0.1')).toBe(true);
      expect(isPrivateIpAddress('192.168.0.10')).toBe(true);
      expect(isPrivateIpAddress('169.254.169.254')).toBe(true);
      expect(isPrivateIpAddress('::1')).toBe(true);
      expect(isPrivateIpAddress('fc00::1')).toBe(true);
      expect(isPrivateIpAddress('fe80::1')).toBe(true);
      expect(isPrivateIpAddress('::ffff:127.0.0.1')).toBe(true);
    });

    it('allows public IPv4 and IPv6 addresses', () => {
      expect(isPrivateIpAddress('52.94.236.248')).toBe(false);
      expect(isPrivateIpAddress('2606:4700:4700::1111')).toBe(false);
    });
  });

  describe('assertSafePublicUrl', () => {
    it('accepts a domain resolving exclusively to public IPs', async () => {
      const lookup = vi.fn().mockResolvedValue([{ address: '52.94.236.248', family: 4 }]);
      const url = await assertSafePublicUrl('https://www.amazon.com.br/dp/B09TMN58KL', lookup);
      expect(url.hostname).toBe('www.amazon.com.br');
    });

    it('rejects a domain resolving to a private IP (DNS rebinding protection)', async () => {
      const lookup = vi.fn().mockResolvedValue([
        { address: '52.94.236.248', family: 4 },
        { address: '10.0.0.12', family: 4 },
      ]);
      await expect(
        assertSafePublicUrl('https://evil.example.com/product', lookup),
      ).rejects.toThrow('private IP');
    });
  });
});
