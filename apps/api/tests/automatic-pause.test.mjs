import assert from 'node:assert/strict';
import test from 'node:test';
import {
  automaticPauseMs,
  automaticSnapshot,
  allocatedAutomaticPause,
} from '../dist/time/automatic-pause.js';
const minute = 60000;
test('Direkter Firmenabzug berücksichtigt die Grenzen 6 und 9 Stunden', () => {
  for (const [duration, deduction] of [
    [0, 0],
    [360, 0],
    [361, 30],
    [540, 30],
    [541, 45],
    [720, 45],
  ])
    assert.equal(automaticPauseMs(duration * minute), deduction * minute);
  assert.throws(() => automaticPauseMs(-1), RangeError);
});
test('Projektanteile ergeben zusammen exakt den Abzug der Buchung', () => {
  const total = 481 * minute;
  const deduction = 30 * minute;
  const boundaries = [0, 71 * minute, 218 * minute, total];
  let sum = 0;
  for (let i = 1; i < boundaries.length; i++)
    sum += allocatedAutomaticPause(boundaries[i - 1], boundaries[i], total, deduction);
  assert.equal(sum, deduction);
  assert.equal(allocatedAutomaticPause(0, 0, 0, deduction), 0);
});
test('Alte Pausenpläne werden nicht als neue Abzüge interpretiert', () => {
  assert.equal(automaticSnapshot([{ startMs: 0, endMs: 1000, state: 'planned' }]), null);
  assert.equal(automaticSnapshot(null), null);
  assert.equal(
    automaticSnapshot([{ rule: 'duration-v1', deductionMs: 30 * minute }]).deductionMs,
    30 * minute,
  );
  assert.equal(automaticSnapshot([{ rule: 'duration-v1', deductionMs: -10 }]).deductionMs, 0);
});
