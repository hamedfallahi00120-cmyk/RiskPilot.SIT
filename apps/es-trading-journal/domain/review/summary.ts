import {
  BEHAVIOUR_FLAGS,
  PSYCHOLOGY_PHASES,
  type BehaviourFlag,
  type BehaviourSummary,
  type MentalState,
  type PostTradeEmotion,
  type PsychologyObservation,
  type ScoreSummary,
} from './types';

const emptyCounts = <K extends string>(keys: readonly K[]): Record<K, number> =>
  Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;

function scoreSummary(values: Array<number | null>): ScoreSummary {
  const recorded = values.filter((value): value is number => value !== null);
  if (recorded.length === 0) return { average: null, n: 0 };
  const total = recorded.reduce((sum, value) => sum + value, 0);
  return { average: total / recorded.length, n: recorded.length };
}

/**
 * Counts owner-entered observations only. No score, flag, or emotional state is inferred
 * from P/L or any other financial field.
 */
export function summarisePsychology(
  observations: readonly PsychologyObservation[],
  positionCount: number,
): BehaviourSummary {
  const phaseCounts = emptyCounts(PSYCHOLOGY_PHASES);
  const flagYesCounts = emptyCounts(BEHAVIOUR_FLAGS);
  const flagNoCounts = emptyCounts(BEHAVIOUR_FLAGS);
  const flagUnknownCounts = emptyCounts(BEHAVIOUR_FLAGS);
  const mentalStateCounts: Partial<Record<MentalState, number>> = {};
  const postTradeEmotionCounts: Partial<Record<PostTradeEmotion, number>> = {};

  const scoreValues: Record<'confidence' | 'patience' | 'pressure' | 'focus', Array<number | null>> =
    { confidence: [], patience: [], pressure: [], focus: [] };

  for (const observation of observations) {
    phaseCounts[observation.phase] += 1;
    if (observation.mentalState) {
      mentalStateCounts[observation.mentalState] =
        (mentalStateCounts[observation.mentalState] ?? 0) + 1;
    }
    if (observation.postTradeEmotion) {
      postTradeEmotionCounts[observation.postTradeEmotion] =
        (postTradeEmotionCounts[observation.postTradeEmotion] ?? 0) + 1;
    }
    for (const flag of BEHAVIOUR_FLAGS) {
      const value = observation.flags[flag] ?? null;
      if (value === true) flagYesCounts[flag] += 1;
      else if (value === false) flagNoCounts[flag] += 1;
      else flagUnknownCounts[flag] += 1;
    }
    scoreValues.confidence.push(observation.confidence);
    scoreValues.patience.push(observation.patience);
    scoreValues.pressure.push(observation.pressure);
    scoreValues.focus.push(observation.focus);
  }

  return {
    positions: positionCount,
    phaseCounts,
    flagYesCounts,
    flagNoCounts,
    flagUnknownCounts,
    mentalStateCounts,
    postTradeEmotionCounts,
    scores: {
      confidence: scoreSummary(scoreValues.confidence),
      patience: scoreSummary(scoreValues.patience),
      pressure: scoreSummary(scoreValues.pressure),
      focus: scoreSummary(scoreValues.focus),
    },
  };
}

export function emptyBehaviourSummary(): BehaviourSummary {
  return summarisePsychology([], 0);
}

export function behaviourFlagLabelKey(flag: BehaviourFlag): string {
  return `psychology.flags.${flag}`;
}
