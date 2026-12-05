export const IPC_CHANNELS = {
  preferencesGet: 'preferences:get',
  preferencesUpdate: 'preferences:update',
  appInfo: 'app:info',
  ping: 'app:ping',
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];
