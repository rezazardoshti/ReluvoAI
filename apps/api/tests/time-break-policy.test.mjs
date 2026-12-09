import assert from 'node:assert/strict';
import test from 'node:test';
import { assessBreaks, planBreaks, requiredBreakMs } from '../dist/time/break-policy.js';

const m = 60_000;
const span = (start, end) => ({ startMs: start * m, endMs: end * m });
const pause = (start, end, state = 'recorded') => ({ ...span(start, end), state });

test('Standard-Ruhepausen wechseln erst oberhalb von sechs und neun Netto-Stunden', () => {
  assert.equal(requiredBreakMs(360 * m), 0);
  assert.equal(requiredBreakMs(360 * m + 1), 30 * m);
  assert.equal(requiredBreakMs(540 * m), 30 * m);
  assert.equal(requiredBreakMs(540 * m + 1), 45 * m);
  assert.throws(() => requiredBreakMs(-1), RangeError);
});

test('Geplante Pausen werden erst nach Bestätigung berücksichtigt', () => {
  const planned = assessBreaks([span(0, 510)], [pause(240, 270, 'planned')]);
  assert.equal(planned.workingMs, 510 * m);
  assert.equal(planned.actualBreakMs, 0);
  assert.equal(planned.hasUnconfirmedPlan, true);
  const confirmed = assessBreaks([span(0, 510)], [pause(240, 270, 'confirmed')]);
  assert.equal(confirmed.workingMs, 480 * m);
  assert.equal(confirmed.actualBreakMs, 30 * m);
  assert.equal(confirmed.missingBreakMs, 0);
  assert.equal(confirmed.exceedsSixHours, false);
});

test('Die Automatik schlägt zulässige Fenster vor und erkennt einen unzureichenden Plan', () => {
  const first = { offsetMinutes: 240, durationMinutes: 30 };
  const second = { offsetMinutes: 480, durationMinutes: 15 };
  assert.deepEqual(planBreaks(0, 480 * m, [first]), [pause(240, 270, 'planned')]);
  assert.deepEqual(planBreaks(0, 600 * m, [second, first]), [
    pause(240, 270, 'planned'),
    pause(480, 495, 'planned'),
  ]);
  assert.throws(() => planBreaks(0, 600 * m, [first]), RangeError);
  assert.throws(
    () => planBreaks(0, 480 * m, [{ offsetMinutes: 370, durationMinutes: 30 }]),
    RangeError,
  );
});

test('Ein Projektwechsel setzt den Zähler nicht zurück und eine späte Pause heilt ihn nicht', () => {
  const result = assessBreaks([span(0, 180), span(180, 510)], [pause(370, 400)]);
  assert.equal(result.workingMs, 480 * m);
  assert.equal(result.missingBreakMs, 0);
  assert.equal(result.longestWorkMs, 370 * m);
  assert.equal(result.exceedsSixHours, true);
});

test('Zwei Pausen zu je 15 Minuten zählen, kürzere Unterbrechungen nicht', () => {
  const result = assessBreaks(
    [span(0, 510)],
    [pause(180, 195), pause(250, 260), pause(340, 355, 'confirmed')],
  );
  assert.equal(result.actualBreakMs, 30 * m);
  assert.equal(result.shortInterruptionMs, 10 * m);
  assert.equal(result.exceedsSixHours, false);
  assert.equal(result.workingMs, 480 * m);
});

test('Unmittelbar zusammenhängende Pausenteile zählen gemeinsam, Randpausen werden markiert', () => {
  const result = assessBreaks(
    [span(0, 510)],
    [pause(0, 30), pause(240, 250), pause(250, 270, 'confirmed')],
  );
  assert.equal(result.actualBreakMs, 30 * m);
  assert.equal(result.boundaryInterruptionMs, 30 * m);
});

test('Schichtübergreifende Zeitrechnung nutzt Zeitpunkte und erkennt unzulässige Intervalle', () => {
  const start = Date.parse('2026-10-25T00:30:00+02:00');
  const end = Date.parse('2026-10-25T07:30:00+01:00');
  const result = assessBreaks(
    [{ startMs: start, endMs: end }],
    [{ startMs: start + 240 * m, endMs: start + 270 * m, state: 'recorded' }],
  );
  assert.equal(result.presenceMs, 480 * m);
  assert.equal(result.workingMs, 450 * m);
  assert.throws(() => assessBreaks([span(0, 60)], [pause(50, 75)]), RangeError);
  assert.throws(() => assessBreaks([span(0, 60), span(45, 120)], []), RangeError);
  assert.throws(() => assessBreaks([span(0, 60)], [pause(15, 40), pause(30, 45)]), RangeError);
});
