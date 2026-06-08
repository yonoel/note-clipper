import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chooseExportDirectory, exportDraft } from '../src/sidepanel/exporter';
import { SidePanelApp } from '../src/sidepanel/sidePanelApp';
import type { ArticleDraft } from '../src/shared/types';
import { getDraftKey } from '../src/shared/url';

vi.mock('../src/sidepanel/exporter', () => ({
  chooseExportDirectory: vi.fn(),
  exportDraft: vi.fn(),
}));

type StorageChange = chrome.storage.StorageChange;

const runtimeKey = 'runtime:lastSelection';

const selection = {
  quote: 'Selected text',
  url: 'https://example.com/article?utm_source=test',
  title: 'Example Article',
  prefix: 'Before',
  suffix: 'After',
};

const readyExtractionResult = {
  metadata: {
    title: 'Extracted Title',
    url: selection.url,
    canonicalUrl: 'https://example.com/canonical-article',
    domain: 'example.com',
    byline: 'Example Author',
  },
  extraction: {
    status: 'ready',
    markdown: '# Extracted Title\n\nExtracted article body.',
    textLength: 900,
  },
};

const weakExtractionResult = {
  metadata: {
    title: 'Weak Extracted Title',
    url: selection.url,
    domain: 'example.com',
  },
  extraction: {
    status: 'weak',
    markdown: 'Short page.',
    textLength: 11,
    reason: 'Extracted article content is too short.',
  },
};

const failedExtractionResult = {
  metadata: {
    title: 'Failed Extracted Title',
    url: selection.url,
    domain: 'example.com',
  },
  extraction: {
    status: 'failed',
    markdown: '',
    textLength: 0,
    reason: 'Article extraction failed.',
  },
};

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function cloneStorageValue<T>(value: T): T {
  return value === undefined ? value : structuredClone(value);
}

function setupChromeStorage(
  initialData: Record<string, unknown> = {},
  tabs: Partial<typeof chrome.tabs> = {},
) {
  const data = new Map<string, unknown>(
    Object.entries(initialData).map(([key, value]) => [key, cloneStorageValue(value)]),
  );
  const listeners = new Set<
    (changes: Record<string, StorageChange>, areaName: string) => void
  >();

  globalThis.chrome = {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({
          [key]: cloneStorageValue(data.get(key)),
        })),
        set: vi.fn(async (value: Record<string, unknown>) => {
          const changes: Record<string, StorageChange> = {};
          for (const [key, newValue] of Object.entries(value)) {
            const oldValue = data.get(key);
            const storedValue = cloneStorageValue(newValue);
            changes[key] = {
              oldValue: cloneStorageValue(oldValue),
              newValue: cloneStorageValue(storedValue),
            };
            data.set(key, storedValue);
          }
          for (const listener of listeners) listener(changes, 'local');
        }),
        remove: vi.fn(async (key: string) => {
          const oldValue = data.get(key);
          data.delete(key);
          for (const listener of listeners) {
            listener({ [key]: { oldValue: cloneStorageValue(oldValue) } }, 'local');
          }
        }),
      },
      onChanged: {
        addListener: vi.fn((listener) => {
          listeners.add(listener);
        }),
        removeListener: vi.fn((listener) => {
          listeners.delete(listener);
        }),
      },
    },
    tabs: {
      query: vi.fn(async () => []),
      sendMessage: vi.fn(),
      ...tabs,
    },
  } as unknown as typeof chrome;

  return { data, listeners };
}

function getSavedDraft(data: Map<string, unknown>, url = selection.url): ArticleDraft {
  const draft = data.get(getDraftKey({ url }));
  if (!draft) throw new Error('Expected draft to be saved.');
  return cloneStorageValue(draft) as ArticleDraft;
}

function getSavedDraftByKey(data: Map<string, unknown>, key: string): ArticleDraft {
  const draft = data.get(key);
  if (!draft) throw new Error(`Expected draft ${key} to be saved.`);
  return cloneStorageValue(draft) as ArticleDraft;
}

