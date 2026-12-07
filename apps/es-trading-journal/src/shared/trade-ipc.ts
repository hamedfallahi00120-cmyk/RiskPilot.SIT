import type {
  AccountInputPayload,
  InstrumentInputPayload,
  SetupTypeInputPayload,
  TradeInputPayload,
  TradeListQueryPayload,
} from './trade-schemas';
import type {
  AccountRecord,
  DemoStatus,
  InstrumentRecord,
  SetupTypeRecord,
  TradeCatalogSnapshot,
  TradeDetail,
  TradeListResult,
} from './trade-types';

export interface BridgeErrorPayload {
  code: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

export type BridgeResult<T> = { ok: true; data: T } | { ok: false; error: BridgeErrorPayload };

export class TradeBridgeError extends Error {
  readonly code: string;
  readonly fieldErrors: Record<string, string>;

  constructor(payload: BridgeErrorPayload) {
    super(payload.message);
    this.name = 'TradeBridgeError';
    this.code = payload.code;
    this.fieldErrors = payload.fieldErrors ?? {};
  }
}

export interface TradeBridge {
  options(): Promise<TradeCatalogSnapshot>;
  list(query: TradeListQueryPayload): Promise<TradeListResult>;
  get(id: string): Promise<TradeDetail>;
  create(input: TradeInputPayload): Promise<TradeDetail>;
  update(id: string, input: TradeInputPayload): Promise<TradeDetail>;
  archive(id: string): Promise<TradeDetail>;
  restore(id: string): Promise<TradeDetail>;
  seedDemo(): Promise<DemoStatus>;
  removeDemo(): Promise<DemoStatus>;
}

export interface AccountBridge {
  list(): Promise<AccountRecord[]>;
  create(input: AccountInputPayload): Promise<AccountRecord>;
  update(id: string, input: AccountInputPayload): Promise<AccountRecord>;
  archive(id: string): Promise<AccountRecord>;
}

export interface InstrumentBridge {
  list(): Promise<InstrumentRecord[]>;
  create(input: InstrumentInputPayload): Promise<InstrumentRecord>;
  update(id: string, input: InstrumentInputPayload): Promise<InstrumentRecord>;
  versionSpec(id: string, input: InstrumentInputPayload['spec']): Promise<InstrumentRecord>;
  archive(id: string): Promise<InstrumentRecord>;
}

export interface SetupTypeBridge {
  list(): Promise<SetupTypeRecord[]>;
  create(input: SetupTypeInputPayload): Promise<SetupTypeRecord>;
  update(id: string, input: SetupTypeInputPayload): Promise<SetupTypeRecord>;
  archive(id: string): Promise<SetupTypeRecord>;
}
