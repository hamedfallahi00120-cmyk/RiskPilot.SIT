import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  BEHAVIOUR_FLAGS,
  MENTAL_STATES,
  POST_TRADE_EMOTIONS,
  PSYCHOLOGY_PHASES,
  type BehaviourFlag,
  type MentalState,
  type PostTradeEmotion,
  type PsychologyPhase,
} from '@domain/review/types';
import type { BehaviourSummary, PsychologyBundle, PsychologyInput } from '@shared/review-types';
import type { TradeListResult } from '@shared/trade-types';
import type { ScreenProps } from '@/app/AppShell';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Field';
import { PageHeader } from '@/components/PageHeader';

type TriState = 'unknown' | 'yes' | 'no';

interface PsychologyFormState {
  mentalState: MentalState | '';
  postTradeEmotion: PostTradeEmotion | '';
  confidence: string;
  patience: string;
  pressure: string;
  focus: string;
  flags: Record<BehaviourFlag, TriState>;
  thoughtNotes: string;
  reviewNotes: string;
}

function emptyForm(): PsychologyFormState {
  return {
    mentalState: '',
    postTradeEmotion: '',
    confidence: '',
    patience: '',
    pressure: '',
    focus: '',
    flags: Object.fromEntries(BEHAVIOUR_FLAGS.map((flag) => [flag, 'unknown'])) as Record<
      BehaviourFlag,
      TriState
    >,
    thoughtNotes: '',
    reviewNotes: '',
  };
}

function formFromBundle(
  bundle: PsychologyBundle | null,
  phase: PsychologyPhase,
): PsychologyFormState {
  const record = bundle?.records.find((item) => item.phase === phase);
  if (!record) return emptyForm();
  const tri = (value: boolean | null): TriState =>
    value === null ? 'unknown' : value ? 'yes' : 'no';
  return {
    mentalState: record.mentalState ?? '',
    postTradeEmotion: record.postTradeEmotion ?? '',
    confidence: record.confidenceScore === null ? '' : String(record.confidenceScore),
    patience: record.patienceScore === null ? '' : String(record.patienceScore),
    pressure: record.pressureScore === null ? '' : String(record.pressureScore),
    focus: record.focusScore === null ? '' : String(record.focusScore),
    flags: {
      fomo: tri(record.fomo),
      hesitation: tri(record.hesitation),
      revenge_trading: tri(record.revengeTrading),
      early_exit: tri(record.earlyExit),
      late_entry: tri(record.lateEntry),
      overtrading: tri(record.overtrading),
      rule_violation: tri(record.ruleViolation),
      size_increase: tri(record.sizeIncrease),
    },
    thoughtNotes: record.thoughtNotes ?? '',
    reviewNotes: record.reviewNotes ?? '',
  };
}

function parseScore(
  value: string,
  fieldErrors: Record<string, string>,
  key: string,
): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
    fieldErrors[key] = 'Score must be a whole number from 1 to 10.';
    return null;
  }
  return parsed;
}

function triToBoolean(value: TriState): boolean | null {
  return value === 'unknown' ? null : value === 'yes';
}

