/// <reference lib="dom" />
import { contextBridge, ipcRenderer } from 'electron';
import {
  resolveLanguage,
  type LanguagePreference,
  type ThemePreference,
} from '@domain/settings/preferences';
import type { EsJournalBridge } from '@shared/ipc';
import type { IntegrationWorkerProgress } from '@shared/integration-types';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import { TradeBridgeError, type BridgeResult } from '@shared/trade-ipc';

function argumentValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
}

function applyInitialAppearance(): void {
  const root = document.documentElement;
  if (!root) return;
  const themePreference = argumentValue('initial-theme') as ThemePreference | undefined;
  const languagePreference = argumentValue('initial-language') as LanguagePreference | undefined;
  const resolvedTheme =
    themePreference === 'light' || themePreference === 'dark'
      ? themePreference
      : window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  const systemLanguages =
    navigator.languages && navigator.languages.length > 0
      ? [...navigator.languages]
      : [navigator.language].filter(Boolean);
  const resolvedLanguage = resolveLanguage(languagePreference ?? 'system', systemLanguages);
  root.dataset.theme = resolvedTheme;
  root.style.colorScheme = resolvedTheme;
  root.lang = resolvedLanguage;
  root.dir = resolvedLanguage === 'fa' ? 'rtl' : 'ltr';
  root.dataset.language = resolvedLanguage;
}

applyInitialAppearance();

async function invokeResult<T>(channel: string, ...args: unknown[]): Promise<T> {
  const result = (await ipcRenderer.invoke(channel, ...args)) as BridgeResult<T>;
  if (!result.ok) throw new TradeBridgeError(result.error);
  return result.data;
}

