import { buildMarkdown } from '../shared/markdown';
import {
  loadExportDirectoryHandle,
  saveExportDirectoryHandle,
} from '../shared/directoryHandleStore';
import { renderFilenameTemplate } from '../shared/template';
import type { ArticleDraft, ExportSettings } from '../shared/types';

declare global {
  interface FileSystemHandlePermissionDescriptor {
    mode?: 'read' | 'readwrite';
  }

  interface FileSystemDirectoryHandle {
    queryPermission(
      descriptor?: FileSystemHandlePermissionDescriptor,
    ): Promise<PermissionState>;
    requestPermission(
      descriptor?: FileSystemHandlePermissionDescriptor,
    ): Promise<PermissionState>;
  }

  interface Window {
    showDirectoryPicker(options?: {
      mode?: 'read' | 'readwrite';
    }): Promise<FileSystemDirectoryHandle>;
  }
}

async function ensureWritePermission(
  handle: FileSystemDirectoryHandle,
): Promise<boolean> {
  const options: FileSystemHandlePermissionDescriptor = { mode: 'readwrite' };
  if ((await handle.queryPermission(options)) === 'granted') return true;
  return (await handle.requestPermission(options)) === 'granted';
}

export async function chooseExportDirectory(): Promise<void> {
  const handle = await window.showDirectoryPicker({ mode: 'readwrite' });
  await saveExportDirectoryHandle(handle);
}

export async function exportDraft(
  draft: ArticleDraft,
  settings: ExportSettings,
  createdDate: string,
): Promise<string> {
  const handle = await loadExportDirectoryHandle();
  if (!handle) throw new Error('Export directory is not configured.');
  if (!(await ensureWritePermission(handle))) {
    throw new Error('Export directory write permission was not granted.');
  }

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
