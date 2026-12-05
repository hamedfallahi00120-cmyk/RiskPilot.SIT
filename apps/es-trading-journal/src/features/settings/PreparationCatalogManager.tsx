import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CATALOG_KEYS, type CatalogKey } from '@domain/preparation/types';
import { TIMEZONE_OPTIONS } from '@domain/settings/preferences';
import type { CatalogTermRecord } from '@shared/preparation-types';
import type { SessionDefinitionRecord } from '@shared/trade-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Field } from '@/components/Field';
import { Ltr } from '@/components/Ltr';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';

const EMPTY_SESSION = { name: '', timezone: 'America/New_York', start: '', end: '' };
const EMPTY_TERM = { labelEn: '', labelFa: '', code: '' };

export function PreparationCatalogManager() {
  const { t } = useTranslation();
  const { bridge } = usePreferences();
  const { resolvedLanguage } = useLocalization();
  const { notify } = useToast();

  const [sessions, setSessions] = useState<SessionDefinitionRecord[]>([]);
  const [terms, setTerms] = useState<CatalogTermRecord[]>([]);
  const [activeKey, setActiveKey] = useState<CatalogKey>('market_condition');
  const [sessionForm, setSessionForm] = useState(EMPTY_SESSION);
  const [termForm, setTermForm] = useState(EMPTY_TERM);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [sessionList, termList] = await Promise.all([
        bridge.catalogue.sessions(),
        bridge.catalogue.terms(),
      ]);
      setSessions(sessionList);
      setTerms(termList);
    } catch (cause) {
      notify({
        type: 'error',
        messageKey: 'settings.catalog.loadError',
        values: { message: cause instanceof Error ? cause.message : '' },
      });
    }
  }, [bridge, notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (operation: () => Promise<void>, successKey: string) => {
    setBusy(true);
    setError(null);
    try {
      await operation();
      notify({ type: 'success', messageKey: successKey });
      await load();
    } catch (cause) {
      setError(
        cause instanceof TradeBridgeError
          ? (Object.values(cause.fieldErrors)[0] ?? cause.message)
          : t('settings.catalog.saveError'),
      );
    } finally {
      setBusy(false);
    }
  };

  const addSession = () => {
    void run(async () => {
      await bridge.catalogue.createSession({
        name: sessionForm.name.trim(),
        timezone: sessionForm.timezone,
        startLocalTime: sessionForm.start.trim() || null,
        endLocalTime: sessionForm.end.trim() || null,
      });
      setSessionForm(EMPTY_SESSION);
    }, 'settings.catalog.sessionSaved');
  };

  const archiveSession = (session: SessionDefinitionRecord) => {
    void run(async () => {
      await bridge.catalogue.archiveSession(session.id);
    }, 'settings.catalog.sessionArchived');
  };

  const addTerm = () => {
    void run(async () => {
      await bridge.catalogue.createTerm({
        catalogKey: activeKey,
        labelEn: termForm.labelEn.trim(),
        labelFa: termForm.labelFa.trim(),
        ...(termForm.code.trim() ? { code: termForm.code.trim() } : {}),
      });
      setTermForm(EMPTY_TERM);
    }, 'settings.catalog.termSaved');
  };

  const archiveTerm = (term: CatalogTermRecord) => {
    void run(async () => {
      await bridge.catalogue.archiveTerm(term.id);
    }, 'settings.catalog.termArchived');
  };

  const label = (term: CatalogTermRecord) =>
    resolvedLanguage === 'fa' ? term.labelFa : term.labelEn;
  const visibleTerms = terms.filter((term) => term.catalogKey === activeKey);

  return (
    <>
      <Card
        title={t('settings.catalog.sessionsTitle')}
        subtitle={t('settings.catalog.sessionsBody')}
      >
        {sessions.length === 0 ? (
          <p className="muted">{t('settings.catalog.noSessions')}</p>
        ) : (
          <div className="catalog-term-list">
            {sessions.map((session) => (
              <div className="catalog-term-row" key={session.id}>
                <span>{session.name}</span>
                <Ltr className="muted">{session.timezone}</Ltr>
                {session.isActive ? null : (
                  <Badge tone="muted">{t('settings.catalog.archived')}</Badge>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || !session.isActive}
                  onClick={() => archiveSession(session)}
                >
                  {t('settings.catalog.archive')}
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="form-grid">
          <Field label={t('settings.catalog.sessionName')} htmlFor="session-name">
            <input
              id="session-name"
              className="input"
              value={sessionForm.name}
              onChange={(event) =>
                setSessionForm((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Field>
          <Field label={t('settings.catalog.sessionTimezone')} htmlFor="session-timezone">
            <select
              id="session-timezone"
              className="select"
              value={sessionForm.timezone}
              onChange={(event) =>
                setSessionForm((current) => ({ ...current, timezone: event.target.value }))
              }
            >
              {TIMEZONE_OPTIONS.filter((zone) => zone !== 'system').map((zone) => (
                <option key={zone} value={zone} dir="ltr">
                  {zone}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('settings.catalog.sessionStart')} htmlFor="session-start">
            <input
              id="session-start"
              className="input"
              dir="ltr"
              placeholder="HH:MM"
              value={sessionForm.start}
              onChange={(event) =>
                setSessionForm((current) => ({ ...current, start: event.target.value }))
              }
            />
          </Field>
          <Field label={t('settings.catalog.sessionEnd')} htmlFor="session-end">
            <input
              id="session-end"
              className="input"
              dir="ltr"
              placeholder="HH:MM"
              value={sessionForm.end}
              onChange={(event) =>
                setSessionForm((current) => ({ ...current, end: event.target.value }))
              }
            />
          </Field>
        </div>
        <div className="form-actions">
          <Button onClick={addSession} disabled={busy || sessionForm.name.trim() === ''}>
            {t('settings.catalog.addSession')}
          </Button>
        </div>
      </Card>

      <Card
        title={t('settings.catalog.marketContextTitle')}
        subtitle={t('settings.catalog.marketContextBody')}
      >
        <Field label={t('settings.catalog.catalogKey')} htmlFor="catalog-key">
          <select
            id="catalog-key"
            className="select"
            value={activeKey}
            onChange={(event) => {
              setActiveKey(event.target.value as CatalogKey);
              setTermForm(EMPTY_TERM);
            }}
          >
            {CATALOG_KEYS.map((key) => (
              <option key={key} value={key}>
                {t(`preparation.catalogKeys.${key}` as never)}
              </option>
            ))}
          </select>
        </Field>
        <div className="catalog-term-list">
          {visibleTerms.length === 0 ? (
            <p className="muted">{t('settings.catalog.noTerms')}</p>
          ) : null}
          {visibleTerms.map((term) => (
            <div className="catalog-term-row" key={term.id}>
              <span>{label(term)}</span>
              <Ltr className="muted">{term.code}</Ltr>
              {term.isActive ? null : <Badge tone="muted">{t('settings.catalog.archived')}</Badge>}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy || !term.isActive}
                onClick={() => archiveTerm(term)}
              >
                {t('settings.catalog.archive')}
              </Button>
            </div>
          ))}
        </div>
        <div className="form-grid">
          <Field label={t('settings.catalog.termLabelEn')} htmlFor="term-label-en">
            <input
              id="term-label-en"
              className="input"
              dir="ltr"
              value={termForm.labelEn}
              onChange={(event) =>
                setTermForm((current) => ({ ...current, labelEn: event.target.value }))
              }
            />
          </Field>
          <Field label={t('settings.catalog.termLabelFa')} htmlFor="term-label-fa">
            <input
              id="term-label-fa"
              className="input"
              dir="rtl"
              value={termForm.labelFa}
              onChange={(event) =>
                setTermForm((current) => ({ ...current, labelFa: event.target.value }))
              }
            />
          </Field>
          <Field
            label={t('settings.catalog.termCode')}
            htmlFor="term-code"
            hint={t('settings.catalog.termCodeHint')}
          >
            <input
              id="term-code"
              className="input"
              dir="ltr"
              value={termForm.code}
              onChange={(event) =>
                setTermForm((current) => ({ ...current, code: event.target.value }))
              }
            />
          </Field>
        </div>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="form-actions">
          <Button
            onClick={addTerm}
            disabled={busy || termForm.labelEn.trim() === '' || termForm.labelFa.trim() === ''}
          >
            {t('settings.catalog.addTerm')}
          </Button>
        </div>
      </Card>
    </>
  );
}
