import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MARKET_BIASES,
  PLAN_STATUSES,
  type CatalogKey,
  type ChecklistState,
  type MarketBias,
  type PlanStatus,
} from '@domain/preparation/types';
import type {
  DailyPlanRecord,
  DailyPlanSummary,
  PreparationOptions,
} from '@shared/preparation-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Field';
import { Ltr } from '@/components/Ltr';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  PlanFormError,
  createEmptyPlanForm,
  formToInput,
  newLevelRow,
  planToForm,
  type LevelFormRow,
  type PlanFormState,
} from './plan-form-state';

type LevelKey = 'importantHighLow' | 'auctionLevels';

function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof TradeBridgeError) return error.message;
  if (error instanceof PlanFormError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function PreparationScreen({ onOpenJournal }: ScreenProps) {
  const { t } = useTranslation();
  const { bridge, preferences } = usePreferences();
  const { resolvedLanguage } = useLocalization();
  const formatting = useFormatting();
  const { notify } = useToast();

  const [options, setOptions] = useState<PreparationOptions | null>(null);
  const [form, setForm] = useState<PlanFormState | null>(null);
  const [linkedTrades, setLinkedTrades] = useState<DailyPlanRecord['linkedTrades']>([]);
  const [recent, setRecent] = useState<DailyPlanSummary[]>([]);
  const [isDemo, setIsDemo] = useState(false);
  const [identityLabels, setIdentityLabels] = useState<{
    account: string | null;
    instrument: string | null;
  }>({ account: null, instrument: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);

  const termLabel = useCallback(
    (labelEn: string, labelFa: string) => (resolvedLanguage === 'fa' ? labelFa : labelEn),
    [resolvedLanguage],
  );

  const termsFor = useCallback(
    (key: CatalogKey) =>
      (options?.terms ?? []).filter((term) => term.catalogKey === key && term.isActive),
    [options],
  );

  const catalogLabel = useCallback(
    (key: CatalogKey, code: string) => {
      const term = (options?.terms ?? []).find(
        (item) => item.catalogKey === key && item.code === code,
      );
      return term ? termLabel(term.labelEn, term.labelFa) : code;
    },
    [options, termLabel],
  );

  const accountOptions = useMemo(() => {
    const active = (options?.accounts ?? []).filter(
      (account) => account.isActive && !account.isDemo,
    );
    const current = (options?.accounts ?? []).find((account) => account.id === form?.accountId);
    return current && !active.some((account) => account.id === current.id)
      ? [...active, current]
      : active;
  }, [options, form?.accountId]);

  const instrumentOptions = useMemo(() => {
    const active = (options?.instruments ?? []).filter((instrument) => instrument.isActive);
    const current = (options?.instruments ?? []).find(
      (instrument) => instrument.id === form?.instrumentId,
    );
    return current && !active.some((instrument) => instrument.id === current.id)
      ? [...active, current]
      : active;
  }, [options, form?.instrumentId]);

  const refreshRecent = useCallback(async () => {
    try {
      setRecent(await bridge.preparation.list({ limit: 8 }));
    } catch {
      setRecent([]);
    }
  }, [bridge]);

  const loadIdentity = useCallback(
    async (identity: {
      tradingDate: string;
      sessionName: string;
      accountId: string;
      instrumentId: string;
    }) => {
      const plan = await bridge.preparation.find({
        tradingDate: identity.tradingDate,
        sessionName: identity.sessionName,
        accountId: identity.accountId === '' ? null : identity.accountId,
        instrumentId: identity.instrumentId,
      });
      if (plan) {
        setForm(planToForm(plan));
        setLinkedTrades(plan.linkedTrades);
        setIsDemo(plan.isDemo);
        setIdentityLabels({
          account: plan.accountAlias ?? plan.accountId,
          instrument: `${plan.instrumentSymbol} · ${plan.instrumentDisplayName}`,
        });
      } else {
        setIsDemo(false);
        setIdentityLabels({ account: null, instrument: null });
      }
      return plan;
    },
    [bridge],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const loaded = await bridge.preparation.options();
        if (!active) return;
        setOptions(loaded);
        const preferredInstrument = loaded.instruments.some(
          (instrument) => instrument.id === preferences.defaultInstrumentId && instrument.isActive,
        )
          ? preferences.defaultInstrumentId
          : loaded.defaults.instrumentId;
        const empty = createEmptyPlanForm({
          tradingDate: localDateString(),
          sessionName: preferences.defaultSession || loaded.defaults.sessionName,
          instrumentId: preferredInstrument,
          accountId: loaded.defaults.accountId,
        });
        setForm(empty);
        const existing = await loadIdentity({
          tradingDate: empty.tradingDate,
          sessionName: empty.sessionName,
          accountId: empty.accountId,
          instrumentId: empty.instrumentId,
        });
        if (!active) return;
        if (!existing) setForm(empty);
        setLoading(false);
        await refreshRecent();
      } catch (error) {
        if (!active) return;
        setLoadError(errorMessage(error, 'The daily plan could not be loaded.'));
        setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [
    bridge,
    loadIdentity,
    preferences.defaultInstrumentId,
    preferences.defaultSession,
    refreshRecent,
  ]);

  const patchForm = (patch: Partial<PlanFormState>) => {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setDirty(true);
  };

  const changeIdentity = (
    patch: Partial<
      Pick<PlanFormState, 'tradingDate' | 'sessionName' | 'instrumentId' | 'accountId'>
    >,
  ) => {
    setForm((current) =>
      current
        ? {
            ...current,
            ...patch,
            id: null,
            status: current.id ? 'draft' : current.status,
          }
        : current,
    );
    setLinkedTrades([]);
    setIsDemo(false);
    setIdentityLabels({ account: null, instrument: null });
    setDirty(true);
  };

  const guard = (action: () => void) => {
    if (dirty) setDiscardAction(() => action);
    else action();
  };

  const handleNew = () => {
    if (!options || !form) return;
    guard(() => {
      const activeAccount = options.accounts.some(
        (account) => account.id === form.accountId && account.isActive && !account.isDemo,
      )
        ? form.accountId
        : (options.defaults.accountId ?? null);
      const activeInstrument = options.instruments.some(
        (instrument) => instrument.id === form.instrumentId && instrument.isActive,
      )
        ? form.instrumentId
        : options.defaults.instrumentId;
      const activeSession = options.sessions.some((session) => session.name === form.sessionName)
        ? form.sessionName
        : options.defaults.sessionName;
      setForm(
        createEmptyPlanForm({
          tradingDate: localDateString(),
          sessionName: activeSession,
          instrumentId: activeInstrument,
          accountId: activeAccount === '' ? null : activeAccount,
        }),
      );
      setLinkedTrades([]);
      setIsDemo(false);
      setIdentityLabels({ account: null, instrument: null });
      setDirty(false);
    });
  };

  const handleLoad = () => {
    if (!form) return;
    guard(() => {
      void (async () => {
        try {
          const plan = await loadIdentity({
            tradingDate: form.tradingDate,
            sessionName: form.sessionName,
            accountId: form.accountId,
            instrumentId: form.instrumentId,
          });
          setDirty(false);
          if (plan) notify({ type: 'success', messageKey: 'preparation.planLoaded' });
          else notify({ type: 'info', messageKey: 'preparation.noPlanFound' });
        } catch (error) {
          notify({
            type: 'error',
            messageKey: 'preparation.loadErrorWithMessage',
            values: { message: errorMessage(error, t('preparation.loadError')) },
          });
        }
      })();
    });
  };

  const handleOpenRecent = (summary: DailyPlanSummary) => {
    guard(() => {
      void (async () => {
        try {
          const plan = await bridge.preparation.get(summary.id);
          setForm(planToForm(plan));
          setLinkedTrades(plan.linkedTrades);
          setIsDemo(plan.isDemo);
          setIdentityLabels({
            account: plan.accountAlias ?? plan.accountId,
            instrument: `${plan.instrumentSymbol} · ${plan.instrumentDisplayName}`,
          });
          setDirty(false);
        } catch (error) {
          notify({
            type: 'error',
            messageKey: 'preparation.loadErrorWithMessage',
            values: { message: errorMessage(error, t('preparation.loadError')) },
          });
        }
      })();
    });
  };

  const handleSave = async () => {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await bridge.preparation.save(formToInput(form));
      setForm(planToForm(saved));
      setLinkedTrades(saved.linkedTrades);
      setIsDemo(saved.isDemo);
      setIdentityLabels({
        account: saved.accountAlias ?? saved.accountId,
        instrument: `${saved.instrumentSymbol} · ${saved.instrumentDisplayName}`,
      });
      setDirty(false);
      notify({ type: 'success', messageKey: 'preparation.saved' });
      await refreshRecent();
    } catch (error) {
      const fieldErrors = error instanceof TradeBridgeError ? error.fieldErrors : {};
      notify({
        type: 'error',
        messageKey: 'preparation.saveErrorWithMessage',
        values: {
          message: Object.values(fieldErrors)[0] ?? errorMessage(error, t('preparation.saveError')),
        },
      });
    } finally {
      setSaving(false);
    }
  };

  const updateLevel = (key: LevelKey, id: string, patch: Partial<LevelFormRow>) => {
    setForm((current) =>
      current
        ? {
            ...current,
            [key]: current[key].map((row) => (row.id === id ? { ...row, ...patch } : row)),
          }
        : current,
    );
    setDirty(true);
  };

  const addLevel = (key: LevelKey) => {
    setForm((current) =>
      current ? { ...current, [key]: [...current[key], newLevelRow()] } : current,
    );
    setDirty(true);
  };

  const removeLevel = (key: LevelKey, id: string) => {
    setForm((current) =>
      current ? { ...current, [key]: current[key].filter((row) => row.id !== id) } : current,
    );
    setDirty(true);
  };

  const updateChecklist = (
    code: string,
    itemId: string | null,
    patch: Partial<{ state: ChecklistState; note: string }>,
  ) => {
    setForm((current) => {
      if (!current) return current;
      const existing = current.checklist.find((entry) => entry.code === code);
      const nextEntry = {
        itemId: existing?.itemId ?? itemId,
        code,
        state: existing?.state ?? ('unknown' as ChecklistState),
        note: existing?.note ?? '',
        ...patch,
      };
      return {
        ...current,
        checklist: [...current.checklist.filter((entry) => entry.code !== code), nextEntry],
      };
    });
    setDirty(true);
  };

  const checklistRows = useMemo(() => {
    if (!form) return [];
    const template = termsFor('checklist');
    const saved = new Map(form.checklist.map((entry) => [entry.code, entry]));
    const rows: Array<{
      itemId: string | null;
      code: string;
      label: string;
      state: ChecklistState;
      note: string;
    }> = template.map((term) => {
      const entry = saved.get(term.code);
      return {
        itemId: entry?.itemId ?? term.id,
        code: term.code,
        label: termLabel(term.labelEn, term.labelFa),
        state: entry?.state ?? ('unknown' as ChecklistState),
        note: entry?.note ?? '',
      };
    });
    for (const entry of form.checklist) {
      if (template.some((term) => term.code === entry.code)) continue;
      const term = (options?.terms ?? []).find(
        (item) => item.catalogKey === 'checklist' && item.code === entry.code,
      );
      rows.push({
        itemId: entry.itemId,
        code: entry.code,
        label: term ? termLabel(term.labelEn, term.labelFa) : entry.code,
        state: entry.state,
        note: entry.note,
      });
    }
    return rows;
  }, [form, options, termLabel, termsFor]);

  if (loading) {
    return (
      <div className="card" role="status">
        {t('common.loading')}
      </div>
    );
  }

  if (loadError || !options || !form) {
    return (
      <Card title={t('preparation.title')} tone="warning">
        <p>{loadError ?? t('preparation.loadError')}</p>
        <Button onClick={() => window.location.reload()}>{t('common.reload')}</Button>
      </Card>
    );
  }

  const identityLocked = form.id !== null;
  const statusLabel = (status: PlanStatus) => t(`preparation.statuses.${status}` as never);

  const renderLevelEditor = (key: LevelKey, title: string, hint: string) => (
    <div className="subpanel">
      <div className="subpanel-head">
        <h3>{title}</h3>
        <Button size="sm" onClick={() => addLevel(key)}>
          ＋ {t('preparation.context.addLevel')}
        </Button>
      </div>
      <p className="field-hint">{hint}</p>
      {form[key].length === 0 ? (
        <p className="muted">{t('preparation.context.noLevels')}</p>
      ) : (
        <div className="level-list">
          {form[key].map((row, index) => (
            <div className="level-row" key={row.id}>
              <input
                className="input"
                aria-label={`${title} ${t('preparation.context.levelLabel')} ${index + 1}`}
                placeholder={t('preparation.context.levelLabel')}
                value={row.label}
                onChange={(event) => updateLevel(key, row.id, { label: event.target.value })}
              />
              <input
                className="input"
                dir="ltr"
                inputMode="decimal"
                aria-label={`${title} ${t('preparation.context.levelPrice')} ${index + 1}`}
                placeholder={t('preparation.context.levelPrice')}
                value={row.price}
                onChange={(event) => updateLevel(key, row.id, { price: event.target.value })}
              />
              <input
                className="input"
                dir="ltr"
                inputMode="decimal"
                aria-label={`${title} ${t('preparation.context.levelUpper')} ${index + 1}`}
                placeholder={t('preparation.context.levelUpper')}
                value={row.upperPrice}
                onChange={(event) => updateLevel(key, row.id, { upperPrice: event.target.value })}
              />
              <input
                className="input"
                aria-label={`${title} ${t('preparation.context.levelNote')} ${index + 1}`}
                placeholder={t('preparation.context.levelNote')}
                value={row.note}
                onChange={(event) => updateLevel(key, row.id, { note: event.target.value })}
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={`${t('preparation.context.removeLevel')} ${row.label || index + 1}`}
                onClick={() => removeLevel(key, row.id)}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      <PageHeader
        eyebrow={t('preparation.eyebrow')}
        title={t('preparation.title')}
        description={t('preparation.description')}
        actions={
          <div className="page-actions">
            {isDemo ? <Badge tone="warning">{t('common.demo')}</Badge> : null}
            <Button onClick={handleNew}>{t('preparation.newPlan')}</Button>
            <Button onClick={handleLoad}>{t('preparation.loadPlan')}</Button>
            <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
              {saving ? t('preparation.saving') : t('preparation.savePlan')}
            </Button>
          </div>
        }
      />

      {isDemo ? (
        <div className="callout warning" role="status">
          {t('preparation.demoNotice')}
        </div>
      ) : null}

      {dirty ? (
        <div className="callout warning" role="status">
          {t('preparation.unsaved')}
        </div>
      ) : null}

      <div className="plan-layout">
        <div className="plan-main">
          <Card
            title={t('preparation.identity.title')}
            subtitle={t('preparation.identity.body')}
            action={
              <Badge tone={identityLocked ? 'accent' : 'neutral'}>
                {identityLocked ? t('preparation.identity.editing') : t('preparation.identity.new')}
              </Badge>
            }
          >
            <div className="form-grid">
              <Field label={t('preparation.identity.date')} htmlFor="plan-date">
                <input
                  id="plan-date"
                  className="input"
                  type="date"
                  value={form.tradingDate}
                  onChange={(event) => changeIdentity({ tradingDate: event.target.value })}
                />
                <p className="field-hint">
                  <Ltr>{formatting.tradingDate(form.tradingDate)}</Ltr>
                </p>
              </Field>
              <Field
                label={t('preparation.identity.session')}
                htmlFor="plan-session"
                hint={t('preparation.identity.sessionHint')}
              >
                <input
                  id="plan-session"
                  className="input"
                  list="plan-session-options"
                  value={form.sessionName}
                  onChange={(event) => changeIdentity({ sessionName: event.target.value })}
                />
                <datalist id="plan-session-options">
                  {options.sessions.map((session) => (
                    <option key={session.id} value={session.name} />
                  ))}
                </datalist>
              </Field>
              <Field label={t('preparation.identity.instrument')} htmlFor="plan-instrument">
                <select
                  id="plan-instrument"
                  className="select"
                  value={form.instrumentId}
                  onChange={(event) => changeIdentity({ instrumentId: event.target.value })}
                >
                  {instrumentOptions.map((instrument) => (
                    <option key={instrument.id} value={instrument.id}>
                      {instrument.symbol} · {instrument.displayName}
                    </option>
                  ))}
                  {form.instrumentId &&
                  !instrumentOptions.some((instrument) => instrument.id === form.instrumentId) ? (
                    <option value={form.instrumentId}>
                      {identityLabels.instrument ?? form.instrumentId}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.identity.account')} htmlFor="plan-account">
                <select
                  id="plan-account"
                  className="select"
                  value={form.accountId}
                  onChange={(event) => changeIdentity({ accountId: event.target.value })}
                >
                  <option value="">{t('preparation.identity.noAccount')}</option>
                  {accountOptions.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.accountAlias} · {account.displayName}
                    </option>
                  ))}
                  {form.accountId &&
                  !accountOptions.some((account) => account.id === form.accountId) ? (
                    <option value={form.accountId}>
                      {identityLabels.account ?? form.accountId}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.identity.status')} htmlFor="plan-status">
                <select
                  id="plan-status"
                  className="select"
                  value={form.status}
                  onChange={(event) => patchForm({ status: event.target.value as PlanStatus })}
                >
                  {PLAN_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {statusLabel(status)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {identityLocked ? (
              <p className="field-hint">{t('preparation.identity.lockedHint')}</p>
            ) : null}
          </Card>

          <Card title={t('preparation.context.title')} subtitle={t('preparation.context.body')}>
            <div className="form-grid">
              <Field label={t('preparation.bias.label')} htmlFor="plan-bias">
                <select
                  id="plan-bias"
                  className="select"
                  value={form.marketBias}
                  onChange={(event) => patchForm({ marketBias: event.target.value as MarketBias })}
                >
                  {MARKET_BIASES.map((bias) => (
                    <option key={bias} value={bias}>
                      {t(`preparation.bias.${bias}` as never)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t('preparation.context.marketCondition')} htmlFor="plan-condition">
                <select
                  id="plan-condition"
                  className="select"
                  value={form.marketCondition}
                  onChange={(event) => patchForm({ marketCondition: event.target.value })}
                >
                  <option value="">{t('common.notRecorded')}</option>
                  {termsFor('market_condition').map((term) => (
                    <option key={term.id} value={term.code}>
                      {termLabel(term.labelEn, term.labelFa)}
                    </option>
                  ))}
                  {form.marketCondition &&
                  !termsFor('market_condition').some(
                    (term) => term.code === form.marketCondition,
                  ) ? (
                    <option value={form.marketCondition} dir="ltr">
                      {catalogLabel('market_condition', form.marketCondition)}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.context.dailyStructure')} htmlFor="plan-structure">
                <select
                  id="plan-structure"
                  className="select"
                  value={form.dailyStructure}
                  onChange={(event) => patchForm({ dailyStructure: event.target.value })}
                >
                  <option value="">{t('common.notRecorded')}</option>
                  {termsFor('daily_structure').map((term) => (
                    <option key={term.id} value={term.code}>
                      {termLabel(term.labelEn, term.labelFa)}
                    </option>
                  ))}
                  {form.dailyStructure &&
                  !termsFor('daily_structure').some((term) => term.code === form.dailyStructure) ? (
                    <option value={form.dailyStructure} dir="ltr">
                      {catalogLabel('daily_structure', form.dailyStructure)}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.context.dailyVwap')} htmlFor="plan-daily-vwap">
                <select
                  id="plan-daily-vwap"
                  className="select"
                  value={form.dailyVwapContext}
                  onChange={(event) => patchForm({ dailyVwapContext: event.target.value })}
                >
                  <option value="">{t('common.notRecorded')}</option>
                  {termsFor('vwap_context').map((term) => (
                    <option key={term.id} value={term.code}>
                      {termLabel(term.labelEn, term.labelFa)}
                    </option>
                  ))}
                  {form.dailyVwapContext &&
                  !termsFor('vwap_context').some((term) => term.code === form.dailyVwapContext) ? (
                    <option value={form.dailyVwapContext} dir="ltr">
                      {catalogLabel('vwap_context', form.dailyVwapContext)}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.context.previousWeekVwap')} htmlFor="plan-pw-vwap">
                <select
                  id="plan-pw-vwap"
                  className="select"
                  value={form.previousWeekVwapContext}
                  onChange={(event) => patchForm({ previousWeekVwapContext: event.target.value })}
                >
                  <option value="">{t('common.notRecorded')}</option>
                  {termsFor('vwap_context').map((term) => (
                    <option key={term.id} value={term.code}>
                      {termLabel(term.labelEn, term.labelFa)}
                    </option>
                  ))}
                  {form.previousWeekVwapContext &&
                  !termsFor('vwap_context').some(
                    (term) => term.code === form.previousWeekVwapContext,
                  ) ? (
                    <option value={form.previousWeekVwapContext} dir="ltr">
                      {catalogLabel('vwap_context', form.previousWeekVwapContext)}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field label={t('preparation.context.newsRisk')} htmlFor="plan-news-risk">
                <select
                  id="plan-news-risk"
                  className="select"
                  value={form.newsRisk}
                  onChange={(event) => patchForm({ newsRisk: event.target.value })}
                >
                  <option value="">{t('common.notRecorded')}</option>
                  {termsFor('news_risk').map((term) => (
                    <option key={term.id} value={term.code}>
                      {termLabel(term.labelEn, term.labelFa)}
                    </option>
                  ))}
                  {form.newsRisk &&
                  !termsFor('news_risk').some((term) => term.code === form.newsRisk) ? (
                    <option value={form.newsRisk} dir="ltr">
                      {catalogLabel('news_risk', form.newsRisk)}
                    </option>
                  ) : null}
                </select>
              </Field>
              <Field
                className="field-full"
                label={t('preparation.context.p2p3')}
                htmlFor="plan-p2p3"
              >
                <input
                  id="plan-p2p3"
                  data-testid="plan-p2p3"
                  className="input"
                  value={form.p2P3Context}
                  onChange={(event) => patchForm({ p2P3Context: event.target.value })}
                />
              </Field>
              <Field
                className="field-full"
                label={t('preparation.context.newsNotes')}
                htmlFor="plan-news-notes"
              >
                <input
                  id="plan-news-notes"
                  className="input"
                  value={form.newsNotes}
                  onChange={(event) => patchForm({ newsNotes: event.target.value })}
                />
              </Field>
            </div>

            <div className="plan-level-grid">
              {renderLevelEditor(
                'importantHighLow',
                t('preparation.context.importantHighLow'),
                t('preparation.context.importantHighLowHint'),
              )}
              {renderLevelEditor(
                'auctionLevels',
                t('preparation.context.auctionLevels'),
                t('preparation.context.auctionLevelsHint'),
              )}
            </div>

            <div className="form-grid plan-text-grid">
              <Field
                className="field-full"
                label={t('preparation.context.scenarios')}
                htmlFor="plan-scenarios"
              >
                <textarea
                  id="plan-scenarios"
                  data-testid="plan-scenarios"
                  className="textarea"
                  rows={3}
                  value={form.scenarioNotes}
                  onChange={(event) => patchForm({ scenarioNotes: event.target.value })}
                />
              </Field>
              <Field
                className="field-full"
                label={t('preparation.context.invalidation')}
                htmlFor="plan-invalidation"
              >
                <textarea
                  id="plan-invalidation"
                  className="textarea"
                  rows={2}
                  value={form.invalidationNotes}
                  onChange={(event) => patchForm({ invalidationNotes: event.target.value })}
                />
              </Field>
              <Field
                className="field-full"
                label={t('preparation.context.planNotes')}
                htmlFor="plan-notes"
              >
                <textarea
                  id="plan-notes"
                  className="textarea"
                  rows={2}
                  value={form.planNotes}
                  onChange={(event) => patchForm({ planNotes: event.target.value })}
                />
              </Field>
            </div>
          </Card>

          <Card title={t('preparation.checklist.title')} subtitle={t('preparation.checklist.body')}>
            <p className="field-hint">{t('preparation.checklist.hint')}</p>
            <div className="checklist-list">
              {checklistRows.length === 0 ? (
                <p className="muted">{t('preparation.checklist.empty')}</p>
              ) : null}
              {checklistRows.map((row, index) => (
                <div
                  className="checklist-row"
                  key={row.code}
                  data-testid={`checklist-row-${row.code}`}
                >
                  <span className="checklist-label">{row.label}</span>
                  <select
                    className="select"
                    data-testid={`checklist-state-${row.code}`}
                    aria-label={`${row.label} ${t('preparation.checklist.stateLabel')}`}
                    value={row.state}
                    onChange={(event) =>
                      updateChecklist(row.code, row.itemId, {
                        state: event.target.value as ChecklistState,
                      })
                    }
                  >
                    <option value="unknown">{t('preparation.checklist.states.unknown')}</option>
                    <option value="yes">{t('preparation.checklist.states.yes')}</option>
                    <option value="no">{t('preparation.checklist.states.no')}</option>
                    <option value="not_applicable">
                      {t('preparation.checklist.states.not_applicable')}
                    </option>
                  </select>
                  <input
                    className="input"
                    data-testid={`checklist-note-${row.code}`}
                    aria-label={`${row.label} ${t('preparation.checklist.note')}`}
                    placeholder={t('preparation.checklist.notePlaceholder')}
                    value={row.note}
                    onChange={(event) =>
                      updateChecklist(row.code, row.itemId, { note: event.target.value })
                    }
                  />
                  <span className="checklist-index" aria-hidden="true">
                    {formatting.integer(index + 1)}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card title={t('preparation.linked.title')} subtitle={t('preparation.linked.body')}>
            {linkedTrades.length === 0 ? (
              <EmptyState
                title={t('preparation.linked.emptyTitle')}
                body={t('preparation.linked.emptyBody')}
              />
            ) : (
              <div className="linked-list" data-testid="linked-trades">
                {linkedTrades.map((trade) => (
                  <div className="linked-row" key={trade.positionId}>
                    <Badge tone={trade.side === 'long' ? 'success' : 'danger'}>
                      {t(`journal.side.${trade.side}` as never)}
                    </Badge>
                    <span className="linked-setup">
                      {trade.setupTypeId
                        ? resolvedLanguage === 'fa'
                          ? (trade.setupTypeNameFa ?? trade.setupTypeNameEn ?? '')
                          : (trade.setupTypeNameEn ?? trade.setupTypeNameFa ?? '')
                        : t('preparation.linked.noSetup')}
                    </span>
                    <span className="linked-status">
                      {t(`journal.status.${trade.status}` as never)}
                    </span>
                    <Ltr>{formatting.quantityMicros(trade.quantityOpenedMicros)}</Ltr>
                    <span
                      className={
                        trade.netPnlMicros !== null && trade.netPnlMicros < 0
                          ? 'negative'
                          : 'positive'
                      }
                    >
                      {trade.netPnlMicros === null
                        ? t('common.notAvailable')
                        : formatting.moneyMicros(trade.netPnlMicros)}
                    </span>
                    {trade.isDemo ? <Badge tone="warning">{t('common.demo')}</Badge> : null}
                    {trade.archived ? (
                      <Badge tone="muted">{t('journal.filters.archived')}</Badge>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${t('preparation.linked.openTrade')} ${trade.positionId}`}
                      onClick={() =>
                        onOpenJournal?.({
                          fromDate: form.tradingDate,
                          toDate: form.tradingDate,
                          search: trade.positionId,
                          demo: trade.isDemo ? 'include' : undefined,
                          archived: trade.archived ? 'include' : undefined,
                        })
                      }
                    >
                      {t('preparation.linked.openTrade')}
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="form-actions">
              <Button
                onClick={() =>
                  onOpenJournal?.({ fromDate: form.tradingDate, toDate: form.tradingDate })
                }
              >
                {t('preparation.linked.openJournal')}
              </Button>
            </div>
          </Card>
        </div>

        <aside className="plan-side">
          <Card title={t('preparation.risk.title')} subtitle={t('preparation.risk.body')}>
            <div className="form-grid two">
              <Field label={t('preparation.risk.dailyRiskLimit')} htmlFor="plan-risk-limit">
                <input
                  id="plan-risk-limit"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.dailyRiskLimit}
                  onChange={(event) => patchForm({ dailyRiskLimit: event.target.value })}
                />
              </Field>
              <Field label={t('preparation.risk.maxPlannedTrades')} htmlFor="plan-max-trades">
                <input
                  id="plan-max-trades"
                  className="input"
                  dir="ltr"
                  inputMode="numeric"
                  value={form.maxPlannedTrades}
                  onChange={(event) => patchForm({ maxPlannedTrades: event.target.value })}
                />
              </Field>
              <Field label={t('preparation.risk.riskPerTrade')} htmlFor="plan-risk-trade">
                <input
                  id="plan-risk-trade"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.riskPerTrade}
                  onChange={(event) => patchForm({ riskPerTrade: event.target.value })}
                />
              </Field>
              <Field label={t('preparation.risk.maxContracts')} htmlFor="plan-max-contracts">
                <input
                  id="plan-max-contracts"
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  value={form.maxContracts}
                  onChange={(event) => patchForm({ maxContracts: event.target.value })}
                />
              </Field>
            </div>
            <p className="note">{t('preparation.risk.notEnforced')}</p>
          </Card>

          <Card title={t('preparation.recent.title')} subtitle={t('preparation.recent.body')}>
            {recent.length === 0 ? (
              <p className="muted">{t('preparation.recent.empty')}</p>
            ) : (
              <ul className="recent-list">
                {recent.map((summary) => (
                  <li key={summary.id}>
                    <button type="button" onClick={() => handleOpenRecent(summary)}>
                      <span>
                        <Ltr>{formatting.tradingDate(summary.tradingDate)}</Ltr> ·{' '}
                        {summary.sessionName} · {summary.instrumentSymbol}
                      </span>
                      <span className="muted">
                        {statusLabel(summary.status)} ·{' '}
                        {t('preparation.recent.trades', { count: summary.linkedTradeCount })}
                      </span>
                      <span className="muted">
                        {t('preparation.recent.updated', {
                          time: formatting.dateTime(summary.updatedAtUtc),
                        })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card tone="warning" title={t('preparation.noteTitle')}>
            <p className="note">{t('preparation.note')}</p>
          </Card>
        </aside>
      </div>

      <ConfirmDialog
        open={discardAction !== null}
        title={t('preparation.discardTitle')}
        body={t('preparation.discardBody')}
        confirmLabel={t('preparation.discardConfirm')}
        onConfirm={() => {
          const action = discardAction;
          setDiscardAction(null);
          setDirty(false);
          action?.();
        }}
        onCancel={() => setDiscardAction(null)}
      />
    </>
  );
}
