import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, session } from 'electron';
import { initializeDatabase, type JournalRuntime } from '@data/db/database';
import {
  APP_DATA_DIRECTORY,
  APP_VERSION,
  EA_ADAPTER_VERSION,
  EXPORT_VERSION,
  METRIC_DEFINITION_VERSION,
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
import {
  applyPendingRestoreIfAny,
  finalizePendingRestore,
  recoverInterruptedRestore,
} from '@data/services/restore-service';

let runtime: JournalRuntime | null = null;
let mainWindow: BrowserWindow | null = null;
let integrationTimer: NodeJS.Timeout | null = null;
let integrationScanRunning = false;

const INTEGRATION_POLL_MS = 60_000;

function startIntegrationPolling(current: JournalRuntime): void {
  if (integrationTimer) clearInterval(integrationTimer);
  integrationTimer = setInterval(() => {
    if (integrationScanRunning) return;
    const status = current.integration.status();
    if (!status.source?.isEnabled) return;
    integrationScanRunning = true;
    try {
      current.integration.scan();
    } catch (error) {
      const message = redactText(
        error instanceof Error ? error.message : 'Unknown integration scan error',
      );
      console.error(`[integration] ${message}`);
    } finally {
      integrationScanRunning = false;
    }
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
  ipcMain.handle(IPC_CHANNELS.preferencesGet, () => snapshot(current));
  ipcMain.handle(IPC_CHANNELS.preferencesUpdate, (_event, patch: unknown) => {
    const parsed = preferencesPatchSchema.safeParse(patch);
    if (!parsed.success) {
      throw new Error('The preferences payload is invalid.');
    }
    const updated = current.preferences.update(parsed.data);
    applyNativeTheme(updated.theme);
    return snapshot(current);
  });
  ipcMain.handle(IPC_CHANNELS.appInfo, () => appInfo(current));
  ipcMain.handle(IPC_CHANNELS.ping, () => ({ ok: true as const, atUtc: new Date().toISOString() }));
}

function createWindow(preferences: AppPreferences): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 980,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b1220',
    title: 'ES Trading Journal',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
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

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(join(app.getAppPath(), 'dist', 'index.html'));
  }
}

async function bootstrap(): Promise<void> {
  app.setAppUserModelId('com.esjournal.desktop');
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  const dataRoot = resolveDataRoot();
  const restoreOutcome = (() => {
    try {
      return applyPendingRestoreIfAny(dataRoot);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown restore recovery error';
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
      const message = error instanceof Error ? error.message : 'unknown error';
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
  const initialPreferences = runtime.preferences.get().preferences;
  applyNativeTheme(initialPreferences.theme);
  registerIpcHandlers(runtime);
  registerTradeIpcHandlers(runtime);
  registerPreparationIpcHandlers(runtime);
  registerReviewIpcHandlers(runtime);
  registerAnalyticsIpcHandlers(runtime);
  registerDataManagementIpcHandlers(runtime);
  registerIntegrationIpcHandlers(runtime);
  startIntegrationPolling(runtime);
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
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : 'Unknown startup error';
      console.error(`[startup] ${message}`);
      app.quit();
    });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  if (integrationTimer) {
    clearInterval(integrationTimer);
    integrationTimer = null;
  }
  runtime?.db.close();
  runtime = null;
});
