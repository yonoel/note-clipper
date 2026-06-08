import { describe, expect, it } from 'vitest';
import { sanitizeFileName } from '../../src/shared/sanitize';
import { renderFilenameTemplate, renderFrontmatterValue } from '../../src/shared/template';

const vars = {
  title: 'A/B: Test Article',
  date: '2026-06-08',
  domain: 'example.com',
  url: 'https://example.com/a',
};

describe('renderFilenameTemplate', () => {
  it('replaces MVP variables and sanitizes filename', () => {
    expect(renderFilenameTemplate('{{date}}-{{domain}}-{{title}}.md', vars)).toBe(
      '2026-06-08-example.com-A-B Test Article.md',
    );
  });

  it('appends .md when missing', () => {
    expect(renderFilenameTemplate('{{title}}', vars)).toBe('A-B Test Article.md');
  });
});

describe('renderFrontmatterValue', () => {
  it('escapes quotes for YAML strings', () => {
    expect(renderFrontmatterValue('He said "hello"')).toBe('"He said \\"hello\\""');
  });

  it('escapes line breaks for single-line YAML strings', () => {
    const rendered = renderFrontmatterValue('Line 1\n---\rLine 2');

    expect(rendered).toBe('"Line 1\\n---\\rLine 2"');
    expect(rendered).not.toContain('\n');
    expect(rendered).not.toContain('\r');
  });
});

describe('sanitizeFileName', () => {
  it('normalizes whitespace after removing illegal filename characters', () => {
    expect(sanitizeFileName('A / B')).toBe('A B');
  });
});
