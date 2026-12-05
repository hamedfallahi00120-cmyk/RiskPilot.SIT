import type { ChecklistState, MarketBias, PlanStatus } from '@domain/preparation/types';
import { microsToDecimalString, parseDecimalToMicros } from '@domain/trading/units';
import { uuidv7 } from '@domain/trading/uuid';
import type { DailyPlanInputPayload } from '@shared/preparation-schemas';
import type { DailyPlanRecord } from '@shared/preparation-types';

export class PlanFormError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlanFormError';
  }
}

export interface LevelFormRow {
  id: string;
  label: string;
  price: string;
  upperPrice: string;
  note: string;
}

export interface ChecklistFormRow {
  itemId: string | null;
  code: string;
  state: ChecklistState;
  note: string;
}

export interface PlanFormState {
  id: string | null;
  tradingDate: string;
  sessionName: string;
  accountId: string;
  instrumentId: string;
  marketBias: MarketBias;
  dailyStructure: string;
  marketCondition: string;
  p2P3Context: string;
  dailyVwapContext: string;
  previousWeekVwapContext: string;
  importantHighLow: LevelFormRow[];
  auctionLevels: LevelFormRow[];
  newsRisk: string;
  newsNotes: string;
  scenarioNotes: string;
  invalidationNotes: string;
  planNotes: string;
  dailyRiskLimit: string;
  maxPlannedTrades: string;
  riskPerTrade: string;
  maxContracts: string;
  checklist: ChecklistFormRow[];
  status: PlanStatus;
}

export interface PlanDefaults {
  tradingDate: string;
  sessionName: string;
  instrumentId: string;
  accountId: string | null;
}

const toText = (value: string | null) => value ?? '';
const toMoneyText = (value: number | null) => (value === null ? '' : microsToDecimalString(value));

function toLevelRows(levels: DailyPlanRecord['importantHighLow']): LevelFormRow[] {
  return levels.map((level) => ({
    id: level.id || uuidv7(),
    label: level.label,
    price: level.priceMicros === null ? '' : microsToDecimalString(level.priceMicros),
    upperPrice:
      level.upperPriceMicros === null ? '' : microsToDecimalString(level.upperPriceMicros),
    note: toText(level.note),
  }));
}

export function createEmptyPlanForm(defaults: PlanDefaults): PlanFormState {
  return {
    id: null,
    tradingDate: defaults.tradingDate,
    sessionName: defaults.sessionName,
    accountId: defaults.accountId ?? '',
    instrumentId: defaults.instrumentId,
    marketBias: 'not_recorded',
    dailyStructure: '',
    marketCondition: '',
    p2P3Context: '',
    dailyVwapContext: '',
    previousWeekVwapContext: '',
    importantHighLow: [],
    auctionLevels: [],
    newsRisk: '',
    newsNotes: '',
    scenarioNotes: '',
    invalidationNotes: '',
    planNotes: '',
    dailyRiskLimit: '',
    maxPlannedTrades: '',
    riskPerTrade: '',
    maxContracts: '',
    checklist: [],
    status: 'draft',
  };
}

export function planToForm(plan: DailyPlanRecord): PlanFormState {
  return {
    id: plan.id,
    tradingDate: plan.tradingDate,
    sessionName: plan.sessionName,
    accountId: plan.accountId ?? '',
    instrumentId: plan.instrumentId,
    marketBias: plan.marketBias,
    dailyStructure: toText(plan.dailyStructure),
    marketCondition: toText(plan.marketCondition),
    p2P3Context: toText(plan.p2P3Context),
    dailyVwapContext: toText(plan.dailyVwapContext),
    previousWeekVwapContext: toText(plan.previousWeekVwapContext),
    importantHighLow: toLevelRows(plan.importantHighLow),
    auctionLevels: toLevelRows(plan.auctionLevels),
    newsRisk: toText(plan.newsRisk),
    newsNotes: toText(plan.newsNotes),
    scenarioNotes: toText(plan.scenarioNotes),
    invalidationNotes: toText(plan.invalidationNotes),
    planNotes: toText(plan.planNotes),
    dailyRiskLimit: toMoneyText(plan.dailyRiskLimitMicros),
    maxPlannedTrades: plan.maxPlannedTrades === null ? '' : String(plan.maxPlannedTrades),
    riskPerTrade: toMoneyText(plan.riskPerTradeMicros),
    maxContracts: toMoneyText(plan.maxContractsMicros),
    checklist: plan.checklist.map((entry) => ({
      itemId: entry.itemId,
      code: entry.code,
      state: entry.state,
      note: toText(entry.note),
    })),
    status: plan.status,
  };
}

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parseMoney(value: string, label: string): number | null {
  if (value.trim() === '') return null;
  try {
    return parseDecimalToMicros(value, { allowZero: true, label });
  } catch (error) {
    throw new PlanFormError(error instanceof Error ? error.message : `${label} is invalid.`);
  }
}

