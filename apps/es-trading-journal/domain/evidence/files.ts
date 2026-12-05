export const MAX_EVIDENCE_BYTES = 20 * 1024 * 1024;
export const MIN_EVIDENCE_BYTES = 1;

export const SUPPORTED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type SupportedImageMimeType = (typeof SUPPORTED_IMAGE_MIME_TYPES)[number];

const EXTENSION_BY_MIME: Record<SupportedImageMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

/**
 * Detects the image type from the file signature, never from the file extension or the
 * MIME type claimed by the renderer. SVG is intentionally unsupported because it can
 * carry script and external references.
 */
export function detectImageMimeType(bytes: Uint8Array): SupportedImageMimeType | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return 'image/png';
  if (startsWith(bytes, JPEG_SIGNATURE)) return 'image/jpeg';
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function extensionForMimeType(mimeType: SupportedImageMimeType): string {
  return EXTENSION_BY_MIME[mimeType];
}

/**
 * Relative evidence paths are POSIX-style, stay below the managed evidence directory, and
 * never contain traversal, drive letters, or absolute roots.
 */
export function isSafeRelativePath(relativePath: string): boolean {
  if (!relativePath || relativePath.length > 400) return false;
  if (relativePath.startsWith('/') || relativePath.startsWith('\\')) return false;
  if (relativePath.includes('\\')) return false;
  if (relativePath.includes(':')) return false;
  if (relativePath.includes('\u0000')) return false;
  const segments = relativePath.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return false;
  }
  return true;
}

export function slugifyFilename(originalFilename: string, fallback = 'evidence'): string {
  const withoutExtension = originalFilename.replace(/\.[^.]+$/, '');
  const slug = withoutExtension
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60);
  return slug || fallback;
}
