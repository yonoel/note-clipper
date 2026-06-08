import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exportDraft } from '../../src/sidepanel/exporter';
import { loadExportDirectoryHandle } from '../../src/shared/directoryHandleStore';
import type { ArticleDraft, ExportSettings } from '../../src/shared/types';

vi.mock('../../src/shared/directoryHandleStore', () => ({
  loadExportDirectoryHandle: vi.fn(),
  saveExportDirectoryHandle: vi.fn(),
}));

const draft: ArticleDraft = {
  key: 'draft:https://example.com/article',
  metadata: {
    title: 'Example Article',
    url: 'https://example.com/article',
    domain: 'example.com',
  },
  tags: ['saved'],
  annotations: [
    {
      id: 'a1',
      quote: 'Important quote',
      note: 'Remember this',
      createdAt: '2026-06-08T10:00:00.000Z',
      updatedAt: '2026-06-08T10:00:00.000Z',
    },
  ],
  updatedAt: '2026-06-08T10:00:00.000Z',
};

const settings: ExportSettings = {
  filenameTemplate: '{{date}}-{{title}}',
  defaultTags: ['webclip'],
  frontmatterFields: ['title', 'source', 'site', 'created', 'tags'],
};

function createDirectoryHandle({
  queryPermission = 'granted',
  requestPermission = 'granted',
  existingFilenames = [],
  write = vi.fn(),
  close = vi.fn(async () => undefined),
  abort = vi.fn(async () => undefined),
}: {
  queryPermission?: PermissionState;
  requestPermission?: PermissionState;
  existingFilenames?: string[];
  write?: ReturnType<typeof vi.fn>;
  close?: ReturnType<typeof vi.fn>;
  abort?: ReturnType<typeof vi.fn>;
} = {}) {
  const filenames = new Set(existingFilenames);
  const createWritable = vi.fn(async () => ({ write, close, abort }));
  const getFileHandle = vi.fn(async (filename: string, options?: { create?: boolean }) => {
    if (!options?.create && !filenames.has(filename)) {
      throw new DOMException('File not found.', 'NotFoundError');
    }
    if (options?.create) filenames.add(filename);
    return { createWritable };
  });
  const handle = {
    queryPermission: vi.fn(async () => queryPermission),
    requestPermission: vi.fn(async () => requestPermission),
    getFileHandle,
  } as unknown as FileSystemDirectoryHandle;

  return {
    handle,
    queryPermission: handle.queryPermission,
    requestPermission: handle.requestPermission,
    getFileHandle,
    createWritable,
    write,
    close,
    abort,
  };
}

describe('exportDraft', () => {
  beforeEach(() => {
    vi.mocked(loadExportDirectoryHandle).mockReset();
  });

  it('fails when no export directory is configured', async () => {
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(undefined);

    await expect(exportDraft(draft, settings, '2026-06-08')).rejects.toThrow(
      'Export directory is not configured.',
    );
  });

  it('fails when write permission is denied', async () => {
    const directory = createDirectoryHandle({
      queryPermission: 'prompt',
      requestPermission: 'denied',
    });
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    await expect(exportDraft(draft, settings, '2026-06-08')).rejects.toThrow(
      'Export directory write permission was not granted.',
    );
    expect(directory.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
    expect(directory.getFileHandle).not.toHaveBeenCalled();
  });

  it('writes rendered Markdown to the configured directory and returns the filename', async () => {
    const directory = createDirectoryHandle();
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    const filename = await exportDraft(draft, settings, '2026-06-08');

    expect(filename).toBe('2026-06-08-Example Article.md');
    expect(directory.getFileHandle).toHaveBeenCalledWith(filename, { create: true });
    expect(directory.write).toHaveBeenCalledWith(
      expect.stringContaining('title: "Example Article"'),
    );
    expect(directory.write).toHaveBeenCalledWith(
      expect.stringContaining('> Important quote'),
    );
    expect(directory.write).toHaveBeenCalledWith(expect.stringContaining('Remember this'));
    expect(directory.close).toHaveBeenCalledOnce();
    expect(directory.abort).not.toHaveBeenCalled();
  });

  it('uses a deterministic suffix instead of overwriting an existing file', async () => {
    const directory = createDirectoryHandle({
      existingFilenames: [
        '2026-06-08-Example Article.md',
        '2026-06-08-Example Article-1.md',
      ],
    });
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    const filename = await exportDraft(draft, settings, '2026-06-08');

    expect(filename).toBe('2026-06-08-Example Article-2.md');
    expect(directory.getFileHandle).toHaveBeenCalledWith(
      '2026-06-08-Example Article.md',
      { create: false },
    );
    expect(directory.getFileHandle).toHaveBeenCalledWith(
      '2026-06-08-Example Article-1.md',
      { create: false },
    );
    expect(directory.getFileHandle).toHaveBeenCalledWith(
      '2026-06-08-Example Article-2.md',
      { create: false },
    );
    expect(directory.getFileHandle).toHaveBeenLastCalledWith(
      '2026-06-08-Example Article-2.md',
      { create: true },
    );
  });

  it('writes annotations-only Markdown when requested', async () => {
    const directory = createDirectoryHandle();
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    await exportDraft(
      {
        ...draft,
        extraction: {
          status: 'weak',
          markdown: 'Weak original text.',
          textLength: 19,
          reason: 'Too short.',
        },
      },
      settings,
      '2026-06-08',
      { annotationsOnly: true },
    );

    const markdown = directory.write.mock.calls[0]?.[0] as string;
    expect(markdown).toContain('## My notes');
    expect(markdown).toContain('> Important quote');
    expect(markdown).not.toContain('## Original article');
    expect(markdown).not.toContain('Weak original text.');
  });

  it('aborts the writable stream and preserves the write error when writing fails', async () => {
    const writeError = new Error('disk full');
    const directory = createDirectoryHandle({
      write: vi.fn(async () => {
        throw writeError;
      }),
    });
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    await expect(exportDraft(draft, settings, '2026-06-08')).rejects.toBe(writeError);
    expect(directory.abort).toHaveBeenCalledOnce();
    expect(directory.close).not.toHaveBeenCalled();
  });

  it('aborts the writable stream and preserves the close error when closing fails', async () => {
    const closeError = new Error('close failed');
    const directory = createDirectoryHandle({
      close: vi.fn(async () => {
        throw closeError;
      }),
    });
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(directory.handle);

    await expect(exportDraft(draft, settings, '2026-06-08')).rejects.toBe(closeError);
    expect(directory.write).toHaveBeenCalledOnce();
    expect(directory.abort).toHaveBeenCalledOnce();
  });
});
