import { Readability } from '@mozilla/readability';
import TurndownService from 'turndown';
import type { ArticleExtraction, ArticleMetadata } from './types';

export interface ExtractionResult {
  metadata: ArticleMetadata;
  extraction: ArticleExtraction;
}

export function extractArticleFromDocument(document: Document, url: string, minTextLength = 400): ExtractionResult {
  const cloned = document.cloneNode(true) as Document;
  const parsed = new Readability(cloned).parse();
  const domain = new URL(url).hostname;
  const canonicalUrl = document.querySelector<HTMLLinkElement>('link[rel~="canonical"]')?.href;

  const articleTitle =
    document.querySelector<HTMLElement>('article h1')?.textContent?.trim() ||
    document.querySelector<HTMLElement>('h1')?.textContent?.trim();
  const title = articleTitle || parsed?.title || document.title || domain;
  const textContent = parsed?.textContent?.trim() || '';
  const htmlContent = parsed?.content || '';
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  const markdown = htmlContent ? turndown.turndown(htmlContent).trim() : '';

  const metadata: ArticleMetadata = {
    title,
    url,
    canonicalUrl,
    domain,
    byline: parsed?.byline || undefined,
  };

  if (!parsed || !markdown) {
    return {
      metadata,
      extraction: {
        status: 'failed',
        markdown: '',
        textLength: 0,
        reason: 'Readability could not parse article content.',
      },
    };
  }

  if (textContent.length < minTextLength) {
    return {
      metadata,
      extraction: {
        status: 'weak',
        markdown,
        textLength: textContent.length,
        reason: 'Extracted article content is too short.',
      },
    };
  }

  return {
    metadata,
    extraction: { status: 'ready', markdown, textLength: textContent.length },
  };
}
