import { computePositionAggregate } from '@domain/trading/aggregate';
import type {
  AggregateExecution,
  ContextQuality,
  ExecutionSide,
  PositionAggregate,
  PositionSide,
  RuleAdherence,
} from '@domain/trading/types';
import { closingSideFor, openingSideFor } from '@domain/trading/types';
import { microsToDecimalString, parseDecimalToMicros } from '@domain/trading/units';
import type {
  AccountRecord,
  InstrumentRecord,
  SessionDefinitionRecord,
  SetupTypeRecord,
  TradeContextInput,
  TradeDetail,
  TradeInput,
  TradeLegInput,
  TradeOptions,
  TradeReviewInput,
  TradeReviewRecord,
} from '@shared/trade-types';

export type TriState = '' | 'yes' | 'no';

export interface TradeLegForm {
  id?: string;
  quantity: string;
  price: string;
  occurredAtLocal: string;
  externalOrderId: string;
  externalDealId: string;
  notes: string;
}

export interface TradeContextForm {
  absorption: TriState;
  damPressure: TriState;
  bigTrades: TriState;
  domConfirmation: TriState;
  footprintConfirmation: TriState;
  priceReaction: TriState;
  volumeProfileContext: string;
  vwapContext: string;
  auctionContext: string;
  notes: string;
}

export interface TradeReviewForm {
  executionScore: string;
  ruleAdherence: RuleAdherence;
  setupQualityScore: string;
  contextAccuracyScore: string;
  exitReason: string;
  decisiveEvidence: string;
  whatHappened: string;
  lessonLearned: string;
  reviewNotes: string;
  whatWentWell: string;
  whatToImprove: string;
}

export interface TradeFormState {
  tradingDate: string;
  sessionName: string;
  accountId: string;
  instrumentId: string;
  side: PositionSide;
  setupTypeId: string;
  entryLocation: string;
  contextQuality: ContextQuality;
  marketCondition: string;
  thesisText: string;
  invalidationText: string;
  initialStopPrice: string;
  plannedEntryPrice: string;
  plannedStopPrice: string;
  externalPositionId: string;
  commission: string;
  fee: string;
  entries: TradeLegForm[];
  exits: TradeLegForm[];
  context: TradeContextForm;
  review: TradeReviewForm;
}

export interface TradeFormOptions {
  accounts: AccountRecord[];
  instruments: InstrumentRecord[];
  setupTypes: SetupTypeRecord[];
  sessions: SessionDefinitionRecord[];
  defaults: {
    accountId: string;
    instrumentId: string;
    sessionName: string;
  };
}

/**
 * Builds the dialog catalogue from a fresh snapshot. New trades only see active setup
 * types; `extraSetupTypes` lets an edit keep a referenced inactive type selectable so
 * historical references are not silently cleared.
 */
export function buildTradeFormOptions(
  catalog: TradeOptions,
  defaults: TradeFormOptions['defaults'],
  extraSetupTypes: readonly SetupTypeRecord[] = [],
): TradeFormOptions {
  const setupTypes = catalog.setupTypes.filter((setupType) => setupType.isActive);
  for (const extra of extraSetupTypes) {
    if (!setupTypes.some((setupType) => setupType.id === extra.id)) setupTypes.push(extra);
  }
  return {
    accounts: catalog.accounts,
    instruments: catalog.instruments,
    setupTypes,
    sessions: catalog.sessions,
    defaults,
  };
}

export class TradeFormValidationError extends Error {
  readonly fieldErrors: Record<string, string>;

  constructor(fieldErrors: Record<string, string>) {
    super(Object.values(fieldErrors)[0] ?? 'The trade details are invalid.');
    this.name = 'TradeFormValidationError';
    this.fieldErrors = fieldErrors;
  }
}

