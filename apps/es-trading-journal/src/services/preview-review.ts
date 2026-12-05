import { summarisePsychology } from '@domain/review/summary';
import type { PsychologyObservation, PsychologyPhase } from '@domain/review/types';
import { qualityClassFromAdherence } from '@domain/trading/types';
import { uuidv7 } from '@domain/trading/uuid';
import { toObservation } from '@shared/review-mapping';
import {
  evidenceAttachMetaSchema,
  evidenceListQuerySchema,
  psychologyInputSchema,
} from '@shared/review-schemas';
import type {
  EvidenceAttachResult,
  EvidenceList,
  EvidencePreview,
  EvidenceRecord,
  EvidenceTypeCounts,
  PsychologyBundle,
  PsychologyRecord,
  ReviewBundle,
} from '@shared/review-types';
import { TradeBridgeError } from '@shared/trade-ipc';
import type { EvidenceBridge, PsychologyBridge, ReviewBridge } from '@shared/review-ipc';
import { formatZodIssues, tradeReviewSchema } from '@shared/trade-schemas';
import type { TradeReviewInput } from '@shared/trade-types';
import type { PreviewTradeStore } from './preview-trades';

const NOW = () => new Date().toISOString();

function parseOrThrow<T>(
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T; error?: unknown } },
  value: unknown,
  message: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success || !parsed.data) {
    const issues = parsed.error as Parameters<typeof formatZodIssues>[0];
    throw new TradeBridgeError({
      code: 'VALIDATION_FAILED',
      message,
      fieldErrors: formatZodIssues(issues),
    });
  }
  return parsed.data;
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function previewSvg(label: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
  <rect width="960" height="540" fill="#0b1220"/>
  <g stroke="#1e2a3d" stroke-width="1">
    ${Array.from({ length: 11 }, (_, index) => `<line x1="${60 + index * 84}" y1="60" x2="${60 + index * 84}" y2="480"/>`).join('')}
    ${Array.from({ length: 8 }, (_, index) => `<line x1="60" y1="${60 + index * 60}" x2="900" y2="${60 + index * 60}"/>`).join('')}
  </g>
  <polyline fill="none" stroke="#4ea1ff" stroke-width="4"
    points="60,380 150,340 240,360 330,280 420,300 510,220 600,250 690,180 780,200 900,140"/>
  <polyline fill="none" stroke="#f6b73c" stroke-width="2" stroke-dasharray="8 8"
    points="60,320 900,320"/>
  <text x="64" y="44" fill="#8ea4c4" font-family="Vazirmatn, Arial, sans-serif" font-size="20">
    PREVIEW EVIDENCE — not a real chart
  </text>
  <text x="64" y="512" fill="#e8eef9" font-family="Vazirmatn, Arial, sans-serif" font-size="24">
    ${label}
  </text>
</svg>`;
}

const EMPTY_COUNTS: EvidenceTypeCounts = {
  chart_context: 0,
  footprint_before: 0,
  footprint_entry: 0,
  dom_snapshot: 0,
  mbo_snapshot: 0,
  smart_tape: 0,
  big_trades: 0,
  trade_management: 0,
  post_trade_chart: 0,
  other: 0,
};

export interface PreviewReviewStore {
  review: ReviewBridge;
  psychology: PsychologyBridge;
  evidence: EvidenceBridge;
  psychologyRecordsFor(positionId: string): PsychologyRecord[];
}

export function createPreviewReviewStore(tradeStore: PreviewTradeStore): PreviewReviewStore {
  const { positions } = tradeStore;
  const psychologyRecords = new Map<string, Map<PsychologyPhase, PsychologyRecord>>();
  const evidenceRecords = new Map<string, EvidenceRecord[]>();
  const evidencePayloads = new Map<string, { mimeType: string; base64: string }>();

  const requireEntry = (positionId: string) => {
    const entry = positions.get(positionId);
    if (!entry)
      throw new TradeBridgeError({ code: 'NOT_FOUND', message: 'The trade was not found.' });
    return entry;
  };

  const recordsFor = (positionId: string): PsychologyRecord[] => {
    const phases = psychologyRecords.get(positionId);
    if (!phases) return [];
    return (['pre_trade', 'during_trade', 'post_trade'] as const)
      .map((phase) => phases.get(phase))
      .filter((record): record is PsychologyRecord => Boolean(record));
  };

  const bundleFor = (positionId: string): PsychologyBundle => {
    const records = recordsFor(positionId);
    return {
      positionId,
      records,
      summary: summarisePsychology(records.map(toObservation), records.length > 0 ? 1 : 0),
    };
  };

  const reviewBundle = (positionId: string): ReviewBundle => {
    const entry = requireEntry(positionId);
    const psychology = recordsFor(positionId);
    return {
      positionId,
      detail: entry.detail,
      psychology,
      psychologySummary: summarisePsychology(
        psychology.map(toObservation),
        psychology.length > 0 ? 1 : 0,
      ),
      evidence: evidenceRecords.get(positionId) ?? [],
    };
  };

  const review: ReviewBridge = {
    bundle: async (positionId) => reviewBundle(positionId),
    save: async (positionId, input) => {
      const entry = requireEntry(positionId);
      const payload = parseOrThrow<TradeReviewInput>(
        tradeReviewSchema,
        input,
        'The trade review is invalid.',
      );
      const now = NOW();
      entry.detail = {
        ...entry.detail,
        executionScore: payload.executionScore,
        ruleAdherence: payload.ruleAdherence,
        hasReview: true,
        review: {
          id: entry.detail.review?.id ?? uuidv7(),
          setupId: entry.detail.setupId,
          positionId,
          reviewedAtUtc: now,
          executionScore: payload.executionScore,
          ruleAdherence: payload.ruleAdherence,
          setupQualityScore: payload.setupQualityScore,
          contextAccuracyScore: payload.contextAccuracyScore,
          exitReason: payload.exitReason,
          decisiveEvidence: payload.decisiveEvidence,
          whatHappened: payload.whatHappened,
          lessonLearned: payload.lessonLearned,
          qualityClass: qualityClassFromAdherence(payload.ruleAdherence),
          reviewNotes: payload.reviewNotes,
          whatWentWell: payload.whatWentWell,
          whatToImprove: payload.whatToImprove,
        },
        setup: {
          ...entry.detail.setup,
          status: entry.detail.status === 'closed' ? 'reviewed' : entry.detail.setup.status,
        },
        updatedAtUtc: now,
      };
      return reviewBundle(positionId);
    },
  };

  const psychology: PsychologyBridge = {
    get: async (positionId) => {
      requireEntry(positionId);
      return bundleFor(positionId);
    },
    save: async (input) => {
      const payload = parseOrThrow(
        psychologyInputSchema,
        input,
        'The psychology check-in is invalid.',
      );
      const entry = requireEntry(payload.positionId);
      const phases = psychologyRecords.get(payload.positionId) ?? new Map();
      const existing = phases.get(payload.phase);
      const now = NOW();
      phases.set(payload.phase, {
        id: existing?.id ?? uuidv7(),
        setupId: entry.detail.setupId,
        positionId: payload.positionId,
        phase: payload.phase,
        mentalState: payload.mentalState,
        postTradeEmotion: payload.postTradeEmotion,
        confidenceScore: payload.confidenceScore,
        patienceScore: payload.patienceScore,
        pressureScore: payload.pressureScore,
        focusScore: payload.focusScore,
        fomo: payload.fomo,
        hesitation: payload.hesitation,
        revengeTrading: payload.revengeTrading,
        earlyExit: payload.earlyExit,
        lateEntry: payload.lateEntry,
        overtrading: payload.overtrading,
        ruleViolation: payload.ruleViolation,
        sizeIncrease: payload.sizeIncrease,
        thoughtNotes: payload.thoughtNotes,
        reviewNotes: payload.reviewNotes,
        createdAtUtc: existing?.createdAtUtc ?? now,
        updatedAtUtc: now,
      });
      psychologyRecords.set(payload.positionId, phases);
      return bundleFor(payload.positionId);
    },
    remove: async (positionId, phase) => {
      requireEntry(positionId);
      psychologyRecords.get(positionId)?.delete(phase);
      return bundleFor(positionId);
    },
    summary: async () => {
      const observations: PsychologyObservation[] = [];
      let positionCount = 0;
      for (const [positionId, entry] of positions) {
        if (entry.detail.isDemo || entry.archived) continue;
        const records = recordsFor(positionId);
        if (records.length === 0) continue;
        positionCount += 1;
        observations.push(...records.map(toObservation));
      }
      return summarisePsychology(observations, positionCount);
    },
  };

  const listEvidence = (positionId: string, includeArchived = false): EvidenceList => {
    requireEntry(positionId);
    const all = evidenceRecords.get(positionId) ?? [];
    const records = includeArchived
      ? all.filter((record) => record.status !== 'purged')
      : all.filter((record) => record.status === 'active');
    const counts = { ...EMPTY_COUNTS };
    for (const record of all) {
      if (record.status === 'active') counts[record.evidenceType] += 1;
    }
    return { positionId, records, counts };
  };

  const findEvidence = (id: string): EvidenceRecord => {
    for (const records of evidenceRecords.values()) {
      const found = records.find((record) => record.id === id);
      if (found) return found;
    }
    throw new TradeBridgeError({
      code: 'NOT_FOUND',
      message: 'The evidence record was not found.',
    });
  };

  const replaceEvidence = (record: EvidenceRecord) => {
    const records = evidenceRecords.get(record.positionId) ?? [];
    evidenceRecords.set(
      record.positionId,
      records.map((item) => (item.id === record.id ? record : item)),
    );
    return record;
  };

  const evidence: EvidenceBridge = {
    list: async (query) => {
      const parsed = parseOrThrow(
        evidenceListQuerySchema,
        query,
        'The evidence filter is invalid.',
      );
      return listEvidence(parsed.positionId, parsed.includeArchived ?? false);
    },
    pickAndAttach: async (metaInput): Promise<EvidenceAttachResult> => {
      const meta = parseOrThrow(
        evidenceAttachMetaSchema,
        metaInput,
        'The evidence details are invalid.',
      );
      const entry = requireEntry(meta.positionId);
      const id = uuidv7();
      const now = NOW();
      const label = meta.evidenceType.replace(/_/g, ' ');
      const base64 = toBase64(previewSvg(label));
      const record: EvidenceRecord = {
        id,
        setupId: entry.detail.setupId,
        positionId: meta.positionId,
        tradeReviewId: entry.detail.review?.id ?? null,
        evidenceType: meta.evidenceType,
        originalFilename: `preview-${meta.evidenceType}.svg`,
        relativePath: `evidence/preview/${id}.svg`,
        mimeType: 'image/svg+xml',
        fileSizeBytes: base64.length,
        sha256: id.replace(/-/g, '').padEnd(64, '0').slice(0, 64),
        capturedAtUtc: meta.capturedAtUtc ?? now,
        notes: [
          meta.notes,
          'Preview sample. The production app copies the selected image into managed local storage.',
        ]
          .filter(Boolean)
          .join(' · '),
        status: 'active',
        integrity: 'ok',
        createdAtUtc: now,
        archivedAtUtc: null,
        purgedAtUtc: null,
      };
      const records = evidenceRecords.get(meta.positionId) ?? [];
      evidenceRecords.set(meta.positionId, [...records, record]);
      evidencePayloads.set(id, { mimeType: 'image/svg+xml', base64 });
      return { attached: [record], skipped: [] };
    },
    preview: async (id): Promise<EvidencePreview> => {
      const payload = evidencePayloads.get(id);
      if (!payload) {
        throw new TradeBridgeError({
          code: 'EVIDENCE_MISSING',
          message: 'The evidence file is missing from managed local storage.',
        });
      }
      return { id, mimeType: payload.mimeType, base64: payload.base64 };
    },
    archive: async (id) => {
      const record = findEvidence(id);
      return replaceEvidence({
        ...record,
        status: 'archived',
        archivedAtUtc: NOW(),
        integrity: 'ok',
      });
    },
    restore: async (id) => {
      const record = findEvidence(id);
      return replaceEvidence({
        ...record,
        status: 'active',
        archivedAtUtc: null,
        integrity: 'ok',
      });
    },
    purge: async (id) => {
      const record = findEvidence(id);
      const purged: EvidenceRecord = {
        ...record,
        status: 'purged',
        purgedAtUtc: NOW(),
        integrity: 'not_checked',
      };
      const records = evidenceRecords.get(record.positionId) ?? [];
      evidenceRecords.set(
        record.positionId,
        records.filter((item) => item.id !== id),
      );
      evidencePayloads.delete(id);
      return purged;
    },
    check: async (id) => {
      const record = findEvidence(id);
      return { ...record, integrity: 'ok' };
    },
  };

  return { review, psychology, evidence, psychologyRecordsFor: recordsFor };
}
