# Chrome Note Clipper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the MVP Chrome MV3 extension described in `docs/superpowers/specs/2026-06-08-note-clipper-design.md`.

**Architecture:** Use a Chrome MV3 extension with a content script for text selection and page highlights, a side panel for annotation review/edit/export, a service worker for side-panel orchestration, and focused shared modules for data models, draft storage, template rendering, Markdown generation, article extraction, and file export. Keep business logic testable outside Chrome by wrapping Chrome APIs behind small adapters.

**Tech Stack:** TypeScript, Vite, Vitest, Chrome MV3 APIs, `chrome.sidePanel`, `chrome.storage.local`, IndexedDB for directory handles, File System Access API, `@mozilla/readability`, `turndown`. Use Node 20 or newer.

---

## File Structure

- `package.json`: scripts and dependencies.
- `tsconfig.json`: shared TypeScript config.
- `vite.config.ts`: multi-entry extension build.
- `vitest.config.ts`: unit test config.
- `index.html`: side panel HTML entry.
- `public/manifest.json`: Chrome MV3 manifest copied into `dist`.
- `src/shared/types.ts`: domain types.
- `src/shared/url.ts`: canonical URL and draft key helpers.
- `src/shared/template.ts`: filename/frontmatter template rendering.
- `src/shared/markdown.ts`: Markdown export generation.
- `src/shared/sanitize.ts`: filename and Markdown escaping helpers.
- `src/shared/storage.ts`: draft/settings repository wrapping `chrome.storage.local`.
- `src/shared/directoryHandleStore.ts`: IndexedDB store for File System Access directory handles.
- `src/shared/extraction.ts`: article extraction and fallback status.
- `src/background/serviceWorker.ts`: install/setup and side-panel opening bridge.
- `src/content/contentScript.ts`: selection trigger, message dispatch, highlight replay.
- `src/content/contentStyles.css`: trigger/highlight styles.
- `src/sidepanel/main.ts`: side panel bootstrapping.
- `src/sidepanel/sidePanelApp.ts`: DOM UI controller.
- `src/sidepanel/exporter.ts`: Markdown export to authorized directory.
- `tests/shared/*.test.ts`: pure module tests.
- `tests/fixtures/article.html`: article extraction fixture.

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vite.config.ts`
- Create: `vitest.config.ts`
- Create: `index.html`
- Create: `public/manifest.json`
- Create: `src/sidepanel/main.ts`
- Create: `src/background/serviceWorker.ts`
- Create: `src/content/contentScript.ts`
- Create: `src/content/contentStyles.css`

- [ ] **Step 1: Create package metadata and scripts**

Create `package.json`:

```json
{
  "name": "opc-note-plugin",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "vite build",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@mozilla/readability": "^0.6.0",
    "turndown": "^7.2.0"
  },
  "devDependencies": {
    "@types/chrome": "^0.0.306",
    "@types/turndown": "^5.0.5",
    "typescript": "^5.8.3",
    "vite": "^6.3.5",
    "vitest": "^4.1.8"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run: `npm install`

Expected: `package-lock.json` is created and install exits with code 0.

- [ ] **Step 3: Add TypeScript and test config**

Create `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "types": ["chrome", "vitest/globals"]
  },
  "include": ["src", "tests", "vite.config.ts", "vitest.config.ts"]
}
```

Create `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
```

- [ ] **Step 4: Add Vite extension build config**

Create `vite.config.ts`:

```ts
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    emptyOutDir: true,
    outDir: 'dist',
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'index.html'),
        contentScript: resolve(__dirname, 'src/content/contentScript.ts'),
        serviceWorker: resolve(__dirname, 'src/background/serviceWorker.ts'),
      },
      output: {
        entryFileNames: ({ name }) => {
          if (name === 'contentScript') return 'assets/contentScript.js';
          if (name === 'serviceWorker') return 'assets/serviceWorker.js';
          return 'assets/[name].js';
        },
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
```

- [ ] **Step 5: Add minimum extension entries**

Create `index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Note Clipper</title>
  </head>
  <body>
    <main id="app"></main>
    <script type="module" src="/src/sidepanel/main.ts"></script>
  </body>
</html>
```

Create `public/manifest.json`:

```json
{
  "manifest_version": 3,
  "name": "OPC Note Clipper",
  "version": "0.1.0",
  "description": "Annotate web articles and export notes to Obsidian Markdown.",
  "permissions": ["sidePanel", "storage", "activeTab", "scripting"],
  "host_permissions": ["<all_urls>"],
  "background": {
    "service_worker": "assets/serviceWorker.js",
    "type": "module"
  },
  "action": {
    "default_title": "Open Note Clipper"
  },
  "side_panel": {
    "default_path": "index.html"
  },
  "content_scripts": [
    {
      "matches": ["<all_urls>"],
      "js": ["assets/contentScript.js"],
      "css": ["assets/contentStyles.css"],
      "run_at": "document_idle"
    }
  ]
}
```

Create `src/sidepanel/main.ts`:

```ts
document.querySelector<HTMLDivElement>('#app')!.textContent = 'Note Clipper';
```

Create `src/background/serviceWorker.ts`:

```ts
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});
```

Create `src/content/contentScript.ts`:

```ts
console.info('[opc-note-clipper] content script loaded');
```

Create `src/content/contentStyles.css`:

```css
.opc-note-clipper-trigger {
  position: fixed;
  z-index: 2147483647;
}
```

- [ ] **Step 6: Verify scaffold**

Run: `npm run typecheck && npm run build`

Expected: both commands pass and `dist/manifest.json` exists. If Vite does not copy `public/manifest.json`, add `publicDir: 'public'` to `vite.config.ts` and rerun.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json tsconfig.json vite.config.ts vitest.config.ts index.html public src
git commit -m "build(extension): 初始化 Chrome MV3 插件工程" -m "AI: Codex"
```

## Task 2: Domain Types and URL Keys

**Files:**
- Create: `src/shared/types.ts`
- Create: `src/shared/url.ts`
- Test: `tests/shared/url.test.ts`

- [ ] **Step 1: Write URL key tests**

Create `tests/shared/url.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { getDraftKey, normalizeUrl } from '../../src/shared/url';

describe('normalizeUrl', () => {
  it('removes hash and common tracking params', () => {
    expect(normalizeUrl('https://example.com/a?utm_source=x&id=1#section')).toBe('https://example.com/a?id=1');
  });

  it('keeps path and meaningful query params', () => {
    expect(normalizeUrl('https://example.com/read?article=42&page=1')).toBe('https://example.com/read?article=42&page=1');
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
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- tests/shared/url.test.ts`

Expected: FAIL because `src/shared/url.ts` does not exist.

- [ ] **Step 3: Add shared types**

Create `src/shared/types.ts`:

```ts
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
```

- [ ] **Step 4: Implement URL helpers**

Create `src/shared/url.ts`:

```ts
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
```

- [ ] **Step 5: Run tests**

Run: `npm test -- tests/shared/url.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/shared/types.ts src/shared/url.ts tests/shared/url.test.ts
git commit -m "feat(note-clipper): 新增文章草稿 URL 键规则" -m "AI: Codex"
```

## Task 3: Template and Filename Rendering

**Files:**
- Create: `src/shared/sanitize.ts`
- Create: `src/shared/template.ts`
- Test: `tests/shared/template.test.ts`

- [ ] **Step 1: Write template tests**

Create `tests/shared/template.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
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
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- tests/shared/template.test.ts`

Expected: FAIL because modules do not exist.

- [ ] **Step 3: Implement sanitizing helpers**

Create `src/shared/sanitize.ts`:

```ts
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001F]/g;

export function sanitizeFileName(input: string): string {
  const cleaned = input.replace(ILLEGAL_FILENAME_CHARS, '-').replace(/\s+/g, ' ').trim();
  return cleaned.replace(/-+/g, '-').replace(/^\.+$/, 'untitled') || 'untitled';
}

export function escapeYamlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}
```

- [ ] **Step 4: Implement template rendering**

Create `src/shared/template.ts`:

```ts
import { escapeYamlString, sanitizeFileName } from './sanitize';

export interface TemplateVariables {
  title: string;
  date: string;
  domain: string;
  url: string;
}

export function renderTemplate(template: string, variables: TemplateVariables): string {
  return template.replace(/\{\{(title|date|domain|url)\}\}/g, (_, key: keyof TemplateVariables) => variables[key]);
}

export function renderFilenameTemplate(template: string, variables: TemplateVariables): string {
  const rendered = sanitizeFileName(renderTemplate(template, variables));
  return rendered.toLowerCase().endsWith('.md') ? rendered : `${rendered}.md`;
}

export function renderFrontmatterValue(value: string): string {
  return escapeYamlString(value);
}
```

- [ ] **Step 5: Run tests**

Run: `npm test -- tests/shared/template.test.ts`

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/shared/sanitize.ts src/shared/template.ts tests/shared/template.test.ts
git commit -m "feat(note-clipper): 新增导出模板渲染" -m "AI: Codex"
```

## Task 4: Markdown Generation

**Files:**
- Create: `src/shared/markdown.ts`
- Test: `tests/shared/markdown.test.ts`

- [ ] **Step 1: Write Markdown tests**

Create `tests/shared/markdown.test.ts`:

```ts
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

  it('merges default and draft tags', () => {
    const markdown = buildMarkdown(draft, settings, '2026-06-08');
    expect(markdown).toContain('tags: [webclip, reading]');
  });
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- tests/shared/markdown.test.ts`

Expected: FAIL because `src/shared/markdown.ts` does not exist.

- [ ] **Step 3: Implement Markdown generation**

Create `src/shared/markdown.ts`:

```ts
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
```

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/shared/markdown.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/markdown.ts tests/shared/markdown.test.ts
git commit -m "feat(note-clipper): 生成笔记优先的 Markdown" -m "AI: Codex"
```

## Task 5: Draft Storage Repository

**Files:**
- Create: `src/shared/storage.ts`
- Test: `tests/shared/storage.test.ts`

- [ ] **Step 1: Write storage repository tests**

Create `tests/shared/storage.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChromeDraftRepository } from '../../src/shared/storage';
import type { ArticleDraft } from '../../src/shared/types';

const draft: ArticleDraft = {
  key: 'draft:https://example.com/a',
  metadata: { title: 'A', url: 'https://example.com/a', domain: 'example.com' },
  tags: [],
  annotations: [],
  updatedAt: '2026-06-08T10:00:00.000Z',
};

describe('ChromeDraftRepository', () => {
  beforeEach(() => {
    const data = new Map<string, unknown>();
    globalThis.chrome = {
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: data.get(key) })),
          set: vi.fn(async (value: Record<string, unknown>) => {
            for (const [key, item] of Object.entries(value)) data.set(key, item);
          }),
          remove: vi.fn(async (key: string) => {
            data.delete(key);
          }),
        },
      },
    } as unknown as typeof chrome;
  });

  it('saves and loads drafts by key', async () => {
    const repo = new ChromeDraftRepository();
    await repo.saveDraft(draft);
    await expect(repo.loadDraft(draft.key)).resolves.toEqual(draft);
  });
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- tests/shared/storage.test.ts`

Expected: FAIL because `src/shared/storage.ts` does not exist.

- [ ] **Step 3: Implement repository**

Create `src/shared/storage.ts`:

```ts
import type { ArticleDraft, ExportSettings } from './types';

