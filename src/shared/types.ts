export type ExtractionStatus = 'ready' | 'weak' | 'failed';

export interface ArticleMetadata {
  title: string;
  url: string;
  canonicalUrl?: string;
  domain: string;
  byline?: string;
  publishedAt?: string;
}

export interface Annotation {
  id: string;
  quote: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  prefix?: string;
  suffix?: string;
}

export interface ArticleExtraction {
  status: ExtractionStatus;
  markdown: string;
  textLength: number;
  reason?: string;
}

export interface ArticleDraft {
  key: string;
  metadata: ArticleMetadata;
  tags: string[];
  annotations: Annotation[];
  extraction?: ArticleExtraction;
  lastExportedFileName?: string;
  updatedAt: string;
}

export interface ExportSettings {
  filenameTemplate: string;
  defaultTags: string[];
  frontmatterFields: Array<'title' | 'source' | 'site' | 'created' | 'tags'>;
}
