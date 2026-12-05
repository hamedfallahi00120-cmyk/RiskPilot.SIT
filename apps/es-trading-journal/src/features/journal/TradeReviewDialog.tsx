import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { qualityClassFromAdherence } from '@domain/trading/types';
import type { TradeDetail, TradeReviewInput } from '@shared/trade-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Field } from '@/components/Field';
import { Modal } from '@/components/Modal';
import { Ltr } from '@/components/Ltr';
import { useFormatting } from '@/app/providers/FormattingProvider';
import {
  TradeFormValidationError,
  reviewFormToInput,
  reviewFromRecord,
  type TradeReviewForm,
} from '@/features/journal/trade-form-state';

interface TradeReviewDialogProps {
  open: boolean;
  detail: TradeDetail;
  saving: boolean;
  serverError: TradeBridgeError | null;
  onClose: () => void;
  onSubmit: (input: TradeReviewInput) => void;
}

export function TradeReviewDialog({
  open,
  detail,
  saving,
  serverError,
  onClose,
  onSubmit,
}: TradeReviewDialogProps) {
  const { t } = useTranslation();
  const formatting = useFormatting();
  const [form, setForm] = useState<TradeReviewForm>(() => reviewFromRecord(detail.review));
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setForm(reviewFromRecord(detail.review));
    setErrors({});
  }, [open, detail.review]);

  const update = (key: keyof TradeReviewForm, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const qualityClass = qualityClassFromAdherence(form.ruleAdherence);
  const net = detail.netPnlMicros;
  const goodTradeLoss = qualityClass === 'good' && net !== null && net < 0;
  const badTradeWin = qualityClass === 'bad' && net !== null && net > 0;

  const submit = () => {
    try {
      const input = reviewFormToInput(form);
      setErrors({});
      onSubmit(input);
    } catch (error) {
      if (error instanceof TradeFormValidationError) {
        setErrors(error.fieldErrors);
      } else {
        setErrors({ _form: t('review.errors.unexpected') });
      }
    }
  };

  return (
    <Modal
      open={open}
      title={t('review.dialogTitle')}
      eyebrow={t('review.dialogEyebrow')}
      onClose={onClose}
      wide
      footer={
        <>
          <Button variant="primary" onClick={submit} disabled={saving} data-testid="save-review">
            {saving ? t('common.loading') : t('review.save')}
          </Button>
          <Button onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      <form
        className="review-form"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
          }
        }}
      >
        <p className="field-hint">{t('review.dialogHint')}</p>

        <div className="review-thesis" data-testid="review-thesis">
          <div>
            <span className="field-label">{t('tradeForm.fields.thesis')}</span>
            <p>{detail.setup.thesisText ?? t('common.notRecorded')}</p>
          </div>
          <div>
            <span className="field-label">{t('tradeForm.fields.invalidation')}</span>
            <p>{detail.setup.invalidationText ?? t('common.notRecorded')}</p>
          </div>
        </div>

        {serverError ? (
          <p className="form-error" role="alert">
            {serverError.message}
          </p>
        ) : null}
        {errors._form ? (
          <p className="form-error" role="alert">
            {errors._form}
          </p>
        ) : null}

        <div className="review-summary" data-testid="review-process-summary">
          <div>
            <span className="field-label">{t('review.processClass')}</span>
            <Badge
              tone={
                qualityClass === 'good' ? 'success' : qualityClass === 'bad' ? 'danger' : 'muted'
              }
            >
              {t(`tradeForm.qualityClass.${qualityClass}`)}
            </Badge>
          </div>
          <div>
            <span className="field-label">{t('review.financialOutcome')}</span>
            <strong className={net !== null && net < 0 ? 'negative' : ''}>
              <Ltr>
                {net === null
                  ? t('common.notAvailable')
                  : formatting.moneyMicros(net, detail.currency)}
              </Ltr>
            </strong>
          </div>
          <p className="note">{t('review.processNote')}</p>
          {goodTradeLoss ? <p className="note positive">{t('review.goodTradeLoss')}</p> : null}
          {badTradeWin ? <p className="note negative">{t('review.badTradeWin')}</p> : null}
        </div>

        <div className="form-grid three">
          <Field
            label={t('tradeForm.fields.executionScore')}
            htmlFor="review-execution-score"
            error={errors.executionScore}
          >
            <input
              id="review-execution-score"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={form.executionScore}
              onChange={(event) => update('executionScore', event.target.value)}
              autoFocus
            />
          </Field>
          <Field label={t('tradeForm.fields.ruleAdherence')} htmlFor="review-rule-adherence">
            <select
              id="review-rule-adherence"
              className="select"
              value={form.ruleAdherence}
              onChange={(event) => update('ruleAdherence', event.target.value)}
            >
              <option value="unknown">{t('tradeForm.adherence.unknown')}</option>
              <option value="followed">{t('tradeForm.adherence.followed')}</option>
              <option value="partial">{t('tradeForm.adherence.partial')}</option>
              <option value="violated">{t('tradeForm.adherence.violated')}</option>
            </select>
          </Field>
          <Field label={t('tradeForm.fields.exitReason')} htmlFor="review-exit-reason">
            <input
              id="review-exit-reason"
              className="input"
              value={form.exitReason}
              onChange={(event) => update('exitReason', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.setupQualityScore')}
            htmlFor="review-setup-quality"
            error={errors.setupQualityScore}
          >
            <input
              id="review-setup-quality"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={form.setupQualityScore}
              onChange={(event) => update('setupQualityScore', event.target.value)}
            />
          </Field>
          <Field
            label={t('tradeForm.fields.contextAccuracyScore')}
            htmlFor="review-context-accuracy"
            error={errors.contextAccuracyScore}
          >
            <input
              id="review-context-accuracy"
              className="input ltr"
              dir="ltr"
              type="number"
              min={1}
              max={10}
              value={form.contextAccuracyScore}
              onChange={(event) => update('contextAccuracyScore', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.fields.decisiveEvidence')} htmlFor="review-decisive-evidence">
            <textarea
              id="review-decisive-evidence"
              className="textarea"
              rows={2}
              value={form.decisiveEvidence}
              onChange={(event) => update('decisiveEvidence', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.fields.whatHappened')} htmlFor="review-what-happened">
            <textarea
              id="review-what-happened"
              className="textarea"
              rows={2}
              value={form.whatHappened}
              onChange={(event) => update('whatHappened', event.target.value)}
            />
          </Field>
          <Field label={t('tradeForm.fields.lessonLearned')} htmlFor="review-lesson-learned">
            <textarea
              id="review-lesson-learned"
              className="textarea"
              rows={2}
              value={form.lessonLearned}
              onChange={(event) => update('lessonLearned', event.target.value)}
            />
          </Field>
          <details className="advanced-block field-full">
            <summary>{t('review.moreNotes')}</summary>
            <div className="form-grid">
              <Field
                label={t('tradeForm.fields.reviewNotes')}
                htmlFor="review-notes"
                className="field-full"
              >
                <textarea
                  id="review-notes"
                  className="textarea"
                  rows={2}
                  value={form.reviewNotes}
                  onChange={(event) => update('reviewNotes', event.target.value)}
                />
              </Field>
              <Field
                label={t('tradeForm.fields.whatWentWell')}
                htmlFor="review-went-well"
                className="field-full"
              >
                <textarea
                  id="review-went-well"
                  className="textarea"
                  rows={2}
                  value={form.whatWentWell}
                  onChange={(event) => update('whatWentWell', event.target.value)}
                />
              </Field>
              <Field
                label={t('tradeForm.fields.whatToImprove')}
                htmlFor="review-improve"
                className="field-full"
              >
                <textarea
                  id="review-improve"
                  className="textarea"
                  rows={2}
                  value={form.whatToImprove}
                  onChange={(event) => update('whatToImprove', event.target.value)}
                />
              </Field>
            </div>
          </details>
        </div>
        <p className="field-hint">{t('review.keyboardHint')}</p>
      </form>
    </Modal>
  );
}