const SETTINGS_KEY = 'settings:export';

export class ChromeDraftRepository {
  async loadDraft(key: string): Promise<ArticleDraft | undefined> {
    const result = await chrome.storage.local.get(key);
    return result[key] as ArticleDraft | undefined;
  }

  async saveDraft(draft: ArticleDraft): Promise<void> {
    await chrome.storage.local.set({ [draft.key]: draft });
  }

  async deleteDraft(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  }

  async loadSettings(): Promise<ExportSettings> {
    const result = await chrome.storage.local.get(SETTINGS_KEY);
    return (
      (result[SETTINGS_KEY] as ExportSettings | undefined) ?? {
        filenameTemplate: '{{title}}.md',
        defaultTags: ['webclip'],
        frontmatterFields: ['title', 'source', 'site', 'created', 'tags'],
      }
    );
  }

  async saveSettings(settings: ExportSettings): Promise<void> {
    await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  }
}
```

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/shared/storage.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/storage.ts tests/shared/storage.test.ts
git commit -m "feat(note-clipper): 新增草稿本地存储仓储" -m "AI: Codex"
```

## Task 6: Article Extraction

**Files:**
- Create: `src/shared/extraction.ts`
- Create: `tests/fixtures/article.html`
- Test: `tests/shared/extraction.test.ts`

