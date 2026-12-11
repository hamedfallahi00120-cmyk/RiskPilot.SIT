import { createHash } from 'node:crypto';
import type { JournalDatabase } from '../db/connection';
import type { WorkspaceMetaRepository } from '../repositories/workspace-meta-repository';
import type { WorkspaceSettingsRepository } from '../repositories/workspace-settings-repository';
import { ServiceError } from './service-errors';

export const LEGACY_PREFERENCES_MIGRATION_KEY = 'legacy_preferences_import_v1';

const MAX_SETTING_KEY_LENGTH = 120;

export interface LegacyPreferenceEntry {
  key: string;
  valueJson: string;
}

export interface PreferenceConflict {
  key: string;
  workspaceValueJson: string;
  legacyValueJson: string;
}

export interface PreferenceImportResult {
  status: 'completed' | 'completed_with_conflicts';
  copiedKeys: string[];
  preservedKeys: string[];
  conflicts: PreferenceConflict[];
  invalidKeys: string[];
  parity: boolean;
  sourceEntryCount: number;
  sourceSha256: string;
  completedAtUtc: string;
}

function normalizeEntries(entries: readonly LegacyPreferenceEntry[]): LegacyPreferenceEntry[] {
  const byKey = new Map<string, string>();
  for (const entry of entries) {
    const existing = byKey.get(entry.key);
    if (existing !== undefined && existing !== entry.valueJson) {
      throw new ServiceError(
        'VALIDATION_FAILED',
        'The legacy preference snapshot contains the same key with different values.',
        { [entry.key]: 'Duplicate legacy preference key.' },
      );
    }
    byKey.set(entry.key, entry.valueJson);
  }
  return [...byKey.entries()]
    .map(([key, valueJson]) => ({ key, valueJson }))
    .sort((left, right) => left.key.localeCompare(right.key));
}

function isValidKey(key: string): boolean {
  return key.length > 0 && key.length <= MAX_SETTING_KEY_LENGTH;
}

function isValidJson(valueJson: string): boolean {
  try {
    JSON.parse(valueJson);
    return true;
  } catch {
    return false;
  }
}

export class WorkspacePreferencesService {
  constructor(
    private readonly db: JournalDatabase,
    private readonly settings: WorkspaceSettingsRepository,
    private readonly meta: WorkspaceMetaRepository,
  ) {}

  getAll(): Record<string, string> {
    return Object.fromEntries(this.settings.snapshot());
  }

  get(key: string): string | null {
    return this.settings.get(key);
  }

  set(key: string, valueJson: string): void {
    this.assertSetting(key, valueJson);
    this.settings.upsert(key, valueJson);
  }

  setMany(entries: readonly LegacyPreferenceEntry[]): void {
    const normalized = normalizeEntries(entries);
    for (const entry of normalized) this.assertSetting(entry.key, entry.valueJson);
    const transaction = this.db.transaction((items: LegacyPreferenceEntry[]) => {
      for (const entry of items) this.settings.upsert(entry.key, entry.valueJson);
    });
    transaction(normalized);
  }

  /**
   * Copies journal preferences that the workspace does not have yet. Existing workspace
   * values are never overwritten: a difference is reported as a conflict so parity can be
   * checked before journal.db stops being the preference authority.
   */
  importLegacy(entries: readonly LegacyPreferenceEntry[]): PreferenceImportResult {
    const normalized = normalizeEntries(entries);
    const sourceSha256 = createHash('sha256')
      .update(JSON.stringify(normalized), 'utf8')
      .digest('hex');

    const transaction = this.db.transaction(() => {
      const existing = this.settings.snapshot();
      const copiedKeys: string[] = [];
      const preservedKeys: string[] = [];
      const conflicts: PreferenceConflict[] = [];
      const invalidKeys: string[] = [];

      for (const entry of normalized) {
        if (!isValidKey(entry.key) || !isValidJson(entry.valueJson)) {
          invalidKeys.push(entry.key);
          continue;
        }
        const workspaceValue = existing.get(entry.key);
        if (workspaceValue === undefined) {
          this.settings.insert(entry.key, entry.valueJson);
          copiedKeys.push(entry.key);
        } else if (workspaceValue === entry.valueJson) {
          preservedKeys.push(entry.key);
        } else {
          conflicts.push({
            key: entry.key,
            workspaceValueJson: workspaceValue,
            legacyValueJson: entry.valueJson,
          });
        }
      }

      const after = this.settings.snapshot();
      const validEntries = normalized.filter(
        (entry) => isValidKey(entry.key) && isValidJson(entry.valueJson),
      );
      const parity =
        invalidKeys.length === 0 &&
        conflicts.length === 0 &&
        validEntries.every((entry) => after.get(entry.key) === entry.valueJson);

      const result: PreferenceImportResult = {
        status: parity ? 'completed' : 'completed_with_conflicts',
        copiedKeys,
        preservedKeys,
        conflicts,
        invalidKeys,
        parity,
        sourceEntryCount: normalized.length,
        sourceSha256,
        completedAtUtc: new Date().toISOString(),
      };
      this.meta.set(LEGACY_PREFERENCES_MIGRATION_KEY, JSON.stringify(result));
      return result;
    });

    return transaction();
  }

  verifyParity(entries: readonly LegacyPreferenceEntry[]): PreferenceImportResult {
    const normalized = normalizeEntries(entries);
    const existing = this.settings.snapshot();
    const conflicts: PreferenceConflict[] = [];
    const invalidKeys: string[] = [];
    const preservedKeys: string[] = [];
    for (const entry of normalized) {
      if (!isValidKey(entry.key) || !isValidJson(entry.valueJson)) {
        invalidKeys.push(entry.key);
        continue;
      }
      const workspaceValue = existing.get(entry.key);
      if (workspaceValue === undefined) {
        conflicts.push({
          key: entry.key,
          workspaceValueJson: '',
          legacyValueJson: entry.valueJson,
        });
      } else if (workspaceValue === entry.valueJson) {
        preservedKeys.push(entry.key);
      } else {
        conflicts.push({
          key: entry.key,
          workspaceValueJson: workspaceValue,
          legacyValueJson: entry.valueJson,
        });
      }
    }
    return {
      status:
        conflicts.length === 0 && invalidKeys.length === 0
          ? 'completed'
          : 'completed_with_conflicts',
      copiedKeys: [],
      preservedKeys,
      conflicts,
      invalidKeys,
      parity: conflicts.length === 0 && invalidKeys.length === 0,
      sourceEntryCount: normalized.length,
      sourceSha256: createHash('sha256').update(JSON.stringify(normalized), 'utf8').digest('hex'),
      completedAtUtc: new Date().toISOString(),
    };
  }

  private assertSetting(key: string, valueJson: string): void {
    if (!isValidKey(key)) {
      throw new ServiceError('VALIDATION_FAILED', 'The workspace setting key is invalid.', {
        key: 'Use 1 to 120 characters.',
      });
    }
    if (!isValidJson(valueJson)) {
      throw new ServiceError('VALIDATION_FAILED', 'The workspace setting value is not JSON.', {
        valueJson: 'Store a JSON-encoded value.',
      });
    }
  }
}
