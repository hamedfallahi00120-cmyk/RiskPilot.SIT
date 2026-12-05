import { useTranslation } from 'react-i18next';
import type { ReviewBundle } from '@shared/review-types';
import type { TradeDetail } from '@shared/trade-types';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { Ltr } from '@/components/Ltr';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { useLocalization } from '@/app/providers/LocalizationProvider';
import { positionStatusTone, tradeStatusKey } from './trade-status';

interface TradeDetailPanelProps {
  detail: TradeDetail;
  bundle: ReviewBundle | null;
  archived: boolean;
  onEdit: () => void;
  onEditReview: () => void;
  onOpenEvidence: () => void;
  onOpenPsychology: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onClose: () => void;
}

function nullableMoney(
  value: number | null,
  currency: string,
  formatting: ReturnType<typeof useFormatting>,
  fallback: string,
): string {
  return value === null ? fallback : formatting.moneyMicros(value, currency);
}

function TriStateValue({ value }: { value: boolean | null }) {
  const { t } = useTranslation();
  if (value === null) return <Badge tone="muted">{t('common.notRecorded')}</Badge>;
  return value ? (
    <Badge tone="success">{t('tradeForm.triState.yes')}</Badge>
  ) : (
    <Badge tone="danger">{t('tradeForm.triState.no')}</Badge>
  );
}