function parsePrice(value: string, label: string): number | null {
  if (value.trim() === '') return null;
  try {
    return parseDecimalToMicros(value, { allowZero: false, label });
  } catch (error) {
    throw new PlanFormError(error instanceof Error ? error.message : `${label} is invalid.`);
  }
}

function toLevels(rows: LevelFormRow[], prefix: string) {
  return rows
    .filter((row) => row.label.trim() !== '' || row.price.trim() !== '' || row.note.trim() !== '')
    .map((row) => {
      if (row.label.trim() === '') {
        throw new PlanFormError(`${prefix}: every level needs a label.`);
      }
      const priceMicros = parsePrice(row.price, `${prefix} price`);
      const upperPriceMicros = parsePrice(row.upperPrice, `${prefix} upper price`);
      if (priceMicros !== null && upperPriceMicros !== null && upperPriceMicros < priceMicros) {
        throw new PlanFormError(`${prefix}: the zone upper price cannot be below the lower price.`);
      }
      return {
        id: row.id,
        label: row.label.trim(),
        priceMicros,
        upperPriceMicros,
        note: nullableText(row.note),
      };
    });
}

export function formToInput(form: PlanFormState): DailyPlanInputPayload {
  let maxPlannedTrades: number | null = null;
  if (form.maxPlannedTrades.trim() !== '') {
    const parsed = Number(form.maxPlannedTrades);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1000) {
      throw new PlanFormError('Max planned trades must be a whole number between 0 and 1000.');
    }
    maxPlannedTrades = parsed;
  }
  return {
    ...(form.id ? { id: form.id } : {}),
    tradingDate: form.tradingDate,
    sessionName: form.sessionName.trim(),
    accountId: form.accountId === '' ? null : form.accountId,
    instrumentId: form.instrumentId,
    marketBias: form.marketBias,
    dailyStructure: nullableText(form.dailyStructure),
    marketCondition: nullableText(form.marketCondition),
    p2P3Context: nullableText(form.p2P3Context),
    dailyVwapContext: nullableText(form.dailyVwapContext),
    previousWeekVwapContext: nullableText(form.previousWeekVwapContext),
    importantHighLow: toLevels(form.importantHighLow, 'Important high/low'),
    auctionLevels: toLevels(form.auctionLevels, 'Auction level'),
    newsRisk: nullableText(form.newsRisk),
    newsNotes: nullableText(form.newsNotes),
    scenarioNotes: nullableText(form.scenarioNotes),
    invalidationNotes: nullableText(form.invalidationNotes),
    planNotes: nullableText(form.planNotes),
    dailyRiskLimitMicros: parseMoney(form.dailyRiskLimit, 'Daily risk limit'),
    maxPlannedTrades,
    riskPerTradeMicros: parseMoney(form.riskPerTrade, 'Risk per trade'),
    maxContractsMicros: parseMoney(form.maxContracts, 'Max contracts'),
    checklist: form.checklist
      .filter((entry) => entry.state !== 'unknown' || entry.note.trim() !== '')
      .map((entry) => ({
        itemId: entry.itemId,
        code: entry.code,
        state: entry.state,
        note: nullableText(entry.note),
      })),
    status: form.status,
  };
}

export function newLevelRow(): LevelFormRow {
  return { id: uuidv7(), label: '', price: '', upperPrice: '', note: '' };
}
