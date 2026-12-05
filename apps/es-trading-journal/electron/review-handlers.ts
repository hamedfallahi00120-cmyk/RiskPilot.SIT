import { BrowserWindow, dialog, ipcMain, type OpenDialogOptions } from 'electron';
import { IPC_CHANNELS } from '@shared/ipc-channels';
import type { BridgeErrorPayload, BridgeResult } from '@shared/trade-ipc';
import { ServiceError } from '@data/services/service-errors';
import type { JournalRuntime } from '@data/db/database';

function toErrorPayload(error: unknown): BridgeErrorPayload {
  if (error instanceof ServiceError) {
    return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'The operation could not be completed. No data was changed.',
  };
}

function envelope<T>(operation: () => T): BridgeResult<T> {
  try {
    return { ok: true, data: operation() };
  } catch (error) {
    return { ok: false, error: toErrorPayload(error) };
  }
}

export function registerReviewIpcHandlers(runtime: JournalRuntime): void {
  ipcMain.handle(IPC_CHANNELS.reviewBundle, (_event, positionId: unknown) =>
    envelope(() => runtime.review.bundle(String(positionId))),
  );
  ipcMain.handle(IPC_CHANNELS.reviewSave, (_event, positionId: unknown, input: unknown) =>
    envelope(() => runtime.review.saveReview(String(positionId), input)),
  );

  ipcMain.handle(IPC_CHANNELS.psychologyGet, (_event, positionId: unknown) =>
    envelope(() => runtime.psychology.get(String(positionId))),
  );
  ipcMain.handle(IPC_CHANNELS.psychologySave, (_event, input: unknown) =>
    envelope(() => runtime.psychology.save(input)),
  );
  ipcMain.handle(IPC_CHANNELS.psychologyRemove, (_event, positionId: unknown, phase: unknown) =>
    envelope(() => runtime.psychology.remove(String(positionId), phase)),
  );
  ipcMain.handle(IPC_CHANNELS.psychologySummary, () =>
    envelope(() => runtime.psychology.summary()),
  );

  ipcMain.handle(IPC_CHANNELS.evidenceList, (_event, query: unknown) =>
    envelope(() => runtime.evidence.list(query)),
  );
  ipcMain.handle(IPC_CHANNELS.evidencePreview, (_event, id: unknown) =>
    envelope(() => runtime.evidence.preview(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.evidenceArchive, (_event, id: unknown) =>
    envelope(() => runtime.evidence.archive(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.evidenceRestore, (_event, id: unknown) =>
    envelope(() => runtime.evidence.restore(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.evidencePurge, (_event, id: unknown) =>
    envelope(() => runtime.evidence.purge(String(id))),
  );
  ipcMain.handle(IPC_CHANNELS.evidenceCheck, (_event, id: unknown) =>
    envelope(() => runtime.evidence.check(String(id))),
  );

  ipcMain.handle(IPC_CHANNELS.evidencePickAttach, async (event, meta: unknown) => {
    try {
      const window = BrowserWindow.fromWebContents(event.sender);
      const options: OpenDialogOptions = {
        title: 'Attach chart evidence',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
          { name: 'All files', extensions: ['*'] },
        ],
      };
      const selection = window
        ? await dialog.showOpenDialog(window, options)
        : await dialog.showOpenDialog(options);
      if (selection.canceled || selection.filePaths.length === 0) {
        return { ok: true, data: { attached: [], skipped: [] } };
      }
      return envelope(() => runtime.evidence.attachMany(meta, selection.filePaths));
    } catch (error) {
      return { ok: false, error: toErrorPayload(error) };
    }
  });
}
