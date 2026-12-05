/// <reference lib="dom" />
import { contextBridge, ipcRenderer } from 'electron';
import {
  resolveLanguage,
  type LanguagePreference,
  type ThemePreference,
} from '@domain/settings/preferences';
import type { EsJournalBridge } from '@shared/ipc';
import { IPC_CHANNELS } from '@shared/ipc-channels';

function argumentValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
}

function applyInitialAppearance(): void {
  const root = document.documentElement;
  if (!root) return;
  const themePreference = argumentValue('initial-theme') as ThemePreference | undefined;
  const languagePreference = argumentValue('initial-language') as LanguagePreference | undefined;
  const resolvedTheme =
    themePreference === 'light' || themePreference === 'dark'
      ? themePreference
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  const systemLanguages =
    navigator.languages && navigator.languages.length > 0
      ? [...navigator.languages]
      : [navigator.language].filter(Boolean);
  const resolvedLanguage = resolveLanguage(languagePreference ?? 'system', systemLanguages);
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
  root.lang = resolvedLanguage;
  root.dir = resolvedLanguage === 'fa' ? 'rtl' : 'ltr';
  root.dataset.language = resolvedLanguage;
}

applyInitialAppearance();

const bridge: EsJournalBridge = {
  preferences: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.preferencesGet),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.preferencesUpdate, patch),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo),
  },
  ping: () => ipcRenderer.invoke(IPC_CHANNELS.ping),
};

contextBridge.exposeInMainWorld('esJournal', bridge);
