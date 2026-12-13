import { describe, expect, it } from 'vitest';
import { sanitizeCommentHtml } from '@/lib/sanitize-comment-html';

describe('sanitizeCommentHtml', () => {
  it('preserves safe formatting tags and unwraps unknown non-dangerous tags', () => {
    const html = '<section><p><strong>Buy</strong> on <em>dips</em> <mark>soon</mark></p></section>';
    const result = sanitizeCommentHtml(html);

    expect(result).toBe('<p><strong>Buy</strong> on <em>dips</em> soon</p>');
  });

  it('drops dangerous tags along with their contents', () => {
    const html = [
      '<p>Safe</p>',
      '<script>alert("xss")</script>',
      '<style>body { display: none; }</style>',
      '<iframe src="https://evil.example.com">fallback</iframe>',
      '<svg onload="alert(1)"><circle /></svg>',
      '<object data="evil.swf">obj</object>',
      '<embed src="evil.swf" />',
      '<math><mi>x</mi></math>',
    ].join('');

    const result = sanitizeCommentHtml(html);

    expect(result).toBe('<p>Safe</p>');
    expect(result).not.toContain('alert');
    expect(result).not.toContain('display: none');
    expect(result).not.toContain('fallback');
  });

  it('strips event handler and style attributes from allowed elements', () => {
    const html = '<div onclick="alert(1)" style="color:red"><p onmouseover="evil()">Note</p></div>';
    const result = sanitizeCommentHtml(html);

    expect(result).toBe('<div><p>Note</p></div>');
  });

  it('allows safe link protocols, enforces rel on _blank, and strips unsafe hrefs', () => {
    const safe = sanitizeCommentHtml(
      '<a href="https://example.com/report" title="Report" target="_blank">Read</a> '
      + '<a href="mailto:test@example.com">Email</a>',
    );
    expect(safe).toContain('href="https://example.com/report"');
    expect(safe).toContain('title="Report"');
    expect(safe).toContain('target="_blank"');
    expect(safe).toContain('rel="noopener noreferrer"');
    expect(safe).toContain('href="mailto:test@example.com"');

    const unsafe = sanitizeCommentHtml(
      '<a href="javascript:alert(1)">JS</a>'
      + '<a href="data:text/html,<script>alert(1)</script>">Data</a>'
      + '<a href="vbscript:msgbox(1)">VBS</a>',
    );
    expect(unsafe).not.toContain('href=');
    expect(unsafe).toContain('<a>JS</a>');
    expect(unsafe).toContain('<a>Data</a>');
    expect(unsafe).toContain('<a>VBS</a>');
  });

  it('converts pasted Markdown pipe tables with bold cells and escapes embedded HTML', () => {
    const markdown = [
      'Summary:',
      '| Ticker | Weight | Note |',
      '| --- | ---: | :--- |',
      '| **ITUB3** | 15% | <script>alert(1)</script>Safe |',
    ].join('\n');

    const result = sanitizeCommentHtml(markdown);

    expect(result).toContain('<table><thead><tr><th>Ticker</th><th>Weight</th><th>Note</th></tr></thead>');
    expect(result).toContain('<td><strong>ITUB3</strong></td>');
    expect(result).toContain('<td>&lt;script&gt;alert(1)&lt;/script&gt;Safe</td>');
    expect(result).not.toContain('<script>');
  });

  it('converts consistent 3+ column CSV into an HTML table with quote and HTML escaping', () => {
    const csv = [
      'Asset,Notes,Target',
      '"CDB Inter, 110%","Says ""hold""","<img onerror=alert(1)>"',
    ].join('\r\n');

    const result = sanitizeCommentHtml(csv);

    expect(result).toContain('<table><thead><tr><th>Asset</th><th>Notes</th><th>Target</th></tr></thead>');
    expect(result).toContain('<td>CDB Inter, 110%</td>');
    expect(result).toContain('<td>Says "hold"</td>');
    expect(result).toContain('<td>&lt;img onerror=alert(1)&gt;</td>');
    expect(result).not.toContain('<img');
  });

  it('leaves 2-column or uneven CSV text as plain content instead of a table', () => {
    const twoCol = 'Ticker,Price\nITUB3,30';
    const uneven = 'A,B,C\n1,2';

    expect(sanitizeCommentHtml(twoCol)).not.toContain('<table>');
    expect(sanitizeCommentHtml(uneven)).not.toContain('<table>');
  });
});
