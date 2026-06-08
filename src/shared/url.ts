const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
]);

export function normalizeUrl(input: string): string {
  const url = new URL(input);
  url.hash = '';

  for (const key of Array.from(url.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }

  url.searchParams.sort();
  return url.toString().replace(/\?$/, '');
}

export function getDraftKey(input: { url: string; canonicalUrl?: string }): string {
  return `draft:${normalizeUrl(input.canonicalUrl || input.url)}`;
}