- [ ] **Step 1: Write extraction tests**

Create `tests/fixtures/article.html`:

```html
<!doctype html>
<html>
  <head>
    <title>Fixture Title</title>
    <link rel="canonical" href="https://example.com/fixture" />
  </head>
  <body>
    <nav>Navigation noise</nav>
    <article>
      <h1>Readable Article</h1>
      <p>This is the first meaningful paragraph in the article body.</p>
      <p>This is the second meaningful paragraph with enough text to pass the threshold.</p>
    </article>
  </body>
</html>
```

Create `tests/shared/extraction.test.ts`:

```ts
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

  it('marks weak extraction when text is too short', () => {
    document.body.innerHTML = '<article><p>Short.</p></article>';
    const result = extractArticleFromDocument(document, 'https://example.com/short', 50);
    expect(result.extraction.status).toBe('weak');
  });
});
```

- [ ] **Step 2: Run tests and confirm failure**

Run: `npm test -- tests/shared/extraction.test.ts`

Expected: FAIL because `src/shared/extraction.ts` does not exist.

- [ ] **Step 3: Implement extraction**

Create `src/shared/extraction.ts`:

```ts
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
  const canonicalUrl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;

  const title = parsed?.title || document.title || domain;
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
      extraction: { status: 'failed', markdown: '', textLength: 0, reason: 'Readability could not parse article content.' },
    };
  }

  if (textContent.length < minTextLength) {
    return {
      metadata,
      extraction: { status: 'weak', markdown, textLength: textContent.length, reason: 'Extracted article content is too short.' },
    };
  }

  return {
    metadata,
    extraction: { status: 'ready', markdown, textLength: textContent.length },
  };
}
```

