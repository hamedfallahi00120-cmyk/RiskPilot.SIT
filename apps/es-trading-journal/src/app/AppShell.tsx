import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  LANGUAGES,
  THEMES,
  resolveTimeZone,
  type LanguagePreference,
  type ScreenId,
  type ThemePreference,
} from '@domain/settings/preferences';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Ltr } from '@/components/Ltr';
import { PreviewModeNotice } from '@/components/PreviewModeNotice';
import { DashboardScreen } from '@/features/dashboard/DashboardScreen';
import { PreparationScreen } from '@/features/preparation/PreparationScreen';
import { JournalScreen } from '@/features/journal/JournalScreen';
import { EvidenceScreen } from '@/features/evidence/EvidenceScreen';
import { PsychologyScreen } from '@/features/psychology/PsychologyScreen';
import { AnalyticsScreen } from '@/features/analytics/AnalyticsScreen';
import { DataManagementScreen } from '@/features/data-management/DataManagementScreen';
import { IntegrationScreen } from '@/features/integration/IntegrationScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { useFormatting } from './providers/FormattingProvider';
import { useLocalization } from './providers/LocalizationProvider';
import { usePreferences } from './providers/PreferencesProvider';
import { useTheme } from './providers/ThemeProvider';
import { useToast } from './providers/ToastProvider';
import type { TradeListFilter } from '@shared/trade-types';
import { SCREENS, screenById } from './routes';

export interface JournalIntent {
  filter: TradeListFilter;
  token: number;
}

export interface ScreenProps {
  onNavigate: (screen: ScreenId) => void;
  onOpenJournal?: (filter: TradeListFilter) => void;
  journalIntent?: JournalIntent | null;
  reviewTargetId?: string | null;
  onSetReviewTarget?: (positionId: string | null) => void;
}

