import test from 'node:test';
import assert from 'node:assert/strict';
import { sicknessDuration } from '../dist/modules/absences/absences.domain.js';
test('Gleicher erster und letzter Krankheitstag zählt als ein Kalendertag', () => {
  assert.equal(sicknessDuration('2026-11-23', '2026-11-23', '2026-11-23'), 1);
});
test('Wochenenden und Feiertage zählen zur gemeldeten Dauer', () => {
  assert.equal(sicknessDuration('2026-11-20', '2026-11-23', '2026-11-23'), 4);
  assert.equal(sicknessDuration('2026-12-24', '2026-12-26', '2026-11-23'), 3);
});
test('Jahreswechsel, Schaltjahr und Zeitumstellung ändern die Kalendertagszählung nicht', () => {
  assert.equal(sicknessDuration('2026-12-31', '2027-01-02', '2026-11-23'), 3);
  assert.equal(sicknessDuration('2028-02-28', '2028-03-01', '2026-11-23'), 3);
  assert.equal(sicknessDuration('2026-03-28', '2026-03-30', '2026-11-23'), 3);
});
test('Offenes Ende zählt einschließlich heute, ein zukünftiger Beginn bisher null Tage', () => {
  assert.equal(sicknessDuration('2026-11-23', null, '2026-11-23'), 1);
  assert.equal(sicknessDuration('2026-11-21', null, '2026-11-23'), 3);
  assert.equal(sicknessDuration('2026-11-24', null, '2026-11-23'), 0);
});