- [ ] **Step 4: Run tests**

Run: `npm test -- tests/shared/extraction.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/extraction.ts tests/fixtures/article.html tests/shared/extraction.test.ts
git commit -m "feat(note-clipper): 新增网页正文提取" -m "AI: Codex"
```

## Task 7: Content Script Selection Trigger

**Files:**
- Modify: `src/content/contentScript.ts`
- Modify: `src/content/contentStyles.css`

- [ ] **Step 1: Replace content script with selection trigger**

Update `src/content/contentScript.ts`:

```ts
interface AnnotationSelectionMessage {
  type: 'annotation-selection';
  payload: {
    quote: string;
    url: string;
    title: string;
    prefix?: string;
    suffix?: string;
  };
}

const TRIGGER_ID = 'opc-note-clipper-trigger';

function removeTrigger(): void {
  document.getElementById(TRIGGER_ID)?.remove();
}

function getSelectionContext(selection: Selection): AnnotationSelectionMessage['payload'] | undefined {
  const quote = selection.toString().trim();
  if (!quote) return undefined;

  const range = selection.getRangeAt(0);
  const containerText = range.startContainer.textContent || '';
  const start = Math.max(0, range.startOffset - 60);
  const end = Math.min(containerText.length, range.endOffset + 60);

  return {
    quote,
    url: location.href,
    title: document.title,
    prefix: containerText.slice(start, range.startOffset),
    suffix: containerText.slice(range.endOffset, end),
  };
}

function showTrigger(selection: Selection): void {
  removeTrigger();
  if (selection.rangeCount === 0) return;

  const payload = getSelectionContext(selection);
  if (!payload) return;

  const rect = selection.getRangeAt(0).getBoundingClientRect();
  const button = document.createElement('button');
  button.id = TRIGGER_ID;
  button.className = 'opc-note-clipper-trigger';
  button.type = 'button';
  button.textContent = 'Annotate';
  button.style.left = `${Math.max(8, rect.left)}px`;
  button.style.top = `${Math.max(8, rect.bottom + 8)}px`;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => {
    const message: AnnotationSelectionMessage = { type: 'annotation-selection', payload };
    chrome.runtime.sendMessage(message);
    removeTrigger();
  });
  document.body.append(button);
}

document.addEventListener('selectionchange', () => {
  window.setTimeout(() => {
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed) {
      removeTrigger();
      return;
    }
    showTrigger(selection);
  }, 0);
});
```

- [ ] **Step 2: Style trigger**

Update `src/content/contentStyles.css`:

