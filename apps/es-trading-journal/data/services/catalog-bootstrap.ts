import { CATALOG_TERM_SEEDS } from '@shared/catalog-seed';
import type { JournalDatabase } from '../db/connection';
import type { CatalogTermRepository } from '../repositories/catalog-term-repository';
import type { MetaRepository } from '../repositories/meta-repository';
import type { InstrumentRepository } from '../repositories/instrument-repository';
import type { SessionRepository } from '../repositories/session-repository';
import type { SetupTypeRepository } from '../repositories/setup-type-repository';

const REFERENCE_CATALOG_FLAG = 'reference_catalog_seeded_v1';
const SETUP_TYPES_FLAG = 'setup_types_seeded_v1';
const SESSIONS_FLAG = 'sessions_seeded_v1';
const CATALOG_TERMS_FLAG = 'catalog_terms_seeded_v2';

const ES_SPEC = {
  tickSizeMicros: 250_000,
  tickValueMicros: 12_500_000,
  pointValueMicros: 50_000_000,
  contractMultiplierMicros: 50_000_000,
  minQuantityMicros: 1_000_000,
  quantityStepMicros: 1_000_000,
};

const MES_SPEC = {
  tickSizeMicros: 250_000,
  tickValueMicros: 1_250_000,
  pointValueMicros: 5_000_000,
  contractMultiplierMicros: 5_000_000,
  minQuantityMicros: 1_000_000,
  quantityStepMicros: 1_000_000,
};

/**
 * Reference ES/MES contract specifications are editable, versioned catalogue defaults.
 * They are not hard-coded inside P/L calculations, and no CFD specification is seeded
 * because broker CFD contract values vary and must be entered by the owner.
 */
const SETUP_TYPES = [
  { nameEn: 'Absorption Reversal', nameFa: 'بازگشت جذب' },
  { nameEn: 'Initiative Breakout', nameFa: 'شکست ابتکاری' },
  { nameEn: 'Failed Auction', nameFa: 'حراج ناموفق' },
  { nameEn: 'Responsive Rejection', nameFa: 'رد واکنشی' },
  { nameEn: 'Continuation', nameFa: 'ادامه حرکت' },
  { nameEn: 'Other / Unclassified', nameFa: 'سایر / طبقه‌بندی‌نشده' },
];

const SESSIONS = [
  { name: 'New York Open', timezone: 'America/New_York' },
  { name: 'Early New York', timezone: 'America/New_York' },
  { name: 'London', timezone: 'Europe/London' },
];

export interface ReferenceCatalogDeps {
  db: JournalDatabase;
  meta: MetaRepository;
  instruments: InstrumentRepository;
  setupTypes: SetupTypeRepository;
  sessions: SessionRepository;
  terms: CatalogTermRepository;
}

function tableExists(db: JournalDatabase, name: string): boolean {
  const row = db
    .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { present: number } | undefined;
  return Boolean(row);
}

export function ensureReferenceCatalog(deps: ReferenceCatalogDeps): void {
  const { db, meta, instruments, setupTypes, sessions, terms } = deps;
  const transaction = db.transaction(() => {
    if (!meta.get(REFERENCE_CATALOG_FLAG)) {
      if (instruments.list({ includeInactive: true }).length === 0) {
        instruments.insert(
          {
            symbol: 'ES',
            displayName: 'E-mini S&P 500 Futures',
            assetClass: 'futures',
            marketVenue: 'CME',
            currency: 'USD',
            quantityUnit: 'contract',
            spec: ES_SPEC,
          },
          { specSource: 'reference_default' },
        );
        instruments.insert(
          {
            symbol: 'MES',
            displayName: 'Micro E-mini S&P 500 Futures',
            assetClass: 'futures',
            marketVenue: 'CME',
            currency: 'USD',
            quantityUnit: 'contract',
            spec: MES_SPEC,
          },
          { specSource: 'reference_default' },
        );
      }
      meta.set(REFERENCE_CATALOG_FLAG, '1');
    }

    if (!meta.get(SETUP_TYPES_FLAG)) {
      if (setupTypes.count() === 0) {
        SETUP_TYPES.forEach((setupType, index) => {
          setupTypes.insert({ ...setupType, sortOrder: index + 1 }, { isSystem: true });
        });
      }
      meta.set(SETUP_TYPES_FLAG, '1');
    }

    if (!meta.get(SESSIONS_FLAG)) {
      if (sessions.count() === 0) {
        SESSIONS.forEach((session, index) => {
          sessions.insert({ ...session, sortOrder: index + 1 });
        });
      }
      meta.set(SESSIONS_FLAG, '1');
    }

    if (!meta.get(CATALOG_TERMS_FLAG) && tableExists(db, 'catalog_terms')) {
      for (const seed of CATALOG_TERM_SEEDS) {
        if (!terms.findByCode(seed.catalogKey, seed.code)) {
          terms.insert(
            {
              catalogKey: seed.catalogKey,
              code: seed.code,
              labelEn: seed.labelEn,
              labelFa: seed.labelFa,
              descriptionEn: null,
              descriptionFa: null,
              sortOrder: seed.sortOrder,
            },
            { isSystem: true },
          );
        }
      }
      meta.set(CATALOG_TERMS_FLAG, '1');
    }
  });
  transaction();
}

export function ensureDemoInstrument(instruments: InstrumentRepository): string {
  const existing = instruments.findBySymbol('ES');
  if (existing) return existing.id;
  const created = instruments.insert(
    {
      symbol: 'ES',
      displayName: 'E-mini S&P 500 Futures',
      assetClass: 'futures',
      marketVenue: 'CME',
      currency: 'USD',
      quantityUnit: 'contract',
      spec: ES_SPEC,
    },
    { specSource: 'reference_default' },
  );
  return created.id;
}
