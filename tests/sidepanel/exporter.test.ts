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

describe('exportDraft', () => {
  beforeEach(() => {
    vi.mocked(loadExportDirectoryHandle).mockReset();
  });

  it('writes rendered Markdown to the configured directory and returns the filename', async () => {
    const write = vi.fn();
    const close = vi.fn(async () => undefined);
    const createWritable = vi.fn(async () => ({ write, close }));
    const getFileHandle = vi.fn(async () => ({ createWritable }));
    const handle = {
      queryPermission: vi.fn(async () => 'granted' as PermissionState),
      requestPermission: vi.fn(),
      getFileHandle,
    } as unknown as FileSystemDirectoryHandle;
    vi.mocked(loadExportDirectoryHandle).mockResolvedValue(handle);

    const filename = await exportDraft(draft, settings, '2026-06-08');

    expect(filename).toBe('2026-06-08-Example Article.md');
    expect(getFileHandle).toHaveBeenCalledWith(filename, { create: true });
    expect(write).toHaveBeenCalledWith(expect.stringContaining('title: "Example Article"'));
    expect(write).toHaveBeenCalledWith(expect.stringContaining('> Important quote'));
    expect(write).toHaveBeenCalledWith(expect.stringContaining('Remember this'));
    expect(close).toHaveBeenCalledOnce();
  });
});