```css
.opc-note-clipper-trigger {
  position: fixed;
  z-index: 2147483647;
  border: 1px solid #222;
  border-radius: 6px;
  background: #111;
  color: #fff;
  font: 13px/1.2 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  padding: 6px 10px;
  cursor: pointer;
  box-shadow: 0 6px 18px rgb(0 0 0 / 18%);
}

.opc-note-clipper-highlight {
  background: #fff1a8;
  border-bottom: 2px solid #c49b00;
}
```

- [ ] **Step 3: Typecheck and build**

Run: `npm run typecheck && npm run build`

Expected: PASS.

- [ ] **Step 4: Manual browser check**

Load `dist` as an unpacked Chrome extension. Open a text-heavy article, select text, and verify an `Annotate` button appears near the selection. Click it and verify no console error appears.

- [ ] **Step 5: Commit**

```bash
git add src/content/contentScript.ts src/content/contentStyles.css
git commit -m "feat(note-clipper): 添加网页选区批注入口" -m "AI: Codex"
```

## Task 8: Side Panel Draft UI

**Files:**
- Modify: `src/background/serviceWorker.ts`
- Create: `src/sidepanel/sidePanelApp.ts`
- Modify: `src/sidepanel/main.ts`

- [ ] **Step 1: Forward selection message and open side panel**

Update `src/background/serviceWorker.ts`:

```ts
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'annotation-selection') return false;

  chrome.storage.local.set({ 'runtime:lastSelection': message.payload }).then(async () => {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab?.windowId) {
      await chrome.sidePanel.open({ windowId: activeTab.windowId });
    }
    sendResponse({ ok: true });
  });

  return true;
});
```

- [ ] **Step 2: Create side panel app controller**

Create `src/sidepanel/sidePanelApp.ts`:

```ts
import { getDraftKey } from '../shared/url';
import { ChromeDraftRepository } from '../shared/storage';
import type { Annotation, ArticleDraft } from '../shared/types';

interface SelectionPayload {
  quote: string;
  url: string;
  title: string;
  prefix?: string;
  suffix?: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createAnnotation(selection: SelectionPayload): Annotation {
  return {
    id: crypto.randomUUID(),
    quote: selection.quote,
    note: '',
    prefix: selection.prefix,
    suffix: selection.suffix,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
}

export class SidePanelApp {
  private draft?: ArticleDraft;

  constructor(
    private readonly root: HTMLElement,
    private readonly repository = new ChromeDraftRepository(),
  ) {}

  async mount(): Promise<void> {
    await this.consumeLastSelection();
    this.render();
  }

  private async consumeLastSelection(): Promise<void> {
    const result = await chrome.storage.local.get('runtime:lastSelection');
    const selection = result['runtime:lastSelection'] as SelectionPayload | undefined;
    if (!selection) return;

    const key = getDraftKey({ url: selection.url });
    const existing = await this.repository.loadDraft(key);
    const annotation = createAnnotation(selection);
    this.draft =
      existing ??
      {
        key,
        metadata: {
          title: selection.title,
          url: selection.url,
          domain: new URL(selection.url).hostname,
        },
        tags: [],
        annotations: [],
        updatedAt: nowIso(),
      };
    this.draft.annotations.push(annotation);
    this.draft.updatedAt = nowIso();
    await this.repository.saveDraft(this.draft);
    await chrome.storage.local.remove('runtime:lastSelection');
  }

  private render(): void {
    if (!this.draft) {
      this.root.innerHTML = '<section class="empty"><h1>Note Clipper</h1><p>Select text on a page to create an annotation.</p></section>';
      return;
    }

    this.root.innerHTML = `
      <section class="panel">
        <h1>${this.draft.metadata.title}</h1>
        <p class="source">${this.draft.metadata.url}</p>
        <h2>Annotations</h2>
        <div id="annotations"></div>
      </section>
    `;

    const list = this.root.querySelector<HTMLDivElement>('#annotations')!;
    for (const annotation of this.draft.annotations) {
      const item = document.createElement('article');
      item.className = 'annotation';
      item.innerHTML = `
        <blockquote></blockquote>
        <textarea aria-label="Annotation note"></textarea>
        <div class="actions">
          <button type="button" data-action="locate">Locate</button>
          <button type="button" data-action="delete">Delete</button>
        </div>
      `;
      item.querySelector('blockquote')!.textContent = annotation.quote;
      const textarea = item.querySelector('textarea')!;
      textarea.value = annotation.note;
      textarea.addEventListener('change', async () => {
        annotation.note = textarea.value;
        annotation.updatedAt = nowIso();
        this.draft!.updatedAt = nowIso();
        await this.repository.saveDraft(this.draft!);
      });
      item.querySelector('[data-action="delete"]')!.addEventListener('click', async () => {
        this.draft!.annotations = this.draft!.annotations.filter((candidate) => candidate.id !== annotation.id);
        this.draft!.updatedAt = nowIso();
        await this.repository.saveDraft(this.draft!);
        this.render();
      });
      list.append(item);
    }
  }
}
```

