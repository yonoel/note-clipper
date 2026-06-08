import { ChromeDraftRepository, DEFAULT_EXPORT_SETTINGS } from '../shared/storage';
import type { ExtractionResult } from '../shared/extraction';
import type {
  Annotation,
  ArticleDraft,
  ArticleExtraction,
  ArticleMetadata,
  ExportSettings,
} from '../shared/types';
import { getDraftKey, normalizeUrl } from '../shared/url';
import { chooseExportDirectory, exportDraft } from './exporter';

const LAST_SELECTION_KEY = 'runtime:lastSelection';
const NOTE_SAVE_DELAY_MS = 300;
const MAX_QUOTE_LENGTH = 20_000;
const MAX_CONTEXT_LENGTH = 2_000;
const MAX_TITLE_LENGTH = 500;
const MAX_URL_LENGTH = 2_048;
const MAX_BYLINE_LENGTH = 300;
const MAX_PUBLISHED_AT_LENGTH = 100;
const MAX_REASON_LENGTH = 1_000;
const MAX_MARKDOWN_LENGTH = 1_000_000;
const MAX_LOCATE_QUOTE_LENGTH = 5_000;
const MAX_LOCATE_CONTEXT_LENGTH = 2_000;
const FRONTMATTER_FIELDS: ExportSettings['frontmatterFields'] = [
  'title',
  'source',
  'site',
  'created',
  'tags',
];

interface SelectionPayload {
  quote: string;
  url: string;
  title: string;
  prefix?: string;
  suffix?: string;
  extractionResult?: ExtractionResult;
}

function nowIso(): string {
  return new Date().toISOString();
}

function createAnnotation(selection: SelectionPayload): Annotation {
  const createdAt = nowIso();

  return {
    id: crypto.randomUUID(),
    quote: selection.quote,
    note: '',
    prefix: selection.prefix,
    suffix: selection.suffix,
    createdAt,
    updatedAt: createdAt,
  };
}

function parseUrl(value: unknown, maxLength = MAX_URL_LENGTH): URL | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength) {
    return undefined;
  }

  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function isStringWithin(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength;
}

function isOptionalStringWithin(value: unknown, maxLength: number): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value.length <= maxLength);
}

function urlsMatchSelection(metadataUrl: URL, selectionUrl: URL): boolean {
  return metadataUrl.href === selectionUrl.href || normalizeUrl(metadataUrl.href) === normalizeUrl(selectionUrl.href);
}

function normalizeExtractionResult(value: unknown, selectionUrl: URL): ExtractionResult | undefined {
  if (!value || typeof value !== 'object') return undefined;

  const candidate = value as Partial<ExtractionResult>;
  const metadata = candidate.metadata;
  const extraction = candidate.extraction;
  if (!metadata || typeof metadata !== 'object' || !extraction || typeof extraction !== 'object') {
    return undefined;
  }

  const metadataCandidate = metadata as Partial<ExtractionResult['metadata']>;
  const extractionCandidate = extraction as Partial<ExtractionResult['extraction']>;
  const status = extractionCandidate.status;
  const metadataUrl = parseUrl(metadataCandidate.url);
  const canonicalUrl = parseUrl(metadataCandidate.canonicalUrl);
  const hasInvalidCanonicalUrl = metadataCandidate.canonicalUrl !== undefined && !canonicalUrl;
  const sameOriginCanonicalUrl =
    canonicalUrl && canonicalUrl.origin === selectionUrl.origin ? canonicalUrl : undefined;
  if (
    !isStringWithin(metadataCandidate.title, MAX_TITLE_LENGTH) ||
    !metadataUrl ||
    !urlsMatchSelection(metadataUrl, selectionUrl) ||
    hasInvalidCanonicalUrl ||
    !isOptionalStringWithin(metadataCandidate.byline, MAX_BYLINE_LENGTH) ||
    !isOptionalStringWithin(metadataCandidate.publishedAt, MAX_PUBLISHED_AT_LENGTH) ||
    (status !== 'ready' && status !== 'weak' && status !== 'failed') ||
    typeof extractionCandidate.markdown !== 'string' ||
    extractionCandidate.markdown.length > MAX_MARKDOWN_LENGTH ||
    typeof extractionCandidate.textLength !== 'number' ||
    !Number.isFinite(extractionCandidate.textLength) ||
    extractionCandidate.textLength < 0 ||
    !isOptionalStringWithin(extractionCandidate.reason, MAX_REASON_LENGTH)
  ) {
    return undefined;
  }

  return {
    metadata: {
      title: metadataCandidate.title,
      url: metadataUrl.href,
      ...(sameOriginCanonicalUrl ? { canonicalUrl: sameOriginCanonicalUrl.href } : {}),
      domain: metadataUrl.hostname,
      ...(metadataCandidate.byline ? { byline: metadataCandidate.byline } : {}),
      ...(metadataCandidate.publishedAt ? { publishedAt: metadataCandidate.publishedAt } : {}),
    },
    extraction: {
      status,
      markdown: extractionCandidate.markdown,
      textLength: extractionCandidate.textLength,
      ...(extractionCandidate.reason ? { reason: extractionCandidate.reason } : {}),
    },
  };
}

