import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  resolveLanguage,
  type LanguagePreference,
  type ResolvedLanguage,
} from '@domain/settings/preferences';
import i18n from '@/i18n';
import { applyLanguageToDocument, systemLanguages } from '@/services/theme-service';
import { usePreferences } from './PreferencesProvider';

interface LocalizationContextValue {
  language: LanguagePreference;
  resolvedLanguage: ResolvedLanguage;
  direction: 'rtl' | 'ltr';
  setLanguage: (language: LanguagePreference) => Promise<void>;
}

const LocalizationContext = createContext<LocalizationContextValue | null>(null);

export function LocalizationProvider({ children }: { children: ReactNode }) {
  const { preferences, updatePreferences } = usePreferences();
  const { i18n: translation } = useTranslation();
  const resolvedLanguage = resolveLanguage(preferences.language, systemLanguages());
  const direction: 'rtl' | 'ltr' = resolvedLanguage === 'fa' ? 'rtl' : 'ltr';

  useLayoutEffect(() => {
    applyLanguageToDocument(resolvedLanguage);
    if (translation.language !== resolvedLanguage) {
      void translation.changeLanguage(resolvedLanguage);
    }
  }, [resolvedLanguage, translation]);

  const setLanguage = useCallback(
    async (language: LanguagePreference) => {
      await updatePreferences({ language });
    },
    [updatePreferences],
  );

  const value = useMemo(
    () => ({
      language: preferences.language,
      resolvedLanguage,
      direction,
      setLanguage,
    }),
    [direction, preferences.language, resolvedLanguage, setLanguage],
  );

  return <LocalizationContext.Provider value={value}>{children}</LocalizationContext.Provider>;
}

export function useLocalization(): LocalizationContextValue {
  const context = useContext(LocalizationContext);
  if (!context) throw new Error('useLocalization must be used inside LocalizationProvider');
  return context;
}

export { i18n };
