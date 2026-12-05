import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type PreferencesPatch,
} from '@domain/settings/preferences';
import type { AppInfo, EsJournalBridge } from '@shared/ipc';
import { getBridge } from '@/services/bridge';

interface PreferencesContextValue {
  bridge: EsJournalBridge;
  preferences: AppPreferences;
  appInfo: AppInfo | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  invalidKeys: string[];
  updatePreferences: (patch: PreferencesPatch) => Promise<void>;
  resetPreferences: () => Promise<void>;
  reload: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({
  children,
  bridge = getBridge(),
}: {
  children: ReactNode;
  bridge?: EsJournalBridge;
}) {
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalidKeys, setInvalidKeys] = useState<string[]>([]);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    bridge.preferences
      .get()
      .then((snapshot) => {
        if (!active) return;
        setPreferences(snapshot.preferences);
        setAppInfo(snapshot.appInfo);
        setInvalidKeys(snapshot.invalidKeys ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError('load-failed');
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bridge, reloadToken]);

  const updatePreferences = useCallback(
    async (patch: PreferencesPatch) => {
      setSaving(true);
      try {
        const snapshot = await bridge.preferences.update(patch);
        setPreferences(snapshot.preferences);
        setAppInfo(snapshot.appInfo);
        setInvalidKeys(snapshot.invalidKeys ?? []);
      } finally {
        setSaving(false);
      }
    },
    [bridge],
  );

  const resetPreferences = useCallback(async () => {
    await updatePreferences(DEFAULT_PREFERENCES);
  }, [updatePreferences]);

  const reload = useCallback(() => setReloadToken((token) => token + 1), []);

  const value = useMemo(
    () => ({
      bridge,
      preferences,
      appInfo,
      loading,
      saving,
      error,
      invalidKeys,
      updatePreferences,
      resetPreferences,
      reload,
    }),
    [
      appInfo,
      bridge,
      error,
      invalidKeys,
      loading,
      preferences,
      reload,
      resetPreferences,
      saving,
      updatePreferences,
    ],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesContextValue {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('usePreferences must be used inside PreferencesProvider');
  return context;
}
