import { join } from 'node:path';
import { app, BrowserWindow, nativeTheme, session } from 'electron';
import { secureHandle } from './ipc-security';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import { initializeWorkspace, type WorkspaceRuntime } from '@data/db/workspace';
import {
  APP_DATA_DIRECTORY,
  APP_VERSION,
  DB_FILENAME,
  EA_ADAPTER_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
  WORKSPACE_MIGRATIONS_DIRECTORY,
} from '@shared/constants';
import type { AppInfo, PreferencesSnapshot } from '@shared/ipc';
import type { AppPreferences, ThemePreference } from '@domain/settings/preferences';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import { preferencesPatchSchema } from '@shared/preferences-schema';
import { redactText } from '@domain/integration/redact';
import { registerTradeIpcHandlers } from './trade-handlers';
import { registerPreparationIpcHandlers } from './preparation-handlers';
import { registerReviewIpcHandlers } from './review-handlers';
import { registerAnalyticsIpcHandlers } from './analytics-handlers';
import { registerDataManagementIpcHandlers } from './data-management-handlers';
import { registerIntegrationIpcHandlers } from './integration-handlers';
import { IntegrationWorkerHost } from './integration-worker-host';
import { registerAccountStorageIpcHandlers } from './account-storage-handlers';
import { AccountRuntimeRegistry } from '@data/db/account-runtime-registry';
import { AccountStorageService } from '@data/services/account-storage-service';
import { IntegrationRepository } from '@data/repositories/integration-repository';
import { AccountDatabasePathRepository } from '@data/repositories/account-database-path-repository';
import { CrossAccountAnalyticsService } from '@data/services/cross-account-analytics-service';
import { ScopedAnalyticsService } from '@data/services/scoped-analytics-service';
import { readCombinedStartingEquity } from '@data/services/analytics-scope-settings';
import {
  applyPendingRestoreIfAny,
  finalizePendingRestore,
  recoverInterruptedRestore,
} from '@data/services/restore-service';

let runtime: JournalRuntime | null = null;
let workspace: WorkspaceRuntime | null = null;
let accountRuntimes: AccountRuntimeRegistry | null = null;
let mainWindow: BrowserWindow | null = null;
let integrationTimer: NodeJS.Timeout | null = null;
let integrationWorkerHost: IntegrationWorkerHost | null = null;

const INTEGRATION_POLL_MS = 60_000;

function contentSecurityPolicy(): string {
  const devServerUrl = app.isPackaged ? null : process.env.VITE_DEV_SERVER_URL;
  return [
    "default-src 'self'",
    devServerUrl ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    devServerUrl
      ? "connect-src 'self' ws://127.0.0.1:5173 http://127.0.0.1:5173"
      : "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "worker-src 'none'",
    "media-src 'none'",
  ].join('; ');
}

function installSessionSecurity(): void {
  const defaultSession = session.defaultSession;
  defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  defaultSession.setPermissionCheckHandler(() => false);
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy()],
      },
    });
  });
}

function installWebContentsGuards(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (event, target) => {
      const current = contents.getURL();
      if (!current || target !== current) event.preventDefault();
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
}

function startIntegrationPolling(current: JournalRuntime, workerHost: IntegrationWorkerHost): void {
  if (integrationTimer) clearInterval(integrationTimer);
  integrationTimer = setInterval(() => {
    if (!current.integration.isEnabled()) return;
    void workerHost.tryRun({ key: 'default', mode: 'scan' }).catch((error: unknown) => {
      const message = redactText(
        error instanceof Error ? error.message : 'Unknown integration scan error',
      );
      console.error(`[integration] ${message}`);
    });
  }, INTEGRATION_POLL_MS);
}

function resolveDataRoot(): string {
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) return join(localAppData, APP_DATA_DIRECTORY);
  return join(app.getPath('userData'), APP_DATA_DIRECTORY);
}

