const FORBIDDEN_KEY_PATTERN =
  /(password|passwd|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|credential|authorization|bearer)/i;

const CREDENTIAL_TEXT_PATTERN =
  /\b(password|passwd|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key)\b\s*[=:]\s*\S{8,}/i;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;
const URL_CREDENTIAL_PATTERN = /\/\/[^/\s:@]+:[^/\s@]{4,}@/;

function looksLikeJson(value: string): boolean {
  const trimmed = value.trim();
  return (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  );
}

export function findSensitiveKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findSensitiveKeys(item, `${path}[${index}]`));
  }
  if (value && typeof value === 'object') {
    const findings: string[] = [];
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      const nextPath = `${path}.${key}`;
      if (FORBIDDEN_KEY_PATTERN.test(key)) {
        findings.push(nextPath);
        continue;
      }
      findings.push(...findSensitiveKeys(nested, nextPath));
    }
    return findings;
  }
  if (typeof value === 'string' && looksLikeJson(value)) {
    try {
      return findSensitiveKeys(JSON.parse(value), path);
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Finds credential-like values embedded in free text. Field-name checks miss notes such
 * as `password=...`; exports and backups must not carry those either. The value length
 * thresholds keep ordinary trading prose from being flagged.
 */
export function findSensitiveText(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => findSensitiveText(item, `${path}[${index}]`));
  }
  if (value && typeof value === 'object') {
    const findings: string[] = [];
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      findings.push(...findSensitiveText(nested, `${path}.${key}`));
    }
    return findings;
  }
  if (typeof value !== 'string') return [];
  if (looksLikeJson(value)) {
    try {
      return findSensitiveText(JSON.parse(value), path);
    } catch {
      return [];
    }
  }
  if (
    CREDENTIAL_TEXT_PATTERN.test(value) ||
    BEARER_TOKEN_PATTERN.test(value) ||
    URL_CREDENTIAL_PATTERN.test(value)
  ) {
    return [path];
  }
  return [];
}
