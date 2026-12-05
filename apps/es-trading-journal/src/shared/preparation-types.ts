import type {
  CatalogKey,
  MarketBias,
  PlanChecklistEntry,
  PlanLevel,
  PlanStatus,
} from '@domain/preparation/types';
import type { AccountRecord, InstrumentRecord, SessionDefinitionRecord } from './trade-types';

export type {
  CatalogKey,
  MarketBias,
  PlanChecklistEntry,
  PlanLevel,
  PlanStatus,
} from '@domain/preparation/types';

export interface CatalogTermRecord {
  id: string;
  catalogKey: CatalogKey;
  code: string;
  labelEn: string;
  labelFa: string;
  descriptionEn: string | null;
  descriptionFa: string | null;
  isSystem: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface CatalogTermInput {
  catalogKey: CatalogKey;
  code?: string;
  labelEn: string;
  labelFa: string;
  descriptionEn?: string | null;
  descriptionFa?: string | null;
}

export interface SessionInput {
  name: string;
  timezone: string;
  startLocalTime?: string | null;
  endLocalTime?: string | null;
}

export interface PlanIdentityQuery {
  tradingDate: string;
  sessionName: string;
  accountId: string | null;
  instrumentId: string;
}

export interface DailyPlanListQuery {
  fromDate?: string | null;
  toDate?: string | null;
  instrumentId?: string | null;
  status?: PlanStatus | 'all' | null;
  includeDemo?: boolean;
  limit?: number;
}

export interface DailyPlanLinkedTrade {
  positionId: string;
  setupId: string;
  setupTypeId: string | null;
  setupTypeNameEn: string | null;
  setupTypeNameFa: string | null;
  side: 'long' | 'short';
  status: string;
  quantityOpenedMicros: number;
  netPnlMicros: number | null;
  openedAtUtc: string | null;
  isDemo: boolean;
  archived: boolean;
}

export interface DailyPlanRecord {
  id: string;
  tradingDate: string;
  sessionName: string;
  sessionDefinitionId: string | null;
  accountId: string | null;
  accountAlias: string | null;
  instrumentId: string;
  instrumentSymbol: string;
  instrumentDisplayName: string;
  marketBias: MarketBias;
  dailyStructure: string | null;
  marketCondition: string | null;
  p2P3Context: string | null;
  dailyVwapContext: string | null;
  previousWeekVwapContext: string | null;
  importantHighLow: PlanLevel[];
  auctionLevels: PlanLevel[];
  newsRisk: string | null;
  newsNotes: string | null;
  scenarioNotes: string | null;
  invalidationNotes: string | null;
  planNotes: string | null;
  dailyRiskLimitMicros: number | null;
  maxPlannedTrades: number | null;
  riskPerTradeMicros: number | null;
  maxContractsMicros: number | null;
  checklist: PlanChecklistEntry[];
  status: PlanStatus;
  isDemo: boolean;
  createdAtUtc: string;
  updatedAtUtc: string;
  linkedTrades: DailyPlanLinkedTrade[];
}

export interface DailyPlanSummary {
  id: string;
  tradingDate: string;
  sessionName: string;
  instrumentId: string;
  instrumentSymbol: string;
  accountId: string | null;
  accountAlias: string | null;
  status: PlanStatus;
  marketBias: MarketBias;
  marketCondition: string | null;
  updatedAtUtc: string;
  linkedTradeCount: number;
}

export interface PreparationOptions {
  accounts: AccountRecord[];
  instruments: InstrumentRecord[];
  sessions: SessionDefinitionRecord[];
  terms: CatalogTermRecord[];
  defaults: {
    instrumentId: string;
    sessionName: string;
    accountId: string | null;
  };
}
