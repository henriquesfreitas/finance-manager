import { describe, expect, it, vi } from 'vitest';
import {
  PCI_CONCURSOS_TARGETS,
  parseBrazilianDate,
  parsePciConcursosHtml,
  scrapePciTarget,
} from '../services/concursos/scrapers/pci-concursos-scraper.js';
import {
  CONCURSOS_NO_BRASIL_TARGETS,
  parseConcursosNoBrasilHtml,
  scrapeConcursosNoBrasilTarget,
} from '../services/concursos/scrapers/concursos-no-brasil-scraper.js';

describe('parseBrazilianDate', () => {
  it('parses DD/MM/YYYY dates into ISO format', () => {
    expect(parseBrazilianDate('Inscrições até 25/01/2027')).toBe('2027-01-25');
  });

  it('parses short "até DD/MM" rolling over year near December', () => {
    const ref = new Date('2026-12-13T12:00:00Z');
    expect(parseBrazilianDate('até 15/01', ref)).toBe('2027-01-15');
  });

  it('returns null for invalid dates', () => {
    expect(parseBrazilianDate('até 31/02/2027')).toBeNull();
  });
});

describe('PCI Concursos scraper', () => {
  const scTarget = PCI_CONCURSOS_TARGETS[0]!;

  it('extracts only Santa Catarina listings when onlyState is SC', () => {
    const html = `
      <div class="uf" id="PR">PARANÁ</div>
      <div class="ca">
        <a href="/noticias/prefeitura-curitiba-pr" title="Prefeitura de Curitiba - PR">Prefeitura de Curitiba - PR</a>
        <div class="cc">PR</div>
        <div class="cd">Analista de TI - R$ 8.000,00 - 2 vagas</div>
        <div class="ce">até 20/01/2027</div>
      </div>
      <div class="uf" id="SC">SANTA CATARINA</div>
      <div class="ca">
        <a href="/noticias/prefeitura-tubarao-sc" title="Prefeitura de Tubarão - SC">Prefeitura de Tubarão - SC</a>
        <div class="cc">SC</div>
        <div class="cd">Analista de Sistemas - R$ 7.500,00 - 3 vagas</div>
        <div class="ce">até 30/01/2027</div>
      </div>
    `;

    const items = parsePciConcursosHtml(html, scTarget);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceKey: 'pci_sc',
      title: 'Prefeitura de Tubarão - SC',
      state: 'SC',
      city: 'Tubarão',
      statusHint: 'OPEN',
      salaryText: 'R$ 7.500,00',
      vacanciesText: '3 vagas',
      registrationEndHint: '2027-01-30',
      detailUrl: 'https://www.pciconcursos.com.br/noticias/prefeitura-tubarao-sc',
    });
  });

  it('returns WARNING when HTTP 200 yields zero parsed items', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response('<html><body><p>Challenge page</p></body></html>', { status: 200 }),
    );
    const result = await scrapePciTarget(scTarget, { fetchImpl });

    expect(result.status).toBe('WARNING');
    expect(result.httpStatus).toBe(200);
    expect(result.itemsScraped).toBe(0);
    expect(result.warningMessage).toContain('parsed 0 listings');
  });

  it('returns ERROR on HTTP failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('Forbidden', { status: 403 }));
    const result = await scrapePciTarget(scTarget, { fetchImpl });

    expect(result.status).toBe('ERROR');
    expect(result.httpStatus).toBe(403);
    expect(result.errorMessage).toContain('HTTP 403');
  });
});

describe('Concursos no Brasil scraper', () => {
  const scTarget = CONCURSOS_NO_BRASIL_TARGETS[0]!;

  it('distinguishes Abertos and Previstos tables', () => {
    const html = `
      <h2>Concursos Abertos em SC</h2>
      <table>
        <tbody>
          <tr>
            <td><a href="/concursos/sc/ciasc-sc/">CIASC - Analista de TI</a></td>
            <td>5</td>
            <td>Inscrições até 18/02/2027</td>
          </tr>
        </tbody>
      </table>
      <h2>Concursos Previstos em SC</h2>
      <table>
        <tbody>
          <tr>
            <td><a href="/concursos/sc/tce-sc/">TCE-SC Auditor de TI</a></td>
            <td>10</td>
            <td>Previsto</td>
          </tr>
        </tbody>
      </table>
    `;

    const items = parseConcursosNoBrasilHtml(html, scTarget);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: 'CIASC - Analista de TI',
      statusHint: 'OPEN',
      state: 'SC',
      registrationEndHint: '2027-02-18',
      vacanciesText: '5 vagas',
    });
    expect(items[1]).toMatchObject({
      title: 'TCE-SC Auditor de TI',
      statusHint: 'UPCOMING',
      state: 'SC',
    });
  });

  it('records network failures as ERROR', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ETIMEDOUT'));
    const result = await scrapeConcursosNoBrasilTarget(scTarget, { fetchImpl });

    expect(result.status).toBe('ERROR');
    expect(result.httpStatus).toBeNull();
    expect(result.errorMessage).toContain('ETIMEDOUT');
  });
});