function resolveMigrationsDir(): string {
  if (app.isPackaged) return join(process.resourcesPath, 'migrations');
  return join(app.getAppPath(), 'data', 'migrations');
}

function appInfo(current: JournalRuntime): AppInfo {
  return {
    appVersion: current.appVersion,
    dbSchemaVersion: current.schemaVersion,
    exportVersion: EXPORT_VERSION,
    metricDefinitionVersion: METRIC_DEFINITION_VERSION,
    eaAdapterVersion: EA_ADAPTER_VERSION,
    dataRoot: current.dataRoot,
    runtime: 'electron',
  };
}

function snapshot(current: JournalRuntime): PreferencesSnapshot {
  const loaded = current.preferences.get();
  return {
    preferences: loaded.preferences,
    appInfo: appInfo(current),
    invalidKeys: loaded.invalidKeys,
  };
}

function applyNativeTheme(preference: ThemePreference): void {
  nativeTheme.themeSource = preference;
}

function registerIpcHandlers(current: JournalRuntime): void {
  secureHandle(IPC_CHANNELS.preferencesGet, () => snapshot(current));
  secureHandle(IPC_CHANNELS.preferencesUpdate, (_event, patch: unknown) => {
    const parsed = preferencesPatchSchema.safeParse(patch);
    if (!parsed.success) {
      throw new Error('The preferences payload is invalid.');
    }
    const updated = current.preferences.update(parsed.data);
    applyNativeTheme(updated.theme);
    return snapshot(current);
  });
  secureHandle(IPC_CHANNELS.appInfo, () => appInfo(current));
  secureHandle(IPC_CHANNELS.ping, () => ({ ok: true as const, atUtc: new Date().toISOString() }));
}

function createWindow(preferences: AppPreferences): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b1220',
    title: 'RiskPilot ES Trading Journal',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      navigateOnDragDrop: false,
      devTools: !app.isPackaged,
      spellcheck: false,
      additionalArguments: [
        `--initial-theme=${preferences.theme}`,
        `--initial-language=${preferences.language}`,
      ],
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, target) => {
    const current = mainWindow?.webContents.getURL();
    if (!current || target !== current) event.preventDefault();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devServerUrl = app.isPackaged ? null : process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(join(app.getAppPath(), 'dist', 'index.html'));
  }
}