export function TradeDetailPanel({
  detail,
  bundle,
  archived,
  onEdit,
  onEditReview,
  onOpenEvidence,
  onOpenPsychology,
  onArchive,
  onRestore,
  onClose,
}: TradeDetailPanelProps) {
  const { t } = useTranslation();
  const { resolvedLanguage } = useLocalization();
  const formatting = useFormatting();
  const setupName =
    resolvedLanguage === 'fa'
      ? (detail.setupTypeNameFa ?? detail.setupTypeNameEn)
      : (detail.setupTypeNameEn ?? detail.setupTypeNameFa);
  const netUnknown = detail.netPnlMicros === null && detail.grossPnlMicros !== null;
  const reviewAvailable = detail.status === 'closed';
  const linkedManagersUnavailable = archived || detail.isDemo;

  return (
    <Card
      className="trade-detail"
      data-testid="trade-detail"
      title={t('tradeDetail.title')}
      subtitle={t('tradeDetail.subtitle')}
      action={
        <div className="detail-actions">
          <Badge tone={positionStatusTone(detail.status)}>
            {t(tradeStatusKey(detail.status) as never)}
          </Badge>
          {detail.isDemo ? <Badge tone="warning">{t('common.demo')}</Badge> : null}
          {archived ? <Badge tone="danger">{t('tradeDetail.archived')}</Badge> : null}
          <Button size="sm" onClick={onEdit} disabled={archived}>
            {t('tradeDetail.edit')}
          </Button>
          {archived ? (
            <Button size="sm" onClick={onRestore}>
              {t('tradeDetail.restore')}
            </Button>
          ) : (
            <Button size="sm" variant="danger" onClick={onArchive}>
              {t('tradeDetail.archive')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={onClose} aria-label={t('common.close')}>
            ×
          </Button>
        </div>
      }
    >
      <dl className="detail-grid">
        <div>
          <dt>{t('journal.columns.dateTime')}</dt>
          <dd>
            <Ltr>
              {detail.openedAtUtc
                ? formatting.dateTime(detail.openedAtUtc)
                : formatting.dateOnly(detail.tradingDate)}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('journal.columns.instrument')}</dt>
          <dd>
            <Ltr>{detail.instrumentSymbol}</Ltr> · {detail.instrumentDisplayName}
          </dd>
        </div>
        <div>
          <dt>{t('journal.columns.direction')}</dt>
          <dd>{t(`tradeForm.side.${detail.side}`)}</dd>
        </div>
        <div>
          <dt>{t('journal.columns.setup')}</dt>
          <dd>{setupName ?? t('tradeForm.fields.unclassified')}</dd>
        </div>
        <div>
          <dt>{t('tradeDetail.session')}</dt>
          <dd>{detail.sessionName || t('common.notRecorded')}</dd>
        </div>
        <div>
          <dt>{t('tradeDetail.account')}</dt>
          <dd>{detail.accountAlias ?? t('tradeForm.fields.noAccount')}</dd>
        </div>
        <div>
          <dt>{t('tradeDetail.source')}</dt>
          <dd>{t(`tradeDetail.sources.${detail.source}`)}</dd>
        </div>
        <div>
          <dt>{t('journal.columns.location')}</dt>
          <dd>{detail.entryLocation ?? t('common.notRecorded')}</dd>
        </div>
        <div>
          <dt>{t('tradeDetail.marketCondition')}</dt>
          <dd>{detail.marketCondition ?? t('common.notRecorded')}</dd>
        </div>
        <div>
          <dt>{t('journal.columns.quantity')}</dt>
          <dd>
            <Ltr>{formatting.quantityMicros(detail.quantityOpenedMicros)}</Ltr> /{' '}
            <Ltr>{formatting.quantityMicros(detail.quantityClosedMicros)}</Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.avgEntry')}</dt>
          <dd>
            <Ltr>
              {detail.averageEntryPriceMicros === null
                ? t('common.notAvailable')
                : formatting.priceMicros(detail.averageEntryPriceMicros)}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.avgExit')}</dt>
          <dd>
            <Ltr>
              {detail.averageExitPriceMicros === null
                ? t('common.notAvailable')
                : formatting.priceMicros(detail.averageExitPriceMicros)}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.initialStop')}</dt>
          <dd>
            <Ltr>
              {detail.initialStopPriceMicros === null
                ? t('common.notAvailable')
                : formatting.priceMicros(detail.initialStopPriceMicros)}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.initialRisk')}</dt>
          <dd>
            <Ltr>
              {nullableMoney(
                detail.initialRiskMicros,
                detail.currency,
                formatting,
                t('common.notAvailable'),
              )}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.gross')}</dt>
          <dd>
            <Ltr>
              {nullableMoney(
                detail.grossPnlMicros,
                detail.currency,
                formatting,
                t('common.notAvailable'),
              )}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.commission')}</dt>
          <dd>
            <Ltr>
              {nullableMoney(
                detail.commissionMicros,
                detail.currency,
                formatting,
                t('common.notAvailable'),
              )}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.fees')}</dt>
          <dd>
            <Ltr>
              {nullableMoney(
                detail.feeMicros,
                detail.currency,
                formatting,
                t('common.notAvailable'),
              )}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.net')}</dt>
          <dd className={detail.netPnlMicros !== null && detail.netPnlMicros < 0 ? 'negative' : ''}>
            <Ltr>
              {nullableMoney(
                detail.netPnlMicros,
                detail.currency,
                formatting,
                t('common.notAvailable'),
              )}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.realizedR')}</dt>
          <dd>
            <Ltr>
              {detail.realizedR === null
                ? t('common.notAvailable')
                : `${formatting.decimal(detail.realizedR, 2)} R`}
            </Ltr>
          </dd>
        </div>
        <div>
          <dt>{t('tradeDetail.externalPositionId')}</dt>
          <dd>
            <Ltr>{detail.externalPositionId ?? t('common.notSet')}</Ltr>
          </dd>
        </div>
      </dl>

      {netUnknown ? <p className="note">{t('tradeDetail.netUnknown')}</p> : null}

      <div className="detail-section">
        <h3>{t('tradeDetail.executionsTitle')}</h3>
        <div className="table-wrap">
          <table className="data-table compact">
            <thead>
              <tr>
                <th>{t('tradeDetail.executionColumns.time')}</th>
                <th>{t('tradeDetail.executionColumns.type')}</th>
                <th>{t('tradeDetail.executionColumns.side')}</th>
                <th className="numeric">{t('tradeDetail.executionColumns.quantity')}</th>
                <th className="numeric">{t('tradeDetail.executionColumns.price')}</th>
                <th>{t('tradeDetail.executionColumns.externalOrderId')}</th>
                <th>{t('tradeDetail.executionColumns.externalDealId')}</th>
              </tr>
            </thead>
            <tbody>
              {detail.executions.map((execution) => (
                <tr key={execution.id}>
                  <td>
                    <Ltr>{formatting.dateTime(execution.occurredAtUtc)}</Ltr>
                  </td>
                  <td>{t(`tradeDetail.executionTypes.${execution.executionType}`)}</td>
                  <td>{t(`tradeForm.side.${execution.side === 'buy' ? 'long' : 'short'}`)}</td>
                  <td className="numeric">
                    <Ltr>{formatting.quantityMicros(execution.quantityMicros)}</Ltr>
                  </td>
                  <td className="numeric">
                    <Ltr>{formatting.priceMicros(execution.priceMicros)}</Ltr>
                  </td>
                  <td>
                    <Ltr>{execution.externalOrderId ?? t('common.notSet')}</Ltr>
                  </td>
                  <td>
                    <Ltr>{execution.externalDealId ?? t('common.notSet')}</Ltr>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="detail-section">
        <h3>{t('tradeDetail.contextTitle')}</h3>
        {detail.context ? (
          <>
            <div className="context-grid">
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
                <div key={key} className="context-item">
                  <span>{label}</span>
                  <TriStateValue value={detail.context?.[key] ?? null} />
                </div>
              ))}
            </div>
            <dl className="detail-grid">
              <div>
                <dt>{t('tradeForm.context.volumeProfile')}</dt>
                <dd>{detail.context.volumeProfileContext ?? t('common.notRecorded')}</dd>
              </div>
              <div>
                <dt>{t('tradeForm.context.vwap')}</dt>
                <dd>{detail.context.vwapContext ?? t('common.notRecorded')}</dd>
              </div>
              <div>
                <dt>{t('tradeForm.context.auction')}</dt>
                <dd>{detail.context.auctionContext ?? t('common.notRecorded')}</dd>
              </div>
              <div>
                <dt>{t('tradeForm.context.notes')}</dt>
                <dd>{detail.context.notes ?? t('common.notRecorded')}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="note">{t('tradeDetail.noContext')}</p>
        )}
      </div>

      <div className="detail-section">
        <div className="detail-section-head">
          <h3>{t('tradeDetail.reviewTitle')}</h3>
          <Button
            size="sm"
            onClick={onEditReview}
            disabled={archived || !reviewAvailable}
            data-testid="edit-review"
          >
            {detail.review ? t('review.edit') : t('review.start')}
          </Button>
        </div>
        <p className="note">{t('review.detailNote')}</p>
        {!reviewAvailable ? <p className="field-hint">{t('review.closeFirst')}</p> : null}
        {detail.review ? (
          <dl className="detail-grid">
            <div>
              <dt>{t('tradeForm.fields.executionScore')}</dt>
              <dd>
                <Ltr>
                  {detail.review.executionScore === null
                    ? t('common.notAvailable')
                    : `${detail.review.executionScore} / 10`}
                </Ltr>
              </dd>
            </div>
            <div>
              <dt>{t('tradeForm.fields.ruleAdherence')}</dt>
              <dd>{t(`tradeForm.adherence.${detail.review.ruleAdherence}`)}</dd>
            </div>
            <div>
              <dt>{t('tradeForm.fields.qualityClass')}</dt>
              <dd>{t(`tradeForm.qualityClass.${detail.review.qualityClass}`)}</dd>
            </div>
            <div>
              <dt>{t('tradeForm.fields.exitReason')}</dt>
              <dd>{detail.review.exitReason ?? t('common.notRecorded')}</dd>
            </div>
            <div>
              <dt>{t('tradeForm.fields.setupQualityScore')}</dt>
              <dd>
                <Ltr>
                  {detail.review.setupQualityScore === null
                    ? t('common.notAvailable')
                    : `${detail.review.setupQualityScore} / 10`}
                </Ltr>
              </dd>
            </div>
            <div>
              <dt>{t('tradeForm.fields.contextAccuracyScore')}</dt>
              <dd>
                <Ltr>
                  {detail.review.contextAccuracyScore === null
                    ? t('common.notAvailable')
                    : `${detail.review.contextAccuracyScore} / 10`}
                </Ltr>
              </dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.decisiveEvidence')}</dt>
              <dd>{detail.review.decisiveEvidence ?? t('common.notRecorded')}</dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.whatHappened')}</dt>
              <dd>{detail.review.whatHappened ?? t('common.notRecorded')}</dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.lessonLearned')}</dt>
              <dd>{detail.review.lessonLearned ?? t('common.notRecorded')}</dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.reviewNotes')}</dt>
              <dd>{detail.review.reviewNotes ?? t('common.notRecorded')}</dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.whatWentWell')}</dt>
              <dd>{detail.review.whatWentWell ?? t('common.notRecorded')}</dd>
            </div>
            <div className="field-full">
              <dt>{t('tradeForm.fields.whatToImprove')}</dt>
              <dd>{detail.review.whatToImprove ?? t('common.notRecorded')}</dd>
            </div>
          </dl>
        ) : (
          <p className="note">{t('tradeDetail.noReview')}</p>
        )}
      </div>

      <div className="detail-section" data-testid="review-linked">
        <h3>{t('review.linkedTitle')}</h3>
        <dl className="detail-grid">
          <div>
            <dt>{t('review.evidenceCount')}</dt>
            <dd>
              <Ltr>{bundle?.evidence.length ?? 0}</Ltr>
            </dd>
          </div>
          <div>
            <dt>{t('review.psychologyRecorded')}</dt>
            <dd className="inline-badges">
              {bundle && bundle.psychology.length > 0 ? (
                bundle.psychology.map((record) => (
                  <Badge key={record.phase} tone="accent">
                    {t(`psychology.phase.${record.phase}` as never)}
                  </Badge>
                ))
              ) : (
                <Badge tone="muted">{t('common.notRecorded')}</Badge>
              )}
            </dd>
          </div>
        </dl>
        <div className="detail-actions">
          <Button
            size="sm"
            onClick={onOpenEvidence}
            disabled={linkedManagersUnavailable}
            data-testid="open-evidence"
          >
            {t('review.openEvidence')}
          </Button>
          <Button
            size="sm"
            onClick={onOpenPsychology}
            disabled={linkedManagersUnavailable}
            data-testid="open-psychology"
          >
            {t('review.openPsychology')}
          </Button>
        </div>
        {archived ? <p className="field-hint">{t('review.restoreFirst')}</p> : null}
        {detail.isDemo ? <p className="field-hint">{t('review.demoManagerHint')}</p> : null}
      </div>

      {detail.deals.length > 0 ? (
        <div className="detail-section">
          <h3>{t('tradeDetail.dealsTitle')}</h3>
          <div className="table-wrap">
            <table className="data-table compact">
              <thead>
                <tr>
                  <th>{t('tradeDetail.executionColumns.time')}</th>
                  <th>{t('tradeDetail.executionColumns.externalOrderId')}</th>
                  <th>{t('tradeDetail.executionColumns.externalDealId')}</th>
                  <th className="numeric">{t('tradeDetail.executionColumns.quantity')}</th>
                  <th className="numeric">{t('tradeDetail.executionColumns.price')}</th>
                  <th>{t('tradeDetail.dealStatus')}</th>
                </tr>
              </thead>
              <tbody>
                {detail.deals.map((deal) => (
                  <tr key={deal.id}>
                    <td>
                      <Ltr>{formatting.dateTime(deal.occurredAtUtc)}</Ltr>
                    </td>
                    <td>
                      <Ltr>{deal.externalOrderId ?? t('common.notSet')}</Ltr>
                    </td>
                    <td>
                      <Ltr>{deal.externalDealId}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>{formatting.quantityMicros(deal.quantityMicros)}</Ltr>
                    </td>
                    <td className="numeric">
                      <Ltr>{formatting.priceMicros(deal.priceMicros)}</Ltr>
                    </td>
                    <td>{t(`tradeDetail.dealStatuses.${deal.reconciliationStatus}`)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <p className="note">
        {t('tradeDetail.provenanceNote', {
          source: t(`tradeDetail.sources.${detail.source}`),
        })}
      </p>
    </Card>
  );
}
