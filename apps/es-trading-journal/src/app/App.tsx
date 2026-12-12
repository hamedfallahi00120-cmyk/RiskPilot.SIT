import { useTranslation } from 'react-i18next';
import type { EsJournalBridge } from '@shared/ipc';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { AppShell } from './AppShell';
import { LocalizationProvider } from './providers/LocalizationProvider';
import { PreferencesProvider, usePreferences } from './providers/PreferencesProvider';
import { ThemeProvider } from './providers/ThemeProvider';
import { ToastProvider } from './providers/ToastProvider';

export function App({ bridge }: { bridge?: EsJournalBridge }) {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <PreferencesProvider bridge={bridge}>
          <AppGate />
        </PreferencesProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

function AppGate() {
  const { loading, error, reload } = usePreferences();
  if (loading) return <BootScreen />;
  if (error) return <BootError onRetry={reload} />;
  return (
    <LocalizationProvider>
      <ThemeProvider>
        <AppShell />
      </ThemeProvider>
    </LocalizationProvider>
  );
}

function BootScreen() {
  const { t } = useTranslation();
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <div className="boot-card">
        <img
          className="brand-mark large"
          src="./riskpilot-mark.webp"
          alt="RiskPilot"
        />
        <h1>{t('app.name')}</h1>
        <p>{t('boot.loading')}</p>
        <div className="spinner" aria-hidden="true" />
      </div>
    </div>
  );
}

function BootError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="boot-screen" role="alert">
      <div className="boot-card">
        <div className="eyebrow">{t('app.name')}</div>
        <h1>{t('boot.loadErrorTitle')}</h1>
        <p>{t('boot.loadErrorBody')}</p>
        <button type="button" className="btn btn-primary btn-md" onClick={onRetry}>
          {t('boot.retry')}
        </button>
      </div>
    </div>
  );
}
