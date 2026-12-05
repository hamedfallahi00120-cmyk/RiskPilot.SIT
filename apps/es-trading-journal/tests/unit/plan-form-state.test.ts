import { describe, expect, it } from 'vitest';
import type { DailyPlanRecord } from '@shared/preparation-types';
import {
  PlanFormError,
  createEmptyPlanForm,
  formToInput,
  planToForm,
} from '@/features/preparation/plan-form-state';

const CHECKLIST_ITEM_ID = '018f2000-0000-7000-8000-000000000001';

function storedPlan(): DailyPlanRecord {
  return {
    id: '018f2000-0000-7000-8000-000000000010',
    tradingDate: '2026-12-03',
    sessionName: 'New York Open',
    sessionDefinitionId: '018f2000-0000-7000-8000-000000000020',
    accountId: null,
    accountAlias: null,
    instrumentId: '018f2000-0000-7000-8000-000000000030',
    instrumentSymbol: 'ES',
    instrumentDisplayName: 'E-mini S&P 500 Futures',
    marketBias: 'two_sided',
    dailyStructure: 'balanced',
    marketCondition: 'range',
    p2P3Context: 'Between P2 and P3',
    dailyVwapContext: 'testing',
    previousWeekVwapContext: 'above',
    importantHighLow: [
      {
        id: '018f2000-0000-7000-8000-000000000041',
        label: 'ONH',
        priceMicros: 5_010_000_000,
        upperPriceMicros: null,
        note: null,
      },
    ],
    auctionLevels: [
      {
        id: '018f2000-0000-7000-8000-000000000042',
        label: 'Value area',
        priceMicros: 4_990_000_000,
        upperPriceMicros: 5_000_000_000,
        note: 'Zone',
      },
    ],
    newsRisk: 'high_impact',
    newsNotes: 'CPI at 08:30',
    scenarioNotes: 'Acceptance above ONH',
    invalidationNotes: 'Rejection back inside value',
    planNotes: 'Stand aside if unclear',
    dailyRiskLimitMicros: 300_000_000,
    maxPlannedTrades: 3,
    riskPerTradeMicros: 100_000_000,
    maxContractsMicros: 2_000_000,
    checklist: [
      {
        itemId: CHECKLIST_ITEM_ID,
        code: 'key_levels',
        state: 'no',
        note: 'ONH not confirmed',
      },
      { itemId: CHECKLIST_ITEM_ID, code: 'mental_state', state: 'unknown', note: 'Later' },
    ],
    status: 'ready',
    isDemo: false,
    createdAtUtc: '2026-12-03T08:00:00.000Z',
    updatedAtUtc: '2026-12-03T08:05:00.000Z',
    linkedTrades: [],
  };
}

describe('daily plan form state', () => {
  it('round-trips every stored value without loss or reinterpretation', () => {
    const plan = storedPlan();
    const input = formToInput(planToForm(plan));

    expect(input.id).toBe(plan.id);
    expect(input.marketBias).toBe('two_sided');
    expect(input.marketCondition).toBe('range');
    expect(input.p2P3Context).toBe('Between P2 and P3');
    expect(input.importantHighLow).toEqual([
      {
        id: '018f2000-0000-7000-8000-000000000041',
        label: 'ONH',
        priceMicros: 5_010_000_000,
        upperPriceMicros: null,
        note: null,
      },
    ]);
    expect(input.auctionLevels[0]?.upperPriceMicros).toBe(5_000_000_000);
    expect(input.dailyRiskLimitMicros).toBe(300_000_000);
    expect(input.maxPlannedTrades).toBe(3);
    expect(input.riskPerTradeMicros).toBe(100_000_000);
    expect(input.maxContractsMicros).toBe(2_000_000);
    expect(input.status).toBe('ready');
    expect(input.checklist).toContainEqual({
      itemId: CHECKLIST_ITEM_ID,
      code: 'key_levels',
      state: 'no',
      note: 'ONH not confirmed',
    });
    expect(input.checklist).toContainEqual({
      itemId: CHECKLIST_ITEM_ID,
      code: 'mental_state',
      state: 'unknown',
      note: 'Later',
    });
  });

  it('keeps blank fields as null and unknown, never as false or zero', () => {
    const form = createEmptyPlanForm({
      tradingDate: '2026-12-04',
      sessionName: 'New York Open',
      instrumentId: '018f2000-0000-7000-8000-000000000030',
      accountId: null,
    });
    const input = formToInput(form);

    expect(input.id).toBeUndefined();
    expect(input.marketBias).toBe('not_recorded');
    expect(input.dailyStructure).toBeNull();
    expect(input.marketCondition).toBeNull();
    expect(input.newsRisk).toBeNull();
    expect(input.dailyRiskLimitMicros).toBeNull();
    expect(input.maxPlannedTrades).toBeNull();
    expect(input.importantHighLow).toEqual([]);
    expect(input.checklist).toEqual([]);
  });

  it('does not turn an untouched checklist item into No', () => {
    const form = createEmptyPlanForm({
      tradingDate: '2026-12-04',
      sessionName: 'New York Open',
      instrumentId: '018f2000-0000-7000-8000-000000000030',
      accountId: null,
    });
    form.checklist = [
      { itemId: CHECKLIST_ITEM_ID, code: 'key_levels', state: 'unknown', note: '' },
      { itemId: CHECKLIST_ITEM_ID, code: 'mental_state', state: 'unknown', note: 'Reviewed' },
    ];
    const input = formToInput(form);

    expect(input.checklist).toHaveLength(1);
    expect(input.checklist[0]).toMatchObject({ code: 'mental_state', state: 'unknown' });
    expect(input.checklist.some((entry) => entry.state === 'no')).toBe(false);
  });

  it('rejects incomplete levels and inverted zones', () => {
    const form = createEmptyPlanForm({
      tradingDate: '2026-12-04',
      sessionName: 'New York Open',
      instrumentId: '018f2000-0000-7000-8000-000000000030',
      accountId: null,
    });
    form.importantHighLow = [
      {
        id: '018f2000-0000-7000-8000-000000000051',
        label: '',
        price: '5000',
        upperPrice: '',
        note: '',
      },
    ];
    expect(() => formToInput(form)).toThrow(PlanFormError);

    form.importantHighLow = [
      {
        id: '018f2000-0000-7000-8000-000000000052',
        label: 'Zone',
        price: '5010',
        upperPrice: '5000',
        note: '',
      },
    ];
    expect(() => formToInput(form)).toThrow(PlanFormError);
  });

  it('rejects a non-integer planned trade count', () => {
    const form = createEmptyPlanForm({
      tradingDate: '2026-12-04',
      sessionName: 'New York Open',
      instrumentId: '018f2000-0000-7000-8000-000000000030',
      accountId: null,
    });
    form.maxPlannedTrades = '2.5';
    expect(() => formToInput(form)).toThrow(PlanFormError);
  });
});
