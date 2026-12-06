const MAX_ARCHIVE_PATH_LENGTH = 240;
const DRIVE_PREFIX = /^[a-zA-Z]:/;

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function isSafeArchivePath(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.length > MAX_ARCHIVE_PATH_LENGTH) return false;
  if (value.startsWith('/') || value.startsWith('\\')) return false;
  if (value.includes('\\') || value.includes(':') || DRIVE_PREFIX.test(value)) return false;
  if (hasControlCharacter(value)) return false;
  if (value.endsWith('/')) return false;
  const segments = value.split('/');
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

export function isSafeManagedFileName(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0) return false;
  if (value.length > 255) return false;
  if (value.includes('/') || value.includes('\\') || value.includes(':')) return false;
  if (hasControlCharacter(value)) return false;
  return value !== '.' && value !== '..';
}
