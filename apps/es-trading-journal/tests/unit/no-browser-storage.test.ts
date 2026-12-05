import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function walk(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('production persistence boundary', () => {
  it('does not use browser localStorage or sessionStorage in production code', () => {
    const roots = ['src', 'electron', 'data', 'domain'];
    const offenders: string[] = [];
    const pattern =
      /(?:window\.)?(?:localStorage|sessionStorage)\.(?:getItem|setItem|removeItem|clear|key|length)|window\.(?:localStorage|sessionStorage)\b/;
    for (const root of roots) {
      for (const file of walk(root)) {
        if (!/\.(ts|tsx|js|mjs|cjs)$/.test(file)) continue;
        if (pattern.test(readFileSync(file, 'utf8'))) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
