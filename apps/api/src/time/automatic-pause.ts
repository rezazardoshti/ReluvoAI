export const automaticPauseRule = 'duration-v1';

export function automaticPauseMs(presenceMs: number) {
  if (!Number.isFinite(presenceMs) || presenceMs < 0) throw new RangeError('Ungültige Zeitspanne.');
  return presenceMs > 9 * 3600000 ? 45 * 60000 : presenceMs > 6 * 3600000 ? 30 * 60000 : 0;
}

export function automaticSnapshot(snapshot: unknown): { rule: string; deductionMs: number } | null {
  if (!Array.isArray(snapshot)) return null;
  const value = snapshot.find(
    (item) => item && typeof item === 'object' && item.rule === automaticPauseRule,
  );
  if (!value) return null;
  const deductionMs =
    typeof value.deductionMs === 'number' &&
    Number.isFinite(value.deductionMs) &&
    value.deductionMs >= 0
      ? value.deductionMs
      : 0;
  return { rule: automaticPauseRule, deductionMs };
}

/** Proportional allocation using cumulative rounding keeps segment and booking totals identical. */
export function allocatedAutomaticPause(
  start: number,
  end: number,
  total: number,
  deduction: number,
) {
  if (total <= 0) return 0;
  return Math.floor((end / total) * deduction) - Math.floor((start / total) * deduction);
}