async function bootstrap(): Promise<void> {
  app.setAppUserModelId('com.esjournal.desktop');
  process.umask(0o077);
  installSessionSecurity();

  const dataRoot = resolveDataRoot();
  const restoreOutcome = (() => {
    try {
      return applyPendingRestoreIfAny(dataRoot);
    } catch (error) {
      const message = redactText(
        error instanceof Error ? error.message : 'Unknown restore recovery error',
      );
      console.error(`[restore] ${message}`);
      recoverInterruptedRestore(dataRoot);
      return { applied: false, message };
    }
  })();

  runtime = initializeDatabase({
    dataRoot,
    migrationsDir: resolveMigrationsDir(),
    appVersion: APP_VERSION,
  });
  if (restoreOutcome.applied) {
    try {
      finalizePendingRestore(dataRoot);
    } catch (error) {
      const message = redactText(
        error instanceof Error ? error.message : 'Unknown restore finalize error',
      );
      console.error(`[restore] Could not finalize the applied restore: ${message}`);
      throw new Error(
        'The restore could not be finalized. The app will close so the pending restore can be recovered safely.',
      );
    }
  }
  if (restoreOutcome.applied || restoreOutcome.message) {
    runtime.audit.record({
      action: restoreOutcome.applied ? 'data.restore.apply' : 'data.restore.failed',
      entityType: 'data_backup',
      details: restoreOutcome,
    });
  }
  workspace = initializeWorkspace({
    dataRoot,
    migrationsDir: join(resolveMigrationsDir(), WORKSPACE_MIGRATIONS_DIRECTORY),
    appVersion: APP_VERSION,
    legacyPreferences: runtime.preferences.exportAll(),
  });
  if (!workspace.preferenceImport.parity) {
    console.warn(
      `[workspace] Preference parity is not proven: ${workspace.preferenceImport.conflicts.length} conflict(s), ${workspace.preferenceImport.invalidKeys.length} invalid key(s).`,
    );
  }
  const currentWorkspace = workspace;
  const accountPaths = new AccountDatabasePathRepository(currentWorkspace.db);
  runtime.integration.setProtectedPathsProvider(() =>
    accountPaths.list().map((record) => record.databasePath),
  );
  const crossAccountAnalytics = new CrossAccountAnalyticsService({
    paths: accountPaths,
    combinedStartingEquity: () => readCombinedStartingEquity(currentWorkspace.settings),
  });
  const scopedAnalytics = new ScopedAnalyticsService({
    single: runtime.analytics,
    crossAccount: crossAccountAnalytics,
  });
  const initialPreferences = runtime.preferences.get().preferences;
  applyNativeTheme(initialPreferences.theme);
  registerIpcHandlers(runtime);
  registerTradeIpcHandlers(runtime);
  registerPreparationIpcHandlers(runtime);
  registerReviewIpcHandlers(runtime);
  registerAnalyticsIpcHandlers(runtime, scopedAnalytics);
  registerDataManagementIpcHandlers(runtime);
  const workerHost = new IntegrationWorkerHost({
    dataRoot,
    filename: join(dataRoot, DB_FILENAME),
    expectedSchemaVersion: runtime.schemaVersion,
    workerScript: join(__dirname, 'integration-worker.cjs'),
    protectedPaths: () => accountPaths.list().map((record) => record.databasePath),
    onProgress: (progress) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send(IPC_CHANNELS.integrationWorkerProgress, progress);
    },
    onError: (error) => {
      console.error(`[integration-worker] ${error.code}: ${error.message}`);
    },
  });
  integrationWorkerHost = workerHost;
  registerIntegrationIpcHandlers(runtime, workerHost);
  accountRuntimes = new AccountRuntimeRegistry();
  const accountStorage = new AccountStorageService({
    journal: runtime,
    workspace,
    migrationsDir: resolveMigrationsDir(),
    runtimeRegistry: accountRuntimes,
    integration: new IntegrationRepository(runtime.db),
  });
  try {
    const recovery = accountStorage.recoverInterruptedMoves();
    if (recovery.recovered.length > 0) {
      runtime.audit.record({
        action: 'account_storage.move.recovered',
        entityType: 'account_database',
        details: recovery,
      });
    }
  } catch (error) {
    const message = redactText(
      error instanceof Error ? error.message : 'Unknown account storage recovery error',
    );
    console.error(`[account-storage] ${message}`);
  }
  registerAccountStorageIpcHandlers(accountStorage);
  startIntegrationPolling(runtime, workerHost);
  createWindow(initialPreferences);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const current = runtime?.preferences.get().preferences;
      if (current) createWindow(current);
    }
  });
}

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  app.enableSandbox();
  installWebContentsGuards();
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      const message = redactText(error instanceof Error ? error.message : 'Unknown startup error');
      console.error(`[startup] ${message}`);
      app.quit();
    });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

function closeRuntimeResources(): void {
  accountRuntimes?.closeAll();
  accountRuntimes = null;
  workspace?.close();
  workspace = null;
  runtime?.db.close();
  runtime = null;
}

let integrationWorkerShutdownStarted = false;

app.on('before-quit', (event) => {
  if (integrationTimer) {
    clearInterval(integrationTimer);
    integrationTimer = null;
  }
  const host = integrationWorkerHost;
  if (host && !integrationWorkerShutdownStarted) {
    integrationWorkerShutdownStarted = true;
    event.preventDefault();
    void host.shutdown().finally(() => {
      integrationWorkerHost = null;
      closeRuntimeResources();
      app.quit();
    });
    return;
  }
  closeRuntimeResources();
});
