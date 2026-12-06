import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import i18n from '@/i18n';
import { resetPreviewBridgeForTests } from '@/services/bridge';
import { applyLanguageToDocument } from '@/services/theme-service';

window.scrollTo = vi.fn();
HTMLElement.prototype.scrollIntoView = vi.fn();

beforeEach(async () => {
  await i18n.changeLanguage('en');
  applyLanguageToDocument('en');
  document.documentElement.removeAttribute('data-theme');
  document.title = '';
  window.esJournal = undefined;
  delete window.__ES_JOURNAL_PREVIEW_PREFS__;
  resetPreviewBridgeForTests();
});

afterEach(() => {
  cleanup();
});
