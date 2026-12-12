import type { CombinedStartingEquity } from '@shared/analytics-ipc';
import type { WorkspaceSettingsRepository } from '../repositories/workspace-settings-repository';

export const COMBINED_STARTING_EQUITY_SETTING_KEY = 'analytics.combined_starting_equity';

/**
 * Reads the explicit all-account starting equity from the workspace settings. A missing,
 * malformed, or non-positive value is treated as not configured so percentages stay blocked.
 */
export function readCombinedStartingEquity(
  settings: WorkspaceSettingsRepository,
): CombinedStartingEquity | null {
  const raw = settings.get(COMBINED_STARTING_EQUITY_SETTING_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { amountMicros?: unknown; currency?: unknown };
    if (
      typeof parsed.amountMicros !== 'number' ||
      !Number.isSafeInteger(parsed.amountMicros) ||
      parsed.amountMicros <= 0 ||
      typeof parsed.currency !== 'string' ||
      parsed.currency.trim() === ''
    ) {
      return null;
    }
    return { amountMicros: parsed.amountMicros, currency: parsed.currency.trim() };
  } catch {
    return null;
  }
}
