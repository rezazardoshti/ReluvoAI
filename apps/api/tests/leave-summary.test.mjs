import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveYearSummary, leaveRequestDayCount } from '../dist/modules/absences/leave-summary.js';
const source = (requests = []) => ({
  employeeId: 'person',
  employeeName: 'Test',
  contracts: [{ annual_leave_days: 30, valid_from: '2020-01-01', valid_until: null }],
  account: null,
  calendars: [{ name: 'Firmenfeiertage', holidays: [{ date: '2026-11-24' }] }],
  requests,
  credits: [],
});
const request = (status = 'approved', more = {}) => ({
  id: 'leave',
  status,
  start_date: '2026-11-23',
  end_date: '2026-11-29',
  firstPart: 'full',
  lastPart: 'full',
  selectedDays: [],
  ...more,
});
test('Ohne bestätigte Firmenfeiertage bleiben Genehmigungen und der vorläufige Rest sichtbar', () => {
  const s = source([request()]);
  s.calendars = [];
  const summary = leaveYearSummary(s, 2026, '2026-11-23');
  assert.equal(summary.entitlement, 30);
  assert.equal(summary.ready, false);
  assert.equal(summary.approved, 5);
  assert.equal(summary.pending, 0);
  assert.equal(summary.remaining, 25);
  assert.equal(summary.provisional, true);
});
test('Bestätigter Feiertag und Wochenende werden nicht abgezogen; offene Anträge reservieren nicht', () => {
  const s = source([
    request(),
    request('pending', { id: 'pending', start_date: '2026-12-07', end_date: '2026-12-08' }),
    request('rejected'),
    request('cancelled'),
  ]);
  const summary = leaveYearSummary(s, 2026, '2026-11-23');
  assert.equal(summary.approved, 4);
  assert.equal(summary.pending, 2);
  assert.equal(summary.remaining, 26);
  assert.equal(summary.ready, true);
});
test('Feiertagskorrektur und geänderte Entscheidung werden ohne Doppelabzug neu berechnet', () => {
  const s = source([request()]);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 26);
  s.calendars[0].holidays.push({ date: '2026-11-25' });
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 27);
  s.requests[0].status = 'cancellation_requested';
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 27);
  s.requests[0].status = 'rejected';
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 30);
});
test('Jahreswechsel und halbe Tage werden pro Kalenderjahr exakt zugeordnet', () => {
  const s = source([
    request('approved', {
      start_date: '2026-12-31',
      end_date: '2027-01-04',
      firstPart: 'am',
      lastPart: 'pm',
    }),
  ]);
  s.calendars[0].holidays.push({ date: '2027-01-01' });
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 0.5);
  assert.equal(leaveYearSummary(s, 2027, '2027-01-05').approved, 0.5);
});
test('Bestätigte Krankheit-Gutschrift gibt Tage zurück; unbekannter Vertragsanspruch wird nicht erfunden', () => {
  const s = source([request()]);
  s.credits = [{ request_id: 'leave', day: '2026-11-23', units: 2 }];
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 3);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 27);
  s.contracts[0].annual_leave_days = null;
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, null);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 3);
});
test('Arbeitswochentage, variable Auswahl und Überträge bleiben berücksichtigt', () => {
  const s = source([request()]);
  s.account = {
    working_weekdays: [1],
    carryover_days: 4,
    opening_used_days: 1,
    adjustment_days: 0,
    carryover_until: '2026-12-31',
  };
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 1);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 32);
  s.account.working_weekdays = [];
  s.requests[0].selectedDays = [{ day: '2026-11-28', part: 'am' }];
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 0.5);
});
test('Widersprüchliche Vertragsansprüche ergeben keinen scheinbar sicheren Resturlaub', () => {
  const s = source([request()]);
  s.contracts.push({ annual_leave_days: 24, valid_from: '2026-07-01', valid_until: null });
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').entitlement, null);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, null);
});

test('23.11.2026 bis 23.11.2026 zählt inklusive als ein ganzer Urlaubstag', () => {
  const r = request('approved', { start_date: '2026-11-23', end_date: '2026-11-23' });
  const s = source([r]);
  assert.equal(leaveRequestDayCount(s, r, 2026), 1);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 1);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 29);
  r.status = 'pending';
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').pending, 1);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').remaining, 30);
  r.status = 'rejected';
  assert.equal(leaveRequestDayCount(s, r, 2026), 1);
  assert.equal(leaveYearSummary(s, 2026, '2026-11-23').approved, 0);
  r.status = 'approved';
  r.firstPart = 'am';
  assert.equal(leaveRequestDayCount(s, r, 2026), 0.5);
  s.calendars[0].holidays.push({ date: '2026-11-23' });
  assert.equal(leaveRequestDayCount(s, r, 2026), 0);
});
