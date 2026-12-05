export interface SpecWindow {
  validFromUtc: string;
  validToUtc: string | null;
}

/**
 * Selects the contract specification that was effective at a point in time.
 *
 * The most recent window that contains the instant wins. If no window contains it,
 * the earliest future window is used for instants before all specs, and the latest
 * window is used for instants after all specs. This keeps historical P/L and R
 * calculations stable when a specification is later revised.
 */
export function pickSpecAt<T extends SpecWindow>(specs: readonly T[], atUtc: string): T | null {
  if (specs.length === 0) return null;
  const at = Date.parse(atUtc);
  const instant = Number.isFinite(at) ? at : Date.now();
  const active = specs
    .filter((spec) => {
      const from = Date.parse(spec.validFromUtc);
      const to = spec.validToUtc ? Date.parse(spec.validToUtc) : Number.POSITIVE_INFINITY;
      return from <= instant && to > instant;
    })
    .sort((left, right) => Date.parse(right.validFromUtc) - Date.parse(left.validFromUtc));
  if (active[0]) return active[0];
  const ascending = [...specs].sort(
    (left, right) => Date.parse(left.validFromUtc) - Date.parse(right.validFromUtc),
  );
  if (instant < Date.parse(ascending[0]!.validFromUtc)) return ascending[0]!;
  return ascending[ascending.length - 1]!;
}
