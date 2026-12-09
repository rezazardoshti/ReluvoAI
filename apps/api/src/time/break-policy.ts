export interface TimeInterval {
  startMs: number;
  endMs: number;
}

export interface PauseInterval extends TimeInterval {
  state: 'planned' | 'recorded' | 'confirmed';
}

export interface PauseWindow {
  offsetMinutes: number;
  durationMinutes: number;
}

const minute = 60_000;
const sixHours = 360 * minute;
const nineHours = 540 * minute;
const shortestBreak = 15 * minute;

/** Standard thresholds under § 4 ArbZG. Use working time excluding actual qualifying breaks. */
export function requiredBreakMs(workingMs: number): number {
  if (!Number.isSafeInteger(workingMs) || workingMs < 0)
    throw new RangeError('Ungültige Arbeitsdauer.');
  if (workingMs > nineHours) return 45 * minute;
  if (workingMs > sixHours) return 30 * minute;
  return 0;
}

function chronological<T extends TimeInterval>(input: readonly T[]): T[] {
  const ordered = [...input];
  for (const interval of ordered) {
    if (
      !Number.isSafeInteger(interval.startMs) ||
      !Number.isSafeInteger(interval.endMs) ||
      interval.endMs <= interval.startMs ||
      !Number.isSafeInteger(interval.endMs - interval.startMs)
    )
      throw new RangeError('Ungültiges Zeitintervall.');
  }
  ordered.sort((a, b) => a.startMs - b.startMs);
  for (let i = 1; i < ordered.length; i++)
    if (ordered[i]!.startMs < ordered[i - 1]!.endMs)
      throw new RangeError('Zeitintervalle überschneiden sich.');
  return ordered;
}

function joined(input: readonly TimeInterval[]): TimeInterval[] {
  const result: TimeInterval[] = [];
  for (const interval of chronological(input)) {
    const last = result.at(-1);
    if (last && last.endMs === interval.startMs) last.endMs = interval.endMs;
    else result.push({ startMs: interval.startMs, endMs: interval.endMs });
  }
  return result;
}

/**
 * Evaluate all recorded work windows in one workday together.
 * Adjacent project segments remain one window. An unrecorded gap does not prove a rest break.
 * Planned intervals are not deducted. Short interruptions do not count as statutory breaks.
 */
export function assessBreaks(
  workWindows: readonly TimeInterval[],
  pauses: readonly PauseInterval[],
) {
  const windows = joined(workWindows);
  const actual = joined(pauses.filter((pause) => pause.state !== 'planned'));
  let index = 0;
  let presenceMs = 0;
  let actualBreakMs = 0;
  let shortInterruptionMs = 0;
  let boundaryInterruptionMs = 0;
  let currentWorkMs = 0;
  let longestWorkMs = 0;

  for (const window of windows) {
    presenceMs += window.endMs - window.startMs;
    let position = window.startMs;
    while (actual[index] && actual[index]!.startMs < window.endMs) {
      const pause = actual[index++]!;
      if (pause.startMs < window.startMs || pause.endMs > window.endMs)
        throw new RangeError('Eine Pause liegt außerhalb eines Arbeitsintervalls.');
      const duration = pause.endMs - pause.startMs;
      if (pause.startMs === window.startMs || pause.endMs === window.endMs) {
        boundaryInterruptionMs += duration;
        continue;
      }
      if (duration < shortestBreak) {
        shortInterruptionMs += duration;
        continue;
      }
      currentWorkMs += pause.startMs - position;
      longestWorkMs = Math.max(longestWorkMs, currentWorkMs);
      currentWorkMs = 0;
      actualBreakMs += duration;
      position = pause.endMs;
    }
    currentWorkMs += window.endMs - position;
    longestWorkMs = Math.max(longestWorkMs, currentWorkMs);
  }
  if (index !== actual.length)
    throw new RangeError('Eine Pause liegt außerhalb eines Arbeitsintervalls.');

  const workingMs = presenceMs - actualBreakMs;
  const minimumBreakMs = requiredBreakMs(workingMs);
  return {
    presenceMs,
    workingMs,
    actualBreakMs,
    minimumBreakMs,
    missingBreakMs: Math.max(0, minimumBreakMs - actualBreakMs),
    longestWorkMs,
    exceedsSixHours: longestWorkMs > sixHours,
    shortInterruptionMs,
    boundaryInterruptionMs,
    hasUnconfirmedPlan: pauses.some((pause) => pause.state === 'planned'),
  };
}

/** Build an advance schedule. Returned breaks remain proposals until actually confirmed. */
export function planBreaks(
  shiftStartMs: number,
  plannedWorkMs: number,
  windows: readonly PauseWindow[],
): PauseInterval[] {
  requiredBreakMs(plannedWorkMs);
  if (!Number.isSafeInteger(shiftStartMs) || plannedWorkMs === 0)
    throw new RangeError('Ungültiger geplanter Arbeitszeitraum.');
  const proposals = chronological(
    windows.map(({ offsetMinutes, durationMinutes }): PauseInterval => {
      if (
        !Number.isSafeInteger(offsetMinutes) ||
        !Number.isSafeInteger(durationMinutes) ||
        offsetMinutes <= 0 ||
        durationMinutes < 15
      )
        throw new RangeError('Ein Pausenfenster ist ungültig.');
      const startMs = shiftStartMs + offsetMinutes * minute;
      return { startMs, endMs: startMs + durationMinutes * minute, state: 'planned' };
    }),
  );
  const totalPlannedBreakMs = proposals.reduce((sum, item) => sum + item.endMs - item.startMs, 0);
  const endMs = shiftStartMs + plannedWorkMs + totalPlannedBreakMs;
  // This projection checks the schedule only. The returned intervals are still planned.
  const projected = assessBreaks(
    [{ startMs: shiftStartMs, endMs }],
    proposals.map((pause) => ({ ...pause, state: 'confirmed' })),
  );
  if (projected.missingBreakMs || projected.exceedsSixHours || projected.boundaryInterruptionMs)
    throw new RangeError('Pausenfenster reichen für die geplante Arbeitszeit nicht aus.');
  return proposals;
}
