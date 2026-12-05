import { BEHAVIOUR_FLAGS } from '@domain/review/types';
import type { PositionFact } from './facts';
import type { PsychologyFlagFrequency, PsychologyFrequency } from './types';

/**
 * Mistake frequency is descriptive. The denominator is closed positions that have at
 * least one recorded psychology review. Positions without a review are excluded and
 * reduce coverage; an unrecorded flag is not counted as No.
 */
export function computePsychologyFrequency(
  facts: readonly PositionFact[],
  totalPositions: number,
): PsychologyFrequency {
  const reviewed = facts.filter((fact) => fact.position.psychology !== null);
  const flags: PsychologyFlagFrequency[] = BEHAVIOUR_FLAGS.map((flag) => {
    let yesCount = 0;
    let noCount = 0;
    let unknownCount = 0;
    const positionIdsYes: string[] = [];
    for (const fact of reviewed) {
      const value = fact.position.psychology?.flags[flag] ?? null;
      if (value === true) {
        yesCount += 1;
        positionIdsYes.push(fact.position.id);
      } else if (value === false) {
        noCount += 1;
      } else {
        unknownCount += 1;
      }
    }
    return {
      flag,
      yesCount,
      noCount,
      unknownCount,
      rate: reviewed.length > 0 ? yesCount / reviewed.length : null,
      positionIdsYes,
    };
  });

  let anyFlagCount = 0;
  let overlapCount = 0;
  for (const fact of reviewed) {
    const values = BEHAVIOUR_FLAGS.map((flag) => fact.position.psychology?.flags[flag] ?? null);
    const yes = values.filter((value) => value === true).length;
    if (yes > 0) anyFlagCount += 1;
    if (yes > 1) overlapCount += 1;
  }

  return {
    reviewedPositions: reviewed.length,
    coverage: totalPositions > 0 ? reviewed.length / totalPositions : null,
    anyFlagCount,
    anyFlagRate: reviewed.length > 0 ? anyFlagCount / reviewed.length : null,
    overlapCount,
    flags,
  };
}
