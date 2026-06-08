import { describe, expect, it } from 'vitest';
import { buildMarkdown } from '../../src/shared/markdown';
import type { ArticleDraft, ExportSettings } from '../../src/shared/types';

const draft: ArticleDraft = {
  key: 'draft:https://example.com/a',
  metadata: {
    title: 'Test Article',
    url: 'https://example.com/a',
    domain: 'example.com',
  },
  tags: ['reading'],
  annotations: [
    {
      id: 'a1',
      quote: 'Important quote',
      note: 'My note',
      createdAt: '2026-06-08T10:00:00.000Z',
      updatedAt: '2026-06-08T10:00:00.000Z',
    },
  ],
  extraction: {
    status: 'ready',
    markdown: 'Original article body.',
    textLength: 22,
  },
  updatedAt: '2026-06-08T10:00:00.000Z',
};

const settings: ExportSettings = {
  filenameTemplate: '{{title}}.md',
  defaultTags: ['webclip'],
  frontmatterFields: ['title', 'source', 'site', 'created', 'tags'],
};

describe('buildMarkdown', () => {
  it('puts notes before original article', () => {
    const markdown = buildMarkdown(draft, settings, '2026-06-08');
    expect(markdown.indexOf('## My notes')).toBeLessThan(markdown.indexOf('## Original article'));
    expect(markdown).toContain('> Important quote');
    expect(markdown).toContain('My note');
    expect(markdown).toContain('Original article body.');
  });

  it('can render annotations only without an original article section', () => {
    const markdown = buildMarkdown(draft, settings, '2026-06-08', {
      annotationsOnly: true,
    });

    expect(markdown).toContain('## My notes');
    expect(markdown).toContain('> Important quote');
    expect(markdown).toContain('My note');
    expect(markdown).not.toContain('## Original article');
    expect(markdown).not.toContain('Original article body.');
  });

  it('merges default and draft tags', () => {
    const markdown = buildMarkdown(draft, settings, '2026-06-08');
    expect(markdown).toContain('tags: [webclip, reading]');
  });

  it('renders only configured frontmatter fields', () => {
    const markdown = buildMarkdown(
      draft,
      {
        ...settings,
        frontmatterFields: ['title', 'source', 'tags'],
      },
      '2026-06-08',
    );

    expect(markdown).toContain('title: "Test Article"');
    expect(markdown).toContain('source: "https://example.com/a"');
    expect(markdown).toContain('tags: [webclip, reading]');
    expect(markdown).not.toContain('site: ');
    expect(markdown).not.toContain('created: ');
  });

  it('quotes unsafe tags without raw newlines in the tags frontmatter line', () => {
    const markdown = buildMarkdown(
      {
        ...draft,
        tags: ['needs,comma', 'line\nbreak', 'quote"tag'],
      },
      {
        ...settings,
        defaultTags: ['webclip'],
      },
      '2026-06-08',
    );

    const tagsLine = markdown.split('\n').find((line) => line.startsWith('tags: '));
    expect(tagsLine).toBe('tags: [webclip, "needs,comma", "line\\nbreak", "quote\\"tag"]');
    expect(markdown).not.toContain('line\nbreak');
  });

  it('trims and dedupes duplicate whitespace tags', () => {
    const markdown = buildMarkdown(
      {
        ...draft,
        tags: [' reading ', 'ideas', 'ideas ', ' webclip '],
      },
      {
        ...settings,
        defaultTags: [' webclip ', 'reading'],
      },
      '2026-06-08',
    );

    expect(markdown).toContain('tags: [webclip, reading, ideas]');
  });
});
