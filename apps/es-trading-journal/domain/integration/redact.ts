const SENSITIVE_KEY =
  /(password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|credential|authorization|bearer|login|account[_-]?number|investor[_-]?password|server[_-]?password|salt)/i;

const REDACTED = '[redacted]';

/**
 * Recursively replaces credential-like values. Integration logs and UI diagnostics must
 * never contain broker passwords, investor passwords, account logins, tokens, API secrets,
 * or the fingerprint salt.
 */
export function redactSecrets(value: unknown, depth = 0): unknown {
  if (depth > 12) return REDACTED;
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1));
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      output[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactSecrets(nested, depth + 1);
    }
    return output;
  }
  return value;
}

export function redactText(value: string): string {
  return value
    .replace(
      /(password|passwd|passphrase|secret|token|api[_-]?key|private[_-]?key|credential|login|account[_-]?number|investor[_-]?password|server[_-]?password|salt)\s*[=:]\s*\S+/gi,
      '$1=[redacted]',
    )
    .replace(/(authorization|bearer)\s*[=:]?\s*(?:bearer\s+)?\S+/gi, '$1=[redacted]')
    .replace(/(\/\/[^/\s:@]+:)[^/\s@]+(@)/g, '$1[redacted]$2');
}

/**
 * Rejects an event that carries a credential-like key instead of storing it. The event
 * contract has no authentication fields; a bridge must never forward broker credentials.
 */
export function containsSensitiveField(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveField(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(key)) return true;
      if (containsSensitiveField(nested, depth + 1)) return true;
    }
  }
  return false;
}

/**
 * Rejects credential-like text anywhere in the payload, including free-text comments.
 * A field-name check alone would miss `comment: "password=hunter2"`.
 */
export function containsSensitiveText(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (typeof value === 'string') return redactText(value) !== value;
  if (Array.isArray(value)) {
    return value.some((item) => containsSensitiveText(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some((nested) =>
      containsSensitiveText(nested, depth + 1),
    );
  }
  return false;
}
