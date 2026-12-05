import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BASE_CURRENCIES,
  CALENDARS,
  DEFAULT_PREFERENCES,
  LANGUAGES,
  THEMES,
  TIMEZONE_OPTIONS,
  type AppPreferences,
} from '@domain/settings/preferences';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Field } from '@/components/Field';
import { InfoTip } from '@/components/InfoTip';
import { Ltr } from '@/components/Ltr';
import { PageHeader } from '@/components/PageHeader';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { preferencesSchema } from '@shared/preferences-schema';
import type { TradeOptions } from '@shared/trade-types';
import { CatalogManager } from './CatalogManager';
import { PreparationCatalogManager } from './PreparationCatalogManager';

const TIMEZONE_LABEL_KEYS: Record<string, string> = {
  system: 'preferences.timezoneSystem',
  UTC: 'preferences.timezoneUtc',
  'America/New_York': 'preferences.timezoneNewYork',
  'America/Chicago': 'preferences.timezoneChicago',
  'Europe/London': 'preferences.timezoneLondon',
  'Asia/Tehran': 'preferences.timezoneTehran',
};

export function SettingsScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const { bridge, preferences, appInfo, updatePreferences, resetPreferences, saving } =
    usePreferences();
  const { notify } = useToast();
  const [draft, setDraft] = useState<AppPreferences>(preferences);
  const [resetOpen, setResetOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<TradeOptions | null>(null);

  useEffect(() => {
    let active = true;
    bridge.trades
      .options()
      .then((snapshot) => {
        if (active) setCatalog(snapshot.options);
      })
      .catch(() => {
        if (active) setCatalog(null);
      });
    return () => {
      active = false;
    };
  }, [bridge]);

  useEffect(() => {
    setDraft(preferences);
  }, [preferences]);

  const patchDraft = <Key extends keyof AppPreferences>(key: Key, value: AppPreferences[Key]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setFormError(null);
  };

  const onSave = async () => {
    const parsed = preferencesSchema.safeParse(draft);
    if (!parsed.success) {
      setFormError(t('validation.preferencesInvalid'));
      notify({ type: 'error', messageKey: 'toast.saveError' });
      return;
    }
    try {
      await updatePreferences(parsed.data);
      notify({ type: 'success', messageKey: 'settings.saveSuccess' });
    } catch {
      setFormError(t('validation.saveFailed'));
      notify({ type: 'error', messageKey: 'toast.saveError' });
    }
  };

  const onReset = async () => {
    try {
      await resetPreferences();
      setDraft(DEFAULT_PREFERENCES);
      setResetOpen(false);
      notify({ type: 'success', messageKey: 'toast.reset' });
    } catch {
      notify({ type: 'error', messageKey: 'toast.saveError' });
    }
  };

  const dataActions = [
    'exportJson',
    'exportCsv',
    'importJson',
    'backup',
    'restore',
    'deleteAll',
  ] as const;

  return (
    <>
      <PageHeader
        eyebrow={t('settings.eyebrow')}
        title={t('settings.title')}
        description={t('settings.description')}
      />

      <div className="settings-grid">
        <Card
          title={t('settings.preferencesTitle')}
          subtitle={t('settings.preferencesBody')}
          action={saving ? <Badge tone="accent">{t('common.loading')}</Badge> : null}
        >
          <form
            className="form-grid"
            aria-label={t('a11y.preferencesForm')}
            onSubmit={(event) => {
              event.preventDefault();
              void onSave();
            }}
          >
            <Field
              label={t('preferences.language')}
              htmlFor="settings-language"
              hint={
                <>
                  {t('settings.languageSystemHint')}{' '}
                  <InfoTip
                    label={t('preferences.languageTooltip')}
                    text={t('preferences.languageTooltip')}
                  />
                </>
              }
            >
              <select
                id="settings-language"
                className="select"
                value={draft.language}
                onChange={(event) =>
                  patchDraft('language', event.target.value as AppPreferences['language'])
                }
              >
                {LANGUAGES.map((value) => (
                  <option key={value} value={value}>
                    {value === 'system'
                      ? t('preferences.system')
                      : value === 'en'
                        ? t('preferences.english')
                        : t('preferences.persian')}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t('preferences.theme')}
              htmlFor="settings-theme"
              hint={
                <>
                  {t('settings.themeSystemHint')}{' '}
                  <InfoTip
                    label={t('preferences.themeTooltip')}
                    text={t('preferences.themeTooltip')}
                  />
                </>
              }
            >
              <select
                id="settings-theme"
                className="select"
                value={draft.theme}
                onChange={(event) =>
                  patchDraft('theme', event.target.value as AppPreferences['theme'])
                }
              >
                {THEMES.map((value) => (
                  <option key={value} value={value}>
                    {value === 'system'
                      ? t('preferences.system')
                      : value === 'light'
                        ? t('preferences.light')
                        : t('preferences.dark')}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t('preferences.timezone')}
              htmlFor="settings-timezone"
              hint={
                <>
                  {t('settings.timezoneHint')}{' '}
                  <InfoTip
                    label={t('preferences.timezoneTooltip')}
                    text={t('preferences.timezoneTooltip')}
                  />
                </>
              }
            >
              <select
                id="settings-timezone"
                className="select"
                value={draft.timezone}
                onChange={(event) => patchDraft('timezone', event.target.value)}
              >
                {TIMEZONE_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t((TIMEZONE_LABEL_KEYS[value] ?? value) as never)}
                  </option>
                ))}
                {!TIMEZONE_OPTIONS.some((option) => option === draft.timezone) ? (
                  <option value={draft.timezone} dir="ltr">
                    {draft.timezone}
                  </option>
                ) : null}
              </select>
            </Field>

            <Field
              label={t('preferences.calendar')}
              htmlFor="settings-calendar"
              hint={
                <>
                  {t('settings.calendarHint')}{' '}
                  <InfoTip
                    label={t('preferences.calendarTooltip')}
                    text={t('preferences.calendarTooltip')}
                  />
                </>
              }
            >
              <select
                id="settings-calendar"
                className="select"
                value={draft.calendar}
                onChange={(event) =>
                  patchDraft('calendar', event.target.value as AppPreferences['calendar'])
                }
              >
                {CALENDARS.map((value) => (
                  <option key={value} value={value}>
                    {value === 'gregorian' ? t('preferences.gregorian') : t('preferences.jalali')}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t('preferences.baseCurrency')}
              htmlFor="settings-currency"
              hint={t('settings.baseCurrencyHint')}
            >
              <select
                id="settings-currency"
                className="select"
                value={draft.baseCurrency}
                onChange={(event) =>
                  patchDraft('baseCurrency', event.target.value as AppPreferences['baseCurrency'])
                }
              >
                {BASE_CURRENCIES.map((value) => (
                  <option key={value} value={value} dir="ltr">
                    {value}
                  </option>
                ))}
              </select>
            </Field>

            <Field
              label={t('preferences.defaultInstrument')}
              htmlFor="settings-default-instrument"
              hint={t('settings.defaultInstrumentHint')}
            >
              <select
                id="settings-default-instrument"
                className="select"
                value={draft.defaultInstrumentId}
                onChange={(event) => patchDraft('defaultInstrumentId', event.target.value)}
              >
                <option value="">{t('common.notSet')}</option>
                {catalog?.instruments.map((instrument) => (
                  <option key={instrument.id} value={instrument.id}>
                    {instrument.symbol} · {instrument.displayName}
                  </option>
                ))}
                {draft.defaultInstrumentId &&
                !catalog?.instruments.some(
                  (instrument) => instrument.id === draft.defaultInstrumentId,
                ) ? (
                  <option value={draft.defaultInstrumentId} dir="ltr">
                    {draft.defaultInstrumentId}
                  </option>
                ) : null}
              </select>
            </Field>

            <Field
              label={t('preferences.defaultSession')}
              htmlFor="settings-default-session"
              hint={t('settings.defaultSessionHint')}
            >
              <select
                id="settings-default-session"
                className="select"
                value={draft.defaultSession}
                onChange={(event) => patchDraft('defaultSession', event.target.value)}
              >
                <option value="">{t('common.notSet')}</option>
                {catalog?.sessions.map((session) => (
                  <option key={session.id} value={session.name}>
                    {session.name}
                  </option>
                ))}
                {draft.defaultSession &&
                !catalog?.sessions.some((session) => session.name === draft.defaultSession) ? (
                  <option value={draft.defaultSession} dir="ltr">
                    {draft.defaultSession}
                  </option>
                ) : null}
              </select>
            </Field>

            {formError ? (
              <p className="form-error" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="form-actions">
              <Button variant="secondary" onClick={() => setResetOpen(true)} disabled={saving}>
                {t('settings.resetPreferences')}
              </Button>
              <Button variant="primary" type="submit" disabled={saving}>
                {t('settings.savePreferences')}
              </Button>
            </div>
          </form>
        </Card>

        <Card title={t('settings.workspaceTitle')} subtitle={t('settings.workspaceNote')}>
          <dl className="kv-list">
            <div>
              <dt>{t('settings.dataRoot')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.dataRoot}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.runtime')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.runtime}</Ltr> : t('common.notAvailable')}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <CatalogManager />

      <PreparationCatalogManager />

      <Card title={t('settings.dataTitle')} subtitle={t('settings.dataBody')}>
        <div className="data-actions">
          {dataActions.map((action) => (
            <Button key={action} disabled title={t('settings.dataUnavailable')}>
              {t(`settings.${action}` as never)}
            </Button>
          ))}
        </div>
        <Badge tone="muted">{t('settings.dataUnavailable')}</Badge>
      </Card>

      <div className="settings-grid">
        <Card title={t('settings.versionsTitle')}>
          <dl className="kv-list">
            <div>
              <dt>{t('settings.appVersion')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.appVersion}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.dbSchemaVersion')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.dbSchemaVersion}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.exportVersion')}</dt>
              <dd>{appInfo ? <Ltr>{appInfo.exportVersion}</Ltr> : t('common.notAvailable')}</dd>
            </div>
            <div>
              <dt>{t('settings.metricVersion')}</dt>
              <dd>
                {appInfo ? <Ltr>{appInfo.metricDefinitionVersion}</Ltr> : t('common.notAvailable')}
              </dd>
            </div>
            <div>
              <dt>{t('settings.eaAdapterVersion')}</dt>
              <dd>
                {appInfo
                  ? (appInfo.eaAdapterVersion ?? t('settings.notInstalled'))
                  : t('common.notAvailable')}
              </dd>
            </div>
          </dl>
        </Card>

        <Card title={t('settings.aboutTitle')}>
          <p>{t('settings.aboutBody')}</p>
        </Card>
      </div>

      <ConfirmDialog
        open={resetOpen}
        title={t('settings.resetConfirmTitle')}
        body={t('settings.resetConfirmBody')}
        confirmLabel={t('settings.resetConfirmAction')}
        onConfirm={() => void onReset()}
        onCancel={() => setResetOpen(false)}
      />
    </>
  );
}