const bridge: EsJournalBridge = {
  preferences: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.preferencesGet),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.preferencesUpdate, patch),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo),
  },
  trades: {
    options: () => invokeResult(IPC_CHANNELS.tradesOptions),
    list: (query) => invokeResult(IPC_CHANNELS.tradesList, query),
    get: (id) => invokeResult(IPC_CHANNELS.tradesGet, id),
    create: (input) => invokeResult(IPC_CHANNELS.tradesCreate, input),
    update: (id, input) => invokeResult(IPC_CHANNELS.tradesUpdate, id, input),
    archive: (id) => invokeResult(IPC_CHANNELS.tradesArchive, id),
    restore: (id) => invokeResult(IPC_CHANNELS.tradesRestore, id),
    seedDemo: () => invokeResult(IPC_CHANNELS.tradesSeedDemo),
    removeDemo: () => invokeResult(IPC_CHANNELS.tradesRemoveDemo),
  },
  accounts: {
    list: () => invokeResult(IPC_CHANNELS.accountsList),
    create: (input) => invokeResult(IPC_CHANNELS.accountsCreate, input),
    update: (id, input) => invokeResult(IPC_CHANNELS.accountsUpdate, id, input),
    archive: (id) => invokeResult(IPC_CHANNELS.accountsArchive, id),
  },
  instruments: {
    list: () => invokeResult(IPC_CHANNELS.instrumentsList),
    create: (input) => invokeResult(IPC_CHANNELS.instrumentsCreate, input),
    update: (id, input) => invokeResult(IPC_CHANNELS.instrumentsUpdate, id, input),
    versionSpec: (id, input) => invokeResult(IPC_CHANNELS.instrumentsVersionSpec, id, input),
    archive: (id) => invokeResult(IPC_CHANNELS.instrumentsArchive, id),
  },
  setupTypes: {
    list: () => invokeResult(IPC_CHANNELS.setupTypesList),
    create: (input) => invokeResult(IPC_CHANNELS.setupTypesCreate, input),
    update: (id, input) => invokeResult(IPC_CHANNELS.setupTypesUpdate, id, input),
    archive: (id) => invokeResult(IPC_CHANNELS.setupTypesArchive, id),
  },
  preparation: {
    options: () => invokeResult(IPC_CHANNELS.preparationOptions),
    find: (query) => invokeResult(IPC_CHANNELS.preparationFind, query),
    get: (id) => invokeResult(IPC_CHANNELS.preparationGet, id),
    list: (query) => invokeResult(IPC_CHANNELS.preparationList, query),
    save: (input) => invokeResult(IPC_CHANNELS.preparationSave, input),
  },
  catalogue: {
    terms: () => invokeResult(IPC_CHANNELS.catalogueTerms),
    createTerm: (input) => invokeResult(IPC_CHANNELS.catalogueTermCreate, input),
    archiveTerm: (id) => invokeResult(IPC_CHANNELS.catalogueTermArchive, id),
    sessions: () => invokeResult(IPC_CHANNELS.catalogueSessions),
    createSession: (input) => invokeResult(IPC_CHANNELS.catalogueSessionCreate, input),
    archiveSession: (id) => invokeResult(IPC_CHANNELS.catalogueSessionArchive, id),
  },
  review: {
    bundle: (positionId) => invokeResult(IPC_CHANNELS.reviewBundle, positionId),
    save: (positionId, input) => invokeResult(IPC_CHANNELS.reviewSave, positionId, input),
  },
  psychology: {
    get: (positionId) => invokeResult(IPC_CHANNELS.psychologyGet, positionId),
    save: (input) => invokeResult(IPC_CHANNELS.psychologySave, input),
    remove: (positionId, phase) => invokeResult(IPC_CHANNELS.psychologyRemove, positionId, phase),
    summary: () => invokeResult(IPC_CHANNELS.psychologySummary),
  },
  analytics: {
    report: (query) => invokeResult(IPC_CHANNELS.analyticsReport, query),
    reportScoped: (query) => invokeResult(IPC_CHANNELS.analyticsScopedReport, query),
  },
  evidence: {
    list: (query) => invokeResult(IPC_CHANNELS.evidenceList, query),
    pickAndAttach: (meta) => invokeResult(IPC_CHANNELS.evidencePickAttach, meta),
    preview: (id) => invokeResult(IPC_CHANNELS.evidencePreview, id),
    archive: (id) => invokeResult(IPC_CHANNELS.evidenceArchive, id),
    restore: (id) => invokeResult(IPC_CHANNELS.evidenceRestore, id),
    purge: (id) => invokeResult(IPC_CHANNELS.evidencePurge, id),
    check: (id) => invokeResult(IPC_CHANNELS.evidenceCheck, id),
  },
  dataManagement: {
    exportJson: () => invokeResult(IPC_CHANNELS.dataExportJson),
    exportCsv: () => invokeResult(IPC_CHANNELS.dataExportCsv),
    createBackup: () => invokeResult(IPC_CHANNELS.dataBackupCreate),
    listBackups: () => invokeResult(IPC_CHANNELS.dataBackupHistory),
    copyBackup: (fileName) => invokeResult(IPC_CHANNELS.dataBackupCopy, { fileName }),
    validateBackup: (fileName) => invokeResult(IPC_CHANNELS.dataBackupValidate, { fileName }),
    pickAndValidateBackup: () => invokeResult(IPC_CHANNELS.dataBackupPickValidate),
    stageRestore: (fileName) => invokeResult(IPC_CHANNELS.dataRestoreStage, { fileName }),
    stageRestoreFromPath: (archivePath) =>
      invokeResult(IPC_CHANNELS.dataRestoreStagePath, { archivePath }),
    pickAndStageRestore: () => invokeResult(IPC_CHANNELS.dataRestorePickStage),
    scheduleRestore: (stagingId) =>
      invokeResult(IPC_CHANNELS.dataRestoreSchedule, { stagingId, confirmation: true }),
    cancelStaging: (stagingId) => invokeResult(IPC_CHANNELS.dataRestoreCancel, { stagingId }),
    pickAndPreviewImport: () => invokeResult(IPC_CHANNELS.dataImportPick),
    applyImport: (sessionId, confirmConflicts = false) =>
      invokeResult(IPC_CHANNELS.dataImportApply, { sessionId, confirmConflicts }),
    cancelImport: (sessionId) => invokeResult(IPC_CHANNELS.dataImportCancel, { sessionId }),
    openBackupFolder: () => invokeResult(IPC_CHANNELS.dataOpenBackupFolder),
    recoveryStatus: () => invokeResult(IPC_CHANNELS.dataRecoveryStatus),
  },
  integration: {
    status: () => invokeResult(IPC_CHANNELS.integrationStatus),
    configure: (input) => invokeResult(IPC_CHANNELS.integrationConfigure, input),
    setEnabled: (enabled) => invokeResult(IPC_CHANNELS.integrationSetEnabled, enabled),
    configureAccountSource: (input) =>
      invokeResult(IPC_CHANNELS.integrationAccountSourceConfigure, input),
    scanAccountSource: (accountId) =>
      invokeResult(IPC_CHANNELS.integrationAccountSourceScan, { accountId }),
    openAccountSourceOutbox: (accountId) =>
      invokeResult(IPC_CHANNELS.integrationAccountSourceOpenOutbox, { accountId }),
    pickOutboxDirectory: () => invokeResult(IPC_CHANNELS.integrationPickOutboxDirectory),
    saveAccountMapping: (input) => invokeResult(IPC_CHANNELS.integrationAccountMappingSave, input),
    removeAccountMapping: (id) => invokeResult(IPC_CHANNELS.integrationAccountMappingRemove, id),
    saveInstrumentMapping: (input) =>
      invokeResult(IPC_CHANNELS.integrationInstrumentMappingSave, input),
    removeInstrumentMapping: (id) =>
      invokeResult(IPC_CHANNELS.integrationInstrumentMappingRemove, id),
    scan: () => invokeResult(IPC_CHANNELS.integrationScan),
    backfill: () => invokeResult(IPC_CHANNELS.integrationBackfill),
    reconcile: () => invokeResult(IPC_CHANNELS.integrationReconcile),
    retryRejected: () => invokeResult(IPC_CHANNELS.integrationRetryRejected),
    events: (query) => invokeResult(IPC_CHANNELS.integrationEvents, query),
    openOutboxFolder: () => invokeResult(IPC_CHANNELS.integrationOpenOutboxFolder),
    workerStatus: () => invokeResult(IPC_CHANNELS.integrationWorkerStatus),
    onWorkerProgress: (listener) => {
      const handler = (_event: Electron.IpcRendererEvent, progress: IntegrationWorkerProgress) =>
        listener(progress);
      ipcRenderer.on(IPC_CHANNELS.integrationWorkerProgress, handler);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.integrationWorkerProgress, handler);
    },
  },
  accountStorage: {
    snapshot: () => invokeResult(IPC_CHANNELS.accountStorageSnapshot),
    createNew: (accountId) => invokeResult(IPC_CHANNELS.accountStorageCreateNew, { accountId }),
    attachExisting: (accountId) =>
      invokeResult(IPC_CHANNELS.accountStorageAttachExisting, { accountId }),
    verify: (accountId) => invokeResult(IPC_CHANNELS.accountStorageVerify, { accountId }),
    move: (accountId) => invokeResult(IPC_CHANNELS.accountStorageMove, { accountId }),
  },
  ping: () => ipcRenderer.invoke(IPC_CHANNELS.ping),
};

contextBridge.exposeInMainWorld('esJournal', bridge);
