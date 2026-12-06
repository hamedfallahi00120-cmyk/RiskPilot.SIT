import { BEHAVIOUR_FLAGS, type BehaviourFlag } from '@domain/review/types';
import type { PositionFact } from './facts';
import {
  BREAKDOWN_DIMENSIONS,
  CONTEXT_EVIDENCE_FLAGS,
  type AnalyticsPosition,
  type BreakdownDimension,
  type BreakdownGroup,
  type BreakdownLabelKind,
} from './types';

interface GroupDefinition {
  key: string;
  label: string;
  labelKind: BreakdownLabelKind;
  facts: PositionFact[];
}

function summariseGroup(
  definition: GroupDefinition,
  minSample: number,
  currencyLocked: boolean,
): BreakdownGroup {
  const n = definition.facts.length;
  const knownNet = definition.facts.filter((fact) => fact.position.netPnlMicros !== null);
  const wins = definition.facts.filter((fact) => fact.outcome === 'win').length;
  const definedR = definition.facts.filter((fact) => fact.realizedR !== null);
  const netPnlMicros = currencyLocked
    ? null
    : knownNet.reduce((total, fact) => total + (fact.position.netPnlMicros ?? 0), 0);
  const averageR =
    definedR.length > 0
      ? definedR.reduce((total, fact) => total + (fact.realizedR ?? 0), 0) / definedR.length
      : null;
  return {
    key: definition.key,
    label: definition.label,
    labelKind: definition.labelKind,
    n,
    netPnlMicros,
    netPnlCoverage: n > 0 && !currencyLocked ? knownNet.length / n : null,
    winRate: knownNet.length > 0 ? wins / knownNet.length : null,
    winRateN: knownNet.length,
    averageR,
    averageRN: definedR.length,
    rCoverage: n > 0 ? definedR.length / n : null,
    smallSample: n > 0 && n < minSample,
    positionIds: definition.facts.map((fact) => fact.position.id),
  };
}

function fromMap(
  map: Map<string, GroupDefinition>,
  minSample: number,
  currencyLocked: boolean,
): BreakdownGroup[] {
  return [...map.values()]
    .map((definition) => summariseGroup(definition, minSample, currencyLocked))
    .sort((left, right) => right.n - left.n || left.key.localeCompare(right.key));
}

function add(
  map: Map<string, GroupDefinition>,
  key: string,
  label: string,
  labelKind: BreakdownLabelKind,
  fact: PositionFact,
): void {
  const existing = map.get(key);
  if (existing) {
    existing.facts.push(fact);
    return;
  }
  map.set(key, { key, label, labelKind, facts: [fact] });
}

export function evidenceCombinationKey(position: AnalyticsPosition): string {
  const values = CONTEXT_EVIDENCE_FLAGS.map((flag) => position.contextFlags[flag]);
  if (values.every((value) => value === null)) return 'not_recorded';
  const confirmed = CONTEXT_EVIDENCE_FLAGS.filter((flag) => position.contextFlags[flag] === true);
  return confirmed.length === 0 ? 'none_confirmed' : confirmed.join('+');
}

export function computeBreakdowns(
  facts: readonly PositionFact[],
  minSample: number,
  currencyLocked: boolean,
): Record<BreakdownDimension, BreakdownGroup[]> {
  const result = {} as Record<BreakdownDimension, BreakdownGroup[]>;

  for (const dimension of BREAKDOWN_DIMENSIONS) {
    const map = new Map<string, GroupDefinition>();
    for (const fact of facts) {
      const position = fact.position;
      switch (dimension) {
        case 'setup': {
          const key = position.setupTypeId ?? 'unclassified';
          add(map, key, position.setupTypeNameEn ?? 'Unclassified', 'setup', fact);
          break;
        }
        case 'session':
          add(
            map,
            position.sessionName || 'not_recorded',
            position.sessionName || 'not_recorded',
            'text',
            fact,
          );
          break;
        case 'marketCondition':
          add(
            map,
            position.marketCondition ?? 'not_recorded',
            position.marketCondition ?? 'not_recorded',
            'text',
            fact,
          );
          break;
        case 'entryLocation':
          add(
            map,
            position.entryLocation ?? 'not_recorded',
            position.entryLocation ?? 'not_recorded',
            'text',
            fact,
          );
          break;
        case 'contextQuality':
          add(map, position.contextQuality, position.contextQuality, 'contextQuality', fact);
          break;
        case 'instrument':
          add(map, position.instrumentId, position.instrumentSymbol, 'text', fact);
          break;
        case 'account':
          add(
            map,
            position.accountId ?? 'no_account',
            position.accountAlias ?? 'No account',
            'text',
            fact,
          );
          break;
        case 'ruleAdherence':
          add(map, position.ruleAdherence, position.ruleAdherence, 'adherence', fact);
          break;
        case 'executionScore': {
          const key =
            position.executionScore === null ? 'unscored' : `score:${position.executionScore}`;
          add(map, key, key, 'score', fact);
          break;
        }
        case 'evidenceCombination': {
          const key = evidenceCombinationKey(position);
          add(map, key, key, 'evidenceCombination', fact);
          break;
        }
        case 'psychologyFlag': {
          if (!position.psychology) break;
          for (const flag of BEHAVIOUR_FLAGS as readonly BehaviourFlag[]) {
            const value = position.psychology.flags[flag];
            if (value === null) continue;
            add(map, `${flag}:${value ? 'yes' : 'no'}`, flag, 'psychFlag', fact);
          }
          break;
        }
      }
    }
    result[dimension] = fromMap(map, minSample, currencyLocked);
  }

  return result;
}
