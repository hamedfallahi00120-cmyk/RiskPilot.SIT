import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => {
  const state = { isPackaged: true, appPath: '/opt/es-trading-journal' };
  return {
    state,
    ipcMain: { handle: vi.fn() },
    app: {
      get isPackaged() {
        return state.isPackaged;
      },
      getAppPath: () => state.appPath,
    },
  };
});

vi.mock('electron', () => ({
  app: electronMock.app,
  ipcMain: electronMock.ipcMain,
}));

import { assertTrustedIpcSender, secureHandle } from '../../electron/ipc-security';

type IpcSenderEvent = Parameters<typeof assertTrustedIpcSender>[0];

const appEntryUrl = pathToFileURL(join(electronMock.state.appPath, 'dist', 'index.html')).href;
const originalDevServerUrl = process.env.VITE_DEV_SERVER_URL;

function createEvent(frameUrl: string, options: { subframe?: boolean } = {}): IpcSenderEvent {
  const mainFrame = { url: frameUrl };
  const senderFrame = options.subframe ? { url: frameUrl } : mainFrame;
  return { senderFrame, sender: { mainFrame } } as unknown as IpcSenderEvent;
}

beforeEach(() => {
  electronMock.state.isPackaged = true;
  delete process.env.VITE_DEV_SERVER_URL;
});

afterEach(() => {
  electronMock.state.isPackaged = true;
  if (originalDevServerUrl === undefined) {
    delete process.env.VITE_DEV_SERVER_URL;
  } else {
    process.env.VITE_DEV_SERVER_URL = originalDevServerUrl;
  }
});

describe('assertTrustedIpcSender main-frame identity', () => {
  it('accepts a valid application main frame', () => {
    expect(() => assertTrustedIpcSender(createEvent(appEntryUrl))).not.toThrow();
  });

  it('rejects a non-application renderer in the main frame', () => {
    expect(() => assertTrustedIpcSender(createEvent('https://example.com/'))).toThrow(
      'Untrusted IPC sender.',
    );
  });

  it('rejects a subframe that attempts IPC even when its URL looks trusted', () => {
    expect(() => assertTrustedIpcSender(createEvent(appEntryUrl, { subframe: true }))).toThrow(
      'Untrusted IPC sender.',
    );
  });

  it('ignores VITE_DEV_SERVER_URL when the app is packaged', () => {
    process.env.VITE_DEV_SERVER_URL = 'http://127.0.0.1:5173';

    expect(() => assertTrustedIpcSender(createEvent('http://127.0.0.1:5173/'))).toThrow(
      'Untrusted IPC sender.',
    );
    expect(() => assertTrustedIpcSender(createEvent(appEntryUrl))).not.toThrow();
  });

  it('trusts the configured dev origin only while the app is unpackaged', () => {
    process.env.VITE_DEV_SERVER_URL = 'http://127.0.0.1:5173';
    electronMock.state.isPackaged = false;

    expect(() => assertTrustedIpcSender(createEvent('http://127.0.0.1:5173/'))).not.toThrow();
    expect(() => assertTrustedIpcSender(createEvent('http://127.0.0.1:5174/'))).toThrow(
      'Untrusted IPC sender.',
    );
  });
});

describe('secureHandle sender validation', () => {
  it('runs the handler only after the sender passes validation', () => {
    const handler = vi.fn(() => 'ok');
    electronMock.ipcMain.handle.mockClear();

    secureHandle('test:channel', handler);

    const registered = electronMock.ipcMain.handle.mock.calls.at(-1)?.[1] as
      ((event: IpcSenderEvent, ...args: unknown[]) => unknown) | undefined;
    expect(registered).toBeTypeOf('function');

    expect(() => registered!(createEvent('https://example.com/'))).toThrow('Untrusted IPC sender.');
    expect(handler).not.toHaveBeenCalled();

    expect(registered!(createEvent(appEntryUrl))).toBe('ok');
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