function parseSelectionPayload(value: unknown): SelectionPayload | undefined {
  if (!value || typeof value !== 'object') return undefined;

  const candidate = value as Partial<SelectionPayload>;
  const quote = candidate.quote;
  const url = candidate.url;
  const title = candidate.title;
  const prefix = candidate.prefix;
  const suffix = candidate.suffix;
  const extractionResult = candidate.extractionResult;
  const selectionUrl = parseUrl(url);
  if (
    !isStringWithin(quote, MAX_QUOTE_LENGTH) ||
    !selectionUrl ||
    !isStringWithin(title, MAX_TITLE_LENGTH) ||
    !isOptionalStringWithin(prefix, MAX_CONTEXT_LENGTH) ||
    !isOptionalStringWithin(suffix, MAX_CONTEXT_LENGTH)
  ) {
    return undefined;
  }

  return {
    quote,
    url: selectionUrl.href,
    title,
    prefix,
    suffix,
    extractionResult: normalizeExtractionResult(extractionResult, selectionUrl),
  };
}

function backfillMetadata(existing: ArticleMetadata, extracted: ArticleMetadata): ArticleMetadata {
  return {
    ...existing,
    ...(existing.canonicalUrl || !extracted.canonicalUrl ? {} : { canonicalUrl: extracted.canonicalUrl }),
    ...(existing.byline || !extracted.byline ? {} : { byline: extracted.byline }),
    ...(existing.publishedAt || !extracted.publishedAt ? {} : { publishedAt: extracted.publishedAt }),
  };
}

