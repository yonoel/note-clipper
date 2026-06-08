import { ChromeDraftRepository } from '../shared/storage';
import type { ExtractionResult } from '../shared/extraction';
import type { Annotation, ArticleDraft } from '../shared/types';
import { getDraftKey } from '../shared/url';
import { chooseExportDirectory, exportDraft } from './exporter';

const LAST_SELECTION_KEY = 'runtime:lastSelection';
const NOTE_SAVE_DELAY_MS = 300;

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

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isExtractionResult(value: unknown): value is ExtractionResult {
  if (!value || typeof value !== 'object') return false;

  const candidate = value as Partial<ExtractionResult>;
  const metadata = candidate.metadata;
  const extraction = candidate.extraction;
  if (!metadata || typeof metadata !== 'object' || !extraction || typeof extraction !== 'object') {
    return false;
  }

  const metadataCandidate = metadata as Partial<ExtractionResult['metadata']>;
  const extractionCandidate = extraction as Partial<ExtractionResult['extraction']>;
  const status = extractionCandidate.status;

  return (
    typeof metadataCandidate.title === 'string' &&
    typeof metadataCandidate.url === 'string' &&
    typeof metadataCandidate.domain === 'string' &&
    isOptionalString(metadataCandidate.canonicalUrl) &&
    isOptionalString(metadataCandidate.byline) &&
    isOptionalString(metadataCandidate.publishedAt) &&
    (status === 'ready' || status === 'weak' || status === 'failed') &&
    typeof extractionCandidate.markdown === 'string' &&
    typeof extractionCandidate.textLength === 'number' &&
    Number.isFinite(extractionCandidate.textLength) &&
    isOptionalString(extractionCandidate.reason)
  );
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
  if (
    typeof quote !== 'string' ||
    quote.length === 0 ||
    typeof url !== 'string' ||
    url.length === 0 ||
    typeof title !== 'string' ||
    (prefix !== undefined && typeof prefix !== 'string') ||
    (suffix !== undefined && typeof suffix !== 'string')
  ) {
    return undefined;
  }

  try {
    new URL(url);
    return {
      quote,
      url,
      title,
      prefix,
      suffix,
      extractionResult: isExtractionResult(extractionResult) ? extractionResult : undefined,
    };
  } catch {
    return undefined;
  }
}

export class SidePanelApp {
  private draft?: ArticleDraft;
  private statusMessage?: string;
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

    const key = getDraftKey({ url: selection.url });
    const existing = await this.repository.loadDraft(key);
    const annotation = createAnnotation(selection);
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

    if (extracted && !this.draft.extraction) {
      this.draft.metadata = extracted.metadata;
      this.draft.extraction = extracted.extraction;
    }

    this.draft.annotations.push(annotation);
    this.draft.updatedAt = nowIso();
    await this.repository.saveDraft(this.draft);
    await chrome.storage.local.remove(LAST_SELECTION_KEY);
    this.statusMessage = undefined;
    this.render();
  }

  private reportError(message: string, error: unknown): void {
    console.error(`[opc-note-clipper] ${message}`, error);
    this.statusMessage = message;
    this.render();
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
      <button type="button" data-action="choose-directory">Choose export directory</button>
      <button type="button" data-action="export">Export Markdown</button>
      <p class="export-status" aria-live="polite"></p>
    `;
    this.root.querySelector('.panel')!.append(exportSection);

    const status =
      exportSection.querySelector<HTMLParagraphElement>('.export-status')!;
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
          const settings = await this.repository.loadSettings();
          const filename = await exportDraft(
            draft,
            settings,
            new Date().toISOString().slice(0, 10),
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

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.dataset.action = 'delete';
    deleteButton.textContent = 'Delete';
    deleteButton.addEventListener('click', () => {
      void this.deleteAnnotation(annotation.id);
    });

    actions.append(locateButton, deleteButton);
    item.append(quote, textarea, actions);
    return item;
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
