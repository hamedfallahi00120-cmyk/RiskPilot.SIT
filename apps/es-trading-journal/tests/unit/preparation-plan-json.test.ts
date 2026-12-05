import { describe, expect, it } from 'vitest';
import {
  levelZoneError,
  parseChecklistJson,
  parseLevelsJson,
  serializeChecklist,
  serializeLevels,
} from '@domain/preparation/plan';

describe('daily plan JSON persistence helpers', () => {
  it('treats a missing or malformed value as empty rather than inventing data', () => {
    expect(parseLevelsJson(null)).toEqual([]);
    expect(parseLevelsJson('not json')).toEqual([]);
    expect(parseLevelsJson('{"label":"ONH"}')).toEqual([]);
    expect(parseChecklistJson(null)).toEqual([]);
    expect(parseChecklistJson('[{"code":"x","state":"maybe"}]')).toEqual([]);
  });

  it('round-trips levels and keeps unknown values null', () => {
    const levels = [
      {
        id: '018f2000-0000-7000-8000-000000000061',
        label: 'ONH',
        priceMicros: 5_010_000_000,
        upperPriceMicros: null,
        note: null,
      },
    ];
    expect(parseLevelsJson(serializeLevels(levels))).toEqual(levels);
    expect(serializeLevels([])).toBeNull();
  });

  it('preserves an explicit unknown checklist state distinct from no', () => {
    const entries = [
      {
        itemId: '018f2000-0000-7000-8000-000000000062',
        code: 'key_levels',
        state: 'unknown' as const,
        note: 'Not evaluated',
      },
      {
        itemId: null,
        code: 'mental_state',
        state: 'no' as const,
        note: null,
      },
      {
        itemId: null,
        code: 'not_applicable_item',
        state: 'not_applicable' as const,
        note: null,
      },
    ];
    expect(parseChecklistJson(serializeChecklist(entries))).toEqual(entries);
    expect(serializeChecklist([])).toBeNull();
  });

  it('reports inverted price zones', () => {
    expect(
      levelZoneError([
        {
          id: '018f2000-0000-7000-8000-000000000063',
          label: 'Zone',
          priceMicros: 5_010_000_000,
          upperPriceMicros: 5_000_000_000,
          note: null,
        },
      ]),
    ).toContain('upper price below');
    expect(levelZoneError([])).toBeNull();
  });
});
