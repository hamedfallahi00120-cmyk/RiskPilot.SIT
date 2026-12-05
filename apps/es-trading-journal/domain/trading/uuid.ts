interface RandomSource {
  getRandomValues<T extends ArrayBufferView>(array: T): T;
}

function randomBytes(length: number): Uint8Array {
  const source = (globalThis as unknown as { crypto?: RandomSource }).crypto;
  if (!source?.getRandomValues) {
    throw new Error('A cryptographically secure random source is required to create record IDs.');
  }
  const bytes = new Uint8Array(length);
  source.getRandomValues(bytes);
  return bytes;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Generates a UUIDv7: a time-ordered, RFC 9562 compliant identifier. Internal records use
 * these stable IDs; external platform identifiers are stored in separate columns.
 */
export function uuidv7(timestamp: number = Date.now()): string {
  const bytes = randomBytes(16);
  let remaining = BigInt(Math.max(0, Math.trunc(timestamp)));
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(remaining & 0xffn);
    remaining >>= 8n;
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}
