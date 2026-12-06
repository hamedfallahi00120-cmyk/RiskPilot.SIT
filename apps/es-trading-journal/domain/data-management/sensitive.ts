const FORBIDDEN_KEY_PATTERN =
  /(password|passwd|secret|access[_-]?token|refresh[_-]?token|api[_-]?key|private[_-]?key|credential|authorization|bearer)/i;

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
