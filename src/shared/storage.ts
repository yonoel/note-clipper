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
