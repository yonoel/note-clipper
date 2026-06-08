import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChromeDraftRepository } from '../../src/shared/storage';
import type { ArticleDraft, ExportSettings } from '../../src/shared/types';

const draft: ArticleDraft = {
  key: 'draft:https://example.com/a',
  metadata: { title: 'A', url: 'https://example.com/a', domain: 'example.com' },
  tags: [],
  annotations: [],
  updatedAt: '2026-06-08T10:00:00.000Z',
};

const settings: ExportSettings = {
  filenameTemplate: '{{domain}}-{{title}}.md',
  defaultTags: ['reading'],
  frontmatterFields: ['title', 'source', 'tags'],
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

  it('deletes drafts by key', async () => {
    const repo = new ChromeDraftRepository();
    await repo.saveDraft(draft);
    await repo.deleteDraft(draft.key);
    await expect(repo.loadDraft(draft.key)).resolves.toBeUndefined();
  });

  it('loads default export settings when none are saved', async () => {
    const repo = new ChromeDraftRepository();
    await expect(repo.loadSettings()).resolves.toEqual({
      filenameTemplate: '{{title}}.md',
      defaultTags: ['webclip'],
      frontmatterFields: ['title', 'source', 'site', 'created', 'tags'],
    });
  });

  it('saves and loads export settings', async () => {
    const repo = new ChromeDraftRepository();
    await repo.saveSettings(settings);
    await expect(repo.loadSettings()).resolves.toEqual(settings);
  });
});
