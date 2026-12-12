import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseIntegrationEventLine } from '@shared/integration-schemas';

/**
 * Cross-repository precision proof for `mt5-riskpilot/1.1`.
 *
 * The fixtures in tests/fixtures/ea-golden-jsonl/precision are byte-identical
 * to the producer pack in RiskPilot-mql5-app. Contract v1 accepts at most six
 * significant decimal places for volume, price, commission, fee, swap, and
 * profit. Values above that limit must be rejected, never rounded.
 */

const PRECISION_DIR = join(process.cwd(), 'tests', 'fixtures', 'ea-golden-jsonl', 'precision');
const DEAL_FIELDS = ['volume', 'price', 'commission', 'fee', 'swap', 'profit'] as const;

interface ManifestEntry {
  file: string;
  sha256: string;
  expected: 'accepted' | 'rejected';
  producerReason: string | null;
}

interface Manifest {
  contractVersion: string;
  precisionPolicy: string;
  files: ManifestEntry[];
}

function manifest(): Manifest {
  return JSON.parse(readFileSync(join(PRECISION_DIR, 'MANIFEST.json'), 'utf8')) as Manifest;
}

function line(name: string): string {
  const text = readFileSync(join(PRECISION_DIR, name), 'utf8');
  expect(text.endsWith('\n')).toBe(true);
  const lines = text.split('\n').filter((candidate) => candidate.length > 0);
  expect(lines).toHaveLength(1);
  return lines[0]!;
}

function event(name: string): Record<string, unknown> {
  return JSON.parse(line(name)) as Record<string, unknown>;
}

function significantDecimals(value: string): number {
  const dot = value.indexOf('.');
  if (dot === -1) return 0;
  return value.slice(dot + 1).replace(/0+$/, '').length;
}

describe('mt5-riskpilot/1.1 decimal precision contract', () => {
  it('pins the shared producer lines to the same SHA-256 manifest', () => {
    const entries = manifest();
    expect(entries.contractVersion).toBe('mt5-riskpilot/1.1');
    expect(entries.precisionPolicy).toMatch(/at most 6 significant decimal places/i);
    expect(entries.files).toHaveLength(9);
    for (const entry of entries.files) {
      const digest = createHash('sha256')
        .update(readFileSync(join(PRECISION_DIR, entry.file)))
        .digest('hex');
      expect(digest, `${entry.file} drifted from the producer line`).toBe(entry.sha256);
    }
  });

  it('accepts every deal field at the six-place ceiling without rounding', () => {
    const result = parseIntegrationEventLine(line('precision_01_max_scale_accepted.jsonl'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.deal?.volumeMicros).toBe(1);
    expect(result.event.deal?.priceMicros).toBe(1_234_567);
    expect(result.event.deal?.commissionMicros).toBe(1);
    expect(result.event.deal?.feeMicros).toBe(-1);
    expect(result.event.deal?.swapMicros).toBe(-1);
    expect(result.event.deal?.profitMicros).toBe(1);
  });

  it('accepts 0.001 lots and a five-decimal price', () => {
    const result = parseIntegrationEventLine(line('precision_08_small_volume_accepted.jsonl'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.deal?.volumeMicros).toBe(1_000);
    expect(result.event.deal?.priceMicros).toBe(1_234_560);
    expect(result.event.deal?.commissionMicros).toBe(10_000);
  });

  it('accepts trailing zeros without treating them as extra precision', () => {
    const result = parseIntegrationEventLine(line('precision_09_trailing_zeros_accepted.jsonl'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.event.deal?.volumeMicros).toBe(1_000);
    expect(result.event.deal?.priceMicros).toBe(1_234_560);
    expect(result.event.deal?.commissionMicros).toBe(10_000);
    expect(result.event.deal?.feeMicros).toBe(0);
  });

  it('rejects every over-scale deal field with an explicit diagnostic', () => {
    const entries = manifest().files.filter((entry) => entry.expected === 'rejected');
    expect(entries).toHaveLength(6);
    for (const entry of entries) {
      const result = parseIntegrationEventLine(line(entry.file));
      expect(result.ok, entry.file).toBe(false);
      if (!result.ok) {
        expect(result.message, entry.file).toMatch(/UNSUPPORTED_DECIMAL_SCALE/);
        expect(result.message, entry.file).toMatch(/decimal places/i);
      }
    }
  });

  it('covers every deal decimal field with an over-scale rejection case', () => {
    const wire = manifest().files.map((entry) => event(entry.file));
    for (const field of DEAL_FIELDS) {
      const hasOverScale = wire.some((candidate) => {
        const deal = candidate.deal as Record<string, string | null>;
        const value = deal[field];
        return typeof value === 'string' && significantDecimals(value) > 6;
      });
      expect(hasOverScale, `missing over-scale case for ${field}`).toBe(true);
    }
  });
});
