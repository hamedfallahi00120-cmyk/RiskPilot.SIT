import { describe, expect, it, vi } from 'vitest';
import {
  applyLanguageToDocument,
  applyThemeToDocument,
  systemPrefersDark,
  watchSystemTheme,
} from '@/services/theme-service';
import { installMatchMedia } from '../helpers/match-media';

describe('theme document application', () => {
  it('writes the resolved theme and color scheme to the document', () => {
    applyThemeToDocument('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');

    applyThemeToDocument('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('writes language and direction without touching persisted values', () => {
    applyLanguageToDocument('fa');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');

    applyLanguageToDocument('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
  });
});

describe('system appearance listener', () => {
  it('reads the initial OS preference', () => {
    const media = installMatchMedia(true);
    expect(systemPrefersDark()).toBe(true);
    media.setDark(false);
    expect(systemPrefersDark()).toBe(false);
  });

  it('reacts to runtime OS theme changes and cleans up', () => {
    const media = installMatchMedia(false);
    const onChange = vi.fn();
    const stop = watchSystemTheme(onChange);
    media.setDark(true);
    expect(onChange).toHaveBeenCalledWith(true);
    stop();
    media.setDark(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
