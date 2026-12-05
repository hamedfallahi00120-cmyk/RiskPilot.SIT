import type { PlanChecklistEntry, PlanLevel } from './types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asNullablePositiveInteger(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function parseLevelsJson(json: string | null): PlanLevel[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).map((row) => ({
      id: typeof row.id === 'string' ? row.id : '',
      label: typeof row.label === 'string' ? row.label : '',
      priceMicros: asNullablePositiveInteger(row.priceMicros),
      upperPriceMicros: asNullablePositiveInteger(row.upperPriceMicros),
      note: asNullableString(row.note),
    }));
  } catch {
    return [];
  }
}

export function serializeLevels(levels: readonly PlanLevel[]): string | null {
  if (levels.length === 0) return null;
  return JSON.stringify(levels);
}

export function parseChecklistJson(json: string | null): PlanChecklistEntry[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecord).flatMap((row) => {
      if (typeof row.code !== 'string' || row.code.length === 0) return [];
      const state = row.state;
      if (state !== 'unknown' && state !== 'yes' && state !== 'no' && state !== 'not_applicable') {
        return [];
      }
      return [
        {
          itemId: typeof row.itemId === 'string' ? row.itemId : null,
          code: row.code,
          state,
          note: asNullableString(row.note),
        },
      ];
    });
  } catch {
    return [];
  }
}

export function serializeChecklist(entries: readonly PlanChecklistEntry[]): string | null {
  if (entries.length === 0) return null;
  return JSON.stringify(entries);
}

/** Returns an error message when a zone's upper bound is below its lower bound. */
export function levelZoneError(levels: readonly PlanLevel[]): string | null {
  for (const level of levels) {
    if (
      level.priceMicros !== null &&
      level.upperPriceMicros !== null &&
      level.upperPriceMicros < level.priceMicros
    ) {
      return `Level "${level.label}" has an upper price below its lower price.`;
    }
  }
  return null;
}
