import { gunzipSync, gzipSync } from 'node:zlib';
import { isSafeArchivePath } from '@domain/data-management/paths';

export interface TarEntry {
  name: string;
  data: Buffer;
}

const BLOCK_SIZE = 512;
const MAX_ENTRIES = 20_000;
const MAX_COMPRESSED_BYTES = 512 * 1024 * 1024;
const MAX_UNCOMPRESSED_BYTES = 1024 * 1024 * 1024;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

export class ArchiveError extends Error {
  readonly code:
    'ARCHIVE_UNREADABLE' | 'ARCHIVE_TOO_LARGE' | 'ARCHIVE_ENTRY_UNSAFE' | 'ARCHIVE_ENTRY_DUPLICATE';

  constructor(code: ArchiveError['code'], message: string) {
    super(message);
    this.name = 'ArchiveError';
    this.code = code;
  }
}

function writeString(block: Buffer, offset: number, length: number, value: string): void {
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > length)
    throw new ArchiveError('ARCHIVE_ENTRY_UNSAFE', 'Archive entry name is too long.');
  bytes.copy(block, offset);
}

function writeOctal(block: Buffer, offset: number, length: number, value: number): void {
  const text = value.toString(8).padStart(length - 1, '0');
  if (text.length > length - 1)
    throw new ArchiveError('ARCHIVE_ENTRY_UNSAFE', 'Archive numeric field overflow.');
  writeString(block, offset, length - 1, text);
  block[offset + length - 1] = 0;
}

function splitName(name: string): { name: string; prefix: string } {
  if (Buffer.byteLength(name, 'utf8') <= 100) return { name, prefix: '' };
  const segments = name.split('/');
  for (let index = segments.length - 1; index > 0; index -= 1) {
    const prefix = segments.slice(0, index).join('/');
    const remainder = segments.slice(index).join('/');
    if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(remainder, 'utf8') <= 100) {
      return { name: remainder, prefix };
    }
  }
  throw new ArchiveError(
    'ARCHIVE_ENTRY_UNSAFE',
    'Archive entry name cannot be represented safely.',
  );
}

function buildHeader(name: string, size: number, mtimeSeconds: number): Buffer {
  if (!isSafeArchivePath(name)) {
    throw new ArchiveError('ARCHIVE_ENTRY_UNSAFE', `Unsafe archive entry: ${name}`);
  }
  const block = Buffer.alloc(BLOCK_SIZE, 0);
  const split = splitName(name);
  writeString(block, 0, 100, split.name);
  writeOctal(block, 100, 8, 0o644);
  writeOctal(block, 108, 8, 0);
  writeOctal(block, 116, 8, 0);
  writeOctal(block, 124, 12, size);
  writeOctal(block, 136, 12, mtimeSeconds);
  block.fill(0x20, 148, 156);
  block[156] = '0'.charCodeAt(0);
  writeString(block, 257, 6, 'ustar');
  block[262] = 0;
  writeString(block, 263, 2, '00');
  writeString(block, 265, 32, 'es-journal');
  writeString(block, 297, 32, 'es-journal');
  writeString(block, 345, 155, split.prefix);
  let checksum = 0;
  for (const byte of block) checksum += byte;
  const checksumText = checksum.toString(8).padStart(6, '0');
  writeString(block, 148, 6, checksumText);
  block[154] = 0;
  block[155] = 0x20;
  return block;
}

export function createTarGz(entries: readonly TarEntry[], now = new Date()): Buffer {
  if (entries.length === 0) throw new ArchiveError('ARCHIVE_UNREADABLE', 'The archive is empty.');
  if (entries.length > MAX_ENTRIES) {
    throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The archive contains too many entries.');
  }
  const seen = new Set<string>();
  const chunks: Buffer[] = [];
  const mtimeSeconds = Math.floor(now.getTime() / 1000);
  let total = 0;
  for (const entry of entries) {
    if (!isSafeArchivePath(entry.name)) {
      throw new ArchiveError('ARCHIVE_ENTRY_UNSAFE', `Unsafe archive entry: ${entry.name}`);
    }
    if (seen.has(entry.name)) {
      throw new ArchiveError('ARCHIVE_ENTRY_DUPLICATE', `Duplicate archive entry: ${entry.name}`);
    }
    seen.add(entry.name);
    if (entry.data.byteLength > MAX_ENTRY_BYTES) {
      throw new ArchiveError('ARCHIVE_TOO_LARGE', `Archive entry is too large: ${entry.name}`);
    }
    total += entry.data.byteLength;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The archive exceeds the supported size.');
    }
    chunks.push(buildHeader(entry.name, entry.data.byteLength, mtimeSeconds));
    chunks.push(entry.data);
    const padding = (BLOCK_SIZE - (entry.data.byteLength % BLOCK_SIZE)) % BLOCK_SIZE;
    if (padding > 0) chunks.push(Buffer.alloc(padding, 0));
  }
  chunks.push(Buffer.alloc(BLOCK_SIZE * 2, 0));
  const tar = Buffer.concat(chunks);
  return gzipSync(tar, { level: 9 });
}

