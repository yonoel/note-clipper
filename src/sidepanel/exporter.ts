import { buildMarkdown, type MarkdownBuildOptions } from '../shared/markdown';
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

function addFilenameSuffix(filename: string, suffix: number): string {
  const extensionIndex = filename.toLowerCase().endsWith('.md')
    ? filename.length - '.md'.length
    : filename.lastIndexOf('.');
  if (extensionIndex <= 0) return `${filename}-${suffix}`;

  return `${filename.slice(0, extensionIndex)}-${suffix}${filename.slice(extensionIndex)}`;
}

async function fileExists(
  handle: FileSystemDirectoryHandle,
  filename: string,
): Promise<boolean> {
  try {
    await handle.getFileHandle(filename, { create: false });
    return true;
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      return false;
    }
    throw error;
  }
}

async function getAvailableFilename(
  handle: FileSystemDirectoryHandle,
  filename: string,
): Promise<string> {
  if (!(await fileExists(handle, filename))) return filename;

  for (let suffix = 1; suffix <= 999; suffix += 1) {
    const candidate = addFilenameSuffix(filename, suffix);
    if (!(await fileExists(handle, candidate))) return candidate;
  }

  throw new Error('Unable to find an available export filename.');
}

export async function exportDraft(
  draft: ArticleDraft,
  settings: ExportSettings,
  createdDate: string,
  options: MarkdownBuildOptions = {},
): Promise<string> {
  const handle = await loadExportDirectoryHandle();
  if (!handle) throw new Error('Export directory is not configured.');
  if (!(await ensureWritePermission(handle))) {
    throw new Error('Export directory write permission was not granted.');
  }

  const requestedFilename = renderFilenameTemplate(settings.filenameTemplate, {
    title: draft.metadata.title,
    date: createdDate,
    domain: draft.metadata.domain,
    url: draft.metadata.url,
  });
  const filename = await getAvailableFilename(handle, requestedFilename);
  const markdown = buildMarkdown(draft, settings, createdDate, options);
  const fileHandle = await handle.getFileHandle(filename, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(markdown);
    await writable.close();
  } catch (error: unknown) {
    if (typeof writable.abort === 'function') {
      try {
        await writable.abort();
      } catch {
        // Preserve the original write/close failure for callers.
      }
    }
    throw error;
  }
  return filename;
}
