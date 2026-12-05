import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EVIDENCE_TYPES, type EvidenceType } from '@domain/review/types';
import type {
  EvidenceAttachResult,
  EvidenceList,
  EvidencePreview,
  EvidenceRecord,
} from '@shared/review-types';
import type { TradeListResult } from '@shared/trade-types';
import type { ScreenProps } from '@/app/AppShell';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Field';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';

type PendingAction = { kind: 'archive' | 'purge'; record: EvidenceRecord } | null;

function isPreviewSample(record: EvidenceRecord): boolean {
  return record.relativePath.startsWith('evidence/preview/');
}

function integrityTone(record: EvidenceRecord): 'success' | 'warning' | 'danger' | 'muted' {
  if (record.integrity === 'ok') return 'success';
  if (record.integrity === 'missing' || record.integrity === 'hash_mismatch') return 'danger';
  if (record.integrity === 'size_mismatch') return 'warning';
  return 'muted';
}

export function EvidenceScreen({ onNavigate, reviewTargetId, onSetReviewTarget }: ScreenProps) {
  const { t } = useTranslation();
  const { bridge } = usePreferences();
  const { notify } = useToast();
  const formatting = useFormatting();

  const [rows, setRows] = useState<TradeListResult | null>(null);
  const [selectedId, setSelectedId] = useState<string>(reviewTargetId ?? '');
  const [list, setList] = useState<EvidenceList | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [evidenceType, setEvidenceType] = useState<EvidenceType>('chart_context');
  const [capturedAt, setCapturedAt] = useState('');
  const [notes, setNotes] = useState('');
  const [attaching, setAttaching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<EvidenceAttachResult['skipped']>([]);
  const [preview, setPreview] = useState<{ record: EvidenceRecord; data: EvidencePreview } | null>(
    null,
  );
  const [pending, setPending] = useState<PendingAction>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    let active = true;
    bridge.trades
      .list({
        filter: { status: 'all', demo: 'exclude', archived: 'exclude' },
        sort: { field: 'openedAt', direction: 'desc' },
      })
      .then((result) => {
        if (active) setRows(result);
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : t('evidence.loadError'));
      });
    return () => {
      active = false;
    };
  }, [bridge, t]);

  useEffect(() => {
    if (!rows || selectedId) return;
    setSelectedId(reviewTargetId ?? rows.rows[0]?.id ?? '');
  }, [rows, selectedId, reviewTargetId]);

  useEffect(() => {
    setList(null);
  }, [selectedId]);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    if (!selectedId) {
      setList(null);
      return;
    }
    setError(null);
    try {
      const result = await bridge.evidence.list({ positionId: selectedId, includeArchived });
      if (requestIdRef.current === requestId) setList(result);
    } catch (caught) {
      if (requestIdRef.current === requestId) {
        setError(caught instanceof Error ? caught.message : t('evidence.loadError'));
      }
    }
  }, [bridge, includeArchived, selectedId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedTrade = useMemo(
    () => rows?.rows.find((row) => row.id === selectedId) ?? null,
    [rows, selectedId],
  );

  const counts = useMemo(
    () =>
      EVIDENCE_TYPES.map((type) => ({ type, count: list?.counts[type] ?? 0 })).filter(
        (entry) => entry.count > 0,
      ),
    [list],
  );

  const selectTrade = (positionId: string) => {
    setSelectedId(positionId);
    onSetReviewTarget?.(positionId);
  };

  const attach = async () => {
    if (!selectedId) return;
    setAttaching(true);
    setError(null);
    setSkipped([]);
    try {
      const result = await bridge.evidence.pickAndAttach({
        positionId: selectedId,
        evidenceType,
        capturedAtUtc: capturedAt ? new Date(capturedAt).toISOString() : null,
        notes: notes.trim() || null,
      });
      setSkipped(result.skipped);
      if (result.attached.length > 0) {
        setNotes('');
        notify({ type: 'success', messageKey: 'evidence.updated' });
      }
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('evidence.error'));
    } finally {
      setAttaching(false);
    }
  };

  const runAction = async (record: EvidenceRecord) => {
    setBusyId(record.id);
    setError(null);
    try {
      if (pending?.kind === 'archive') {
        await bridge.evidence.archive(record.id);
        notify({ type: 'success', messageKey: 'evidence.updated' });
      } else if (pending?.kind === 'purge') {
        await bridge.evidence.purge(record.id);
        notify({ type: 'success', messageKey: 'evidence.updated' });
      } else {
        const updated = await bridge.evidence.check(record.id);
        setList((current) =>
          current
            ? {
                ...current,
                records: current.records.map((item) => (item.id === updated.id ? updated : item)),
              }
            : current,
        );
        setPending(null);
        return;
      }
      setPending(null);
      await load();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('evidence.error'));
    } finally {
      setBusyId(null);
    }
  };

  const restore = async (record: EvidenceRecord) => {
    setBusyId(record.id);
    setError(null);
    try {
      await bridge.evidence.restore(record.id);
      await load();
      notify({ type: 'success', messageKey: 'evidence.updated' });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('evidence.error'));
    } finally {
      setBusyId(null);
    }
  };

  const openPreview = async (record: EvidenceRecord) => {
    setBusyId(record.id);
    setError(null);
    try {
      const data = await bridge.evidence.preview(record.id);
      setPreview({ record, data });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t('evidence.previewUnavailable'));
    } finally {
      setBusyId(null);
    }
  };

  if (!rows) {
    return <p className="muted">{t('common.loading')}</p>;
  }

  if (rows.rows.length === 0) {
    return (
      <>
        <PageHeader
          eyebrow={t('evidence.eyebrow')}
          title={t('evidence.title')}
          description={t('evidence.description')}
        />
        <Card>
          <EmptyState title={t('evidence.noTrades')} body={t('evidence.emptyBody')} />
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
        eyebrow={t('evidence.eyebrow')}
        title={t('evidence.title')}
        description={t('evidence.description')}
        actions={<Button onClick={() => onNavigate('journal')}>{t('journal.title')}</Button>}
      />

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <Card>
        <div className="filter-bar">
          <label className="inline-field">
            <span>{t('evidence.selectTrade')}</span>
            <select
              className="select"
              value={selectedId}
              onChange={(event) => selectTrade(event.target.value)}
              data-testid="evidence-trade-select"
            >
              {rows.rows.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.tradingDate} · {row.instrumentSymbol} · {row.status}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-field checkbox-field">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            <span>{t('evidence.includeArchived')}</span>
          </label>
        </div>

        {selectedTrade ? (
          <p className="note">
            {selectedTrade.tradingDate} · {selectedTrade.instrumentSymbol} ·{' '}
            {selectedTrade.setupTypeNameEn ?? t('tradeForm.fields.unclassified')}
          </p>
        ) : null}

        <div className="subpanel">
          <div className="subpanel-head">
            <h3>{t('evidence.attach')}</h3>
          </div>
          <div className="form-grid three">
            <Field label={t('evidence.type')} htmlFor="evidence-type">
              <select
                id="evidence-type"
                className="select"
                value={evidenceType}
                onChange={(event) => setEvidenceType(event.target.value as EvidenceType)}
              >
                {EVIDENCE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`evidence.types.${type}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t('evidence.capturedAt')} htmlFor="evidence-captured">
              <input
                id="evidence-captured"
                className="input"
                type="datetime-local"
                value={capturedAt}
                onChange={(event) => setCapturedAt(event.target.value)}
              />
            </Field>
            <Field label={t('evidence.notes')} htmlFor="evidence-notes">
              <input
                id="evidence-notes"
                className="input"
                value={notes}
                placeholder={t('evidence.notesPlaceholder')}
                onChange={(event) => setNotes(event.target.value)}
              />
            </Field>
          </div>
          <div className="form-actions">
            <Button
              variant="primary"
              onClick={() => void attach()}
              disabled={attaching || !selectedId}
              data-testid="attach-evidence"
            >
              {attaching ? t('evidence.attaching') : t('evidence.attach')}
            </Button>
          </div>
          <p className="field-hint">{t('evidence.attachHint')}</p>
        </div>

        {skipped.length > 0 ? (
          <div className="callout warning" role="status">
            <strong>{t('evidence.skippedTitle')}</strong>
            <ul>
              {skipped.map((entry) => (
                <li key={`${entry.filename}-${entry.reason}`}>
                  {entry.filename}: {entry.reason}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {counts.length > 0 ? (
          <>
            <h4>{t('evidence.countsTitle')}</h4>
            <div className="inline-badges">
              {counts.map((entry) => (
                <Badge key={entry.type} tone="muted">
                  {t(`evidence.types.${entry.type}`)}: {entry.count}
                </Badge>
              ))}
            </div>
          </>
        ) : null}

        {list && list.records.length > 0 ? (
          <div className="evidence-grid" data-testid="evidence-grid">
            {list.records.map((record) => (
              <article
                key={record.id}
                className={`evidence-card ${record.status === 'archived' ? 'archived' : ''}`.trim()}
              >
                <div className="evidence-card-head">
                  <Badge tone="accent">{t(`evidence.types.${record.evidenceType}`)}</Badge>
                  {record.status === 'archived' ? (
                    <Badge tone="muted">{t('evidence.archived')}</Badge>
                  ) : null}
                  {isPreviewSample(record) ? (
                    <Badge tone="warning">{t('evidence.previewBadge')}</Badge>
                  ) : null}
                  <Badge tone={integrityTone(record)}>
                    {t(`evidence.integrity.${record.integrity}`)}
                  </Badge>
                </div>
                <strong className="evidence-name" dir="ltr">
                  {record.originalFilename}
                </strong>
                <p className="note" dir="ltr">
                  {t('evidence.fileMeta', {
                    size: `${formatting.decimal(record.fileSizeBytes / 1024, 1)} KB`,
                    mime: record.mimeType,
                  })}
                </p>
                <p className="note">
                  {record.capturedAtUtc
                    ? formatting.dateTime(record.capturedAtUtc, {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : t('evidence.capturedUnknown')}
                </p>
                {record.notes ? <p className="note">{record.notes}</p> : null}
                <p className="note" dir="ltr">
                  {t('evidence.relativePath')}: {record.relativePath}
                </p>
                {record.sha256 ? (
                  <p className="note" dir="ltr">
                    {t('evidence.hash')}: {record.sha256.slice(0, 16)}…
                  </p>
                ) : null}
                <div className="detail-actions">
                  <Button
                    size="sm"
                    onClick={() => void openPreview(record)}
                    disabled={busyId === record.id || record.integrity === 'missing'}
                    data-testid="preview-evidence"
                  >
                    {t('evidence.actions.preview')}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void runAction(record)}
                    disabled={busyId === record.id}
                  >
                    {t('evidence.actions.check')}
                  </Button>
                  {record.status === 'archived' ? (
                    <Button
                      size="sm"
                      onClick={() => void restore(record)}
                      disabled={busyId === record.id}
                    >
                      {t('evidence.actions.restore')}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      onClick={() => setPending({ kind: 'archive', record })}
                      disabled={busyId === record.id}
                    >
                      {t('evidence.actions.archive')}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setPending({ kind: 'purge', record })}
                    disabled={busyId === record.id}
                  >
                    {t('evidence.actions.purge')}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState title={t('evidence.emptyTitle')} body={t('evidence.emptyBody')} />
        )}
      </Card>

      <Modal
        open={Boolean(preview)}
        title={t('evidence.previewTitle')}
        eyebrow={preview ? t(`evidence.types.${preview.record.evidenceType}`) : undefined}
        onClose={() => setPreview(null)}
        wide
      >
        {preview ? (
          <>
            <img
              className="evidence-preview-image"
              alt={preview.record.originalFilename}
              src={`data:${preview.data.mimeType};base64,${preview.data.base64}`}
            />
            <p className="note" dir="ltr">
              {preview.record.relativePath}
            </p>
            {isPreviewSample(preview.record) ? (
              <p className="note">{t('evidence.demoNote')}</p>
            ) : null}
          </>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(pending)}
        title={
          pending?.kind === 'purge'
            ? t('evidence.purgeConfirmTitle')
            : t('evidence.archiveConfirmTitle')
        }
        body={
          pending?.kind === 'purge'
            ? t('evidence.purgeConfirmBody')
            : t('evidence.archiveConfirmBody')
        }
        confirmLabel={
          pending?.kind === 'purge' ? t('evidence.actions.purge') : t('evidence.actions.archive')
        }
        tone={pending?.kind === 'purge' ? 'danger' : 'default'}
        onCancel={() => setPending(null)}
        onConfirm={() => {
          if (pending) void runAction(pending.record);
        }}
      />
    </>
  );
}
