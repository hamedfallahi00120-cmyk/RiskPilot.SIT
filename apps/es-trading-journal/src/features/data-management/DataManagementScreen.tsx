import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState } from '@/components/EmptyState';
import { Ltr } from '@/components/Ltr';
import { PageHeader } from '@/components/PageHeader';
import { useFormatting } from '@/app/providers/FormattingProvider';
import { usePreferences } from '@/app/providers/PreferencesProvider';
import { useToast } from '@/app/providers/ToastProvider';
import { TradeBridgeError } from '@shared/trade-ipc';
import type {
  BackupListResult,
  BackupValidationReport,
  BackupCreateResult,
  CsvExportSummary,
  ExportSummary,
  ImportApplyResult,
  ImportPickResult,
  RestoreRecoveryStatus,
  RestoreStageResult,
} from '@shared/data-management-types';
import { formatBytes } from './data-management-view';

type BusyAction =
  | 'exportJson'
  | 'exportCsv'
  | 'backup'
  | 'validate'
  | 'stage'
  | 'schedule'
  | 'import'
  | 'applyImport'
  | null;

export function DataManagementScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const { bridge, appInfo } = usePreferences();
  const { notify } = useToast();
  const formatting = useFormatting();
  const isPreview = appInfo?.runtime === 'preview';
  const [history, setHistory] = useState<BackupListResult | null>(null);
  const [recovery, setRecovery] = useState<RestoreRecoveryStatus | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportJsonResult, setExportJsonResult] = useState<ExportSummary | null>(null);
  const [exportCsvResult, setExportCsvResult] = useState<CsvExportSummary | null>(null);
  const [lastBackup, setLastBackup] = useState<BackupCreateResult | null>(null);
  const [validation, setValidation] = useState<BackupValidationReport | null>(null);
  const [validatedFileName, setValidatedFileName] = useState<string | null>(null);
  const [staged, setStaged] = useState<RestoreStageResult | null>(null);
  const [restoreConfirmOpen, setRestoreConfirmOpen] = useState(false);
  const [importSession, setImportSession] = useState<ImportPickResult | null>(null);
  const [confirmConflicts, setConfirmConflicts] = useState(false);
  const [importResult, setImportResult] = useState<ImportApplyResult | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [list, status] = await Promise.all([
        bridge.dataManagement.listBackups(),
        bridge.dataManagement.recoveryStatus(),
      ]);
      setHistory(list);
      setRecovery(status);
    } catch {
      setHistory(null);
    }
  }, [bridge]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const fail = (caught: unknown) => {
    setError(
      caught instanceof TradeBridgeError ? caught.message : t('dataManagement.errorBody' as never),
    );
  };

  const run = async <T,>(action: BusyAction, operation: () => Promise<T>): Promise<T | null> => {
    setBusy(action);
    setError(null);
    try {
      return await operation();
    } catch (caught) {
      fail(caught);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const onExportJson = async () => {
    const result = await run('exportJson', () => bridge.dataManagement.exportJson());
    if (result) {
      setExportJsonResult(result);
      notify({
        type: isPreview ? 'info' : 'success',
        messageKey: isPreview
          ? 'dataManagement.previewToastExportJson'
          : 'dataManagement.toastExportJson',
      });
    }
  };

  const onExportCsv = async () => {
    const result = await run('exportCsv', () => bridge.dataManagement.exportCsv());
    if (result) {
      setExportCsvResult(result);
      notify({
        type: isPreview ? 'info' : 'success',
        messageKey: isPreview
          ? 'dataManagement.previewToastExportCsv'
          : 'dataManagement.toastExportCsv',
      });
    }
  };

  const onCreateBackup = async () => {
    const result = await run('backup', () => bridge.dataManagement.createBackup());
    if (result) {
      setLastBackup(result);
      notify({
        type: isPreview ? 'info' : 'success',
        messageKey: isPreview
          ? 'dataManagement.previewToastBackup'
          : 'dataManagement.toastBackupCreated',
      });
      await refresh();
    }
  };

  const onValidateManaged = async (fileName: string) => {
    const report = await run('validate', () => bridge.dataManagement.validateBackup(fileName));
    if (report) {
      setValidation(report);
      setValidatedFileName(fileName);
      setStaged(null);
    }
  };

  const onValidatePicked = async () => {
    const report = await run('validate', () => bridge.dataManagement.pickAndValidateBackup());
    if (report) {
      setValidation(report);
      setValidatedFileName(null);
      setStaged(null);
    }
  };

  const onStageManaged = async (fileName: string) => {
    const result = await run('stage', () => bridge.dataManagement.stageRestore(fileName));
    if (result) {
      setStaged(result);
      setValidation(result.report);
      setValidatedFileName(null);
      notify({ type: 'success', messageKey: 'dataManagement.toastStaged' });
    }
  };

  const onStagePicked = async () => {
    const result = await run('stage', () => bridge.dataManagement.pickAndStageRestore());
    if (result) {
      setStaged(result);
      setValidation(result.report);
      setValidatedFileName(null);
      notify({ type: 'success', messageKey: 'dataManagement.toastStaged' });
    }
  };

  const onCancelStaging = async () => {
    if (!staged) return;
    const result = await run('stage', () => bridge.dataManagement.cancelStaging(staged.stagingId));
    if (result !== null) setStaged(null);
  };

  const onStageValidated = async () => {
    if (validatedFileName) {
      await onStageManaged(validatedFileName);
      return;
    }
    if (validation?.archivePath) {
      const result = await run('stage', () =>
        bridge.dataManagement.stageRestoreFromPath(validation.archivePath),
      );
      if (result) {
        setStaged(result);
        setValidation(result.report);
        notify({ type: 'success', messageKey: 'dataManagement.toastStaged' });
      }
      return;
    }
    await onStagePicked();
  };

  const onApplyRestore = async () => {
    if (!staged) return;
    const result = await run('schedule', () =>
      bridge.dataManagement.scheduleRestore(staged.stagingId),
    );
    if (result) {
      setRestoreConfirmOpen(false);
      setStaged(null);
      notify({ type: 'success', messageKey: 'dataManagement.toastRestoreScheduled' });
      await refresh();
    }
  };

  const onPickImport = async () => {
    const session = await run('import', () => bridge.dataManagement.pickAndPreviewImport());
    if (session) {
      setImportSession(session);
      setImportResult(null);
      setConfirmConflicts(false);
    }
  };

  const onApplyImport = async () => {
    if (!importSession) return;
    const result = await run('applyImport', () =>
      bridge.dataManagement.applyImport(importSession.sessionId, confirmConflicts),
    );
    if (result) {
      setImportResult(result);
      setImportSession(null);
      notify({ type: 'success', messageKey: 'dataManagement.toastImportApplied' });
    }
  };

  const onCopyBackup = async (fileName: string) => {
    const result = await run('validate', () => bridge.dataManagement.copyBackup(fileName));
    if (result) notify({ type: 'success', messageKey: 'dataManagement.toastBackupCopied' });
  };

  const onOpenFolder = async () => {
    await run(null, () => bridge.dataManagement.openBackupFolder());
  };

  const preview = importSession?.preview ?? null;
  const needsConflictConfirmation = preview?.requiresConflictConfirmation ?? false;
  const importBlocked =
    !preview || !preview.canApply || (needsConflictConfirmation && !confirmConflicts);

  return (
    <>
      <PageHeader
        eyebrow={t('dataManagement.eyebrow' as never)}
        title={t('dataManagement.title' as never)}
        description={t('dataManagement.description' as never)}
        actions={<Badge tone="success">{t('common.localOnly' as never)}</Badge>}
      />

      {recovery?.pending ? (
        <div className="notice-banner warning" role="status">
          <strong>{t('dataManagement.recoveryPendingTitle' as never)}</strong>
          <p>{t('dataManagement.recoveryPendingBody' as never)}</p>
        </div>
      ) : null}

      {recovery?.lastResult ? (
        <div
          className={`notice-banner ${recovery.lastResult.status === 'applied' ? '' : 'warning'}`}
          role="status"
        >
          <strong>
            {t(`dataManagement.recoveryStatus.${recovery.lastResult.status}` as never)}
          </strong>
          <p>
            {t('dataManagement.recoveryCompletedAt' as never, {
              time: formatting.dateTime(recovery.lastResult.completedAtUtc),
            })}
            {recovery.lastResult.message ? ` · ${recovery.lastResult.message}` : ''}
          </p>
        </div>
      ) : null}

      <div className="notice-banner warning" role="note">
        <strong>{t('dataManagement.securityTitle' as never)}</strong>
        <p>{t('dataManagement.securityBody' as never)}</p>
      </div>

      {isPreview ? (
        <div
          className="notice-banner warning"
          role="note"
          data-testid="data-management-preview-notice"
        >
          <strong>{t('dataManagement.previewNoticeTitle' as never)}</strong>
          <p>{t('dataManagement.previewBody' as never)}</p>
        </div>
      ) : null}

      {error ? (
        <div className="notice-banner warning" role="alert">
          <strong>{t('dataManagement.errorTitle' as never)}</strong>
          <p>{error}</p>
        </div>
      ) : null}

      <div className="settings-grid">
        <Card
          title={t('dataManagement.exportsTitle' as never)}
          subtitle={t('dataManagement.exportsBody' as never)}
        >
          <div className="data-actions">
            <Button
              variant="primary"
              onClick={() => void onExportJson()}
              disabled={busy !== null}
              data-testid="export-json"
            >
              {t('dataManagement.exportJson' as never)}
            </Button>
            <Button
              variant="secondary"
              onClick={() => void onExportCsv()}
              disabled={busy !== null}
              data-testid="export-csv"
            >
              {t('dataManagement.exportCsv' as never)}
            </Button>
          </div>
          <p className="field-hint">{t('dataManagement.exportJsonHint' as never)}</p>
          <p className="field-hint">{t('dataManagement.exportCsvHint' as never)}</p>
          {exportJsonResult ? (
            <dl className="kv-list">
              <div>
                <dt>{t('dataManagement.lastExportJson' as never)}</dt>
                <dd>
                  {isPreview || exportJsonResult.simulated ? (
                    <>
                      <Badge tone="warning">
                        {t('dataManagement.previewSimulationBadge' as never)}
                      </Badge>{' '}
                      {t('dataManagement.previewNoFile' as never)}
                    </>
                  ) : (
                    <>
                      <Ltr>{exportJsonResult.path}</Ltr> · {formatBytes(exportJsonResult.bytes)}
                      {exportJsonResult.demoDataIncluded ? (
                        <Badge tone="warning">{t('common.demo' as never)}</Badge>
                      ) : null}
                    </>
                  )}
                </dd>
              </div>
            </dl>
          ) : null}
          {exportCsvResult ? (
            <dl className="kv-list">
              <div>
                <dt>{t('dataManagement.lastExportCsv' as never)}</dt>
                <dd>
                  {isPreview || exportCsvResult.simulated ? (
                    <>
                      <Badge tone="warning">
                        {t('dataManagement.previewSimulationBadge' as never)}
                      </Badge>{' '}
                      {t('dataManagement.previewNoFile' as never)}
                    </>
                  ) : (
                    <>
                      <Ltr>{exportCsvResult.path}</Ltr> · {formatBytes(exportCsvResult.bytes)} ·{' '}
                      {t('dataManagement.csvRows' as never, { count: exportCsvResult.rows })}
                    </>
                  )}
                </dd>
              </div>
            </dl>
          ) : null}
        </Card>

        <Card
          title={t('dataManagement.backupTitle' as never)}
          subtitle={t('dataManagement.backupBody' as never)}
        >
          <div className="data-actions">
            <Button
              variant="primary"
              onClick={() => void onCreateBackup()}
              disabled={busy !== null}
              data-testid="create-backup"
            >
              {t('dataManagement.createBackup' as never)}
            </Button>
            <Button variant="secondary" onClick={() => void onOpenFolder()}>
              {t('dataManagement.openFolder' as never)}
            </Button>
          </div>
          {isPreview ? (
            <p className="field-hint" data-testid="backup-preview-hint">
              {t('dataManagement.previewBackupHint' as never)}
            </p>
          ) : null}
          <dl className="kv-list">
            <div>
              <dt>{t('dataManagement.backupFolder' as never)}</dt>
              <dd>
                {history ? <Ltr>{history.directory}</Ltr> : t('common.notAvailable' as never)}
              </dd>
            </div>
            {lastBackup ? (
              <>
                <div>
                  <dt>{t('dataManagement.lastBackup' as never)}</dt>
                  <dd>
                    {isPreview || lastBackup.simulated ? (
                      <>
                        <Badge tone="warning">
                          {t('dataManagement.previewSimulationBadge' as never)}
                        </Badge>{' '}
                        <Ltr>{lastBackup.fileName}</Ltr> ·{' '}
                        {t('dataManagement.previewNoFile' as never)}
                      </>
                    ) : (
                      <>
                        <Ltr>{lastBackup.fileName}</Ltr> · {formatBytes(lastBackup.bytes)}
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('dataManagement.backupFiles' as never)}</dt>
                  <dd>
                    {isPreview || lastBackup.simulated ? (
                      t('dataManagement.previewNotCreated' as never)
                    ) : (
                      <>
                        {lastBackup.manifest.fileCount} ·{' '}
                        {t('dataManagement.backupEvidence' as never, {
                          count: lastBackup.manifest.evidence.length,
                        })}
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>{t('dataManagement.backupHash' as never)}</dt>
                  <dd>
                    {isPreview || lastBackup.simulated ? (
                      t('dataManagement.previewNoHash' as never)
                    ) : (
                      <Ltr>{lastBackup.sha256}</Ltr>
                    )}
                  </dd>
                </div>
                {lastBackup.manifest.missingEvidence.length > 0 ? (
                  <div>
                    <dt>{t('dataManagement.backupMissing' as never)}</dt>
                    <dd>{lastBackup.manifest.missingEvidence.length}</dd>
                  </div>
                ) : null}
              </>
            ) : null}
          </dl>
        </Card>
      </div>

      <Card
        title={t('dataManagement.historyTitle' as never)}
        subtitle={t('dataManagement.historyBody' as never)}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void onValidatePicked()}
            disabled={busy !== null}
          >
            {t('dataManagement.validateFile' as never)}
          </Button>
        }
      >
        {history && history.entries.length > 0 ? (
          <div className="table-wrap">
            <table className="data-table" data-testid="backup-history-table">
              <thead>
                <tr>
                  <th>{t('dataManagement.historyCreated' as never)}</th>
                  <th>{t('dataManagement.historyFile' as never)}</th>
                  <th>{t('dataManagement.historySize' as never)}</th>
                  <th>{t('dataManagement.historySchema' as never)}</th>
                  <th>{t('dataManagement.historyFormat' as never)}</th>
                  <th>{t('dataManagement.historyStatus' as never)}</th>
                  <th>{t('dataManagement.historyActions' as never)}</th>
                </tr>
              </thead>
              <tbody>
                {history.entries.map((entry) => (
                  <tr key={entry.fileName}>
                    <td>
                      {entry.createdAtUtc
                        ? formatting.dateTime(entry.createdAtUtc)
                        : t('common.notAvailable' as never)}
                    </td>
                    <td>
                      <Ltr>{entry.fileName}</Ltr>
                    </td>
                    <td className="numeric">
                      {isPreview || entry.simulated || entry.status === 'simulated'
                        ? t('dataManagement.previewNotCreated' as never)
                        : formatBytes(entry.bytes)}
                    </td>
                    <td className="numeric">
                      {entry.dbSchemaVersion === null ? '—' : entry.dbSchemaVersion}
                    </td>
                    <td>
                      <Ltr>{entry.formatVersion ?? '—'}</Ltr>
                    </td>
                    <td>
                      <Badge
                        tone={
                          entry.status === 'ok'
                            ? 'success'
                            : entry.status === 'invalid' || entry.status === 'simulated'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {t(`dataManagement.status.${entry.status}` as never)}
                      </Badge>
                    </td>
                    <td>
                      <div className="table-actions">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void onValidateManaged(entry.fileName)}
                          disabled={busy !== null}
                        >
                          {t('dataManagement.validate' as never)}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void onStageManaged(entry.fileName)}
                          disabled={
                            busy !== null ||
                            entry.status !== 'ok' ||
                            isPreview ||
                            entry.simulated === true
                          }
                          title={
                            isPreview
                              ? t('dataManagement.previewRestoreDisabled' as never)
                              : undefined
                          }
                        >
                          {t('dataManagement.restore' as never)}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void onCopyBackup(entry.fileName)}
                          disabled={busy !== null || isPreview || entry.simulated === true}
                        >
                          {t('dataManagement.copy' as never)}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={t('dataManagement.historyEmptyTitle' as never)}
            body={t('dataManagement.historyEmptyBody' as never)}
          />
        )}
      </Card>

      <Card
        title={t('dataManagement.restoreTitle' as never)}
        subtitle={t('dataManagement.restoreBody' as never)}
      >
        <div className="data-actions">
          <Button
            variant="secondary"
            onClick={() => void onValidatePicked()}
            disabled={busy !== null}
          >
            {t('dataManagement.chooseBackup' as never)}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void onStagePicked()}
            disabled={busy !== null || isPreview}
          >
            {t('dataManagement.stagePicked' as never)}
          </Button>
        </div>
        {isPreview ? (
          <p className="field-hint" data-testid="restore-preview-hint">
            {t('dataManagement.previewRestoreDisabled' as never)}
          </p>
        ) : null}

        {validation ? (
          <div className="validation-panel" data-testid="validation-panel">
            <h3>{t('dataManagement.validationTitle' as never)}</h3>
            {validation.simulated || isPreview ? (
              <p className="field-hint" data-testid="validation-preview-notice">
                <Badge tone="warning">{t('dataManagement.previewSimulationBadge' as never)}</Badge>{' '}
                {t('dataManagement.previewValidationNotice' as never)}
              </p>
            ) : null}
            <dl className="kv-list">
              <div>
                <dt>{t('dataManagement.compatibility' as never)}</dt>
                <dd>
                  <Badge tone={validation.canRestore ? 'success' : 'danger'}>
                    {validation.canRestore
                      ? t('dataManagement.canRestore' as never)
                      : t('dataManagement.cannotRestore' as never)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt>{t('dataManagement.validationSchema' as never)}</dt>
                <dd>
                  {validation.dbSchemaVersion ?? '—'} / {validation.currentSchemaVersion}
                </dd>
              </div>
              <div>
                <dt>{t('dataManagement.validationFormat' as never)}</dt>
                <dd>
                  <Ltr>{validation.formatVersion ?? '—'}</Ltr>
                </dd>
              </div>
              <div>
                <dt>{t('dataManagement.validationApp' as never)}</dt>
                <dd>
                  <Ltr>{validation.appVersion ?? '—'}</Ltr>
                </dd>
              </div>
              <div>
                <dt>{t('dataManagement.validationCreated' as never)}</dt>
                <dd>
                  {validation.createdAtUtc
                    ? formatting.dateTime(validation.createdAtUtc)
                    : t('common.notAvailable' as never)}
                </dd>
              </div>
              <div>
                <dt>{t('dataManagement.validationEvidence' as never)}</dt>
                <dd>{validation.evidenceCount}</dd>
              </div>
              {validation.migrationsPending ? (
                <div>
                  <dt>{t('dataManagement.validationMigrations' as never)}</dt>
                  <dd>{t('dataManagement.validationMigrationsPending' as never)}</dd>
                </div>
              ) : null}
            </dl>
            {validation.issues.length > 0 ? (
              <ul className="issue-list">
                {validation.issues.map((issue, index) => (
                  <li key={`${issue.code}-${index}`} className={`issue-${issue.severity}`}>
                    <strong>{issue.severity === 'error' ? '✕' : '!'}</strong> {issue.message}
                    {issue.path ? <Ltr>{issue.path}</Ltr> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="field-hint">{t('dataManagement.noIssues' as never)}</p>
            )}
            <div className="data-actions">
              {staged ? (
                <>
                  <Button
                    key="apply-restore"
                    variant="danger"
                    onClick={() => setRestoreConfirmOpen(true)}
                    disabled={busy !== null || isPreview}
                    data-testid="apply-restore"
                  >
                    {t('dataManagement.applyRestore' as never)}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void onCancelStaging()}
                    disabled={busy !== null}
                  >
                    {t('dataManagement.cancelStaging' as never)}
                  </Button>
                </>
              ) : (
                <Button
                  key="stage-restore"
                  variant="secondary"
                  onClick={() => void onStageValidated()}
                  disabled={!validation.canRestore || busy !== null || isPreview}
                >
                  {t('dataManagement.stageRestore' as never)}
                </Button>
              )}
            </div>
            {staged ? (
              <p className="field-hint">
                {t('dataManagement.stagingId' as never)}: <Ltr>{staged.stagingId}</Ltr>
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>

      <Card
        title={t('dataManagement.importTitle' as never)}
        subtitle={t('dataManagement.importBody' as never)}
      >
        <div className="data-actions">
          <Button
            variant="primary"
            onClick={() => void onPickImport()}
            disabled={busy !== null}
            data-testid="pick-import"
          >
            {t('dataManagement.chooseImport' as never)}
          </Button>
        </div>
        {isPreview ? (
          <p className="field-hint" data-testid="import-preview-hint">
            {t('dataManagement.previewImportHint' as never)}
          </p>
        ) : null}

        {preview ? (
          <div className="validation-panel" data-testid="import-preview">
            <h3>{t('dataManagement.previewTitle' as never)}</h3>
            {preview.simulated || isPreview ? (
              <p className="field-hint" data-testid="import-preview-simulation">
                <Badge tone="warning">{t('dataManagement.previewSimulationBadge' as never)}</Badge>{' '}
                {t('dataManagement.previewImportHint' as never)}
              </p>
            ) : null}
            <p className="field-hint">
              <Ltr>{preview.fileName}</Ltr> ·{' '}
              {t('dataManagement.previewTotals' as never, { rows: preview.totals.rows })}
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('dataManagement.table' as never)}</th>
                    <th>{t('dataManagement.total' as never)}</th>
                    <th>{t('dataManagement.insertable' as never)}</th>
                    <th>{t('dataManagement.duplicate' as never)}</th>
                    <th>{t('dataManagement.conflict' as never)}</th>
                    <th>{t('dataManagement.incomplete' as never)}</th>
                    <th>{t('dataManagement.invalid' as never)}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.tables.map((table) => (
                    <tr key={table.table}>
                      <td>
                        <Ltr>{table.table}</Ltr>
                      </td>
                      <td className="numeric">{table.total}</td>
                      <td className="numeric">{table.insertable}</td>
                      <td className="numeric">{table.duplicate}</td>
                      <td className="numeric">{table.conflict}</td>
                      <td className="numeric">{table.incomplete}</td>
                      <td className="numeric">{table.invalid}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {preview.conflicts.length > 0 ? (
              <>
                <h4>{t('dataManagement.conflictsTitle' as never)}</h4>
                <ul className="issue-list">
                  {preview.conflicts.slice(0, 20).map((conflict) => (
                    <li key={`${conflict.table}-${conflict.id}`} className="issue-warning">
                      <Ltr>{conflict.table}</Ltr> · <Ltr>{conflict.id}</Ltr> · {conflict.reason}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {preview.incomplete.length > 0 ? (
              <>
                <h4>{t('dataManagement.incompleteTitle' as never)}</h4>
                <ul className="issue-list">
                  {preview.incomplete.slice(0, 20).map((record) => (
                    <li key={`${record.table}-${record.id}`} className="issue-warning">
                      <Ltr>{record.table}</Ltr> · <Ltr>{record.id}</Ltr> · {record.reason}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            {needsConflictConfirmation ? (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={confirmConflicts}
                  onChange={(event) => setConfirmConflicts(event.target.checked)}
                />
                <span>{t('dataManagement.confirmConflicts' as never)}</span>
              </label>
            ) : (
              <p className="field-hint">{t('dataManagement.importNoConflicts' as never)}</p>
            )}
            <div className="data-actions">
              <Button
                variant="primary"
                onClick={() => void onApplyImport()}
                disabled={importBlocked || busy !== null || isPreview || preview.simulated === true}
                data-testid="apply-import"
              >
                {t('dataManagement.applyImport' as never)}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  if (importSession)
                    void bridge.dataManagement.cancelImport(importSession.sessionId);
                  setImportSession(null);
                  setImportResult(null);
                }}
              >
                {t('common.cancel' as never)}
              </Button>
            </div>
          </div>
        ) : null}

        {importResult ? (
          <div className="notice-banner" role="status" data-testid="import-result">
            <strong>{t('dataManagement.importDone' as never)}</strong>
            <p>
              {t('dataManagement.importResultSummary' as never, {
                inserted: importResult.inserted,
                duplicate: importResult.skippedDuplicate,
                conflict: importResult.skippedConflict,
                incomplete: importResult.skippedIncomplete,
                invalid: importResult.skippedInvalid,
              })}
            </p>
          </div>
        ) : null}
      </Card>

      <Card title={t('dataManagement.versionsTitle' as never)}>
        <dl className="kv-list">
          <div>
            <dt>{t('settings.appVersion' as never)}</dt>
            <dd>{appInfo ? <Ltr>{appInfo.appVersion}</Ltr> : '—'}</dd>
          </div>
          <div>
            <dt>{t('settings.dbSchemaVersion' as never)}</dt>
            <dd>{appInfo ? <Ltr>{appInfo.dbSchemaVersion}</Ltr> : '—'}</dd>
          </div>
          <div>
            <dt>{t('settings.exportVersion' as never)}</dt>
            <dd>{appInfo ? <Ltr>{appInfo.exportVersion}</Ltr> : '—'}</dd>
          </div>
          <div>
            <dt>{t('dataManagement.backupFormatVersion' as never)}</dt>
            <dd>
              <Ltr>1.0</Ltr>
            </dd>
          </div>
          <div>
            <dt>{t('settings.metricVersion' as never)}</dt>
            <dd>{appInfo ? <Ltr>{appInfo.metricDefinitionVersion}</Ltr> : '—'}</dd>
          </div>
        </dl>
        <p className="field-hint">{t('dataManagement.compatibilityHint' as never)}</p>
      </Card>

      <ConfirmDialog
        open={restoreConfirmOpen}
        tone="danger"
        title={t('dataManagement.applyRestoreTitle' as never)}
        body={t('dataManagement.applyRestoreBody' as never)}
        confirmLabel={t('dataManagement.applyRestoreAction' as never)}
        onConfirm={() => void onApplyRestore()}
        onCancel={() => setRestoreConfirmOpen(false)}
      />
    </>
  );
}