describe('SidePanelApp', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(chooseExportDirectory).mockReset();
    vi.mocked(exportDraft).mockReset();
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000001')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000002')
      .mockReturnValueOnce('00000000-0000-4000-8000-000000000003');
    document.body.innerHTML = '<main id="app"></main>';
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, 'chrome');
  });

  it('consumes last selection, creates a draft annotation, and removes runtime key', async () => {
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraft(data);
    expect(draft.metadata).toMatchObject({
      title: selection.title,
      url: selection.url,
      domain: 'example.com',
    });
    expect(draft.annotations).toHaveLength(1);
    expect(draft.annotations[0]).toMatchObject({
      id: '00000000-0000-4000-8000-000000000001',
      quote: selection.quote,
      note: '',
      prefix: selection.prefix,
      suffix: selection.suffix,
    });
    expect(data.has(runtimeKey)).toBe(false);
    expect(root.querySelector('blockquote')?.textContent).toBe(selection.quote);
  });

  it('persists valid extraction metadata and content on a new canonical-key draft', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: readyExtractionResult,
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const canonicalKey = getDraftKey({
      url: selection.url,
      canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
    });
    const urlKey = getDraftKey({ url: selection.url });
    const draft = getSavedDraftByKey(data, canonicalKey);
    expect(draft.key).toBe(canonicalKey);
    expect(draft.metadata).toEqual(readyExtractionResult.metadata);
    expect(draft.extraction).toEqual(readyExtractionResult.extraction);
    expect(data.has(urlKey)).toBe(false);
  });

  it('migrates an existing URL-key draft to the canonical key without losing data', async () => {
    const existingDraft: ArticleDraft = {
      key: getDraftKey({ url: selection.url }),
      metadata: {
        title: 'Original Title',
        url: selection.url,
        domain: 'example.com',
        canonicalUrl: 'https://example.com/legacy-canonical',
      },
      tags: ['kept'],
      annotations: [
        {
          id: 'existing',
          quote: 'Existing quote',
          note: 'Existing note',
          createdAt: '2026-06-08T10:00:00.000Z',
          updatedAt: '2026-06-08T10:00:00.000Z',
        },
      ],
      lastExportedFileName: 'Existing Article.md',
      updatedAt: '2026-06-08T10:00:00.000Z',
    };
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: readyExtractionResult,
      },
      [existingDraft.key]: existingDraft,
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const canonicalKey = getDraftKey({
      url: selection.url,
      canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
    });
    const draft = getSavedDraftByKey(data, canonicalKey);
    expect(draft.key).toBe(canonicalKey);
    expect(data.has(existingDraft.key)).toBe(false);
    expect(draft.metadata).toEqual({
      title: 'Original Title',
      url: selection.url,
      domain: 'example.com',
      canonicalUrl: 'https://example.com/legacy-canonical',
      byline: 'Example Author',
    });
    expect(draft.extraction).toEqual(readyExtractionResult.extraction);
    expect(draft.lastExportedFileName).toBe('Existing Article.md');
    expect(draft.tags).toEqual(['kept']);
    expect(draft.annotations).toHaveLength(2);
    expect(draft.annotations[0]).toMatchObject({
      id: 'existing',
      quote: 'Existing quote',
      note: 'Existing note',
    });
    expect(draft.annotations[1]).toMatchObject({
      quote: selection.quote,
      note: '',
    });
  });

  it('backfills extraction without overwriting existing title url or domain', async () => {
    const existingDraft: ArticleDraft = {
      key: getDraftKey({
        url: selection.url,
        canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
      }),
      metadata: {
        title: 'User Edited Title',
        url: selection.url,
        domain: 'saved.example.com',
      },
      tags: [],
      annotations: [],
      updatedAt: '2026-06-08T10:00:00.000Z',
    };
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: readyExtractionResult,
      },
      [existingDraft.key]: existingDraft,
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraftByKey(data, existingDraft.key);
    expect(draft.metadata).toEqual({
      title: 'User Edited Title',
      url: selection.url,
      domain: 'saved.example.com',
      canonicalUrl: 'https://example.com/canonical-article',
      byline: 'Example Author',
    });
    expect(draft.extraction).toEqual(readyExtractionResult.extraction);
    expect(draft.annotations).toHaveLength(1);
  });

  it('merges URL-key draft into canonical draft and prefers current ready extraction', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    const canonicalKey = getDraftKey({
      url: selection.url,
      canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
    });
    const urlKey = getDraftKey({ url: selection.url });
    const canonicalDraft: ArticleDraft = {
      key: canonicalKey,
      metadata: {
        title: 'Canonical Title',
        url: readyExtractionResult.metadata.canonicalUrl!,
        domain: 'example.com',
        canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
      },
      tags: ['canonical', 'shared'],
      annotations: [
        {
          id: 'canonical-annotation',
          quote: 'Canonical quote',
          note: 'Canonical note',
          createdAt: '2026-06-08T09:00:00.000Z',
          updatedAt: '2026-06-08T09:00:00.000Z',
        },
        {
          id: 'duplicate',
          quote: 'Canonical duplicate wins',
          note: 'Canonical duplicate note',
          createdAt: '2026-06-08T09:01:00.000Z',
          updatedAt: '2026-06-08T09:01:00.000Z',
        },
      ],
      updatedAt: '2026-06-08T09:00:00.000Z',
    };
    const urlDraft: ArticleDraft = {
      key: urlKey,
      metadata: {
        title: 'URL Title',
        url: selection.url,
        domain: 'example.com',
        byline: 'URL Author',
      },
      tags: ['shared', 'legacy'],
      annotations: [
        {
          id: 'legacy-annotation',
          quote: 'Legacy quote',
          note: 'Legacy note',
          createdAt: '2026-06-08T10:00:00.000Z',
          updatedAt: '2026-06-08T10:00:00.000Z',
        },
        {
          id: 'duplicate',
          quote: 'Legacy duplicate ignored',
          note: 'Legacy duplicate note',
          createdAt: '2026-06-08T10:01:00.000Z',
          updatedAt: '2026-06-08T10:01:00.000Z',
        },
      ],
      extraction: {
        status: 'weak',
        markdown: 'Legacy extraction.',
        textLength: 18,
        reason: 'Legacy weak extraction.',
      },
      lastExportedFileName: 'Legacy Export.md',
      updatedAt: '2026-06-08T10:00:00.000Z',
    };
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: readyExtractionResult,
      },
      [canonicalKey]: canonicalDraft,
      [urlKey]: urlDraft,
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraftByKey(data, canonicalKey);
    expect(data.has(urlKey)).toBe(false);
    expect(draft.metadata).toEqual({
      title: 'Canonical Title',
      url: readyExtractionResult.metadata.canonicalUrl,
      domain: 'example.com',
      canonicalUrl: readyExtractionResult.metadata.canonicalUrl,
      byline: 'URL Author',
    });
    expect(draft.tags).toEqual(['canonical', 'shared', 'legacy']);
    expect(draft.annotations.map((annotation) => annotation.id)).toEqual([
      'canonical-annotation',
      'duplicate',
      'legacy-annotation',
      '00000000-0000-4000-8000-000000000001',
    ]);
    expect(draft.annotations.find((annotation) => annotation.id === 'duplicate')?.quote).toBe(
      'Canonical duplicate wins',
    );
    expect(draft.extraction).toEqual(readyExtractionResult.extraction);
    expect(draft.lastExportedFileName).toBe('Legacy Export.md');
    expect(draft.updatedAt).toBe('2026-06-08T12:00:00.000Z');
    expect(root.querySelector('.extraction-warning')).toBeNull();

    vi.mocked(exportDraft).mockResolvedValueOnce('Canonical Title.md');
    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    expect(exportDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        extraction: expect.objectContaining({ status: 'ready' }),
      }),
      expect.objectContaining({ filenameTemplate: '{{title}}.md' }),
      '2026-06-08',
      { annotationsOnly: false },
    );
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Exported Canonical Title.md',
    );
  });

  it('ignores malformed extraction payloads while consuming the annotation', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: {
          metadata: {
            title: 'Bad Extract',
            url: selection.url,
            domain: 'example.com',
          },
          extraction: {
            status: 'unexpected',
            markdown: 12,
            textLength: 'long',
          },
        },
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraft(data);
    expect(draft.annotations).toHaveLength(1);
    expect(draft.extraction).toBeUndefined();
    expect(draft.metadata).toMatchObject({
      title: selection.title,
      url: selection.url,
      domain: 'example.com',
    });
  });

  it('renders a warning when extraction is weak', async () => {
    setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: weakExtractionResult,
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    expect(root.querySelector('.extraction-warning')?.textContent).toBe(
      'Article extraction is weak: Extracted article content is too short.',
    );
  });

  it('blocks weak extraction export until annotations-only fallback is enabled', async () => {
    setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: weakExtractionResult,
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();

    expect(exportDraft).not.toHaveBeenCalled();
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Article extraction is weak. Enable annotations-only export to continue.',
    );

    root.querySelector<HTMLInputElement>('[data-action="annotations-only"]')!.checked = true;
    root
      .querySelector<HTMLInputElement>('[data-action="annotations-only"]')!
      .dispatchEvent(new Event('change', { bubbles: true }));
    vi.mocked(exportDraft).mockResolvedValueOnce('Example Article.md');

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    expect(exportDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        extraction: expect.objectContaining({ status: 'weak' }),
      }),
      expect.objectContaining({ filenameTemplate: '{{title}}.md' }),
      expect.any(String),
      { annotationsOnly: true },
    );
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Exported Example Article.md',
    );
  });

  it('blocks failed extraction export until annotations-only fallback is enabled', async () => {
    setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: failedExtractionResult,
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();

    expect(exportDraft).not.toHaveBeenCalled();
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Article extraction is failed. Enable annotations-only export to continue.',
    );

    root.querySelector<HTMLInputElement>('[data-action="annotations-only"]')!.checked = true;
    root
      .querySelector<HTMLInputElement>('[data-action="annotations-only"]')!
      .dispatchEvent(new Event('change', { bubbles: true }));
    vi.mocked(exportDraft).mockResolvedValueOnce('Failed Article.md');

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    expect(exportDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        extraction: expect.objectContaining({ status: 'failed' }),
      }),
      expect.objectContaining({ filenameTemplate: '{{title}}.md' }),
      expect.any(String),
      { annotationsOnly: true },
    );
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Exported Failed Article.md',
    );
  });

  it('appends a new annotation when mounted app receives last selection changes', async () => {
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    await chrome.storage.local.set({
      [runtimeKey]: {
        ...selection,
        quote: 'Second selected text',
      },
    });
    await flushPromises();

    const draft = getSavedDraft(data);
    expect(draft.annotations.map((annotation) => annotation.quote)).toEqual([
      selection.quote,
      'Second selected text',
    ]);
    expect(data.has(runtimeKey)).toBe(false);
    expect(root.querySelectorAll('.annotation')).toHaveLength(2);
  });

  it('persists note input after typing without requiring blur or change', async () => {
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    const textarea = root.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Typed note';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(350);

    expect(getSavedDraft(data).annotations[0].note).toBe('Typed note');
  });

  it('keeps pending note input when a new selection arrives before debounce saves', async () => {
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    const textarea = root.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Pending note';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));

    await chrome.storage.local.set({
      [runtimeKey]: {
        ...selection,
        quote: 'Second selected text',
      },
    });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(350);

    const draft = getSavedDraft(data);
    expect(draft.annotations.map((annotation) => annotation.quote)).toEqual([
      selection.quote,
      'Second selected text',
    ]);
    expect(draft.annotations[0].note).toBe('Pending note');
  });

  it('deletes an annotation and persists the draft', async () => {
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="delete"]')!.click();
    await flushPromises();

    expect(getSavedDraft(data).annotations).toHaveLength(0);
    expect(root.querySelectorAll('.annotation')).toHaveLength(0);
  });

  it('locates an annotation on the active tab and reports success', async () => {
    const query = vi.fn(async () => [{ id: 123 } as chrome.tabs.Tab]);
    const sendMessage = vi.fn(async () => ({ found: true }));
    setupChromeStorage({ [runtimeKey]: selection }, { query, sendMessage });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="locate"]')!.click();
    await flushPromises();

    expect(query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    expect(sendMessage).toHaveBeenCalledWith(123, {
      type: 'locate-annotation',
      quote: selection.quote,
      prefix: selection.prefix,
      suffix: selection.suffix,
    });
    expect(root.querySelector('.annotation-status')?.textContent).toBe(
      'Annotation located on the active page.',
    );
  });

  it('does not send an oversized locate payload', async () => {
    const query = vi.fn(async () => [{ id: 123 } as chrome.tabs.Tab]);
    const sendMessage = vi.fn(async () => ({ found: true }));
    setupChromeStorage(
      {
        [runtimeKey]: {
          ...selection,
          quote: 'x'.repeat(5_001),
        },
      },
      { query, sendMessage },
    );
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="locate"]')!.click();
    await flushPromises();

    expect(query).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(root.querySelector('.annotation-status')?.textContent).toBe(
      'Annotation locate payload is too large to send safely.',
    );
  });

  it('reports when there is no active tab for locating an annotation', async () => {
    const query = vi.fn(async () => []);
    const sendMessage = vi.fn();
    setupChromeStorage({ [runtimeKey]: selection }, { query, sendMessage });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="locate"]')!.click();
    await flushPromises();

    expect(sendMessage).not.toHaveBeenCalled();
    expect(root.querySelector('.annotation-status')?.textContent).toBe(
      'No active tab is available to locate this annotation.',
    );
  });

  it('reports when the active tab cannot find the annotation quote', async () => {
    const query = vi.fn(async () => [{ id: 123 } as chrome.tabs.Tab]);
    const sendMessage = vi.fn(async () => ({ found: false }));
    setupChromeStorage({ [runtimeKey]: selection }, { query, sendMessage });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="locate"]')!.click();
    await flushPromises();

    expect(root.querySelector('.annotation-status')?.textContent).toBe(
      'Quote not found on the active page.',
    );
    expect(root.querySelector<HTMLButtonElement>('[data-action="delete"]')).not.toBeNull();
  });

  it('keeps the panel usable when locating an annotation fails', async () => {
    const query = vi.fn(async () => [{ id: 123 } as chrome.tabs.Tab]);
    const sendMessage = vi.fn(async () => {
      throw new Error('Cannot access tab');
    });
    setupChromeStorage({ [runtimeKey]: selection }, { query, sendMessage });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="locate"]')!.click();
    await flushPromises();

    expect(root.querySelector('.annotation-status')?.textContent).toBe(
      'Unable to locate the annotation on the active page.',
    );
    expect(root.querySelector<HTMLButtonElement>('[data-action="delete"]')).not.toBeNull();
  });

  it('exports the current draft and records the exported filename', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    vi.mocked(exportDraft).mockResolvedValueOnce('Example Article.md');
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    const draft = getSavedDraft(data);
    expect(exportDraft).toHaveBeenCalledWith(
      expect.objectContaining({ key: draft.key }),
      expect.objectContaining({ filenameTemplate: '{{title}}.md' }),
      '2026-06-08',
      { annotationsOnly: false },
    );
    expect(draft.lastExportedFileName).toBe('Example Article.md');
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Exported Example Article.md',
    );
  });

  it('exports the latest typed note before the debounce save fires', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    vi.mocked(exportDraft).mockResolvedValueOnce('Example Article.md');
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    const textarea = root.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Immediate note';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    expect(exportDraft).toHaveBeenCalledWith(
      expect.objectContaining({
        annotations: [expect.objectContaining({ note: 'Immediate note' })],
      }),
      expect.any(Object),
      '2026-06-08',
      { annotationsOnly: false },
    );

    let draft = getSavedDraft(data);
    expect(draft.annotations[0].note).toBe('Immediate note');
    expect(draft.lastExportedFileName).toBe('Example Article.md');

    await vi.advanceTimersByTimeAsync(350);
    draft = getSavedDraft(data);
    expect(draft.annotations[0].note).toBe('Immediate note');
    expect(draft.lastExportedFileName).toBe('Example Article.md');
  });

  it('edits export settings and uses them immediately on export', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    vi.mocked(exportDraft).mockResolvedValueOnce('example.com-Example Article.md');
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    const filenameTemplate = root.querySelector<HTMLInputElement>(
      '[data-setting="filename-template"]',
    )!;
    const defaultTags = root.querySelector<HTMLInputElement>(
      '[data-setting="default-tags"]',
    )!;
    filenameTemplate.value = '{{domain}}-{{title}}';
    filenameTemplate.dispatchEvent(new InputEvent('input', { bubbles: true }));
    defaultTags.value = 'webclip, research';
    defaultTags.dispatchEvent(new InputEvent('input', { bubbles: true }));
    for (const checkbox of root.querySelectorAll<HTMLInputElement>(
      '[data-setting="frontmatter-field"]',
    )) {
      checkbox.checked = checkbox.value === 'title' || checkbox.value === 'tags';
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await flushPromises();

    const expectedSettings = {
      filenameTemplate: '{{domain}}-{{title}}',
      defaultTags: ['webclip', 'research'],
      frontmatterFields: ['title', 'tags'],
    };
    expect(exportDraft).toHaveBeenCalledWith(
      expect.any(Object),
      expectedSettings,
      '2026-06-08',
      { annotationsOnly: false },
    );
    expect(data.get('settings:export')).toEqual(expectedSettings);
  });

  it('saves the draft captured at export click time when a new selection arrives during export', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    let resolveExport!: (filename: string) => void;
    vi.mocked(exportDraft).mockImplementationOnce(
      async () =>
        await new Promise<string>((resolve) => {
          resolveExport = resolve;
        }),
    );
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();
    const originalKey = getSavedDraft(data).key;

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await chrome.storage.local.set({
      [runtimeKey]: {
        ...selection,
        quote: 'Other article quote',
        url: 'https://other.example/article',
        title: 'Other Article',
      },
    });
    await flushPromises();

    resolveExport('Example Article.md');
    await flushPromises();

    const originalDraft = data.get(originalKey) as ArticleDraft;
    const otherDraft = getSavedDraft(data, 'https://other.example/article');
    expect(originalDraft.lastExportedFileName).toBe('Example Article.md');
    expect(otherDraft.lastExportedFileName).toBeUndefined();
  });

  it('preserves same-article annotations added while export is pending', async () => {
    vi.setSystemTime(new Date('2026-06-08T12:00:00.000Z'));
    let resolveExport!: (filename: string) => void;
    vi.mocked(exportDraft).mockImplementationOnce(
      async () =>
        await new Promise<string>((resolve) => {
          resolveExport = resolve;
        }),
    );
    const { data } = setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="export"]')!.click();
    await flushPromises();
    await chrome.storage.local.set({
      [runtimeKey]: {
        ...selection,
        quote: 'Second selected text',
      },
    });
    await flushPromises();

    resolveExport('Example Article.md');
    await flushPromises();

    const draft = getSavedDraft(data);
    expect(draft.annotations.map((annotation) => annotation.quote)).toEqual([
      'Selected text',
      'Second selected text',
    ]);
    expect(draft.lastExportedFileName).toBe('Example Article.md');
  });

  it('chooses an export directory and reports success', async () => {
    vi.mocked(chooseExportDirectory).mockResolvedValueOnce(undefined);
    setupChromeStorage({ [runtimeKey]: selection });
    const root = document.querySelector<HTMLElement>('#app')!;
    await new SidePanelApp(root).mount();

    root.querySelector<HTMLButtonElement>('[data-action="choose-directory"]')!.click();
    await flushPromises();

    expect(chooseExportDirectory).toHaveBeenCalledOnce();
    expect(root.querySelector('.export-status')?.textContent).toBe(
      'Export directory configured.',
    );
  });

  it('renders user-controlled title, url, quote, and note as safe text', async () => {
    const unsafeUrl = 'https://example.com/unsafe';
    const unsafeDraft: ArticleDraft = {
      key: getDraftKey({ url: unsafeUrl }),
      metadata: {
        title: '<img src=x onerror=alert(1)>',
        url: 'https://example.com/<script>alert(1)</script>',
        domain: 'example.com',
      },
      tags: [],
      annotations: [
        {
          id: 'existing',
          quote: '<script>alert(2)</script>',
          note: '<img src=x onerror=alert(3)>',
          createdAt: '2026-06-08T10:00:00.000Z',
          updatedAt: '2026-06-08T10:00:00.000Z',
        },
      ],
      updatedAt: '2026-06-08T10:00:00.000Z',
    };
    setupChromeStorage({
      [runtimeKey]: {
        quote: '<b>new quote</b>',
        url: unsafeUrl,
        title: '<svg onload=alert(4)>',
      },
      [unsafeDraft.key]: unsafeDraft,
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    expect(root.querySelector('h1')?.textContent).toBe(unsafeDraft.metadata.title);
    expect(root.querySelector('.source')?.textContent).toBe(unsafeDraft.metadata.url);
    expect(root.querySelector('blockquote')?.textContent).toBe(
      unsafeDraft.annotations[0].quote,
    );
    expect(root.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(
      unsafeDraft.annotations[0].note,
    );
    expect(root.querySelector('script')).toBeNull();
    expect(root.innerHTML).not.toContain('<script');
    expect(root.innerHTML).not.toContain('<img');
    expect(root.innerHTML).not.toContain('<svg');
  });

  it('strips extra extraction fields and derives domain from the metadata URL', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: {
          extraRoot: 'drop-me',
          metadata: {
            title: 'Clean Extract',
            url: 'https://example.com/article',
            canonicalUrl: 'https://example.com/canonical',
            domain: 'attacker.test',
            byline: 'Clean Author',
            extraMetadata: 'drop-me',
          },
          extraction: {
            status: 'ready',
            markdown: 'Clean body.',
            textLength: 11,
            reason: undefined,
            extraExtraction: 'drop-me',
          },
        },
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraftByKey(
      data,
      getDraftKey({
        url: selection.url,
        canonicalUrl: 'https://example.com/canonical',
      }),
    );
    expect(draft.metadata).toEqual({
      title: 'Clean Extract',
      url: 'https://example.com/article',
      canonicalUrl: 'https://example.com/canonical',
      domain: 'example.com',
      byline: 'Clean Author',
    });
    expect(draft.extraction).toEqual({
      status: 'ready',
      markdown: 'Clean body.',
      textLength: 11,
    });
  });

  it('ignores cross-origin canonical URLs for draft identity and metadata', async () => {
    const crossOriginCanonical = 'https://evil.example/canonical';
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: {
          metadata: {
            title: 'Cross Origin Canonical',
            url: selection.url,
            canonicalUrl: crossOriginCanonical,
            domain: 'example.com',
          },
          extraction: {
            status: 'ready',
            markdown: 'Body.',
            textLength: 5,
          },
        },
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const urlKey = getDraftKey({ url: selection.url });
    const crossOriginKey = getDraftKey({
      url: selection.url,
      canonicalUrl: crossOriginCanonical,
    });
    const draft = getSavedDraftByKey(data, urlKey);
    expect(data.has(crossOriginKey)).toBe(false);
    expect(draft.key).toBe(urlKey);
    expect(draft.metadata).toEqual({
      title: 'Cross Origin Canonical',
      url: selection.url,
      domain: 'example.com',
    });
    expect(draft.extraction).toEqual({
      status: 'ready',
      markdown: 'Body.',
      textLength: 5,
    });
  });

  it('ignores oversized extraction payloads while saving the annotation', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: {
          metadata: {
            title: 'Oversized Extract',
            url: selection.url,
            domain: 'example.com',
          },
          extraction: {
            status: 'ready',
            markdown: 'x'.repeat(1_000_001),
            textLength: 1_000_001,
          },
        },
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraft(data);
    expect(draft.annotations).toHaveLength(1);
    expect(draft.extraction).toBeUndefined();
  });

  it('rejects oversized selection payloads without saving a draft', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        quote: 'q'.repeat(20_001),
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await new SidePanelApp(root).mount();

    expect(data.has(runtimeKey)).toBe(false);
    expect(data.has(getDraftKey({ url: selection.url }))).toBe(false);
    expect(root.querySelector('.status')?.textContent).toBe(
      'Unable to load the latest annotation.',
    );
    expect(error).toHaveBeenCalled();
  });

  it('ignores extraction whose metadata URL does not match the selection URL', async () => {
    const { data } = setupChromeStorage({
      [runtimeKey]: {
        ...selection,
        extractionResult: {
          metadata: {
            title: 'Other Page',
            url: 'https://other.example/article',
            domain: 'other.example',
          },
          extraction: {
            status: 'ready',
            markdown: 'Other body.',
            textLength: 11,
          },
        },
      },
    });
    const root = document.querySelector<HTMLElement>('#app')!;

    await new SidePanelApp(root).mount();

    const draft = getSavedDraft(data);
    expect(draft.annotations).toHaveLength(1);
    expect(draft.extraction).toBeUndefined();
  });
});
