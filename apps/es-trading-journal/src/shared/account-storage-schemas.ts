import { z } from 'zod';

/**
 * The renderer only identifies the account. File paths are chosen in the main process through
 * native dialogs and are never accepted from IPC input.
 */
export const accountStorageAccountInputSchema = z
  .object({
    accountId: z.string().uuid(),
  })
  .strict();

export type AccountStorageAccountInput = z.infer<typeof accountStorageAccountInputSchema>;