- [ ] **Step 3: Mount side panel app**

Update `src/sidepanel/main.ts`:

```ts
import { SidePanelApp } from './sidePanelApp';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('Missing #app root.');

const app = new SidePanelApp(root);
app.mount();
```

- [ ] **Step 4: Add basic side panel styles**

Update `index.html` to include inline base styles:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Note Clipper</title>
    <style>
      body { margin: 0; font: 14px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      .panel, .empty { padding: 16px; }
      h1 { font-size: 18px; margin: 0 0 8px; }
      h2 { font-size: 14px; margin: 18px 0 8px; }
      .source { color: #666; overflow-wrap: anywhere; }
      .annotation { border-top: 1px solid #ddd; padding: 12px 0; }
      blockquote { margin: 0 0 8px; padding-left: 10px; border-left: 3px solid #c49b00; color: #444; }
      textarea { width: 100%; min-height: 88px; box-sizing: border-box; resize: vertical; }
      .actions { display: flex; gap: 8px; margin-top: 8px; }
    </style>
  </head>
  <body>
    <main id="app"></main>
    <script type="module" src="/src/sidepanel/main.ts"></script>
  </body>
</html>
```

- [ ] **Step 5: Verify side panel flow**

Run: `npm run typecheck && npm run build`

Expected: PASS.

Manual check: load `dist`, select text on a page, click `Annotate`, and verify the side panel opens with the selected quote in the annotation list.

- [ ] **Step 6: Commit**

```bash
git add src/background/serviceWorker.ts src/sidepanel/sidePanelApp.ts src/sidepanel/main.ts index.html
git commit -m "feat(note-clipper): 在侧栏查看和编辑批注" -m "AI: Codex"
```

## Task 9: Export to Authorized Directory

**Files:**
- Create: `src/shared/directoryHandleStore.ts`
- Create: `src/sidepanel/exporter.ts`
- Modify: `src/sidepanel/sidePanelApp.ts`

- [ ] **Step 1: Implement directory handle store**

Create `src/shared/directoryHandleStore.ts`:

```ts
const DB_NAME = 'opc-note-clipper';
const STORE_NAME = 'handles';
const EXPORT_DIR_KEY = 'exportDirectory';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function saveExportDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, EXPORT_DIR_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadExportDirectoryHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await openDb();
  const handle = await new Promise<FileSystemDirectoryHandle | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(EXPORT_DIR_KEY);
    request.onsuccess = () => resolve(request.result as FileSystemDirectoryHandle | undefined);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return handle;
}
```

- [ ] **Step 2: Implement exporter**

Create `src/sidepanel/exporter.ts`:

```ts
import { buildMarkdown } from '../shared/markdown';
import { loadExportDirectoryHandle, saveExportDirectoryHandle } from '../shared/directoryHandleStore';
import { renderFilenameTemplate } from '../shared/template';
import type { ArticleDraft, ExportSettings } from '../shared/types';

async function ensureWritePermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  const options: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };
  if ((await handle.queryPermission(options)) === 'granted') return true;
  return (await handle.requestPermission(options)) === 'granted';
}

export async function chooseExportDirectory(): Promise<void> {
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await saveExportDirectoryHandle(handle);
}

export async function exportDraft(draft: ArticleDraft, settings: ExportSettings, createdDate: string): Promise<string> {
  const handle = await loadExportDirectoryHandle();
  if (!handle) throw new Error('Export directory is not configured.');
  if (!(await ensureWritePermission(handle))) throw new Error('Export directory write permission was not granted.');

  const filename = renderFilenameTemplate(settings.filenameTemplate, {
    title: draft.metadata.title,
    date: createdDate,
    domain: draft.metadata.domain,
    url: draft.metadata.url,
  });
  const markdown = buildMarkdown(draft, settings, createdDate);
  const fileHandle = await handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(markdown);
  await writable.close();
  return filename;
}
```

- [ ] **Step 3: Add export buttons to side panel**

Modify `src/sidepanel/sidePanelApp.ts` so `render()` adds:

```ts
const exportSection = document.createElement('section');
exportSection.className = 'export-actions';
exportSection.innerHTML = `
  <button type="button" data-action="choose-directory">Choose export directory</button>
  <button type="button" data-action="export">Export Markdown</button>
  <p class="export-status" aria-live="polite"></p>
`;
this.root.querySelector('.panel')!.append(exportSection);
```

Add imports:

```ts
import { chooseExportDirectory, exportDraft } from './exporter';
```

Add event handlers after appending `exportSection`:

```ts
const status = exportSection.querySelector<HTMLParagraphElement>('.export-status')!;
exportSection.querySelector('[data-action="choose-directory"]')!.addEventListener('click', async () => {
  try {
    await chooseExportDirectory();
    status.textContent = 'Export directory configured.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Directory selection failed.';
  }
});

exportSection.querySelector('[data-action="export"]')!.addEventListener('click', async () => {
  try {
    const settings = await this.repository.loadSettings();
    const filename = await exportDraft(this.draft!, settings, new Date().toISOString().slice(0, 10));
    this.draft!.lastExportedFileName = filename;
    await this.repository.saveDraft(this.draft!);
    status.textContent = `Exported ${filename}`;
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Export failed.';
  }
});
```

- [ ] **Step 4: Verify export**

Run: `npm run typecheck && npm run build`

Expected: PASS.

Manual check: load `dist`, create an annotation, choose a temporary folder as export directory, click Export Markdown, and verify an `.md` file appears with frontmatter, annotation, and original article fallback text.

- [ ] **Step 5: Commit**

```bash
git add src/shared/directoryHandleStore.ts src/sidepanel/exporter.ts src/sidepanel/sidePanelApp.ts
git commit -m "feat(note-clipper): 导出 Markdown 到授权目录" -m "AI: Codex"
```

## Task 10: Extraction Integration and Weak State

**Files:**
- Modify: `src/content/contentScript.ts`
- Modify: `src/background/serviceWorker.ts`
- Modify: `src/sidepanel/sidePanelApp.ts`

- [ ] **Step 1: Include extraction result in selection message**

Modify `src/content/contentScript.ts` to import extraction:

```ts
import { extractArticleFromDocument } from '../shared/extraction';
```

Add `extractionResult` to the click message:

```ts
const extractionResult = extractArticleFromDocument(document, location.href);
const message = { type: 'annotation-selection', payload: { ...payload, extractionResult } };
chrome.runtime.sendMessage(message);
```

- [ ] **Step 2: Persist extraction in side panel draft**

Modify `SelectionPayload` in `src/sidepanel/sidePanelApp.ts`:

```ts
import type { ExtractionResult } from '../shared/extraction';

interface SelectionPayload {
  quote: string;
  url: string;
  title: string;
  prefix?: string;
  suffix?: string;
  extractionResult?: ExtractionResult;
}
```

When creating a new draft, use extraction metadata:

```ts
const extracted = selection.extractionResult;
this.draft =
  existing ??
  {
    key,
    metadata: extracted?.metadata ?? {
      title: selection.title,
      url: selection.url,
      domain: new URL(selection.url).hostname,
    },
    tags: [],
    annotations: [],
    extraction: extracted?.extraction,
    updatedAt: nowIso(),
  };
```

If `existing` exists and has no extraction, set it:

```ts
if (selection.extractionResult && !this.draft.extraction) {
  this.draft.metadata = selection.extractionResult.metadata;
  this.draft.extraction = selection.extractionResult.extraction;
}
```

- [ ] **Step 3: Render weak extraction warning**

In `render()`, after the source paragraph, add:

```ts
if (this.draft.extraction?.status && this.draft.extraction.status !== 'ready') {
  const warning = document.createElement('p');
  warning.className = 'extraction-warning';
  warning.textContent = `Article extraction is ${this.draft.extraction.status}: ${this.draft.extraction.reason ?? 'fallback required before export.'}`;
  this.root.querySelector('.panel')!.append(warning);
}
```

- [ ] **Step 4: Verify extraction flow**

Run: `npm run typecheck && npm run build`

Expected: PASS.

Manual check: create an annotation on a normal article and verify the exported Markdown includes extracted article content. Create an annotation on a sparse page and verify a weak extraction warning appears.

- [ ] **Step 5: Commit**

```bash
git add src/content/contentScript.ts src/background/serviceWorker.ts src/sidepanel/sidePanelApp.ts
git commit -m "feat(note-clipper): 集成正文提取状态" -m "AI: Codex"
```

## Task 11: Highlight Replay and Locate

**Files:**
- Modify: `src/content/contentScript.ts`
- Modify: `src/sidepanel/sidePanelApp.ts`

- [ ] **Step 1: Add content-script highlight message handler**

Append to `src/content/contentScript.ts`:

```ts
function highlightQuote(quote: string): boolean {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent || '';
    const index = text.indexOf(quote);
    if (index === -1) continue;

    const range = document.createRange();
    range.setStart(node, index);
    range.setEnd(node, index + quote.length);
    const mark = document.createElement('mark');
    mark.className = 'opc-note-clipper-highlight';
    range.surroundContents(mark);
    mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return true;
  }
  return false;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== 'locate-annotation') return false;
  sendResponse({ found: highlightQuote(message.quote) });
  return false;
});
```

- [ ] **Step 2: Wire Locate action**

In `src/sidepanel/sidePanelApp.ts`, add this click handler to the existing Locate button:

```ts
item.querySelector('[data-action="locate"]')!.addEventListener('click', async () => {
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!activeTab?.id) return;
  await chrome.tabs.sendMessage(activeTab.id, { type: 'locate-annotation', quote: annotation.quote });
});
```

- [ ] **Step 3: Verify locate**

Run: `npm run typecheck && npm run build`

Expected: PASS.

Manual check: create an annotation, click Locate, and verify the source quote scrolls into view and is highlighted. If the quote is missing, verify the side panel stays usable.

- [ ] **Step 4: Commit**

```bash
git add src/content/contentScript.ts src/sidepanel/sidePanelApp.ts
git commit -m "feat(note-clipper): 支持批注定位和页面高亮" -m "AI: Codex"
```

## Task 12: Final Verification and README

**Files:**
- Create: `README.md`
- Modify: any files needed for verification fixes.

- [ ] **Step 1: Add README**

Create `README.md`:

```md
# OPC Note Plugin