function uniqueTags(primary: string[], secondary: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const tag of [...primary, ...secondary]) {
    if (seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

function mergeDrafts(primary: ArticleDraft, legacy: ArticleDraft): ArticleDraft {
  const existingAnnotationIds = new Set(primary.annotations.map((annotation) => annotation.id));
  const legacyAnnotations = legacy.annotations.filter(
    (annotation) => !existingAnnotationIds.has(annotation.id),
  );
  const extraction = primary.extraction ?? legacy.extraction;

  return {
    ...primary,
    metadata:
      primary.extraction || !legacy.extraction
        ? primary.metadata
        : backfillMetadata(primary.metadata, legacy.metadata),
    tags: uniqueTags(primary.tags, legacy.tags),
    annotations: [...primary.annotations, ...legacyAnnotations],
    ...(extraction ? { extraction } : { extraction: undefined }),
    lastExportedFileName: primary.lastExportedFileName ?? legacy.lastExportedFileName,
  };
}

function extractionPriority(extraction: ArticleExtraction | undefined): number {
  if (!extraction) return 0;
  if (extraction.status === 'failed') return 1;
  if (extraction.status === 'weak') return 2;
  return 3;
}

function shouldReplaceExtraction(
  existing: ArticleExtraction | undefined,
  incoming: ArticleExtraction,
): boolean {
  return extractionPriority(incoming) > extractionPriority(existing);
}

export class SidePanelApp {
  private draft?: ArticleDraft;
  private statusMessage?: string;
  private exportSettings: ExportSettings = DEFAULT_EXPORT_SETTINGS;
  private annotationsOnlyExport = false;
  private annotationsOnlyDraftKey?: string;
  private readonly noteSaveTimers = new Map<string, number>();
  private readonly handleStorageChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ): void => {
    if (areaName !== 'local') return;

    const selection = changes[LAST_SELECTION_KEY]?.newValue;
    if (!selection) return;

    void this.consumeSelection(selection).catch((error: unknown) => {
      this.reportError('Unable to add the latest annotation.', error);
    });
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly repository = new ChromeDraftRepository(),
  ) {}

  async mount(): Promise<void> {
    chrome.storage.onChanged.addListener(this.handleStorageChanged);

    try {
      this.exportSettings = await this.repository.loadSettings();
      await this.consumeLastSelection();
    } catch (error: unknown) {
      this.reportError('Unable to load the latest annotation.', error);
    }

    this.render();
  }

  unmount(): void {
    chrome.storage.onChanged.removeListener(this.handleStorageChanged);
    for (const timerId of this.noteSaveTimers.values()) {
      window.clearTimeout(timerId);
    }
    this.noteSaveTimers.clear();
  }

  private async consumeLastSelection(): Promise<void> {
    const result = await chrome.storage.local.get(LAST_SELECTION_KEY);
    const selection = result[LAST_SELECTION_KEY];
    if (!selection) return;

    await this.consumeSelection(selection);
  }

  private async consumeSelection(value: unknown): Promise<void> {
    const selection = parseSelectionPayload(value);
    if (!selection) {
      await chrome.storage.local.remove(LAST_SELECTION_KEY);
      throw new Error('Malformed annotation selection payload.');
    }

    const canonicalKey = getDraftKey({
      url: selection.url,
      canonicalUrl: selection.extractionResult?.metadata.canonicalUrl,
    });
    const urlKey = getDraftKey({ url: selection.url });
    const canonicalDraft = await this.repository.loadDraft(canonicalKey);
    const urlDraft = canonicalKey === urlKey ? undefined : await this.repository.loadDraft(urlKey);
    const existing =
      canonicalDraft && urlDraft
        ? mergeDrafts(canonicalDraft, urlDraft)
        : canonicalDraft ?? urlDraft;
    const migratedFromKey = urlDraft && canonicalKey !== urlKey ? urlKey : undefined;
    const annotation = createAnnotation(selection);
    const extracted = selection.extractionResult;

    this.draft =
      existing ??
      {
        key: canonicalKey,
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

    if (existing) {
      this.draft.key = canonicalKey;
    }

    if (this.annotationsOnlyDraftKey !== this.draft.key) {
      this.annotationsOnlyExport = false;
      this.annotationsOnlyDraftKey = undefined;
    }

    if (extracted && shouldReplaceExtraction(this.draft.extraction, extracted.extraction)) {
      this.draft.metadata = existing
        ? backfillMetadata(this.draft.metadata, extracted.metadata)
        : extracted.metadata;
      this.draft.extraction = extracted.extraction;
    }

    this.draft.annotations.push(annotation);
    this.draft.updatedAt = nowIso();
    await this.repository.saveDraft(this.draft);
    if (migratedFromKey) {
      await this.repository.deleteDraft(migratedFromKey);
    }
    await chrome.storage.local.remove(LAST_SELECTION_KEY);
    this.statusMessage = undefined;
    this.render();
  }

  private reportError(message: string, error: unknown): void {
    console.error(`[opc-note-clipper] ${message}`, error);
    this.statusMessage = message;
    this.render();
  }

  private updateExportSettings(
    nextSettings: ExportSettings,
    status?: HTMLElement,
  ): void {
    this.exportSettings = nextSettings;
    void this.repository.saveSettings(nextSettings).catch((error: unknown) => {
      console.error('[opc-note-clipper] Unable to save export settings.', error);
      if (status) status.textContent = 'Unable to save export settings.';
    });
  }

  private render(): void {
    this.root.replaceChildren();

    if (!this.draft) {
      const empty = document.createElement('section');
      empty.className = 'empty';

      const title = document.createElement('h1');
      title.textContent = 'Note Clipper';

      const description = document.createElement('p');
      description.textContent = 'Select text on a page to create an annotation.';

      if (this.statusMessage) {
        empty.append(this.createStatus());
      }

      empty.append(title, description);
      this.root.append(empty);
      return;
    }

    const panel = document.createElement('section');
    panel.className = 'panel';

    const title = document.createElement('h1');
    title.textContent = this.draft.metadata.title;

    const source = document.createElement('p');
    source.className = 'source';
    source.textContent = this.draft.metadata.url;

    const annotationsTitle = document.createElement('h2');
    annotationsTitle.textContent = 'Annotations';

    const list = document.createElement('div');
    list.id = 'annotations';

    if (this.statusMessage) {
      panel.append(this.createStatus());
    }

    panel.append(title, source);

    if (this.draft.extraction?.status && this.draft.extraction.status !== 'ready') {
      const warning = document.createElement('p');
      warning.className = 'extraction-warning';
      warning.textContent = `Article extraction is ${this.draft.extraction.status}: ${
        this.draft.extraction.reason ?? 'fallback required before export.'
      }`;
      panel.append(warning);
    }

    panel.append(annotationsTitle, list);
    this.root.append(panel);

    for (const annotation of this.draft.annotations) {
      list.append(this.createAnnotationItem(annotation));
    }

    const exportSection = document.createElement('section');
    exportSection.className = 'export-actions';
    exportSection.innerHTML = `
      <fieldset class="export-settings">
        <legend>Export settings</legend>
        <label>
          Filename template
          <input type="text" data-setting="filename-template" />
        </label>
        <label>
          Default tags
          <input type="text" data-setting="default-tags" />
        </label>
        <fieldset class="frontmatter-fields">
          <legend>Frontmatter fields</legend>
        </fieldset>
      </fieldset>
      <button type="button" data-action="choose-directory">Choose export directory</button>
      <label class="annotations-only-export" hidden>
        <input type="checkbox" data-action="annotations-only" />
        Export annotations only
      </label>
      <button type="button" data-action="export">Export Markdown</button>
      <p class="export-status" aria-live="polite"></p>
    `;
    this.root.querySelector('.panel')!.append(exportSection);

    const status =
      exportSection.querySelector<HTMLParagraphElement>('.export-status')!;
    const filenameTemplateInput = exportSection.querySelector<HTMLInputElement>(
      '[data-setting="filename-template"]',
    )!;
    const defaultTagsInput = exportSection.querySelector<HTMLInputElement>(
      '[data-setting="default-tags"]',
    )!;
    const frontmatterFields = exportSection.querySelector<HTMLFieldSetElement>(
      '.frontmatter-fields',
    )!;
    filenameTemplateInput.value = this.exportSettings.filenameTemplate;
    defaultTagsInput.value = this.exportSettings.defaultTags.join(', ');

    for (const field of FRONTMATTER_FIELDS) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.setting = 'frontmatter-field';
      checkbox.value = field;
      checkbox.checked = this.exportSettings.frontmatterFields.includes(field);
      label.append(checkbox, ` ${field}`);
      frontmatterFields.append(label);
    }

    const readSettings = (): ExportSettings => ({
      filenameTemplate:
        filenameTemplateInput.value.trim() || DEFAULT_EXPORT_SETTINGS.filenameTemplate,
      defaultTags: defaultTagsInput.value
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      frontmatterFields: FRONTMATTER_FIELDS.filter((field) =>
        Array.from(
          exportSection.querySelectorAll<HTMLInputElement>(
            '[data-setting="frontmatter-field"]',
          ),
        ).some((checkbox) => checkbox.value === field && checkbox.checked),
      ),
    });
    const handleSettingsChanged = (): void => {
      const nextSettings = readSettings();
      this.updateExportSettings(nextSettings, status);
      status.textContent = '';
    };
    filenameTemplateInput.addEventListener('input', handleSettingsChanged);
    defaultTagsInput.addEventListener('input', handleSettingsChanged);
    for (const checkbox of exportSection.querySelectorAll<HTMLInputElement>(
      '[data-setting="frontmatter-field"]',
    )) {
      checkbox.addEventListener('change', handleSettingsChanged);
    }

    const annotationsOnlyLabel = exportSection.querySelector<HTMLLabelElement>(
      '.annotations-only-export',
    )!;
    const annotationsOnlyCheckbox = exportSection.querySelector<HTMLInputElement>(
      '[data-action="annotations-only"]',
    )!;
    const requiresFallback =
      this.draft.extraction?.status !== undefined && this.draft.extraction.status !== 'ready';
    annotationsOnlyLabel.hidden = !requiresFallback;
    annotationsOnlyCheckbox.checked = this.annotationsOnlyExport && this.annotationsOnlyDraftKey === this.draft.key;
    annotationsOnlyCheckbox.addEventListener('change', () => {
      this.annotationsOnlyExport = annotationsOnlyCheckbox.checked;
      this.annotationsOnlyDraftKey = annotationsOnlyCheckbox.checked ? this.draft?.key : undefined;
      status.textContent = '';
    });

    exportSection
      .querySelector('[data-action="choose-directory"]')!
      .addEventListener('click', async () => {
        try {
          await chooseExportDirectory();
          status.textContent = 'Export directory configured.';
        } catch (error: unknown) {
          status.textContent =
            error instanceof Error ? error.message : 'Directory selection failed.';
        }
      });

    exportSection
      .querySelector('[data-action="export"]')!
      .addEventListener('click', async () => {
        try {
          const draft = this.draft!;
          const annotationsOnly =
            requiresFallback &&
            this.annotationsOnlyExport &&
            this.annotationsOnlyDraftKey === draft.key;
          if (requiresFallback && !annotationsOnly) {
            status.textContent = `Article extraction is ${draft.extraction!.status}. Enable annotations-only export to continue.`;
            return;
          }
          await this.flushPendingNoteSaves();
          const filename = await exportDraft(
            draft,
            this.exportSettings,
            new Date().toISOString().slice(0, 10),
            { annotationsOnly },
          );
          const latestDraft = await this.repository.loadDraft(draft.key);
          if (latestDraft) {
            latestDraft.lastExportedFileName = filename;
            await this.repository.saveDraft(latestDraft);
          }
          status.textContent = `Exported ${filename}`;
        } catch (error: unknown) {
          status.textContent =
            error instanceof Error ? error.message : 'Export failed.';
        }
      });
  }

  private createStatus(): HTMLElement {
    const status = document.createElement('p');
    status.className = 'status';
    status.setAttribute('role', 'status');
    status.textContent = this.statusMessage ?? '';
    return status;
  }

  private createAnnotationItem(annotation: Annotation): HTMLElement {
    const item = document.createElement('article');
    item.className = 'annotation';

    const quote = document.createElement('blockquote');
    quote.textContent = annotation.quote;

    const textarea = document.createElement('textarea');
    textarea.setAttribute('aria-label', 'Annotation note');
    textarea.value = annotation.note;
    textarea.addEventListener('input', () => {
      annotation.note = textarea.value;
      annotation.updatedAt = nowIso();
      if (this.draft) this.draft.updatedAt = nowIso();

      const existingTimer = this.noteSaveTimers.get(annotation.id);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }

      const timerId = window.setTimeout(() => {
        this.noteSaveTimers.delete(annotation.id);
        void this.saveAnnotationNote(annotation.id, textarea.value);
      }, NOTE_SAVE_DELAY_MS);
      this.noteSaveTimers.set(annotation.id, timerId);
    });

    const actions = document.createElement('div');
    actions.className = 'actions';

    const locateButton = document.createElement('button');
    locateButton.type = 'button';
    locateButton.dataset.action = 'locate';
    locateButton.textContent = 'Locate';

    const locateStatus = document.createElement('p');
    locateStatus.className = 'annotation-status';
    locateStatus.setAttribute('role', 'status');
    locateStatus.setAttribute('aria-live', 'polite');

    locateButton.addEventListener('click', () => {
      void this.locateAnnotation(annotation, locateStatus);
    });

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.textContent = 'Delete';
    deleteButton.addEventListener('click', () => {
      void this.deleteAnnotation(annotation.id);
    });

    actions.append(locateButton, deleteButton);
    item.append(quote, textarea, actions, locateStatus);
    return item;
  }

  private async locateAnnotation(annotation: Annotation, status: HTMLElement): Promise<void> {
    try {
      if (
        annotation.quote.length > MAX_LOCATE_QUOTE_LENGTH ||
        (annotation.prefix !== undefined && annotation.prefix.length > MAX_LOCATE_CONTEXT_LENGTH) ||
        (annotation.suffix !== undefined && annotation.suffix.length > MAX_LOCATE_CONTEXT_LENGTH)
      ) {
        status.textContent = 'Annotation locate payload is too large to send safely.';
        return;
      }

      status.textContent = 'Locating annotation...';
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (typeof activeTab?.id !== 'number') {
        status.textContent = 'No active tab is available to locate this annotation.';
        return;
      }

      const message = {
        type: 'locate-annotation',
        quote: annotation.quote,
        ...(annotation.prefix ? { prefix: annotation.prefix } : {}),
        ...(annotation.suffix ? { suffix: annotation.suffix } : {}),
      };
      const response = await chrome.tabs.sendMessage(activeTab.id, message);
      status.textContent =
        response && typeof response === 'object' && (response as { found?: unknown }).found === true
          ? 'Annotation located on the active page.'
          : 'Quote not found on the active page.';
    } catch (error: unknown) {
      console.error('[opc-note-clipper] Unable to locate the annotation.', error);
      status.textContent = 'Unable to locate the annotation on the active page.';
    }
  }

  private async saveAnnotationNote(annotationId: string, note: string): Promise<void> {
    try {
      const annotation = this.draft?.annotations.find(
        (candidate) => candidate.id === annotationId,
      );
      if (!this.draft || !annotation) return;

      annotation.note = note;
      annotation.updatedAt = nowIso();
      this.draft.updatedAt = nowIso();
      await this.repository.saveDraft(this.draft);
      this.statusMessage = undefined;
    } catch (error: unknown) {
      this.reportError('Unable to save the annotation note.', error);
    }
  }

  private async flushPendingNoteSaves(): Promise<void> {
    if (!this.draft || this.noteSaveTimers.size === 0) return;

    for (const timerId of this.noteSaveTimers.values()) {
      window.clearTimeout(timerId);
    }
    this.noteSaveTimers.clear();
    await this.repository.saveDraft(this.draft);
  }

  private async deleteAnnotation(annotationId: string): Promise<void> {
    try {
      const timerId = this.noteSaveTimers.get(annotationId);
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        this.noteSaveTimers.delete(annotationId);
      }

      this.draft!.annotations = this.draft!.annotations.filter(
        (candidate) => candidate.id !== annotationId,
      );
      this.draft!.updatedAt = nowIso();
      await this.repository.saveDraft(this.draft!);
      this.statusMessage = undefined;
      this.render();
    } catch (error: unknown) {
      this.reportError('Unable to delete the annotation.', error);
    }
  }
}