function readOctal(block: Buffer, offset: number, length: number): number {
  const slice = block.subarray(offset, offset + length);
  const text = slice.toString('ascii').replace(/\0.*$/, '').trim();
  if (text === '') return 0;
  if (!/^[0-7]+$/.test(text)) throw new ArchiveError('ARCHIVE_UNREADABLE', 'Invalid tar header.');
  return Number.parseInt(text, 8);
}

function readString(block: Buffer, offset: number, length: number): string {
  const slice = block.subarray(offset, offset + length);
  const zero = slice.indexOf(0);
  return (zero === -1 ? slice : slice.subarray(0, zero)).toString('utf8');
}

function verifyChecksum(block: Buffer): void {
  const stored = readOctal(block, 148, 8);
  const copy = Buffer.from(block);
  copy.fill(0x20, 148, 156);
  let computed = 0;
  for (const byte of copy) computed += byte;
  if (stored !== computed) {
    throw new ArchiveError('ARCHIVE_UNREADABLE', 'Tar header checksum mismatch.');
  }
}

export function readTarGz(archive: Buffer): Map<string, Buffer> {
  if (archive.byteLength === 0) {
    throw new ArchiveError('ARCHIVE_UNREADABLE', 'The archive is empty.');
  }
  if (archive.byteLength > MAX_COMPRESSED_BYTES) {
    throw new ArchiveError(
      'ARCHIVE_TOO_LARGE',
      'The backup archive is larger than the supported limit.',
    );
  }
  let tar: Buffer;
  try {
    tar = gunzipSync(archive, { maxOutputLength: MAX_UNCOMPRESSED_BYTES });
  } catch {
    throw new ArchiveError(
      'ARCHIVE_UNREADABLE',
      'The backup archive is corrupt or not a valid gzip file.',
    );
  }
  const entries = new Map<string, Buffer>();
  let offset = 0;
  let total = 0;
  while (offset + BLOCK_SIZE <= tar.byteLength) {
    const block = tar.subarray(offset, offset + BLOCK_SIZE);
    if (block.every((byte) => byte === 0)) break;
    verifyChecksum(block);
    const size = readOctal(block, 124, 12);
    if (!Number.isFinite(size) || size < 0 || size > MAX_ENTRY_BYTES) {
      throw new ArchiveError('ARCHIVE_TOO_LARGE', 'An archive entry has an unsupported size.');
    }
    const typeFlag = String.fromCharCode(block[156] ?? 0);
    if (typeFlag !== '0' && typeFlag !== '\0') {
      throw new ArchiveError('ARCHIVE_UNREADABLE', 'The archive contains unsupported entry types.');
    }
    const name = readString(block, 0, 100);
    const prefix = readString(block, 345, 155);
    const fullName = prefix ? `${prefix}/${name}` : name;
    if (!isSafeArchivePath(fullName)) {
      throw new ArchiveError('ARCHIVE_ENTRY_UNSAFE', `Unsafe archive entry: ${fullName}`);
    }
    if (entries.has(fullName)) {
      throw new ArchiveError('ARCHIVE_ENTRY_DUPLICATE', `Duplicate archive entry: ${fullName}`);
    }
    const dataStart = offset + BLOCK_SIZE;
    const dataEnd = dataStart + size;
    if (dataEnd > tar.byteLength) {
      throw new ArchiveError('ARCHIVE_UNREADABLE', 'The archive is truncated.');
    }
    entries.set(fullName, Buffer.from(tar.subarray(dataStart, dataEnd)));
    if (entries.size > MAX_ENTRIES) {
      throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The archive contains too many entries.');
    }
    total += size;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      throw new ArchiveError('ARCHIVE_TOO_LARGE', 'The archive exceeds the supported size.');
    }
    offset = dataStart + Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE;
  }
  if (entries.size === 0) {
    throw new ArchiveError('ARCHIVE_UNREADABLE', 'The archive contains no files.');
  }
  return entries;
}
