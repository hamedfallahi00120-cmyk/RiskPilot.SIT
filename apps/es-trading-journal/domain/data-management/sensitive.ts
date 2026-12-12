const CREDENTIAL_KEY_SEGMENTS = new Set([
  'password',
  'passwd',
  'passphrase',
  'secret',
  'token',
  'credential',
  'credentials',
  'authorization',
  'bearer',
  'login',
  'salt',
]);

const CREDENTIAL_KEY_COMPOUNDS = [
  /(^|_)api_?key($|_)/,
  /(^|_)private_?key($|_)/,
  /(^|_)client_secret($|_)/,
  /(^|_)account_?number($|_)/,
  /(^|_)investor_?password($|_)/,
  /(^|_)server_?password($|_)/,
];
const STRONG_KEY_SEGMENTS = new Set([
  'password',
  'passwd',
  'passphrase',
  'credential',
  'credentials',
  'authorization',
  'bearer',
]);
const STRONG_TOKEN_PREFIXES = new Set(['api', 'access', 'refresh', 'auth', 'id', 'session']);

const CREDENTIAL_TEXT_KEY_PATTERN =
  /(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9_-]*)\s*([=:])\s*(?:"([^"]*)"|'([^']*)'|([^\s,;]+))/g;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;
const URL_CREDENTIAL_PATTERN = /\/\/[^/\s:@]+:[^/\s@]{4,}@/;

type CredentialKeyStrength = 'strong' | 'weak' | null;

function normalizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .toLowerCase();
}

function credentialKeyStrength(key: string): CredentialKeyStrength {
  const normalized = normalizeKey(key);
  if (!normalized) return null;
  if (CREDENTIAL_KEY_COMPOUNDS.some((pattern) => pattern.test(normalized))) return 'strong';

  const segments = normalized.split('_').filter(Boolean);
  if (!segments.some((segment) => CREDENTIAL_KEY_SEGMENTS.has(segment))) return null;
  if (segments.some((segment) => STRONG_KEY_SEGMENTS.has(segment))) return 'strong';
  if (
    segments.includes('token') &&
    segments.some((segment) => STRONG_TOKEN_PREFIXES.has(segment))
  ) {
    return 'strong';
  }
  return 'weak';
}

function textValueLooksCredentialLike(
  value: string,
  strength: CredentialKeyStrength,
  separator: string,
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (separator === '=') return trimmed.length >= 6;
  if (strength === 'strong') return trimmed.length >= 8;
  return trimmed.length >= 8 && (/[0-9]/.test(trimmed) || /[^A-Za-z0-9]/.test(trimmed));
}

function containsCredentialText(value: string): boolean {
  CREDENTIAL_TEXT_KEY_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CREDENTIAL_TEXT_KEY_PATTERN.exec(value)) !== null) {
    const key = match[1] ?? '';
    const separator = match[2] ?? '';
    const secretValue = match[3] ?? match[4] ?? match[5] ?? '';
    const strength = credentialKeyStrength(key);
    if (strength && textValueLooksCredentialLike(secretValue, strength, separator)) return true;
  }
  return BEARER_TOKEN_PATTERN.test(value) || URL_CREDENTIAL_PATTERN.test(value);
}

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
      if (credentialKeyStrength(key)) {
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
 * as `password=...`; exports and backups must not carry those either. Value shape checks
 * keep ordinary trading prose such as "the token: pullback" from being flagged.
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
      // Not valid JSON; still scan the raw text for credential assignments.
    }
  }
  return containsCredentialText(value) ? [path] : [];
}
