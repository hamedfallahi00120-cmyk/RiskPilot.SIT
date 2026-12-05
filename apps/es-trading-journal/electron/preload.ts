import { contextBridge, ipcRenderer } from 'electron';
import type { EsJournalBridge } from '@shared/ipc';
import { IPC_CHANNELS } from '@shared/ipc-channels';

const bridge: EsJournalBridge = {
  preferences: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.preferencesGet),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.preferencesUpdate, patch),
  },
  app: {
    info: () => ipcRenderer.invoke(IPC_CHANNELS.appInfo),
  },
  ping: () => ipcRenderer.invoke(IPC_CHANNELS.ping),
};

contextBridge.exposeInMainWorld('esJournal', bridge);
