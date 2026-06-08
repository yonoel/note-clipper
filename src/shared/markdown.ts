import { renderFrontmatterValue } from './template';
import type { ArticleDraft, ExportSettings } from './types';

export interface MarkdownBuildOptions {
  annotationsOnly?: boolean;
}

function uniqueTags(tags: string[]): string[] {
  return Array.from(new Set(tags.map((tag) => tag.trim()).filter(Boolean)));
}

function renderTagValue(tag: string): string {
  return /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(tag) ? tag : renderFrontmatterValue(tag);
}

function annotationToMarkdown(quote: string, note: string): string {
  const quoted = quote
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
  return `${quoted}\n\n${note.trim() || '_No note text._'}`;
}

export function buildMarkdown(
  draft: ArticleDraft,
  settings: ExportSettings,
  createdDate: string,
  options: MarkdownBuildOptions = {},
): string {
  const tags = uniqueTags([...settings.defaultTags, ...draft.tags]);
  const renderedTags = tags.map(renderTagValue);
  const frontmatterValues = {
    title: `title: ${renderFrontmatterValue(draft.metadata.title)}`,
    source: `source: ${renderFrontmatterValue(draft.metadata.url)}`,
    site: `site: ${renderFrontmatterValue(draft.metadata.domain)}`,
    created: `created: ${renderFrontmatterValue(createdDate)}`,
    tags: `tags: [${renderedTags.join(', ')}]`,
  };
  const frontmatter = [
    '---',
    ...settings.frontmatterFields.map((field) => frontmatterValues[field]),
    '---',
  ];

  const notes =
    draft.annotations.length === 0
      ? '_No annotations yet._'
      : draft.annotations.map((annotation) => annotationToMarkdown(annotation.quote, annotation.note)).join('\n\n---\n\n');

  if (options.annotationsOnly) {
    return `${frontmatter.join('\n')}\n\n## My notes\n\n${notes}\n`;
  }

  const original =
    draft.extraction?.status === 'ready' && draft.extraction.markdown.trim()
      ? draft.extraction.markdown.trim()
      : '_Original article extraction is unavailable._';

  return `${frontmatter.join('\n')}\n\n## My notes\n\n${notes}\n\n## Original article\n\n${original}\n`;
}
