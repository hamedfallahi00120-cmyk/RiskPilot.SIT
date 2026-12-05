import { describe, expect, it } from 'vitest';
import { en } from '@/i18n/locales/en';
import { fa } from '@/i18n/locales/fa';

function flatten(value: unknown, prefix = ''): Map<string, unknown> {
  const result = new Map<string, unknown>();
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      result.set(`${prefix}[${index}]`, item);
    });
    return result;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (child && typeof child === 'object') {
        for (const [nestedKey, nestedValue] of flatten(child, path)) {
          result.set(nestedKey, nestedValue);
        }
      } else {
        result.set(path, child);
      }
    }
  }
  return result;
}

describe('translation catalog parity', () => {
  const english = flatten(en);
  const persian = flatten(fa);

  it('has identical key sets in English and Persian', () => {
    expect([...persian.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('has no empty presentation strings', () => {
    for (const [key, value] of english) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim().length, key).toBeGreaterThan(0);
    }
    for (const [key, value] of persian) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim().length, key).toBeGreaterThan(0);
    }
  });

  it('preserves interpolation placeholders across languages', () => {
    const placeholders = (value: unknown) =>
      [...String(value).matchAll(/{{\s*(\w+)\s*}}/g)].map((match) => match[1]).sort();
    for (const [key, value] of english) {
      expect(placeholders(persian.get(key)), key).toEqual(placeholders(value));
    }
    expect(english.get('journal.summary')).toContain('{{count}}');
    expect(persian.get('journal.summary')).toContain('{{count}}');
    expect(english.get('shell.dateTooltip')).toContain('{{timeZone}}');
    expect(persian.get('shell.dateTooltip')).toContain('{{timeZone}}');
  });

  it('keeps technical identifiers untranslated where they are persisted', () => {
    expect(english.get('preferences.timezoneUtc')).toBe('UTC');
    expect(persian.get('preferences.timezoneUtc')).toBe('UTC');
    expect(english.get('journal.filters.mt5')).toContain('MT5');
    expect(persian.get('journal.filters.mt5')).toContain('MT5');
  });
});
