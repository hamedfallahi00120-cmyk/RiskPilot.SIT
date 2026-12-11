import {
  DEFAULT_PREFERENCES,
  mergePreferences,
  type AppPreferences,
  type PreferencesPatch,
} from '@domain/settings/preferences';
import { preferencesPatchSchema } from '@shared/preferences-schema';
import type {
  PreferencesRepository,
  LoadedPreferences,
  StoredPreferenceEntry,
} from '../repositories/preferences-repository';

export class PreferencesValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super('Preferences payload is invalid.');
    this.name = 'PreferencesValidationError';
    this.issues = issues;
  }
}

export class PreferencesService {
  constructor(private readonly repository: PreferencesRepository) {}

  get(): LoadedPreferences {
    return this.repository.load();
  }

  exportAll(): StoredPreferenceEntry[] {
    return this.repository.exportAll();
  }

  update(patch: PreferencesPatch): AppPreferences {
    const parsed = preferencesPatchSchema.safeParse(patch);
    if (!parsed.success) {
      throw new PreferencesValidationError(
        parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      );
    }
    return this.repository.savePatch(parsed.data);
  }

  reset(): AppPreferences {
    this.repository.saveAll(DEFAULT_PREFERENCES);
    return { ...DEFAULT_PREFERENCES };
  }

  merge(current: AppPreferences, patch: PreferencesPatch): AppPreferences {
    return mergePreferences(current, patch);
  }
}
