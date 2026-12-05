import type {
  CatalogTermInputPayload,
  DailyPlanInputPayload,
  DailyPlanListQueryPayload,
  PlanIdentityPayload,
  SessionInputPayload,
} from './preparation-schemas';
import type {
  CatalogTermRecord,
  DailyPlanRecord,
  DailyPlanSummary,
  PreparationOptions,
} from './preparation-types';
import type { SessionDefinitionRecord } from './trade-types';

export interface PreparationBridge {
  options(): Promise<PreparationOptions>;
  find(query: PlanIdentityPayload): Promise<DailyPlanRecord | null>;
  get(id: string): Promise<DailyPlanRecord>;
  list(query: DailyPlanListQueryPayload): Promise<DailyPlanSummary[]>;
  save(input: DailyPlanInputPayload): Promise<DailyPlanRecord>;
}

export interface CatalogueBridge {
  terms(): Promise<CatalogTermRecord[]>;
  createTerm(input: CatalogTermInputPayload): Promise<CatalogTermRecord>;
  archiveTerm(id: string): Promise<CatalogTermRecord>;
  sessions(): Promise<SessionDefinitionRecord[]>;
  createSession(input: SessionInputPayload): Promise<SessionDefinitionRecord>;
  archiveSession(id: string): Promise<SessionDefinitionRecord>;
}