export function localDateString(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function toLocalDateTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}T${hours}:${minutes}`;
}

function nowLocalDateTime(): string {
  return toLocalDateTimeInput(new Date().toISOString());
}

function microsToInput(value: number | null): string {
  return value === null ? '' : microsToDecimalString(value);
}

function triState(value: boolean | null): TriState {
  if (value === null) return '';
  return value ? 'yes' : 'no';
}

function triStateToBoolean(value: TriState): boolean | null {
  if (value === 'yes') return true;
  if (value === 'no') return false;
  return null;
}

function emptyLeg(): TradeLegForm {
  return {
    quantity: '1',
    price: '',
    occurredAtLocal: nowLocalDateTime(),
    externalOrderId: '',
    externalDealId: '',
    notes: '',
  };
}

function emptyContext(): TradeContextForm {
  return {
    absorption: '',
    damPressure: '',
    bigTrades: '',
    domConfirmation: '',
    footprintConfirmation: '',
    priceReaction: '',
    volumeProfileContext: '',
    vwapContext: '',
    auctionContext: '',
    notes: '',
  };
}

export function emptyReview(): TradeReviewForm {
  return {
    executionScore: '',
    ruleAdherence: 'unknown',
    setupQualityScore: '',
    contextAccuracyScore: '',
    exitReason: '',
    decisiveEvidence: '',
    whatHappened: '',
    lessonLearned: '',
    reviewNotes: '',
    whatWentWell: '',
    whatToImprove: '',
  };
}

export function reviewFromRecord(record: TradeReviewRecord | null): TradeReviewForm {
  if (!record) return emptyReview();
  return {
    executionScore: record.executionScore === null ? '' : String(record.executionScore),
    ruleAdherence: record.ruleAdherence,
    setupQualityScore: record.setupQualityScore === null ? '' : String(record.setupQualityScore),
    contextAccuracyScore:
      record.contextAccuracyScore === null ? '' : String(record.contextAccuracyScore),
    exitReason: record.exitReason ?? '',
    decisiveEvidence: record.decisiveEvidence ?? '',
    whatHappened: record.whatHappened ?? '',
    lessonLearned: record.lessonLearned ?? '',
    reviewNotes: record.reviewNotes ?? '',
    whatWentWell: record.whatWentWell ?? '',
    whatToImprove: record.whatToImprove ?? '',
  };
}

export function createEmptyForm(options: TradeFormOptions): TradeFormState {
  const instrumentId =
    options.instruments.find((instrument) => instrument.id === options.defaults.instrumentId)?.id ??
    options.instruments[0]?.id ??
    '';
  const accountId =
    options.accounts.find((account) => account.id === options.defaults.accountId)?.id ??
    options.accounts[0]?.id ??
    '';
  const sessionName = options.defaults.sessionName || options.sessions[0]?.name || 'New York Open';
  return {
    tradingDate: localDateString(),
    sessionName,
    accountId,
    instrumentId,
    side: 'long',
    setupTypeId: '',
    entryLocation: '',
    contextQuality: 'not_recorded',
    marketCondition: '',
    thesisText: '',
    invalidationText: '',
    initialStopPrice: '',
    plannedEntryPrice: '',
    plannedStopPrice: '',
    externalPositionId: '',
    commission: '',
    fee: '',
    entries: [emptyLeg()],
    exits: [],
    context: emptyContext(),
    review: emptyReview(),
  };
}

export function formFromDetail(detail: TradeDetail): TradeFormState {
  const openingSide = openingSideFor(detail.side);
  const closingSide = closingSideFor(detail.side);
  const toLeg = (execution: TradeDetail['executions'][number]): TradeLegForm => ({
    id: execution.id,
    quantity: microsToInput(execution.quantityMicros),
    price: microsToInput(execution.priceMicros),
    occurredAtLocal: toLocalDateTimeInput(execution.occurredAtUtc),
    externalOrderId: execution.externalOrderId ?? '',
    externalDealId: execution.externalDealId ?? '',
    notes: execution.notes ?? '',
  });
  const entries = detail.executions
    .filter(
      (execution) =>
        execution.executionType === 'entry' ||
        (execution.executionType === 'correction' && execution.side === openingSide),
    )
    .map(toLeg);
  const exits = detail.executions
    .filter(
      (execution) =>
        execution.executionType === 'exit' ||
        execution.executionType === 'partial_exit' ||
        (execution.executionType === 'correction' && execution.side === closingSide),
    )
    .map(toLeg);

  return {
    tradingDate: detail.tradingDate,
    sessionName: detail.sessionName,
    accountId: detail.accountId ?? '',
    instrumentId: detail.instrumentId,
    side: detail.side,
    setupTypeId: detail.setupTypeId ?? '',
    entryLocation: detail.entryLocation ?? '',
    contextQuality: detail.setup.contextQuality,
    marketCondition: detail.marketCondition ?? '',
    thesisText: detail.setup.thesisText ?? '',
    invalidationText: detail.setup.invalidationText ?? '',
    initialStopPrice: microsToInput(detail.initialStopPriceMicros),
    plannedEntryPrice: microsToInput(detail.setup.plannedEntryPriceMicros),
    plannedStopPrice: microsToInput(detail.setup.plannedStopPriceMicros),
    externalPositionId: detail.externalPositionId ?? '',
    commission: microsToInput(detail.commissionMicros),
    fee: microsToInput(detail.feeMicros),
    entries: entries.length > 0 ? entries : [emptyLeg()],
    exits,
    context: detail.context
      ? {
          absorption: triState(detail.context.absorption),
          damPressure: triState(detail.context.damPressure),
          bigTrades: triState(detail.context.bigTrades),
          domConfirmation: triState(detail.context.domConfirmation),
          footprintConfirmation: triState(detail.context.footprintConfirmation),
          priceReaction: triState(detail.context.priceReaction),
          volumeProfileContext: detail.context.volumeProfileContext ?? '',
          vwapContext: detail.context.vwapContext ?? '',
          auctionContext: detail.context.auctionContext ?? '',
          notes: detail.context.notes ?? '',
        }
      : emptyContext(),
    review: reviewFromRecord(detail.review),
  };
}

function parseMicrosField(
  value: string,
  fieldErrors: Record<string, string>,
  key: string,
  options: { allowNegative?: boolean; allowZero?: boolean; label: string },
): number | null {
  try {
    return parseDecimalToMicros(value, options);
  } catch (error) {
    fieldErrors[key] = error instanceof Error ? error.message : `${options.label} is invalid.`;
    return null;
  }
}

function parseScore(
  value: string,
  fieldErrors: Record<string, string>,
  key: string,
): number | null {
  if (value.trim() === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
    fieldErrors[key] = 'Score must be a whole number from 1 to 10.';
    return null;
  }
  return parsed;
}

export function reviewFormToInput(review: TradeReviewForm): TradeReviewInput {
  const fieldErrors: Record<string, string> = {};
  const input: TradeReviewInput = {
    executionScore: parseScore(review.executionScore, fieldErrors, 'executionScore'),
    ruleAdherence: review.ruleAdherence,
    setupQualityScore: parseScore(review.setupQualityScore, fieldErrors, 'setupQualityScore'),
    contextAccuracyScore: parseScore(
      review.contextAccuracyScore,
      fieldErrors,
      'contextAccuracyScore',
    ),
    exitReason: review.exitReason.trim() || null,
    decisiveEvidence: review.decisiveEvidence.trim() || null,
    whatHappened: review.whatHappened.trim() || null,
    lessonLearned: review.lessonLearned.trim() || null,
    reviewNotes: review.reviewNotes.trim() || null,
    whatWentWell: review.whatWentWell.trim() || null,
    whatToImprove: review.whatToImprove.trim() || null,
  };
  if (Object.keys(fieldErrors).length > 0) throw new TradeFormValidationError(fieldErrors);
  return input;
}

function isContextEmpty(context: TradeContextForm): boolean {
  return (
    context.absorption === '' &&
    context.damPressure === '' &&
    context.bigTrades === '' &&
    context.domConfirmation === '' &&
    context.footprintConfirmation === '' &&
    context.priceReaction === '' &&
    context.volumeProfileContext.trim() === '' &&
    context.vwapContext.trim() === '' &&
    context.auctionContext.trim() === '' &&
    context.notes.trim() === ''
  );
}

function isReviewEmpty(review: TradeReviewForm): boolean {
  return (
    review.executionScore.trim() === '' &&
    review.ruleAdherence === 'unknown' &&
    review.setupQualityScore.trim() === '' &&
    review.contextAccuracyScore.trim() === '' &&
    review.exitReason.trim() === '' &&
    review.decisiveEvidence.trim() === '' &&
    review.whatHappened.trim() === '' &&
    review.lessonLearned.trim() === '' &&
    review.reviewNotes.trim() === '' &&
    review.whatWentWell.trim() === '' &&
    review.whatToImprove.trim() === ''
  );
}

function buildLegs(state: TradeFormState, fieldErrors: Record<string, string>): TradeLegInput[] {
  const openingSide: ExecutionSide = openingSideFor(state.side);
  const closingSide: ExecutionSide = closingSideFor(state.side);
  const legs: TradeLegInput[] = [];
  const parseLeg = (
    leg: TradeLegForm,
    side: ExecutionSide,
    prefix: string,
  ): { leg: TradeLegInput; quantity: number } | null => {
    const hasAny = leg.quantity.trim() !== '' || leg.price.trim() !== '';
    if (!hasAny) return null;
    if (leg.quantity.trim() === '') fieldErrors[`${prefix}.quantity`] = 'Quantity is required.';
    if (leg.price.trim() === '') fieldErrors[`${prefix}.price`] = 'Price is required.';
    const quantity = parseMicrosField(leg.quantity, fieldErrors, `${prefix}.quantity`, {
      allowZero: false,
      label: 'Quantity',
    });
    const price = parseMicrosField(leg.price, fieldErrors, `${prefix}.price`, {
      allowZero: false,
      label: 'Price',
    });
    if (!leg.occurredAtLocal) {
      fieldErrors[`${prefix}.occurredAtLocal`] = 'Time is required for each fill.';
    }
    const occurredAt = leg.occurredAtLocal ? new Date(leg.occurredAtLocal) : null;
    if (occurredAt && Number.isNaN(occurredAt.getTime())) {
      fieldErrors[`${prefix}.occurredAtLocal`] = 'Time is invalid.';
    }
    if (quantity === null || price === null || !occurredAt || Number.isNaN(occurredAt.getTime())) {
      return null;
    }
    return {
      quantity,
      leg: {
        id: leg.id,
        executionType: side === openingSide ? 'entry' : 'exit',
        side,
        quantityMicros: quantity,
        priceMicros: price,
        occurredAtUtc: occurredAt.toISOString(),
        externalOrderId: leg.externalOrderId.trim() || null,
        externalDealId: leg.externalDealId.trim() || null,
        notes: leg.notes.trim() || null,
      },
    };
  };

  const entryLegs: Array<{ leg: TradeLegInput; quantity: number }> = [];
  state.entries.forEach((leg, index) => {
    const parsed = parseLeg(leg, openingSide, `entries.${index}`);
    if (parsed) entryLegs.push(parsed);
  });
  const exitLegs: Array<{ leg: TradeLegInput; quantity: number }> = [];
  state.exits.forEach((leg, index) => {
    const parsed = parseLeg(leg, closingSide, `exits.${index}`);
    if (parsed) exitLegs.push(parsed);
  });

  if (entryLegs.length === 0) {
    fieldErrors.entries = 'At least one entry fill is required.';
  }
  const totalEntry = entryLegs.reduce((total, entry) => total + entry.quantity, 0);
  const totalExit = exitLegs.reduce((total, exit) => total + exit.quantity, 0);
  const singleFullExit = exitLegs.length === 1 && totalExit === totalEntry;
  for (const exit of exitLegs) {
    legs.push({
      ...exit.leg,
      executionType: singleFullExit ? 'exit' : 'partial_exit',
    });
  }
  for (const entry of entryLegs) legs.push(entry.leg);
  return legs;
}

export function formToInput(state: TradeFormState): TradeInput {
  const fieldErrors: Record<string, string> = {};
  const legs = buildLegs(state, fieldErrors);
  if (!state.tradingDate) fieldErrors.tradingDate = 'Trading date is required.';
  if (!state.sessionName.trim()) fieldErrors.sessionName = 'Session is required.';
  if (!state.instrumentId) fieldErrors.instrumentId = 'Instrument is required.';

  const initialStopPriceMicros = parseMicrosField(
    state.initialStopPrice,
    fieldErrors,
    'initialStopPrice',
    { allowZero: false, label: 'Initial stop' },
  );
  const plannedEntryPriceMicros = parseMicrosField(
    state.plannedEntryPrice,
    fieldErrors,
    'plannedEntryPrice',
    { allowZero: false, label: 'Planned entry' },
  );
  const plannedStopPriceMicros = parseMicrosField(
    state.plannedStopPrice,
    fieldErrors,
    'plannedStopPrice',
    { allowZero: false, label: 'Planned stop' },
  );
  const commissionMicros = parseMicrosField(state.commission, fieldErrors, 'commission', {
    allowZero: true,
    label: 'Commission',
  });
  const feeMicros = parseMicrosField(state.fee, fieldErrors, 'fee', {
    allowZero: true,
    label: 'Fees',
  });

  const context: TradeContextInput | null = isContextEmpty(state.context)
    ? null
    : {
        absorption: triStateToBoolean(state.context.absorption),
        damPressure: triStateToBoolean(state.context.damPressure),
        bigTrades: triStateToBoolean(state.context.bigTrades),
        domConfirmation: triStateToBoolean(state.context.domConfirmation),
        footprintConfirmation: triStateToBoolean(state.context.footprintConfirmation),
        priceReaction: triStateToBoolean(state.context.priceReaction),
        volumeProfileContext: state.context.volumeProfileContext.trim() || null,
        vwapContext: state.context.vwapContext.trim() || null,
        auctionContext: state.context.auctionContext.trim() || null,
        notes: state.context.notes.trim() || null,
      };

  const review: TradeReviewInput | null = isReviewEmpty(state.review)
    ? null
    : {
        executionScore: parseScore(
          state.review.executionScore,
          fieldErrors,
          'review.executionScore',
        ),
        ruleAdherence: state.review.ruleAdherence,
        setupQualityScore: parseScore(
          state.review.setupQualityScore,
          fieldErrors,
          'review.setupQualityScore',
        ),
        contextAccuracyScore: parseScore(
          state.review.contextAccuracyScore,
          fieldErrors,
          'review.contextAccuracyScore',
        ),
        exitReason: state.review.exitReason.trim() || null,
        decisiveEvidence: state.review.decisiveEvidence.trim() || null,
        whatHappened: state.review.whatHappened.trim() || null,
        lessonLearned: state.review.lessonLearned.trim() || null,
        reviewNotes: state.review.reviewNotes.trim() || null,
        whatWentWell: state.review.whatWentWell.trim() || null,
        whatToImprove: state.review.whatToImprove.trim() || null,
      };

  if (Object.keys(fieldErrors).length > 0) {
    throw new TradeFormValidationError(fieldErrors);
  }

  return {
    tradingDate: state.tradingDate,
    sessionName: state.sessionName.trim(),
    accountId: state.accountId || null,
    instrumentId: state.instrumentId,
    side: state.side,
    setupTypeId: state.setupTypeId || null,
    entryLocation: state.entryLocation.trim() || null,
    contextQuality: state.contextQuality,
    marketCondition: state.marketCondition.trim() || null,
    thesisText: state.thesisText.trim() || null,
    invalidationText: state.invalidationText.trim() || null,
    initialStopPriceMicros,
    plannedEntryPriceMicros,
    plannedStopPriceMicros,
    externalPositionId: state.externalPositionId.trim() || null,
    commissionMicros,
    feeMicros,
    swapMicros: null,
    legs,
    context,
    review,
  };
}

export function previewAggregate(
  state: TradeFormState,
  instrument: InstrumentRecord | undefined,
): PositionAggregate | null {
  if (!instrument || state.entries.length === 0) return null;
  const openingSide = openingSideFor(state.side);
  const closingSide = closingSideFor(state.side);
  const executions: AggregateExecution[] = [];
  const toExecution = (
    leg: TradeLegForm,
    side: ExecutionSide,
    executionType: 'entry' | 'partial_exit',
  ): AggregateExecution | null => {
    try {
      const quantity = parseDecimalToMicros(leg.quantity, { allowZero: false });
      const price = parseDecimalToMicros(leg.price, { allowZero: false });
      const occurredAt = leg.occurredAtLocal ? new Date(leg.occurredAtLocal) : null;
      if (
        quantity === null ||
        price === null ||
        !occurredAt ||
        Number.isNaN(occurredAt.getTime())
      ) {
        return null;
      }
      return {
        executionType,
        side,
        quantityMicros: quantity,
        priceMicros: price,
        occurredAtUtc: occurredAt.toISOString(),
        isCanonical: true,
      };
    } catch {
      return null;
    }
  };
  for (const leg of state.entries) {
    const execution = toExecution(leg, openingSide, 'entry');
    if (execution) executions.push(execution);
  }
  for (const leg of state.exits) {
    const execution = toExecution(leg, closingSide, 'partial_exit');
    if (execution) executions.push(execution);
  }
  if (executions.length === 0) return null;
  let commission: number | null = null;
  let fee: number | null = null;
  try {
    commission = parseDecimalToMicros(state.commission, { allowZero: true });
    fee = parseDecimalToMicros(state.fee, { allowZero: true });
  } catch {
    return null;
  }
  const stop = (() => {
    try {
      return parseDecimalToMicros(state.initialStopPrice, { allowZero: false });
    } catch {
      return null;
    }
  })();
  const spec = instrument.spec
    ? {
        tickSizeMicros: instrument.spec.tickSizeMicros,
        tickValueMicros: instrument.spec.tickValueMicros,
        contractMultiplierMicros: instrument.spec.contractMultiplierMicros,
        minQuantityMicros: instrument.spec.minQuantityMicros,
        quantityStepMicros: instrument.spec.quantityStepMicros,
      }
    : null;
  return computePositionAggregate({
    side: state.side,
    executions,
    positionCommissionMicros: commission,
    positionFeeMicros: fee,
    positionSwapMicros: null,
    initialStopPriceMicros: stop,
    spec,
  });
}

export function suggestedEntryLocations(): string[] {
  return [
    'P2',
    'P3',
    'Daily VWAP',
    'Previous Week VWAP',
    'Auction Level',
    'High / Low',
    'Mid-range / Other',
  ];
}

export function suggestedMarketConditions(): string[] {
  return ['Trend', 'Range', 'Transition', 'Unclear'];
}
