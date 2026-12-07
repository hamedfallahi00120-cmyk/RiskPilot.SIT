import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ContextQuality } from '@domain/trading/types';
import type { TradeInput } from '@shared/trade-types';
import type { TradeBridgeError } from '@shared/trade-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Ltr } from '@/components/Ltr';
import { Modal } from '@/components/Modal';
import { PreviewModeNotice } from '@/components/PreviewModeNotice';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import {
  createEmptyForm,
  formToInput,
  previewAggregate,
  suggestedEntryLocations,
  suggestedMarketConditions,
  TradeFormValidationError,
  type TradeFormOptions,
  type TradeFormState,
  type TradeLegForm,
  type TriState,
} from './trade-form-state';

interface TradeFormDialogProps {
  open: boolean;
  mode: 'create' | 'edit';
  initial: TradeFormState | null;
  options: TradeFormOptions;
  saving: boolean;
  serverError: TradeBridgeError | null;
  onClose: () => void;
  onSubmit: (input: TradeInput) => void;
}

const TRI_STATES: TriState[] = ['', 'yes', 'no'];

export function TradeFormDialog({
  open,
  mode,
  initial,
  options,
  saving,
  serverError,
  onClose,
  onSubmit,
}: TradeFormDialogProps) {
  const { t } = useTranslation();
  const { resolvedLanguage } = useLocalization();
  const { appInfo } = usePreferences();
  const formatting = useFormatting();
  const [state, setState] = useState<TradeFormState>(() => initial ?? createEmptyForm(options));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setState(initial ?? createEmptyForm(options));
    setFieldErrors({});
  }, [open, initial, options]);

  const instrument = options.instruments.find((item) => item.id === state.instrumentId);
  const aggregate = useMemo(() => previewAggregate(state, instrument), [state, instrument]);
  const setupTypeOptions =
    mode === 'create'
      ? options.setupTypes.filter((setupType) => setupType.isActive)
      : options.setupTypes;
  const setupTypeLabel = (nameEn: string, nameFa: string) =>
    resolvedLanguage === 'fa' ? nameFa : nameEn;
  const qualityClass =
    state.review.ruleAdherence === 'followed'
      ? 'good'
      : state.review.ruleAdherence === 'violated'
        ? 'bad'
        : 'unclassified';

  const update = <K extends keyof TradeFormState>(key: K, value: TradeFormState[K]) => {
    setState((current) => ({ ...current, [key]: value }));
  };

  const updateContext = (key: keyof TradeFormState['context'], value: string) => {
    setState((current) => ({
      ...current,
      context: { ...current.context, [key]: value as TriState },
    }));
  };

  const updateReview = (key: keyof TradeFormState['review'], value: string) => {
    setState((current) => ({
      ...current,
      review: { ...current.review, [key]: value },
    }));
  };

  const updateLeg = (kind: 'entries' | 'exits', index: number, patch: Partial<TradeLegForm>) => {
    setState((current) => ({
      ...current,
      [kind]: current[kind].map((leg, legIndex) =>
        legIndex === index ? { ...leg, ...patch } : leg,
      ),
    }));
  };

  const addLeg = (kind: 'entries' | 'exits') => {
    setState((current) => ({
      ...current,
      [kind]: [
        ...current[kind],
        {
          quantity: '1',
          price: '',
          occurredAtLocal:
            current[kind][current[kind].length - 1]?.occurredAtLocal ??
            current.entries[0]?.occurredAtLocal ??
            '',
          externalOrderId: '',
          externalDealId: '',
          notes: '',
        },
      ],
    }));
  };

  const removeLeg = (kind: 'entries' | 'exits', index: number) => {
    setState((current) => ({
      ...current,
      [kind]: current[kind].filter((_leg, legIndex) => legIndex !== index),
    }));
  };

  const submit = () => {
    try {
      const input = formToInput(state);
      setFieldErrors({});
      onSubmit(input);
    } catch (error) {
      if (error instanceof TradeFormValidationError) {
        setFieldErrors(error.fieldErrors);
        return;
      }
      setFieldErrors({ _form: t('tradeForm.errors.unexpected') });
    }
  };

  const errors = { ...fieldErrors, ...(serverError?.fieldErrors ?? {}) };
  const renderLegs = (kind: 'entries' | 'exits') => (
    <div className="fill-list">
      <div className="fill-list-head">
        <h4>{kind === 'entries' ? t('tradeForm.entriesTitle') : t('tradeForm.exitsTitle')}</h4>
        <Button size="sm" onClick={() => addLeg(kind)}>
          ＋ {kind === 'entries' ? t('tradeForm.addEntry') : t('tradeForm.addExit')}
        </Button>
      </div>
      {state[kind].length === 0 ? (
        <p className="field-hint">
          {kind === 'entries' ? t('tradeForm.entriesRequired') : t('tradeForm.noExitsHint')}
        </p>
      ) : null}
      {state[kind].map((leg, index) => {
        const prefix = `${kind}.${index}`;
        return (
          <div className="fill-row" key={leg.id ?? `${kind}-${index}`}>
            <div className="fill-row-head">
              <strong>
                {kind === 'entries'
                  ? t('tradeForm.entryLeg', { number: index + 1 })
                  : t('tradeForm.exitLeg', { number: index + 1 })}
              </strong>
              {leg.id ? <Badge tone="muted">{t('tradeForm.savedFill')}</Badge> : null}
              {state[kind].length > 1 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => removeLeg(kind, index)}
                  aria-label={t('tradeForm.removeFill')}
                >
                  ×
                </Button>
              ) : null}
            </div>
            <div className="fill-grid">
              <Field
                label={t('tradeForm.fields.time')}
                htmlFor={`${prefix}-time`}
                error={errors[`${prefix}.occurredAtLocal`]}
              >
                <input
                  id={`${prefix}-time`}
                  className="input"
                  type="datetime-local"
                  value={leg.occurredAtLocal}
                  onChange={(event) =>
                    updateLeg(kind, index, { occurredAtLocal: event.target.value })
                  }
                />
              </Field>
              <Field
                label={t('tradeForm.fields.quantity')}
                htmlFor={`${prefix}-qty`}
                error={errors[`${prefix}.quantity`]}
              >
                <input
                  id={`${prefix}-qty`}
                  className="input ltr"
                  dir="ltr"
                  inputMode="decimal"
                  value={leg.quantity}
                  onChange={(event) => updateLeg(kind, index, { quantity: event.target.value })}
                />
              </Field>
              <Field
                label={t('tradeForm.fields.price')}
                htmlFor={`${prefix}-price`}
                error={errors[`${prefix}.price`]}
              >
                <input
                  id={`${prefix}-price`}
                  className="input ltr"
                  dir="ltr"
                  inputMode="decimal"
                  value={leg.price}
                  onChange={(event) => updateLeg(kind, index, { price: event.target.value })}
                />
              </Field>
              <Field
                label={t('tradeForm.fields.externalOrderId')}
                htmlFor={`${prefix}-order`}
                hint={t('tradeForm.fields.optionalHint')}
              >
                <input
                  id={`${prefix}-order`}
                  className="input ltr"
                  dir="ltr"
                  value={leg.externalOrderId}
                  onChange={(event) =>
                    updateLeg(kind, index, { externalOrderId: event.target.value })
                  }
                />
              </Field>
              <Field
                label={t('tradeForm.fields.externalDealId')}
                htmlFor={`${prefix}-deal`}
                hint={t('tradeForm.fields.optionalHint')}
              >
                <input
                  id={`${prefix}-deal`}
                  className="input ltr"
                  dir="ltr"
                  value={leg.externalDealId}
                  onChange={(event) =>
                    updateLeg(kind, index, { externalDealId: event.target.value })
                  }
                />
              </Field>
            </div>
          </div>
        );
      })}
      {errors[kind] ? (
        <p className="field-error" role="alert">
          {errors[kind]}
        </p>
      ) : null}
    </div>
  );

  return (
    <Modal
      open={open}
      title={mode === 'create' ? t('tradeForm.createTitle') : t('tradeForm.editTitle')}
      eyebrow={t('tradeForm.eyebrow')}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="primary" onClick={submit} disabled={saving}>
            {saving ? t('tradeForm.saving') : t('tradeForm.save')}
          </Button>
          <Button onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      {appInfo?.runtime === 'preview' ? <PreviewModeNotice compact /> : null}
      {serverError ? (
        <div className="form-error" role="alert">
          {serverError.message}
        </div>
      ) : null}
      {errors._form ? (
        <div className="form-error" role="alert">
          {errors._form}
        </div>
      ) : null}

      <section className="form-section">
        <h3>{t('tradeForm.sections.basics')}</h3>
        <div className="form-grid three">
          <Field label={t('tradeForm.fields.date')} htmlFor="trade-date" error={errors.tradingDate}>
            <input
              id="trade-date"
              className="input"
              type="date"
              value={state.tradingDate}
              onChange={(event) => update('tradingDate', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.session')}
            htmlFor="trade-session"
            error={errors.sessionName}
          >
            <input
              id="trade-session"
              className="input"
              list="trade-session-options"
              value={state.sessionName}
              onChange={(event) => update('sessionName', event.target.value)}
            />
            <datalist id="trade-session-options">
              {options.sessions.map((session) => (
                <option key={session.id} value={session.name} />
              ))}
            </datalist>
          </Field>
          <Field label={t('tradeForm.fields.account')} htmlFor="trade-account">
            <select
              id="trade-account"
              className="select"
              value={state.accountId}
              onChange={(event) => update('accountId', event.target.value)}
            >
              <option value="">{t('tradeForm.fields.noAccount')}</option>
              {options.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.accountAlias} · {account.baseCurrency}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label={t('tradeForm.fields.instrument')}
            htmlFor="trade-instrument"
            error={errors.instrumentId}
            hint={
              instrument
                ? `${instrument.marketVenue} · ${instrument.assetClass} · ${instrument.currency}`
                : undefined
            }
          >
            <select
              id="trade-instrument"
              className="select"
              value={state.instrumentId}
              onChange={(event) => update('instrumentId', event.target.value)}
              disabled={mode === 'edit'}
            >
              <option value="">{t('tradeForm.fields.selectInstrument')}</option>
              {options.instruments.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.symbol} — {item.displayName}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('tradeForm.fields.direction')} htmlFor="trade-side">
            <select
              id="trade-side"
              className="select"
              value={state.side}
              onChange={(event) => update('side', event.target.value as TradeFormState['side'])}
              disabled={mode === 'edit'}
            >
              <option value="long">{t('tradeForm.side.long')}</option>
              <option value="short">{t('tradeForm.side.short')}</option>
            </select>
          </Field>
          <Field label={t('tradeForm.fields.setupType')} htmlFor="trade-setup-type">
            <select
              id="trade-setup-type"
              className="select"
              value={state.setupTypeId}
              onChange={(event) => update('setupTypeId', event.target.value)}
            >
              <option value="">{t('tradeForm.fields.unclassified')}</option>
              {setupTypeOptions.map((setupType) => (
                <option key={setupType.id} value={setupType.id}>
                  {setupTypeLabel(setupType.nameEn, setupType.nameFa)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('tradeForm.fields.entryLocation')} htmlFor="trade-location">
            <input
              id="trade-location"
              className="input"
              list="trade-location-options"
              value={state.entryLocation}
              onChange={(event) => update('entryLocation', event.target.value)}
            />
            <datalist id="trade-location-options">
              {suggestedEntryLocations().map((location) => (
                <option key={location} value={location} />
              ))}
            </datalist>
          </Field>
          <Field label={t('tradeForm.fields.contextQuality')} htmlFor="trade-context-quality">
            <select
              id="trade-context-quality"
              className="select"
              value={state.contextQuality}
              onChange={(event) => update('contextQuality', event.target.value as ContextQuality)}
            >
              <option value="not_recorded">{t('common.notRecorded')}</option>
              <option value="high">{t('tradeForm.contextQuality.high')}</option>
              <option value="medium">{t('tradeForm.contextQuality.medium')}</option>
              <option value="low">{t('tradeForm.contextQuality.low')}</option>
            </select>
          </Field>
          <Field label={t('tradeForm.fields.marketCondition')} htmlFor="trade-condition">
            <input
              id="trade-condition"
              className="input"
              list="trade-condition-options"
              value={state.marketCondition}
              onChange={(event) => update('marketCondition', event.target.value)}
            />
            <datalist id="trade-condition-options">
              {suggestedMarketConditions().map((condition) => (
                <option key={condition} value={condition} />
              ))}
            </datalist>
          </Field>
          <Field
            label={t('tradeForm.fields.initialStop')}
            htmlFor="trade-stop"
            error={errors.initialStopPrice}
            hint={t('tradeForm.fields.initialStopHint')}
          >
            <input
              id="trade-stop"
              className="input ltr"
              dir="ltr"
              inputMode="decimal"
              value={state.initialStopPrice}
              onChange={(event) => update('initialStopPrice', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.plannedEntry')}
            htmlFor="trade-planned-entry"
            error={errors.plannedEntryPrice}
          >
            <input
              id="trade-planned-entry"
              className="input ltr"
              dir="ltr"
              inputMode="decimal"
              value={state.plannedEntryPrice}
              onChange={(event) => update('plannedEntryPrice', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.plannedStop')}
            htmlFor="trade-planned-stop"
            error={errors.plannedStopPrice}
          >
            <input
              id="trade-planned-stop"
              className="input ltr"
              dir="ltr"
              inputMode="decimal"
              value={state.plannedStopPrice}
              onChange={(event) => update('plannedStopPrice', event.target.value)}
            />
          </Field>
        </div>
        <details className="advanced-block">
          <summary>{t('tradeForm.fields.advanced')}</summary>
          <div className="form-grid">
            <Field
              label={t('tradeForm.fields.externalPositionId')}
              htmlFor="trade-external-position"
              error={errors.externalPositionId}
              hint={t('tradeForm.fields.externalPositionIdHint')}
            >
              <input
                id="trade-external-position"
                className="input ltr"
                dir="ltr"
                value={state.externalPositionId}
                onChange={(event) => update('externalPositionId', event.target.value)}
              />
            </Field>
            <Field
              label={t('tradeForm.fields.thesis')}
              htmlFor="trade-thesis"
              className="field-full"
            >
              <textarea
                id="trade-thesis"
                className="textarea"
                rows={2}
                value={state.thesisText}
                onChange={(event) => update('thesisText', event.target.value)}
              />
            </Field>
            <Field
              label={t('tradeForm.fields.invalidation')}
              htmlFor="trade-invalidation"
              className="field-full"
            >
              <textarea
                id="trade-invalidation"
                className="textarea"
                rows={2}
                value={state.invalidationText}
                onChange={(event) => update('invalidationText', event.target.value)}
              />
            </Field>
          </div>
        </details>
      </section>

      <section className="form-section">
        <h3>{t('tradeForm.sections.fills')}</h3>
        <p className="field-hint">{t('tradeForm.fillsHint')}</p>
        {renderLegs('entries')}
        {renderLegs('exits')}
        <div className="form-grid">
          <Field
            label={t('tradeForm.fields.commission')}
            htmlFor="trade-commission"
            error={errors.commission}
            hint={t('tradeForm.fields.costsHint')}
          >
            <input
              id="trade-commission"
              className="input ltr"
              dir="ltr"
              inputMode="decimal"
              value={state.commission}
              onChange={(event) => update('commission', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.fees')}
            htmlFor="trade-fee"
            error={errors.fee}
            hint={t('tradeForm.fields.costsHint')}
          >
            <input
              id="trade-fee"
              className="input ltr"
              dir="ltr"
              inputMode="decimal"
              value={state.fee}
              onChange={(event) => update('fee', event.target.value)}
            />
          </Field>
        </div>
        <div className="trade-preview" data-testid="trade-preview">
          <div className="trade-preview-head">
            <strong>{t('tradeForm.preview.title')}</strong>
            {aggregate ? (
              <Badge
                tone={
                  aggregate.status === 'closed'
                    ? 'success'
                    : aggregate.status === 'partially_closed'
                      ? 'warning'
                      : 'accent'
                }
              >
                {t(`tradeForm.status.${aggregate.status}`)}
              </Badge>
            ) : (
              <Badge tone="muted">{t('tradeForm.preview.incomplete')}</Badge>
            )}
          </div>
          {aggregate ? (
            <>
              <dl className="trade-preview-grid">
                <div>
                  <dt>{t('tradeForm.preview.opened')}</dt>
                  <dd>
                    <Ltr>{formatting.quantityMicros(aggregate.quantityOpenedMicros)}</Ltr>
                  </dd>
                </div>
                <div>
                  <dt>{t('tradeForm.preview.closed')}</dt>
                  <dd>
                    <Ltr>{formatting.quantityMicros(aggregate.quantityClosedMicros)}</Ltr>
                  </dd>
                </div>
                <div>
                  <dt>{t('tradeForm.preview.avgEntry')}</dt>
                  <dd>
                    <Ltr>
                      {aggregate.averageEntryPriceMicros === null
                        ? t('common.notAvailable')
                        : formatting.priceMicros(aggregate.averageEntryPriceMicros)}
                    </Ltr>
                  </dd>
                </div>
                <div>
                  <dt>{t('tradeForm.preview.gross')}</dt>
                  <dd>
                    <Ltr>
                      {aggregate.grossPnlMicros === null
                        ? t('common.notAvailable')
                        : formatting.moneyMicros(aggregate.grossPnlMicros, instrument?.currency)}
                    </Ltr>
                  </dd>
                </div>
                <div>
                  <dt>{t('tradeForm.preview.net')}</dt>
                  <dd>
                    <Ltr>
                      {aggregate.netPnlMicros === null
                        ? t('common.notAvailable')
                        : formatting.moneyMicros(aggregate.netPnlMicros, instrument?.currency)}
                    </Ltr>
                  </dd>
                </div>
                <div>
                  <dt>{t('tradeForm.preview.risk')}</dt>
                  <dd>
                    <Ltr>
                      {aggregate.initialRiskMicros === null
                        ? t('common.notAvailable')
                        : formatting.moneyMicros(aggregate.initialRiskMicros, instrument?.currency)}
                    </Ltr>
                  </dd>
                </div>
              </dl>
              {aggregate.errors.length > 0 ? (
                <p className="field-error" role="alert">
                  {aggregate.errors[0]!.message}
                </p>
              ) : null}
              {aggregate.netPnlMicros === null && aggregate.grossPnlMicros !== null ? (
                <p className="field-hint">{t('tradeForm.preview.netUnknown')}</p>
              ) : null}
            </>
          ) : (
            <p className="field-hint">{t('tradeForm.preview.help')}</p>
          )}
        </div>
      </section>

      <section className="form-section">
        <h3>{t('tradeForm.sections.context')}</h3>
        <p className="field-hint">{t('tradeForm.contextHint')}</p>
        <div className="form-grid three">
          {(
            [
              ['absorption', t('tradeForm.context.absorption')],
              ['damPressure', t('tradeForm.context.damPressure')],
              ['bigTrades', t('tradeForm.context.bigTrades')],
              ['domConfirmation', t('tradeForm.context.domConfirmation')],
              ['footprintConfirmation', t('tradeForm.context.footprintConfirmation')],
              ['priceReaction', t('tradeForm.context.priceReaction')],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} label={label} htmlFor={`trade-context-${key}`}>
              <select
                id={`trade-context-${key}`}
                className="select"
                value={state.context[key]}
                onChange={(event) => updateContext(key, event.target.value)}
              >
                {TRI_STATES.map((value) => (
                  <option key={value || 'unknown'} value={value}>
                    {value === ''
                      ? t('common.notRecorded')
                      : value === 'yes'
                        ? t('tradeForm.triState.yes')
                        : t('tradeForm.triState.no')}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          <Field
            label={t('tradeForm.context.volumeProfile')}
            htmlFor="trade-context-volume-profile"
          >
            <input
              id="trade-context-volume-profile"
              className="input"
              value={state.context.volumeProfileContext}
              onChange={(event) => updateContext('volumeProfileContext', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.context.vwap')} htmlFor="trade-context-vwap">
            <input
              id="trade-context-vwap"
              className="input"
              value={state.context.vwapContext}
              onChange={(event) => updateContext('vwapContext', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.context.auction')} htmlFor="trade-context-auction">
            <input
              id="trade-context-auction"
              className="input"
              value={state.context.auctionContext}
              onChange={(event) => updateContext('auctionContext', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.context.notes')}
            htmlFor="trade-context-notes"
            className="field-full"
          >
            <textarea
              id="trade-context-notes"
              className="textarea"
              rows={2}
              value={state.context.notes}
              onChange={(event) => updateContext('notes', event.target.value)}
            />
          </Field>
        </div>
      </section>

      <section className="form-section">
        <h3>{t('tradeForm.sections.review')}</h3>
        <p className="field-hint">{t('tradeForm.reviewHint')}</p>
        <div className="form-grid three">
          <Field
            label={t('tradeForm.fields.executionScore')}
            htmlFor="trade-execution-score"
            error={errors['review.executionScore']}
          >
            <input
              id="trade-execution-score"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={state.review.executionScore}
              onChange={(event) => updateReview('executionScore', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.fields.ruleAdherence')} htmlFor="trade-adherence">
            <select
              id="trade-adherence"
              className="select"
              value={state.review.ruleAdherence}
              onChange={(event) => updateReview('ruleAdherence', event.target.value)}
            >
              <option value="unknown">{t('tradeForm.adherence.unknown')}</option>
              <option value="followed">{t('tradeForm.adherence.followed')}</option>
              <option value="partial">{t('tradeForm.adherence.partial')}</option>
              <option value="violated">{t('tradeForm.adherence.violated')}</option>
            </select>
          </Field>
          <Field label={t('tradeForm.fields.exitReason')} htmlFor="trade-exit-reason">
            <input
              id="trade-exit-reason"
              className="input"
              value={state.review.exitReason}
              onChange={(event) => updateReview('exitReason', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.decisiveEvidence')}
            htmlFor="trade-decisive-evidence"
            className="field-full"
          >
            <textarea
              id="trade-decisive-evidence"
              className="textarea"
              rows={2}
              value={state.review.decisiveEvidence}
              onChange={(event) => updateReview('decisiveEvidence', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.whatHappened')}
            htmlFor="trade-what-happened"
            className="field-full"
          >
            <textarea
              id="trade-what-happened"
              className="textarea"
              rows={2}
              value={state.review.whatHappened}
              onChange={(event) => updateReview('whatHappened', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.lessonLearned')}
            htmlFor="trade-lesson-learned"
            className="field-full"
          >
            <textarea
              id="trade-lesson-learned"
              className="textarea"
              rows={2}
              value={state.review.lessonLearned}
              onChange={(event) => updateReview('lessonLearned', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.setupQualityScore')}
            htmlFor="trade-setup-score"
            error={errors['review.setupQualityScore']}
          >
            <input
              id="trade-setup-score"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={state.review.setupQualityScore}
              onChange={(event) => updateReview('setupQualityScore', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.contextAccuracyScore')}
            htmlFor="trade-context-score"
            error={errors['review.contextAccuracyScore']}
          >
            <input
              id="trade-context-score"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={state.review.contextAccuracyScore}
              onChange={(event) => updateReview('contextAccuracyScore', event.target.value)}
            />
          </Field>
          <div className="field">
            <span className="field-label">{t('tradeForm.fields.qualityClass')}</span>
            <div>
              <Badge
                tone={
                  qualityClass === 'good' ? 'success' : qualityClass === 'bad' ? 'danger' : 'muted'
                }
              >
                {t(`tradeForm.qualityClass.${qualityClass}`)}
              </Badge>
            </div>
            <p className="field-hint">{t('tradeForm.fields.qualityClassHint')}</p>
          </div>
          <Field
            label={t('tradeForm.fields.reviewNotes')}
            htmlFor="trade-review-notes"
            className="field-full"
          >
            <textarea
              id="trade-review-notes"
              className="textarea"
              rows={2}
              value={state.review.reviewNotes}
              onChange={(event) => updateReview('reviewNotes', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.whatWentWell')}
            htmlFor="trade-went-well"
            className="field-full"
          >
            <textarea
              id="trade-went-well"
              className="textarea"
              rows={2}
              value={state.review.whatWentWell}
              onChange={(event) => updateReview('whatWentWell', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.whatToImprove')}
            htmlFor="trade-improve"
            className="field-full"
          >
            <textarea
              id="trade-improve"
              className="textarea"
              rows={2}
              value={state.review.whatToImprove}
              onChange={(event) => updateReview('whatToImprove', event.target.value)}
            />
          </Field>
        </div>
      </section>
    </Modal>
  );
}
