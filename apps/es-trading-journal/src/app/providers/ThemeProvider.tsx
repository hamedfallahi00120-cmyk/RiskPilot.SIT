import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from '@domain/settings/preferences';
import {
  applyThemeToDocument,
  systemPrefersDark,
  watchSystemTheme,
} from '@/services/theme-service';
import { usePreferences } from './PreferencesProvider';

interface ThemeContextValue {
  theme: ThemePreference;
  resolvedTheme: ResolvedTheme;
  systemDark: boolean;
  setTheme: (theme: ThemePreference) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { preferences, updatePreferences } = usePreferences();
  const [systemDark, setSystemDark] = useState(systemPrefersDark);
  const resolvedTheme = resolveTheme(preferences.theme, systemDark);

  useEffect(() => {
    if (preferences.theme !== 'system') return undefined;
    setSystemDark(systemPrefersDark());
    return watchSystemTheme(setSystemDark);
  }, [preferences.theme]);

  useLayoutEffect(() => {
    applyThemeToDocument(resolvedTheme);
  }, [resolvedTheme]);

  const setTheme = useCallback(
    async (theme: ThemePreference) => {
      await updatePreferences({ theme });
    },
    [updatePreferences],
  );

  const value = useMemo(
    () => ({
      theme: preferences.theme,
      resolvedTheme,
      systemDark,
      setTheme,
    }),
    [preferences.theme, resolvedTheme, setTheme, systemDark],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used inside ThemeProvider');
  return context;
}
