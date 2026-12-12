import { closeSync, openSync, readSync, statSync } from 'node:fs';

export interface OutboxFileStat {
  size: number;
}

export const OUTBOX_READ_CHUNK_BYTES = 256 * 1024;
export const OUTBOX_IDENTITY_CHUNK_BYTES = 64;
export const OUTBOX_IDENTITY_LINE_MAX_BYTES = 8 * 1024 * 1024;

export function statOutboxFile(path: string): OutboxFileStat | null {
  try {
    const stats = statSync(path);
    return { size: stats.size };
  } catch {
    return null;
  }
}

/** Reads exactly one bounded byte range. The file is never read from byte zero unless asked. */
export function readOutboxRange(path: string, start: number, length: number): Buffer {
  if (length <= 0 || start < 0) return Buffer.alloc(0);
  const descriptor = openSync(path, 'r');
  try {
    return readDescriptorRange(descriptor, start, length);
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Streams [start, end) in bounded chunks. Chunks are delivered in order and never include
 * bytes outside the requested range, so callers can extend a running digest without rereading
 * the consumed prefix. `shouldStop` is checked between chunks so a long backlog can be
 * abandoned without reading the rest of the file.
 */
export function readOutboxChunks(
  path: string,
  start: number,
  end: number,
  onChunk: (chunk: Buffer) => void,
  chunkSize = OUTBOX_READ_CHUNK_BYTES,
  shouldStop?: () => boolean,
): void {
  if (end <= start) return;
  const descriptor = openSync(path, 'r');
  try {
    let position = start;
    while (position < end) {
      if (shouldStop?.()) break;
      const length = Math.min(chunkSize, end - position);
      const chunk = readDescriptorRange(descriptor, position, length);
      if (chunk.length === 0) break;
      onChunk(chunk);
      position += chunk.length;
    }
  } finally {
    closeSync(descriptor);
  }
}

/** Reads only the first complete line, stopping as soon as its newline is found. */
export function readOutboxFirstLine(
  path: string,
  maxBytes = OUTBOX_IDENTITY_LINE_MAX_BYTES,
): Buffer | null {
  const descriptor = openSync(path, 'r');
  try {
    const parts: Buffer[] = [];
    let position = 0;
    while (position < maxBytes) {
      const length = Math.min(OUTBOX_IDENTITY_CHUNK_BYTES, maxBytes - position);
      const chunk = readDescriptorRange(descriptor, position, length);
      if (chunk.length === 0) break;
      const newline = chunk.indexOf(0x0a);
      if (newline >= 0) {
        parts.push(chunk.subarray(0, newline + 1));
        return Buffer.concat(parts);
      }
      parts.push(chunk);
      position += chunk.length;
    }
    return null;
  } finally {
    closeSync(descriptor);
  }
}

function readDescriptorRange(descriptor: number, start: number, length: number): Buffer {
  const buffer = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const bytesRead = readSync(descriptor, buffer, offset, length - offset, start + offset);
    if (bytesRead === 0) break;
    offset += bytesRead;
  }
  return offset === length ? buffer : buffer.subarray(0, offset);
}