export function AppShell() {
  const { t } = useTranslation();
  const { preferences, updatePreferences, invalidKeys, appInfo } = usePreferences();
  const { language, resolvedLanguage, setLanguage } = useLocalization();
  const { theme, setTheme } = useTheme();
  const { notify } = useToast();
  const formatting = useFormatting();
  const [screen, setScreen] = useState<ScreenId>(preferences.lastScreen);
  const [journalIntent, setJournalIntent] = useState<JournalIntent | null>(null);
  const [reviewTargetId, setReviewTargetId] = useState<string | null>(null);
  const journalIntentSeq = useRef(0);
  const mainRef = useRef<HTMLElement>(null);
  const active = screenById(screen);
  const isPreviewRuntime = appInfo?.runtime === 'preview';

  useEffect(() => {
    setScreen(preferences.lastScreen);
  }, [preferences.lastScreen]);

  useEffect(() => {
    if (invalidKeys.length > 0) {
      notify({ type: 'error', messageKey: 'toast.invalidPreferences' });
    }
  }, [invalidKeys, notify]);

  useEffect(() => {
    document.title = `${t(active.labelKey as never)} · ${t('app.name')}`;
  }, [active.labelKey, resolvedLanguage, t]);

  const navigate = (next: ScreenId) => {
    setScreen(next);
    void updatePreferences({ lastScreen: next }).catch(() => {
      notify({ type: 'error', messageKey: 'toast.saveError' });
    });
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      mainRef.current?.focus({ preventScroll: true });
    });
  };

  const openJournal = (filter: TradeListFilter) => {
    journalIntentSeq.current += 1;
    setJournalIntent({ filter, token: journalIntentSeq.current });
    navigate('journal');
  };

  const onLanguageChange = (value: string) => {
    void setLanguage(value as LanguagePreference).catch(() => {
      notify({ type: 'error', messageKey: 'toast.saveError' });
    });
  };

  const onThemeChange = (value: string) => {
    void setTheme(value as ThemePreference).catch(() => {
      notify({ type: 'error', messageKey: 'toast.saveError' });
    });
  };

  const resolvedTimeZone = resolveTimeZone(preferences.timezone);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t('nav.skipToContent')}
      </a>
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            {t('app.brandMark')}
          </div>
          <div>
            <div className="brand-title">{t('app.name')}</div>
            <div className="brand-sub">{t('app.subtitle')}</div>
          </div>
        </div>

        <div className="profile-card">
          <div className="profile-top">
            <span className="profile-name">{t('shell.profileName')}</span>
            <Badge tone="success">{t('common.localOnly')}</Badge>
          </div>
          <div className="profile-caption">{t('shell.profileCaption')}</div>
        </div>

        <nav className="nav-block" aria-label={t('nav.mainLabel')}>
          <div className="nav-label">{t('nav.groupWorkspace')}</div>
          <div className="nav-list">
            {SCREENS.filter((item) => item.group === 'workspace').map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${screen === item.id ? 'active' : ''}`}
                aria-current={screen === item.id ? 'page' : undefined}
                data-screen={item.id}
                onClick={() => navigate(item.id)}
              >
                <span className="nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{t(item.labelKey as never)}</span>
              </button>
            ))}
          </div>
        </nav>

        <nav className="nav-block" aria-label={t('nav.groupSystem')}>
          <div className="nav-label">{t('nav.groupSystem')}</div>
          <div className="nav-list">
            {SCREENS.filter((item) => item.group === 'system').map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${screen === item.id ? 'active' : ''}`}
                aria-current={screen === item.id ? 'page' : undefined}
                data-screen={item.id}
                onClick={() => navigate(item.id)}
              >
                <span className="nav-icon" aria-hidden="true">
                  {item.icon}
                </span>
                <span>{t(item.labelKey as never)}</span>
              </button>
            ))}
          </div>
        </nav>

        <div className="sidebar-bottom">
          <div className="local-card">
            <strong>● {t('shell.localCardTitle')}</strong>
            <p>{t('shell.localCardBody')}</p>
          </div>
          <div className="sidebar-note">{t('shell.sidebarNote')}</div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-title">
            <div className="breadcrumb">
              {t('shell.breadcrumbRoot')} <span aria-hidden="true">/</span>{' '}
              <span>{t(active.labelKey as never)}</span>
            </div>
          </div>
          <div className="topbar-actions">
            <div
              className="date-chip"
              title={t('shell.dateTooltip', { timeZone: `\u2066${resolvedTimeZone}\u2069` })}
            >
              <Ltr>{formatting.dateOnly(new Date(), { dateStyle: 'medium' })}</Ltr>
            </div>
            <label className="preference-control">
              <span>{t('preferences.language')}</span>
              <select
                value={language}
                onChange={(event) => onLanguageChange(event.target.value)}
                aria-label={t('a11y.languageSelector')}
                data-testid="language-select"
              >
                {LANGUAGES.map((option) => (
                  <option key={option} value={option}>
                    {option === 'system'
                      ? t('preferences.system')
                      : option === 'en'
                        ? t('preferences.english')
                        : t('preferences.persian')}
                  </option>
                ))}
              </select>
            </label>
            <label className="preference-control">
              <span>{t('preferences.theme')}</span>
              <select
                value={theme}
                onChange={(event) => onThemeChange(event.target.value)}
                aria-label={t('a11y.themeSelector')}
                data-testid="theme-select"
              >
                {THEMES.map((option) => (
                  <option key={option} value={option}>
                    {option === 'system'
                      ? t('preferences.system')
                      : option === 'light'
                        ? t('preferences.light')
                        : t('preferences.dark')}
                  </option>
                ))}
              </select>
            </label>
            <div className="status-chip">● {t('shell.localChip')}</div>
            <Button
              variant="primary"
              onClick={() => navigate('journal')}
              title={t('shell.logTradeOpen')}
              aria-label={t('shell.logTradeOpen')}
            >
              ＋ {t('shell.logTrade')}
            </Button>
          </div>
        </header>

        <main id="main-content" className="main-content" tabIndex={-1} ref={mainRef}>
          {isPreviewRuntime ? <PreviewModeNotice /> : null}
          {screen === 'dashboard' ? <DashboardScreen onNavigate={navigate} /> : null}
          {screen === 'preparation' ? (
            <PreparationScreen onNavigate={navigate} onOpenJournal={openJournal} />
          ) : null}
          {screen === 'journal' ? (
            <JournalScreen
              onNavigate={navigate}
              journalIntent={journalIntent}
              onSetReviewTarget={setReviewTargetId}
            />
          ) : null}
          {screen === 'evidence' ? (
            <EvidenceScreen
              onNavigate={navigate}
              reviewTargetId={reviewTargetId}
              onSetReviewTarget={setReviewTargetId}
            />
          ) : null}
          {screen === 'psychology' ? (
            <PsychologyScreen
              onNavigate={navigate}
              reviewTargetId={reviewTargetId}
              onSetReviewTarget={setReviewTargetId}
            />
          ) : null}
          {screen === 'analytics' ? <AnalyticsScreen onNavigate={navigate} /> : null}
          {screen === 'data' ? <DataManagementScreen onNavigate={navigate} /> : null}
          {screen === 'integration' ? <IntegrationScreen onNavigate={navigate} /> : null}
          {screen === 'settings' ? <SettingsScreen onNavigate={navigate} /> : null}
          <footer className="footer-note">
            {t('shell.footer', { app: t('app.name'), subtitle: t('app.subtitle') })}
          </footer>
        </main>
      </div>
    </div>
  );
}
