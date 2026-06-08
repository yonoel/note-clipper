const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001F]/g;

export function sanitizeFileName(input: string): string {
  const cleaned = input.replace(ILLEGAL_FILENAME_CHARS, '-').replace(/\s+/g, ' ').trim();
  return cleaned.replace(/-\s+/g, ' ').replace(/-+/g, '-').replace(/\s+/g, ' ').replace(/^\.+$/, 'untitled') || 'untitled';
}

export function escapeYamlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r')}"`;
}
