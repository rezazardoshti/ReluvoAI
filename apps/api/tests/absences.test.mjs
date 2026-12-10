import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import pg from 'pg';
import { AbsencesService } from '../dist/modules/absences/absences.service.js';
import { calculateLeaveBalance } from '../dist/modules/absences/absences.domain.js';
const hash = (s) => createHash('sha256').update(s).digest('hex');
test('Urlaub wird exakt in halben Tagen und mit Übertragsfrist verrechnet', () => {
  const a = {
    entitlement_days: 30,
    carryover_days: 4,
    opening_used_days: 1,
    adjustment_days: 0,
    carryover_until: '2027-03-31',
  };
  const b = calculateLeaveBalance(
    a,
    [
      { day: '2027-02-01', units: 1, status: 'approved' },
      { day: '2027-06-01', units: 4, status: 'pending' },
    ],
    '2027-06-10',
  );
  assert.equal(b.used, 1.5);
  assert.equal(b.reserved, 2);
  assert.equal(b.expired, 2.5);
  assert.equal(b.available, 28);
  assert.equal(b.valid, true);
  assert.equal(
    calculateLeaveBalance({ ...a, entitlement_days: 0, carryover_days: 0 }, [], '2027-01-01').valid,
    false,
  );
});
test('Support bekommt keine fachlichen Schreib- oder Detailaktionen', async () => {
  const db = { transaction: (fn) => fn({}) },
    service = new AbsencesService(db, {}, {}),
    access = { role: 'platform', company: randomUUID(), cookie: undefined };
  await assert.rejects(service.save(access, {}), (e) => e.getStatus?.() === 403);
  assert.throws(
    () => service.saveCalendar(access, {}),
    (e) => e.getStatus?.() === 403,
  );
  assert.throws(
    () => service.saveAccount(access, {}),
    (e) => e.getStatus?.() === 403,
  );
  assert.throws(
    () => service.detail(access, randomUUID()),
    (e) => e.getStatus?.() === 403,
  );
});
test(
  'Abwesenheiten: tatsächliche Rollenrechte, Konten, Anträge und Krankheit ohne bleibende Testdaten',
  {
    skip: process.env.ABSENCE_ROLLBACK_TEST !== '1',
    timeout: 180000,
  },
  async () => {
    const c = new pg.Client({
      connectionString: process.env.MIGRATION_DATABASE_URL,
      connectionTimeoutMillis: 10000,
    });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query("SET LOCAL statement_timeout='15s'");
      const company = (
        await c.query("SELECT id FROM companies WHERE status='active' ORDER BY id LIMIT 1")
      ).rows[0]?.id;
      assert.ok(company);
      const admin = randomUUID(),
        token = randomBytes(32).toString('hex');
      await c.query(
        "INSERT INTO users(id,email,password_hash,first_name,last_name,email_verified_at) VALUES($1,$2,'fixture','Prüfung','Admin',now())",
        [admin, admin + '@example.invalid'],
      );
      await c.query(
        "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'ADMIN','active')",
        [randomUUID(), company, admin],
      );
      await c.query('INSERT INTO platform_admins(user_id) VALUES($1)', [admin]);
      await c.query(
        "INSERT INTO platform_sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
        [randomUUID(), admin, hash(token)],
      );
      const people = [];
      for (const name of ['Eigener', 'Anderer']) {
        const uid = randomUUID(),
          member = randomUUID(),
          employee = randomUUID();
        await c.query("INSERT INTO users(id,first_name,last_name) VALUES($1,$2,'Rollback')", [
          uid,
          name,
        ]);
        await c.query(
          "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
          [member, company, uid],
        );
        await c.query(
          "INSERT INTO employees(id,company_id,user_id,membership_id,first_name,last_name,creation_key,created_by_user_id,status) VALUES($1,$2,$3,$4,$5,'Rollback',$6,$7,'active')",
          [employee, company, uid, member, name, randomUUID(), admin],
        );
        await c.query(
          "INSERT INTO employment_contracts(id,company_id,employee_id,valid_from,employment_type,hours_basis,target_minutes,created_by_user_id,annual_leave_days) VALUES($1,$2,$3,'2026-01-01','full_time','week',2400,$4,30)",
          [randomUUID(), company, employee, admin],
        );
        people.push({ uid, employee });
      }
      await c.query('SET LOCAL ROLE reluvo_app');
      const scopes = [
        'app.absence_company',
        'app.absence_mobile_company',
        'app.absence_support_company',
        'app.company_purge_id',
        'app.employee_id',
        'app.staff_company',
        'app.mobile_company',
        'app.user_id',
      ];
      async function scope(user, platform = false) {
        for (const key of scopes) await c.query("SELECT set_config($1,'',true)", [key]);
        await c.query(
          "SELECT set_config('app.user_id',$1,true),set_config('app.platform_admin',$2,true)",
          [user, String(platform)],
        );
      }
      const db = {
        async transaction(fn) {
          await c.query('SAVEPOINT absence_action');
          try {
            const x = await fn(c);
            await c.query('RELEASE SAVEPOINT absence_action');
            return x;
          } catch (e) {
            await c.query('ROLLBACK TO SAVEPOINT absence_action');
            await c.query('RELEASE SAVEPOINT absence_action');
            throw e;
          }
        },
      };
      const companies = {
        async activeCompanyAdmin(client, cookie, firm) {
          assert.equal(firm, company);
          assert.equal(cookie, 'company');
          await scope(admin);
          await c.query("SELECT set_config('app.company_id',$1,true)", [company]);
          return { u: { id: admin } };
        },
        async platformCompany(client, cookie, firm) {
          assert.equal(firm, company);
          assert.equal(cookie, 'reluvo_platform=' + token);
          await scope(admin, true);
          return { actorId: admin };
        },
      };
      const mobile = {
        async mobile(client, t) {
          const p = people[Number(t)];
          assert.ok(p);
          await scope(p.uid);
          await c.query(
            "SELECT set_config('app.employee_id',$1,true),set_config('app.mobile_company',$2,true)",
            [p.employee, company],
          );
          return { id: p.uid, employee: p.employee, company };
        },
      };
      const service = new AbsencesService(db, companies, mobile),
        a = { role: 'company', company, cookie: 'company' },
        own = { role: 'employee', token: '0' },
        other = { role: 'employee', token: '1' },
        support = { role: 'platform', company, cookie: 'reluvo_platform=' + token };
      const fail = (fn, status) => assert.rejects(fn, (e) => e.getStatus?.() === status);
      const notReady = await service.leaveOverview(own, {
        year: 2030,
        employeeId: people[1].employee,
      });
      assert.equal(notReady.items.length, 1);
      assert.equal(
        notReady.items[0].employeeId,
        people[0].employee,
        'Mobile Übersichten ignorieren fremde Mitarbeiterzuordnungen.',
      );
      assert.equal(notReady.items[0].summary.entitlement, 30);
      assert.equal(notReady.items[0].summary.ready, false);
      assert.equal(
        notReady.items[0].summary.remaining,
        null,
        'Keine Schätzwerte vor Bestätigung der Firmenfeiertage.',
      );
      const simpleDraft = {
        kind: 'leave',
        start_date: '2029-12-31',
        end_date: '2030-01-02',
        firstPart: 'full',
        lastPart: 'pm',
        note: 'Einfacher Jahreswechsel',
        requestId: randomUUID(),
      };
      const direct = await service.save(own, simpleDraft);
      assert.equal((await service.save(own, simpleDraft)).id, direct.id);
      let directDetail = await service.detail(own, direct.id);
      assert.equal(directDetail.item.status, 'pending');
      assert.equal(directDetail.item.lastPart, 'pm');
      assert.equal(directDetail.days.length, 0);
      assert.equal(
        (await service.view(a, { year: 2030 })).items.find((x) => x.id === direct.id)?.status,
        'pending',
      );
      assert.equal(
        (await service.view(own, { year: 2030 })).items.find((x) => x.id === direct.id)?.days,
        null,
        'Ein unbekannter Urlaubsabzug ist nicht null Tage.',
      );
      await fail(() => service.save(own, { ...simpleDraft, requestId: randomUUID() }), 409);
      await fail(() => service.detail(other, direct.id), 404);
      await fail(
        () =>
          service.transition(own, direct.id, {
            action: 'approve',
            version: directDetail.item.version,
          }),
        403,
      );
      await service.save(
        own,
        {
          ...simpleDraft,
          note: 'Nachricht geändert',
          reason: 'Ergänzung',
          version: directDetail.item.version,
        },
        direct.id,
      );
      directDetail = await service.detail(own, direct.id);
      assert.equal(directDetail.item.note, 'Nachricht geändert');
      await service.save(
        own,
        {
          ...simpleDraft,
          note: 'Erneut geändert',
          reason: 'Zweite Ergänzung',
          version: directDetail.item.version,
        },
        direct.id,
      );
      directDetail = await service.detail(own, direct.id);
      assert.equal(directDetail.item.note, 'Erneut geändert');
      await fail(() => service.transition(a, direct.id, { action: 'approve', version: 1 }), 409);
      await service.transition(a, direct.id, {
        action: 'approve',
        version: directDetail.item.version,
      });
      assert.equal((await service.detail(own, direct.id)).item.status, 'approved');
      assert.equal(
        (await service.view(a, { year: 2030 })).items.find((x) => x.id === direct.id)?.status,
        'approved',
      );
      const denied = await service.save(own, {
        kind: 'leave',
        start_date: '2030-02-04',
        end_date: '2030-02-04',
        requestId: randomUUID(),
      });
      await service.transition(a, denied.id, {
        action: 'reject',
        version: denied.version,
        reason: 'Team bereits verplant',
      });
      assert.equal((await service.detail(own, denied.id)).item.status, 'rejected');
      assert.equal(
        (await service.detail(own, denied.id)).item.decision_reason,
        'Team bereits verplant',
      );
      // Repeated admin corrections stay editable after a decision and preserve that decision.
      for (const date of ['2030-02-05', '2030-02-06']) {
        const before = (await service.detail(a, denied.id)).item;
        await service.save(
          a,
          {
            ...before,
            employeeId: people[0].employee,
            start_date: date,
            end_date: date,
            note: 'Korrigiert am ' + date,
            reason: 'Datum berichtigt',
            version: before.version,
          },
          denied.id,
        );
        const after = (await service.detail(own, denied.id)).item;
        assert.equal(after.status, 'rejected');
        assert.equal(after.start_date, date);
        assert.equal(after.decision_reason, 'Team bereits verplant');
      }
      await service.transition(a, denied.id, {
        action: 'approve',
        version: (await service.detail(a, denied.id)).item.version,
      });
      for (const note of [
        'Erste Korrektur nach Genehmigung',
        'Zweite Korrektur nach Genehmigung',
      ]) {
        const before = (await service.detail(a, denied.id)).item;
        await service.save(
          a,
          {
            ...before,
            employeeId: people[0].employee,
            note,
            reason: 'Nachricht berichtigt',
            version: before.version,
          },
          denied.id,
        );
        const after = (await service.detail(own, denied.id)).item;
        assert.equal(after.status, 'approved');
        assert.equal(after.note, note);
      }
      const decided = (await service.detail(own, denied.id)).item;
      await fail(
        () =>
          service.save(own, { ...decided, note: 'Nicht erlaubt', reason: 'Versuch' }, denied.id),
        409,
      );
      await service.transition(a, denied.id, {
        action: 'reject',
        version: decided.version,
        reason: 'Neue Rückmeldung der Firma',
      });
      for (const who of [a, own]) {
        const listed = (await service.view(who, { year: 2030 })).items.find(
          (x) => x.id === denied.id,
        );
        assert.equal(listed.status, 'rejected');
        assert.equal(listed.decision_reason, 'Neue Rückmeldung der Firma');
        assert.equal(listed.note, 'Zweite Korrektur nach Genehmigung');
      }
      const half = await service.save(own, {
        kind: 'leave',
        start_date: '2030-03-04',
        end_date: '2030-03-04',
        firstPart: 'am',
        requestId: randomUUID(),
      });
      await service.save(own, {
        kind: 'leave',
        start_date: '2030-03-04',
        end_date: '2030-03-04',
        firstPart: 'pm',
        requestId: randomUUID(),
      });
      await fail(
        () =>
          service.save(own, {
            kind: 'leave',
            start_date: '2030-03-04',
            end_date: '2030-03-04',
            firstPart: 'am',
            requestId: randomUUID(),
          }),
        409,
      );
      assert.equal((await service.detail(own, half.id)).item.firstPart, 'am');
      const delegatedSimple = await service.save(a, {
        kind: 'leave',
        employeeId: people[0].employee,
        start_date: '2030-04-04',
        end_date: '2030-04-04',
        requestId: randomUUID(),
      });
      assert.equal((await service.detail(own, delegatedSimple.id)).item.status, 'pending');
      const calendar = await service.saveCalendar(a, {
        name: 'Rollback ' + randomUUID(),
        year: 2027,
        holidays: [{ date: '2027-01-01', name: 'Neujahr' }],
        confirmed: true,
      });
      const nextCalendar = await service.saveCalendar(a, {
        name: 'Rollback ' + randomUUID(),
        year: 2028,
        holidays: [],
        confirmed: true,
      });
      const accountBody = (employee, year, cal, days = 30) => ({
        employeeId: employee,
        year,
        calendar_id: cal,
        working_weekdays: [1, 2, 3, 4, 5],
        entitlement_days: days,
        carryover_days: 0,
        opening_used_days: 0,
        adjustment_days: 0,
        carryover_until: '',
        confirmed: true,
        reason: 'Bestätigter Testvertrag',
      });
      const account = await service.saveAccount(
        a,
        accountBody(people[0].employee, 2027, calendar.id),
      );
      await service.saveAccount(a, accountBody(people[0].employee, 2028, nextCalendar.id));
      await service.saveAccount(a, accountBody(people[1].employee, 2027, calendar.id, 1));
      const draft = (kind, start, end) => ({
        kind,
        start_date: start,
        end_date: end,
        note: 'Zurückgerollte Prüfung',
        firstPart: 'full',
        lastPart: 'full',
      });
      const leave = { ...draft('leave', '2027-01-01', '2027-01-05'), requestId: randomUUID() };
      assert.equal(
        (await service.preview(own, leave)).total,
        2,
        'Feiertag und Wochenende werden nicht abgezogen.',
      );
      const r = await service.save(own, leave);
      assert.equal((await service.save(own, leave)).id, r.id);
      await fail(() => service.save(own, { ...leave, note: 'Anderer Inhalt' }), 409);
      await fail(() => service.save(own, { ...leave, requestId: randomUUID() }), 409);
      let state = await service.view(own, { year: 2027 });
      assert.equal(state.accounts[0].balance.reserved, 2);
      assert.equal(state.accounts[0].balance.available, 28);
      assert.equal((await service.view(other, { year: 2027 })).items.length, 0);
      await fail(() => service.detail(other, r.id), 404);
      const act = async (who, id, action, extra = {}) =>
        service.transition(who, id, {
          version: (await service.detail(who, id)).item.version,
          action,
          ...extra,
        });
      await fail(() => act(own, r.id, 'approve'), 403);
      await service.view(own, { year: 2027 });
      await assert.rejects(
        db.transaction(() =>
          c.query("UPDATE absence_requests SET status='approved',version=version+1 WHERE id=$1", [
            r.id,
          ]),
        ),
        (error) => error.code === '42501',
      );
      await act(a, r.id, 'approve');
      state = await service.view(own, { year: 2027 });
      assert.equal(state.items[0].status, 'approved');
      assert.equal(state.accounts[0].balance.used, 2);
      await act(own, r.id, 'cancel_request', { reason: 'Bitte stornieren' });
      assert.equal((await service.view(own, { year: 2027 })).accounts[0].balance.used, 2);
      await act(a, r.id, 'keep', { reason: 'Genehmigung bleibt bestehen' });
      const rejected = await service.save(own, {
        ...draft('leave', '2027-01-06', '2027-01-06'),
        requestId: randomUUID(),
      });
      await fail(() => act(a, rejected.id, 'reject'), 400);
      await act(a, rejected.id, 'reject', { reason: 'Betrieblicher Grund' });
      assert.equal(
        (await service.detail(own, rejected.id)).item.decision_reason,
        'Betrieblicher Grund',
      );
      const am = await service.save(own, {
        ...draft('leave', '2027-01-07', '2027-01-07'),
        firstPart: 'am',
        requestId: randomUUID(),
      });
      const pm = await service.save(own, {
        ...draft('leave', '2027-01-07', '2027-01-07'),
        firstPart: 'pm',
        requestId: randomUUID(),
      });
      assert.ok(am.id && pm.id);
      const amVersion = (await service.detail(own, am.id)).item.version;
      await service.save(
        own,
        {
          ...draft('leave', '2027-01-07', '2027-01-07'),
          firstPart: 'am',
          version: amVersion,
          reason: 'Nachricht korrigiert',
        },
        am.id,
      );
      await fail(
        () =>
          service.save(
            own,
            {
              ...draft('leave', '2027-01-07', '2027-01-07'),
              version: amVersion,
              reason: 'Veraltete Version',
            },
            am.id,
          ),
        409,
      );
      const beyondAccount = await service.save(other, {
        ...draft('leave', '2027-02-01', '2027-02-02'),
        requestId: randomUUID(),
      });
      assert.equal(
        (await service.detail(other, beyondAccount.id)).days.length,
        0,
        'Ein Antrag wird trotz unzureichendem Kontostand gesendet; es wird kein Tagesabzug erfunden.',
      );
      await act(a, beyondAccount.id, 'reject', { reason: 'Anspruch durch Firma geprüft' });
      const crossing = await service.preview(own, draft('leave', '2027-12-31', '2028-01-03'));
      assert.equal(crossing.total, 2);
      assert.equal(new Set(crossing.days.map((x) => x.day.slice(0, 4))).size, 2);
      await fail(
        () =>
          service.save(own, {
            ...draft('other', '2027-01-11', '2027-01-11'),
            note: '',
            requestId: randomUUID(),
          }),
        400,
      );
      const timed = await service.save(own, {
        ...draft('other', '2027-02-09', '2027-02-09'),
        start_time: '09:00',
        end_time: '10:00',
        requestId: randomUUID(),
      });
      const timedDetail = await service.detail(own, timed.id);
      assert.equal(timedDetail.item.start_time, '09:00');
      await service.save(
        own,
        {
          ...draft('other', '2027-02-09', '2027-02-09'),
          start_time: timedDetail.item.start_time,
          end_time: timedDetail.item.end_time,
          reason: 'Uhrzeit bestätigt',
          version: timedDetail.item.version,
        },
        timed.id,
      );
      await act(a, timed.id, 'approve', { paid: false });
      const sick = await service.save(own, {
        ...draft('sick', '2027-01-04', '2027-01-05'),
        requestId: randomUUID(),
      });
      await fail(() => act(a, sick.id, 'approve'), 409);
      await act(a, sick.id, 'acknowledge');
      await act(a, sick.id, 'proof', { proof_status: 'confirmed' });
      await act(a, sick.id, 'credit', { reason: 'Nachweis geprüft' });
      assert.equal((await service.view(own, { year: 2027 })).accounts[0].balance.used, 0);
      await fail(() => act(a, sick.id, 'credit', { reason: 'Doppelte Gutschrift' }), 409);
      await act(a, sick.id, 'undo_credit', { reason: 'Gutschrift wird korrigiert' });
      assert.equal((await service.view(own, { year: 2027 })).accounts[0].balance.used, 2);
      await act(own, sick.id, 'withdraw', { reason: 'Falsch gemeldet' });
      const ongoing = await service.save(other, {
        ...draft('sick', '2026-11-01', ''),
        requestId: randomUUID(),
      });
      assert.equal(
        (await service.detail(other, ongoing.id)).item.end_date,
        null,
        'Krankmeldung funktioniert ohne Urlaubskonto und ohne bekanntes Ende.',
      );
      const ownSickness = (await service.detail(other, ongoing.id)).item;
      const adminSickness = (await service.detail(a, ongoing.id)).item;
      const openActivity = (
        await service.view(support, { year: new Date().getFullYear() })
      ).items.find((x) => x.reference === ongoing.id);
      assert.ok(openActivity);
      assert.equal(ownSickness.sick_days, adminSickness.sick_days);
      assert.equal(
        openActivity.sick_days,
        ownSickness.sick_days,
        'Dauer offener Krankheit ist in allen drei Schichten gleich.',
      );
      assert.equal(openActivity.sick_days_ongoing, true);
      assert.equal(ownSickness.sick_days_ongoing, true);
      const openTotal = (await service.leaveOverview(other, { year: 2026 })).items[0].summary;
      assert.equal(openTotal.sickDays, ownSickness.sick_days);
      assert.equal(openTotal.sickOngoing, true);
      const ownSicknessList = (await service.view(other, { year: 2026, kind: 'sick' })).items.find(
        (x) => x.id === ongoing.id,
      );
      assert.equal(ownSicknessList.sick_days, ownSickness.sick_days);
      const singleSick = await service.save(other, {
        ...draft('sick', '2030-06-03', '2030-06-03'),
        requestId: randomUUID(),
      });
      assert.equal((await service.detail(other, singleSick.id)).item.sick_days, 1);
      assert.equal(
        (await service.view(a, { year: 2030, kind: 'sick' })).items.find(
          (x) => x.id === singleSick.id,
        ).sick_days,
        1,
      );
      const singleActivity = (
        await service.view(support, { year: new Date().getFullYear() })
      ).items.find((x) => x.reference === singleSick.id);
      assert.equal(singleActivity.sick_days, 1);
      assert.equal(singleActivity.sick_days_ongoing, false);
      assert.ok(
        !('note' in singleActivity) &&
          !('proof_status' in singleActivity) &&
          !('employee_id' in singleActivity),
      );
      await assert.rejects(
        db.transaction(() =>
          c.query('SELECT absence_support_events($1,$2,$3,$4,$5)', [
            hash('invalid-sick-scope'),
            company,
            new Date().getFullYear(),
            0,
            1,
          ]),
        ),
        (e) => e.code === '42501',
      );
      const overlappingSick = await service.save(other, {
        ...draft('sick', '2030-06-03', '2030-06-05'),
        requestId: randomUUID(),
      });
      const weekendSick = await service.save(other, {
        ...draft('sick', '2030-06-06', '2030-06-09'),
        requestId: randomUUID(),
      });
      const crossYearSick = await service.save(other, {
        ...draft('sick', '2029-12-31', '2030-01-02'),
        requestId: randomUUID(),
      });
      assert.ok(overlappingSick.id && crossYearSick.id);
      const sicknessTotals = async () => {
        const mobileTotal = (await service.leaveOverview(other, { year: 2030 })).items[0].summary;
        const companyTotal = (
          await service.leaveOverview(a, { year: 2030, employeeId: people[1].employee })
        ).items[0].summary;
        const platformTotal = (
          await service.leaveOverview(support, { year: 2030, employeeId: people[1].employee })
        ).items[0].summary;
        assert.equal(mobileTotal.sickDays, companyTotal.sickDays);
        assert.equal(platformTotal.sickDays, companyTotal.sickDays);
        return mobileTotal;
      };
      assert.equal(
        (await sicknessTotals()).sickDays,
        9,
        'Sick days include weekends and Jan 1, are clipped to the selected year and do not double-count overlapping reports.',
      );
      await service.transition(other, weekendSick.id, {
        action: 'withdraw',
        version: (await service.detail(other, weekendSick.id)).item.version,
        reason: 'Doppelt gemeldet',
      });
      assert.equal(
        (await sicknessTotals()).sickDays,
        5,
        'Withdrawn sickness is not included in the total.',
      );
      const small = (await service.view(other, { year: 2027 })).accounts[0];
      await service.saveAccount(a, {
        ...accountBody(people[1].employee, 2027, calendar.id, 1),
        working_weekdays: [],
        version: small.version,
      });
      const variableDraft = draft('leave', '2027-01-11', '2027-01-12');
      const variablePreview = await service.preview(other, variableDraft);
      assert.equal(variablePreview.requiresSelection, true);
      assert.equal(variablePreview.choices.length, 2);
      const selected = { ...variableDraft, selectedDays: [{ day: '2027-01-11', part: 'am' }] };
      assert.equal((await service.preview(other, selected)).total, 0.5);
      await service.save(other, { ...selected, requestId: randomUUID() });
      await act(a, ongoing.id, 'acknowledge');
      const oldOngoing = (await service.detail(other, ongoing.id)).item;
      await service.save(
        other,
        {
          ...draft('sick', '2026-11-01', '2026-11-30'),
          version: oldOngoing.version,
          reason: 'Voraussichtliches Ende mitgeteilt',
        },
        ongoing.id,
      );
      assert.equal((await service.detail(other, ongoing.id)).item.status, 'reported');
      const stale = await service.save(own, {
        ...draft('leave', '2027-02-01', '2027-02-01'),
        requestId: randomUUID(),
      });
      const calendars = (await service.view(a, { year: 2027 })).calendars;
      const calendarBefore = calendars.find((x) => x.id === calendar.id);
      await service.saveCalendar(a, {
        id: calendar.id,
        year: 2027,
        name: calendarBefore.name,
        version: calendarBefore.version,
        holidays: [
          ...calendarBefore.holidays,
          { date: '2027-02-01', name: 'Arbeitsfreier Prüfungstag' },
        ],
        confirmed: true,
        reason: 'Kalender korrigiert',
      });
      await act(a, stale.id, 'approve');
      assert.equal(
        (await service.detail(own, stale.id)).item.status,
        'approved',
        'Kalenderkorrekturen erfordern keine erneute Aktion des Mitarbeiters.',
      );
      assert.equal(
        (await service.detail(own, stale.id)).days.length,
        0,
        'Ein inzwischen arbeitsfreier Tag erhält keinen veralteten Tagesabzug.',
      );
      await fail(
        () =>
          service.saveAccount(a, {
            ...accountBody(people[0].employee, 2027, calendar.id, 0),
            version: account.version,
          }),
        409,
      );
      const delegated = await service.save(a, {
        ...draft('leave', '2027-02-08', '2027-02-08'),
        employeeId: people[0].employee,
        requestId: randomUUID(),
      });
      await service.save(
        own,
        {
          ...draft('leave', '2027-02-10', '2027-02-10'),
          version: (await service.detail(own, delegated.id)).item.version,
          reason: 'Telefonisch erfassten Termin korrigiert',
        },
        delegated.id,
      );
      assert.equal((await service.detail(own, delegated.id)).days[0].day, '2027-02-10');
      await c.query('RESET ROLE');
      await c.query(
        "UPDATE employment_contracts SET valid_until='2027-02-28',version=version+1 WHERE employee_id=$1",
        [people[0].employee],
      );
      await c.query('SET LOCAL ROLE reluvo_app');
      await fail(() => service.preview(own, draft('leave', '2027-03-01', '2027-03-01')), 409);
      await c.query('RESET ROLE');
      await c.query(
        'UPDATE employment_contracts SET valid_until=NULL,version=version+1 WHERE employee_id=$1',
        [people[0].employee],
      );
      await c.query('SET LOCAL ROLE reluvo_app');
      const firmCalendar = await service.saveCalendar(a, {
        name: 'Firmenfeiertage',
        year: 2027,
        holidays: [{ date: '2027-01-01', name: 'Neujahr' }],
        confirmed: true,
      });
      const companySummary = await service.leaveOverview(a, {
        year: 2027,
        employeeId: people[0].employee,
        month: 12,
        status: 'rejected',
      });
      assert.equal(companySummary.items.length, 1);
      assert.equal(companySummary.items[0].summary.ready, true);
      assert.equal(companySummary.items[0].summary.approved, 2);
      assert.equal(
        companySummary.items[0].summary.remaining,
        28,
        'Jahresübersicht hängt nicht vom Monats- oder Tabellenstatusfilter ab.',
      );
      const beforeHoliday = (await service.view(a, { year: 2027 })).calendars.find(
        (x) => x.id === firmCalendar.id,
      );
      await service.saveCalendar(a, {
        id: firmCalendar.id,
        version: beforeHoliday.version,
        name: 'Firmenfeiertage',
        year: 2027,
        holidays: [
          { date: '2027-01-01', name: 'Neujahr' },
          { date: '2027-01-04', name: 'Firmenfeiertag' },
        ],
        confirmed: true,
        reason: 'Feiertag ergänzt',
      });
      assert.equal(
        (await service.leaveOverview(a, { year: 2027, employeeId: people[0].employee })).items[0]
          .summary.remaining,
        29,
      );
      const ownSummary = await service.leaveOverview(own, { year: 2027 });
      const adminSummary = await service.leaveOverview(a, {
        year: 2027,
        employeeId: people[0].employee,
      });
      const platformSummary = await service.leaveOverview(support, {
        year: 2027,
        employeeId: people[0].employee,
      });
      assert.equal(
        ownSummary.items[0].summary.ready,
        true,
        'Mitarbeiter sehen bestätigte Firmenfeiertage ohne zusätzliche Konto-Freischaltung.',
      );
      assert.deepEqual(ownSummary.items[0].summary, adminSummary.items[0].summary);
      assert.deepEqual(
        platformSummary.items[0].summary,
        adminSummary.items[0].summary,
        'Alle drei Schichten berechnen denselben Jahresstand.',
      );
      assert.equal(ownSummary.items[0].summary.remaining, 29);
      assert.deepEqual(Object.keys(platformSummary.items[0]).sort(), [
        'employeeId',
        'employeeName',
        'summary',
      ]);
      assert.ok(!JSON.stringify(platformSummary).includes('Nachricht'));
      const mobileRows = await service.view(own, { year: 2027 });
      assert.equal(
        mobileRows.items.find((x) => x.id === delegated.id).requested_days,
        1,
        'Ein einzelner ganzer Arbeitstag ist in der Tabelle als ein Tag sichtbar.',
      );
      // Test the same mobile access without any employee year account.
      const noAccountCalendar = await service.saveCalendar(a, {
        name: 'Firmenfeiertage',
        year: 2030,
        holidays: [],
        confirmed: true,
      });
      assert.equal((await service.leaveOverview(own, { year: 2030 })).items[0].summary.ready, true);
      await service.view(own, { year: 2030 });
      const readCalendar = await c.query('SELECT id FROM absence_calendars WHERE id=$1', [
        noAccountCalendar.id,
      ]);
      assert.equal(readCalendar.rowCount, 1);
      const forbiddenUpdate = await db.transaction(() =>
        c.query("UPDATE absence_calendars SET name='Nicht erlaubt',version=version+1 WHERE id=$1", [
          noAccountCalendar.id,
        ]),
      );
      assert.equal(
        forbiddenUpdate.rowCount,
        0,
        'Mitarbeiter bekommen keine Kalender-Schreibrechte.',
      );
      const privateCalendar = await service.saveCalendar(a, {
        name: 'Privater Kalender ' + randomUUID(),
        year: 2030,
        holidays: [],
        confirmed: true,
      });
      await service.view(own, { year: 2030 });
      assert.equal(
        (await c.query('SELECT id FROM absence_calendars WHERE id=$1', [privateCalendar.id]))
          .rowCount,
        0,
        'Nicht zugeordnete persönliche Kalender bleiben gesperrt.',
      );
      await service.view(support, { year: 2027 });
      const source = (
        await db.transaction(() =>
          c.query('SELECT absence_leave_summary_source($1,$2,$3,$4,$5,$6) AS data', [
            hash(token),
            company,
            2027,
            people[0].employee,
            '',
            1,
          ]),
        )
      ).rows[0].data;
      assert.equal(source.length, 1);
      assert.ok(source[0].requests.every((x) => !('note' in x) && !('decision_reason' in x)));
      assert.ok(!('private_changes' in source[0]) && !('proof_status' in source[0]));
      await assert.rejects(
        db.transaction(() =>
          c.query('SELECT absence_leave_summary_source($1,$2,$3,$4,$5,$6)', [
            hash('invalid-token'),
            company,
            2027,
            null,
            '',
            1,
          ]),
        ),
        (e) => e.code === '42501',
      );
      assert.deepEqual(
        (
          await db.transaction(() =>
            c.query('SELECT absence_leave_summary_source($1,$2,$3,$4,$5,$6) AS data', [
              hash(token),
              randomUUID(),
              2027,
              people[0].employee,
              '',
              1,
            ]),
          )
        ).rows[0].data,
        [],
        'Ein Mitarbeiter aus einer anderen Firmenauswahl wird nicht zurückgegeben.',
      );
      const rawAfterSupport = await c.query('SELECT count(*)::int AS n FROM absence_requests');
      assert.equal(
        rawAfterSupport.rows[0].n,
        0,
        'Der eingeschränkte Lesekontext wird nach der Support-Abfrage wiederhergestellt.',
      );
      const activities = await service.view(support, { year: new Date().getFullYear() });
      assert.ok(activities.items.length > 0);
      assert.ok(
        activities.items.every(
          (x) =>
            !('private_reason' in x) &&
            !('private_changes' in x) &&
            !('employee_id' in x) &&
            !('kind' in x),
        ),
      );
      const raw = (await c.query('SELECT count(*)::int AS n FROM absence_requests')).rows[0].n;
      assert.equal(raw, 0, 'Plattformkontext kann keine privaten Vorgänge direkt lesen.');
      await fail(() => service.save(support, leave), 403);
      const companyPreview = (
        await c.query('SELECT platform_company_purge($1,$2,NULL,NULL,NULL) AS result', [
          hash(token),
          company,
        ])
      ).rows[0].result;
      assert.ok(companyPreview.counts.absence_requests > 0);
      await c.query('RESET ROLE');
      await c.query(
        "UPDATE employees SET status='archived',archived_at=now(),version=version+1 WHERE id=$1",
        [people[0].employee],
      );
      await c.query('SET LOCAL ROLE reluvo_app');
      const employeePreview = (
        await c.query(
          "SELECT platform_record_purge($1,$2,'employee',$3,NULL,NULL,NULL,NULL) AS result",
          [hash(token), company, people[0].employee],
        )
      ).rows[0].result;
      assert.ok(employeePreview.counts.absence_requests > 0);
      assert.equal(employeePreview.blocked, true);
      await c.query('RESET ROLE');
      await c.query('ROLLBACK');
      assert.equal(
        (
          await c.query(
            'SELECT count(*)::int AS n FROM absence_requests WHERE employee_id=ANY($1::uuid[])',
            [people.map((x) => x.employee)],
          )
        ).rows[0].n,
        0,
      );
    } finally {
      await c.query('ROLLBACK').catch(() => {});
      await c.end();
    }
  },
);
