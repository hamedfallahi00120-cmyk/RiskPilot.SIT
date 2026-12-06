import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isTrustedRendererUrl } from '@shared/security';

type InvokeHandler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

function trustedRendererOptions() {
  return {
    appEntryUrl: pathToFileURL(join(app.getAppPath(), 'dist', 'index.html')).href,
    devServerUrl: app.isPackaged ? null : (process.env.VITE_DEV_SERVER_URL ?? null),
  };
}

export function assertTrustedIpcSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  let isMainFrame = false;
  try {
    isMainFrame = Boolean(frame) && frame === event.sender.mainFrame;
  } catch {
    isMainFrame = false;
  }
  if (!isMainFrame) {
    throw new Error('Untrusted IPC sender.');
  }
  if (!isTrustedRendererUrl(frame!.url, trustedRendererOptions())) {
    throw new Error('Untrusted IPC sender.');
  }
}

/**
 * Registers an IPC handler that rejects calls from any renderer other than the app's
 * own main frame. Use this instead of `ipcMain.handle` for every bridge channel.
 */
export function secureHandle(channel: string, handler: InvokeHandler): void {
  ipcMain.handle(channel, (event, ...args) => {
    assertTrustedIpcSender(event);
    return handler(event, ...args);
  });
}
