import { describe, expect, it } from 'vitest';
import { getDraftKey, normalizeUrl } from '../../src/shared/url';

describe('normalizeUrl', () => {
  it('removes hash and common tracking params', () => {
    expect(normalizeUrl('https://example.com/a?utm_source=x&id=1#section')).toBe('https://example.com/a?id=1');
  });

  it('keeps path and meaningful query params', () => {
    expect(normalizeUrl('https://example.com/read?article=42&page=1')).toBe(
      'https://example.com/read?article=42&page=1',
    );
  });
});

describe('getDraftKey', () => {
  it('prefers canonical URL', () => {
    expect(getDraftKey({ url: 'https://example.com/a?x=1', canonicalUrl: 'https://example.com/canonical' })).toBe(
      'draft:https://example.com/canonical',
    );
  });

  it('falls back to normalized current URL', () => {
    expect(getDraftKey({ url: 'https://example.com/a?utm_campaign=x' })).toBe('draft:https://example.com/a');
  });
});
