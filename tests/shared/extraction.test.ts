import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractArticleFromDocument } from '../../src/shared/extraction';

describe('extractArticleFromDocument', () => {
  it('extracts readable article content', () => {
    document.documentElement.innerHTML = readFileSync(resolve('tests/fixtures/article.html'), 'utf8');
    const result = extractArticleFromDocument(document, 'https://example.com/fixture', 50);
    expect(result.metadata.title).toBe('Readable Article');
    expect(result.metadata.canonicalUrl).toBe('https://example.com/fixture');
    expect(result.extraction.status).toBe('ready');
    expect(result.extraction.markdown).toContain('first meaningful paragraph');
  });

  it('prefers article heading over earlier page heading', () => {
    document.body.innerHTML = `
      <header><h1>Site Header</h1></header>
      <article>
        <h1>Article Title</h1>
        <p>This article content is long enough to be parsed as readable content.</p>
      </article>
    `;

    const result = extractArticleFromDocument(document, 'https://example.com/article-title', 10);
    expect(result.metadata.title).toBe('Article Title');
  });

  it('marks weak extraction when text is too short', () => {
    document.body.innerHTML = '<article><p>Short.</p></article>';
    const result = extractArticleFromDocument(document, 'https://example.com/short', 50);
    expect(result.extraction.status).toBe('weak');
  });
});
