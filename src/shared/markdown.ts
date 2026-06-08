import { renderFrontmatterValue } from './template';
import type { ArticleDraft, ExportSettings } from './types';

function uniqueTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

function annotationToMarkdown(quote: string, note: string): string {
  const quoted = quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `${quoted}\n\n${note.trim() || '_No note text._'}`;
}

export function buildMarkdown(draft: ArticleDraft, settings: ExportSettings, createdDate: string): string {
  const tags = uniqueTags([...settings.defaultTags, ...draft.tags]);
  const frontmatter = [
    '---',
    `title: ${renderFrontmatterValue(draft.metadata.title)}`,
    `source: ${renderFrontmatterValue(draft.metadata.url)}`,
    `site: ${renderFrontmatterValue(draft.metadata.domain)}`,
    `created: ${renderFrontmatterValue(createdDate)}`,
    `tags: [${tags.join(', ')}]`,
    '---',
  ];

  const notes =
    draft.annotations.length === 0
      ? '_No annotations yet._'
      : draft.annotations.map((annotation) => annotationToMarkdown(annotation.quote, annotation.note)).join('\n\n---\n\n');

  const original =
    draft.extraction?.status === 'ready' && draft.extraction.markdown.trim()
      ? draft.extraction.markdown.trim()
      : '_Original article extraction is unavailable._';

  return `${frontmatter.join('\n')}\n\n## My notes\n\n${notes}\n\n## Original article\n\n${original}\n`;
}
