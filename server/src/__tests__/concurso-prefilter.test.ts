import { describe, expect, it, vi } from 'vitest';
import {
  buildConcursoFingerprint,
  enrichCandidatesWithDetailPages,
  extractDetailPageContent,
  matchesItPreFilter,
  matchesLocationPreFilter,
  prefilterAndDeduplicate,
} from '../services/concursos/concurso-prefilter.js';
import type { RawConcursoListing } from '../services/concursos/types.js';

function makeListing(overrides: Partial<RawConcursoListing> = {}): RawConcursoListing {
  return {
    sourceKey: 'pci_sc',
    sourceName: 'PCI Concursos — Santa Catarina',
    sourceUrl: 'https://www.pciconcursos.com.br/concursos/sul/',
    title: 'Prefeitura de Tubarão - SC',
    organization: 'Prefeitura de Tubarão - SC',
    detailUrl: 'https://www.pciconcursos.com.br/noticias/prefeitura-tubarao-sc',
    state: 'SC',
    city: 'Tubarão',
    statusHint: 'OPEN',
    snippet: 'Analista de Sistemas - Nível Superior - R$ 8.500,00',
    salaryText: 'R$ 8.500,00',
    vacanciesText: '2 vagas',
    registrationEndHint: '2027-01-30',
    bancaHint: null,
    ...overrides,
  };
}

describe('concurso pre-filter', () => {
  it('accepts Santa Catarina, Nacional, and remote listings while rejecting in-person other states', () => {
    expect(matchesLocationPreFilter(makeListing({ state: 'SC' }))).toBe(true);
    expect(matchesLocationPreFilter(makeListing({ sourceKey: 'pci_nacional', state: 'BR' }))).toBe(true);
    expect(
      matchesLocationPreFilter(
        makeListing({
          sourceKey: 'pci_ti',
          state: 'SP',
          city: null,
          title: 'Empresa Pública - SP',
          organization: 'Empresa Pública - SP',
          snippet: 'Desenvolvedor Full Stack em regime de teletrabalho 100% remoto',
        }),
      ),
    ).toBe(true);
    expect(
      matchesLocationPreFilter(
        makeListing({
          sourceKey: 'pci_ti',
          state: 'SP',
          city: null,
          title: 'Prefeitura de Campinas - SP',
          organization: 'Prefeitura de Campinas - SP',
          snippet: 'Analista de TI presencial em Campinas',
        }),
      ),
    ).toBe(false);
  });

  it('matches IT keywords and major upcoming agencies while rejecting unrelated non-IT listings', () => {
    expect(matchesItPreFilter(makeListing({ snippet: 'Analista de Sistemas de Informação' }))).toBe(true);
    expect(
      matchesItPreFilter(
        makeListing({
          sourceKey: 'pci_previstos',
          title: 'SERPRO',
          organization: 'SERPRO',
          state: 'BR',
          statusHint: 'UPCOMING',
          snippet: 'Concurso previsto para nível superior',
        }),
      ),
    ).toBe(true);
    expect(
      matchesItPreFilter(
        makeListing({
          title: 'Prefeitura de Laguna - SC',
          organization: 'Prefeitura de Laguna - SC',
          snippet: 'Professor de Educação Física e Motorista',
        }),
      ),
    ).toBe(false);
  });

  it('deduplicates the same concurso found on PCI Concursos and Concursos no Brasil', () => {
    const pci = makeListing({
      sourceKey: 'pci_sc',
      organization: 'Prefeitura de Tubarão - SC',
      statusHint: 'UPCOMING',
      salaryText: null,
    });
    const cnb = makeListing({
      sourceKey: 'cnb_sc',
      sourceName: 'Concursos no Brasil — Santa Catarina',
      detailUrl: 'https://concursosnobrasil.com/concursos/sc/prefeitura-de-tubarao/',
      organization: 'Concurso Prefeitura de Tubarão - SC',
      statusHint: 'OPEN',
      salaryText: 'R$ 9.000,00',
    });

    expect(buildConcursoFingerprint(pci)).toBe(buildConcursoFingerprint(cnb));
    const { candidates, matchedCountBySource } = prefilterAndDeduplicate([pci, cnb]);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.sourceKeys).toEqual(['pci_sc', 'cnb_sc']);
    expect(candidates[0]?.statusHint).toBe('OPEN');
    expect(candidates[0]?.salaryText).toBe('R$ 9.000,00');
    expect(matchedCountBySource.get('pci_sc')).toBe(1);
    expect(matchedCountBySource.get('cnb_sc')).toBe(1);
  });
});

describe('detail page extraction & enrichment', () => {
  it('extracts clean text and direct edital PDF URL', () => {
    const html = `
      <html>
        <body>
          <nav>Menu</nav>
          <article>
            <h1>Concurso CIASC SC</h1>
            <p>Requisitos: Graduação em Sistemas de Informação ou Ciência da Computação.</p>
            <a href="/arquivos/edital-ciasc-2027.pdf">Baixar Edital Completo</a>
          </article>
          <script>console.log('ignore')</script>
        </body>
      </html>
    `;
    const extracted = extractDetailPageContent(html, 'https://www.pciconcursos.com.br/noticias/ciasc');
    expect(extracted.text).toContain('Sistemas de Informação');
    expect(extracted.text).not.toContain('console.log');
    expect(extracted.editalUrl).toBe('https://www.pciconcursos.com.br/arquivos/edital-ciasc-2027.pdf');
  });

  it('tracks detail fetch successes and failures per source', async () => {
    const { candidates } = prefilterAndDeduplicate([
      makeListing({ detailUrl: 'https://example.com/ok', organization: 'CIASC SC' }),
      makeListing({ detailUrl: 'https://example.com/fail', organization: 'TCE SC' }),
    ]);

    const fetchImpl = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith('/ok')) {
        return new Response('<article>Cargo Analista TI - Sistemas de Informação</article>', { status: 200 });
      }
      return new Response('Timeout', { status: 504 });
    });

    const stats = await enrichCandidatesWithDetailPages(candidates, { fetchImpl });
    expect(stats.fetchedBySource.get('pci_sc')).toBe(1);
    expect(stats.failedBySource.get('pci_sc')).toBe(1);
    expect(stats.failedUrls).toHaveLength(1);
  });
});