export function PsychologyScreen({ onNavigate, reviewTargetId, onSetReviewTarget }: ScreenProps) {
  const { t } = useTranslation();
  const { bridge } = usePreferences();
  const { notify } = useToast();

  const [rows, setRows] = useState<TradeListResult | null>(null);
  const [selectedId, setSelectedId] = useState<string>(reviewTargetId ?? '');
  const [bundle, setBundle] = useState<PsychologyBundle | null>(null);
  const [summary, setSummary] = useState<BehaviourSummary | null>(null);
  const [phase, setPhase] = useState<PsychologyPhase>('pre_trade');
  const [form, setForm] = useState<PsychologyFormState>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [bundleLoading, setBundleLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);

  const loadTrades = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await bridge.trades.list({
        filter: { status: 'all', demo: 'exclude', archived: 'exclude' },
        sort: { field: 'openedAt', direction: 'desc' },
      });
      setRows(result);
      setSummary(await bridge.psychology.summary());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('psychology.loadError'));
    } finally {
      setLoading(false);
    }
  }, [bridge, t]);

  useEffect(() => {
    void loadTrades();
  }, [loadTrades]);

  useEffect(() => {
    if (!rows || selectedId) return;
    setSelectedId(reviewTargetId ?? rows.rows[0]?.id ?? '');
  }, [rows, selectedId, reviewTargetId]);

  useEffect(() => {
    setBundle(null);
    setBundleLoading(Boolean(selectedId));
    if (!selectedId) return;
    let active = true;
    setError(null);
    bridge.psychology
      .get(selectedId)
      .then((result) => {
        if (active) setBundle(result);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : t('psychology.loadError'));
      })
      .finally(() => {
        if (active) setBundleLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bridge, selectedId, t]);

  useEffect(() => {
    setForm(formFromBundle(bundle, phase));
    setErrors({});
  }, [bundle, phase]);

  const selectedTrade = useMemo(
    () => rows?.rows.find((row) => row.id === selectedId) ?? null,
    [rows, selectedId],
  );

  const currentRecord = bundle?.records.find((record) => record.phase === phase) ?? null;
  const recordedPhases = new Set(bundle?.records.map((record) => record.phase) ?? []);

  const selectTrade = (positionId: string) => {
    setSelectedId(positionId);
    onSetReviewTarget?.(positionId);
  };

  const update = <K extends keyof PsychologyFormState>(key: K, value: PsychologyFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const updateFlag = (flag: BehaviourFlag, value: TriState) => {
    setForm((current) => ({ ...current, flags: { ...current.flags, [flag]: value } }));
  };

  const buildInput = (): PsychologyInput | null => {
    const fieldErrors: Record<string, string> = {};
    const input: PsychologyInput = {
      positionId: selectedId,
      phase,
      mentalState: phase === 'post_trade' ? null : form.mentalState || null,
      postTradeEmotion: phase === 'post_trade' ? form.postTradeEmotion || null : null,
      confidenceScore: parseScore(form.confidence, fieldErrors, 'confidenceScore'),
      patienceScore: parseScore(form.patience, fieldErrors, 'patienceScore'),
      pressureScore: parseScore(form.pressure, fieldErrors, 'pressureScore'),
      focusScore: parseScore(form.focus, fieldErrors, 'focusScore'),
      fomo: triToBoolean(form.flags.fomo),
      hesitation: triToBoolean(form.flags.hesitation),
      revengeTrading: triToBoolean(form.flags.revenge_trading),
      earlyExit: triToBoolean(form.flags.early_exit),
      lateEntry: triToBoolean(form.flags.late_entry),
      overtrading: triToBoolean(form.flags.overtrading),
      ruleViolation: triToBoolean(form.flags.rule_violation),
      sizeIncrease: triToBoolean(form.flags.size_increase),
      thoughtNotes: form.thoughtNotes.trim() || null,
      reviewNotes: form.reviewNotes.trim() || null,
    };
    if (Object.keys(fieldErrors).length > 0) {
      setErrors(fieldErrors);
      return null;
    }
    setErrors({});
    return input;
  };

  const save = async () => {
    const input = buildInput();
    if (!input) return;
    setSaving(true);
    setError(null);
    try {
      setBundle(await bridge.psychology.save(input));
      setSummary(await bridge.psychology.summary());
      notify({ type: 'success', messageKey: 'psychology.saved' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('psychology.loadError'));
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    if (!selectedId) return;
    setSaving(true);
    setError(null);
    try {
      setBundle(await bridge.psychology.remove(selectedId, phase));
      setSummary(await bridge.psychology.summary());
      setClearOpen(false);
      notify({ type: 'success', messageKey: 'psychology.cleared' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('psychology.loadError'));
    } finally {
      setSaving(false);
    }
  };

  if (loading && !rows) {
    return <p className="muted">{t('common.loading')}</p>;
  }

  if (rows && rows.rows.length === 0) {
    return (
      <>
        <PageHeader
          eyebrow={t('psychology.eyebrow')}
          title={t('psychology.title')}
          description={t('psychology.description')}
        />
        <Card>
          <EmptyState title={t('psychology.noTrades')} body={t('psychology.emptyBody')} />
          <Button variant="primary" onClick={() => onNavigate('journal')}>
            {t('shell.logTrade')}
          </Button>
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={t('psychology.eyebrow')}
        title={t('psychology.title')}
        description={t('psychology.description')}
        actions={<Button onClick={() => onNavigate('journal')}>{t('journal.title')}</Button>}
      />

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <Card>
        <label className="inline-field">
          <span>{t('psychology.selectTrade')}</span>
          <select
            className="select"
            value={selectedId}
            onChange={(event) => selectTrade(event.target.value)}
            data-testid="psychology-trade-select"
          >
            {rows?.rows.map((row) => (
              <option key={row.id} value={row.id}>
                {row.tradingDate} · {row.instrumentSymbol} · {row.status}
                {row.isDemo ? ` · ${t('common.demo')}` : ''}
              </option>
            ))}
          </select>
        </label>

        <div className="phase-tabs" role="tablist" aria-label={t('psychology.title')}>
          {PSYCHOLOGY_PHASES.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={phase === item}
              className={`phase-tab ${phase === item ? 'active' : ''}`.trim()}
              onClick={() => setPhase(item)}
              data-testid={`psychology-phase-${item}`}
            >
              {t(`psychology.phase.${item}`)}
              {recordedPhases.has(item) ? (
                <Badge tone="success">{t('psychology.recorded')}</Badge>
              ) : null}
            </button>
          ))}
        </div>
        <p className="field-hint">{t(`psychology.phaseHint.${phase}`)}</p>

        <div className="plan-layout">
          <div className="plan-main">
            <div className="subpanel">
              <div className="subpanel-head">
                <h3>{t(`psychology.phase.${phase}`)}</h3>
                {currentRecord ? <Badge tone="success">{t('psychology.recorded')}</Badge> : null}
              </div>

              {phase === 'post_trade' ? (
                <div className="form-grid">
                  <Field
                    label={t('psychology.postTradeEmotion')}
                    htmlFor="psychology-emotion"
                    hint={t('psychology.phaseHint.post_trade')}
                  >
                    <select
                      id="psychology-emotion"
                      className="select"
                      value={form.postTradeEmotion}
                      onChange={(event) =>
                        update('postTradeEmotion', event.target.value as PostTradeEmotion | '')
                      }
                    >
                      <option value="">{t('psychology.triState.unknown')}</option>
                      {POST_TRADE_EMOTIONS.map((emotion) => (
                        <option key={emotion} value={emotion}>
                          {t(`psychology.emotions.${emotion}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              ) : (
                <div className="form-grid">
                  <Field label={t('psychology.mentalState')} htmlFor="psychology-state">
                    <select
                      id="psychology-state"
                      className="select"
                      value={form.mentalState}
                      onChange={(event) =>
                        update('mentalState', event.target.value as MentalState | '')
                      }
                    >
                      <option value="">{t('psychology.triState.unknown')}</option>
                      {MENTAL_STATES.map((state) => (
                        <option key={state} value={state}>
                          {t(`psychology.mentalStates.${state}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}

              <div className="form-grid">
                <Field
                  label={t('psychology.confidence')}
                  htmlFor="psychology-confidence"
                  error={errors.confidenceScore}
                >
                  <input
                    id="psychology-confidence"
                    className="input ltr"
                    dir="ltr"
                    type="number"
                    min={1}
                    max={10}
                    value={form.confidence}
                    onChange={(event) => update('confidence', event.target.value)}
                  />
                </Field>
                <Field
                  label={t('psychology.patience')}
                  htmlFor="psychology-patience"
                  error={errors.patienceScore}
                >
                  <input
                    id="psychology-patience"
                    className="input ltr"
                    dir="ltr"
                    type="number"
                    min={1}
                    max={10}
                    value={form.patience}
                    onChange={(event) => update('patience', event.target.value)}
                  />
                </Field>
                <Field
                  label={t('psychology.pressure')}
                  htmlFor="psychology-pressure"
                  error={errors.pressureScore}
                >
                  <input
                    id="psychology-pressure"
                    className="input ltr"
                    dir="ltr"
                    type="number"
                    min={1}
                    max={10}
                    value={form.pressure}
                    onChange={(event) => update('pressure', event.target.value)}
                  />
                </Field>
                <Field
                  label={t('psychology.focus')}
                  htmlFor="psychology-focus"
                  error={errors.focusScore}
                >
                  <input
                    id="psychology-focus"
                    className="input ltr"
                    dir="ltr"
                    type="number"
                    min={1}
                    max={10}
                    value={form.focus}
                    onChange={(event) => update('focus', event.target.value)}
                  />
                </Field>
              </div>

              <fieldset className="flag-grid">
                <legend>{t('psychology.flagsTitle')}</legend>
                <p className="field-hint">{t('psychology.flagsHint')}</p>
                {BEHAVIOUR_FLAGS.map((flag) => (
                  <div className="flag-row" key={flag}>
                    <span className="flag-label">{t(`psychology.flags.${flag}`)}</span>
                    <div className="flag-options">
                      {(['unknown', 'yes', 'no'] as const).map((option) => (
                        <label key={option} className="flag-option">
                          <input
                            type="radio"
                            name={`flag-${flag}`}
                            value={option}
                            checked={form.flags[flag] === option}
                            onChange={() => updateFlag(flag, option)}
                          />
                          <span>{t(`psychology.triState.${option}`)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </fieldset>

              <div className="form-grid">
                <Field
                  label={t('psychology.thoughtNotes')}
                  htmlFor="psychology-thoughts"
                  className="field-full"
                >
                  <textarea
                    id="psychology-thoughts"
                    className="textarea"
                    rows={2}
                    value={form.thoughtNotes}
                    onChange={(event) => update('thoughtNotes', event.target.value)}
                  />
                </Field>
                <Field
                  label={t('psychology.reviewNotes')}
                  htmlFor="psychology-notes"
                  className="field-full"
                >
                  <textarea
                    id="psychology-notes"
                    className="textarea"
                    rows={2}
                    value={form.reviewNotes}
                    onChange={(event) => update('reviewNotes', event.target.value)}
                  />
                </Field>
              </div>

              <div className="form-actions">
                <Button
                  variant="primary"
                  onClick={() => void save()}
                  disabled={saving || bundleLoading || !selectedId}
                >
                  {saving ? t('common.loading') : t('psychology.save')}
                </Button>
                <Button
                  variant="danger"
                  onClick={() => setClearOpen(true)}
                  disabled={saving || !currentRecord}
                >
                  {t('psychology.clear')}
                </Button>
              </div>
            </div>
          </div>

          <div className="plan-side">
            <SummaryPanel summary={summary} />
            {selectedTrade ? (
              <div className="subpanel">
                <div className="subpanel-head">
                  <h3>{t('psychology.selectTrade')}</h3>
                </div>
                <p className="note">
                  {selectedTrade.setupTypeNameEn ?? t('tradeForm.fields.unclassified')}
                </p>
                <p className="note">{t('psychology.prompt')}</p>
              </div>
            ) : null}
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={clearOpen}
        title={t('psychology.clearConfirmTitle')}
        body={t('psychology.clearConfirmBody')}
        confirmLabel={t('psychology.clear')}
        tone="danger"
        onCancel={() => setClearOpen(false)}
        onConfirm={() => void clear()}
      />
    </>
  );
}

function SummaryPanel({ summary }: { summary: BehaviourSummary | null }) {
  const { t } = useTranslation();
  if (!summary || summary.positions === 0) {
    return (
      <div className="subpanel">
        <div className="subpanel-head">
          <h3>{t('psychology.summaryTitle')}</h3>
        </div>
        <p className="note">{t('psychology.noSummary')}</p>
      </div>
    );
  }
  const total = PSYCHOLOGY_PHASES.reduce((sum, phase) => sum + summary.phaseCounts[phase], 0);
  return (
    <div className="subpanel">
      <div className="subpanel-head">
        <h3>{t('psychology.summaryTitle')}</h3>
      </div>
      <p className="field-hint">{t('psychology.summaryNote')}</p>
      <dl className="detail-grid">
        <div>
          <dt>{t('psychology.positions')}</dt>
          <dd>{summary.positions}</dd>
        </div>
        <div>
          <dt>{t('psychology.observations')}</dt>
          <dd>{total}</dd>
        </div>
      </dl>
      <h4>{t('psychology.phaseCounts')}</h4>
      <div className="inline-badges">
        {PSYCHOLOGY_PHASES.map((phase) => (
          <Badge key={phase} tone="muted">
            {t(`psychology.phase.${phase}`)}: {summary.phaseCounts[phase]}
          </Badge>
        ))}
      </div>
      <h4>{t('psychology.scoresTitle')}</h4>
      <ul className="summary-list">
        {(['confidence', 'patience', 'pressure', 'focus'] as const).map((key) => (
          <li key={key}>
            <span>{t(`psychology.${key}`)}</span>
            <span>
              {summary.scores[key].average === null
                ? t('common.notAvailable')
                : t('psychology.scoreLine', {
                    average: summary.scores[key].average?.toFixed(1),
                    count: summary.scores[key].n,
                  })}
            </span>
          </li>
        ))}
      </ul>
      <h4>{t('psychology.mentalStatesTitle')}</h4>
      <div className="inline-badges">
        {Object.entries(summary.mentalStateCounts).length === 0 ? (
          <span className="note">{t('psychology.notRecorded')}</span>
        ) : (
          Object.entries(summary.mentalStateCounts).map(([state, count]) => (
            <Badge key={state} tone="accent">
              {t(`psychology.mentalStates.${state as MentalState}` as never)}: {Number(count)}
            </Badge>
          ))
        )}
      </div>
      <h4>{t('psychology.flagSummary')}</h4>
      <ul className="summary-list">
        {BEHAVIOUR_FLAGS.map((flag) => (
          <li key={flag}>
            <span>{t(`psychology.flags.${flag}`)}</span>
            <span>
              {summary.flagYesCounts[flag]} / {summary.flagNoCounts[flag]} /{' '}
              {summary.flagUnknownCounts[flag]}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