Chrome MV3 extension for selecting article text, writing annotations in a side panel, and exporting notes plus original article content to Obsidian Markdown.

## Development

```bash
npm install
npm test
npm run typecheck
npm run build
```

Load `dist/` as an unpacked extension in Chrome.

## MVP Workflow

1. Open an article.
2. Select text.
3. Click `Annotate`.
4. Review or edit annotations in the side panel.
5. Choose an Obsidian export directory.
6. Export Markdown.
```

- [ ] **Step 2: Run full verification**

Run:

```bash
npm test
npm run typecheck
npm run build
```

Expected: all commands pass.

- [ ] **Step 3: Manual smoke test in Chrome**

Load `dist/` as an unpacked extension and verify:

- Selecting text shows the trigger.
- Clicking trigger opens side panel.
- Side panel shows the quote.
- Editing the note persists after closing/reopening the side panel.
- Locate scrolls/highlights the quote when possible.
- Export writes a Markdown file to an authorized folder.
- Markdown places `## My notes` before `## Original article`.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "docs(note-clipper): 添加插件开发和验证说明" -m "AI: Codex"
```

## Self-Review Notes

- Spec coverage: Tasks cover MV3 scaffold, content selection trigger, side panel annotation list, locate/edit/delete, autosave storage, directory export, template rendering, notes-first Markdown, article extraction, weak extraction warning, and README.
- Deliberate exclusions preserved: no full template language, no per-site rules, no local companion service, no cross-browser support, no inline annotation insertion into original Markdown.
- Risk to watch during implementation: `showDirectoryPicker()` and directory handle persistence must be manually validated in an extension page because unit tests will not prove browser permission behavior.
