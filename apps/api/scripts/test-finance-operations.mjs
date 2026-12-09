import assert from 'node:assert/strict';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PDFDocument } from 'pdf-lib';
import { CompanyService } from '../dist/company/company.service.js';
import { PersonnelService } from '../dist/personnel/personnel.service.js';
import { NotificationsService } from '../dist/notifications/notifications.service.js';
import { TimeService } from '../dist/time/time.service.js';
import { FinanceService } from '../dist/finance/finance.service.js';
import { FinanceOps } from '../dist/finance/finance-ops.service.js';
import { FinancePayrollService } from '../dist/finance/finance-payroll.service.js';
import { FinanceCashService } from '../dist/finance/finance-cash.service.js';
import {
  cashCsvHeaders,
  safeCsv,
  cashInput,
  readCashCsv,
} from '../dist/finance/finance-cash.domain.js';
process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url)));
const url = new URL(process.env.MIGRATION_DATABASE_URL ?? '');
if (
  process.env.NODE_ENV === 'production' ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55432'
)
  throw Error('Local rollback test only');
const c = new pg.Client({ connectionString: url.toString() });
await c.connect();
try {
  await c.query('BEGIN');
  if (!(await c.query("SELECT to_regclass('public.finance_compensation') found")).rows[0].found)
    await c.query(
      await readFile(new URL('../db/0035-finance-payroll-cash.sql', import.meta.url), 'utf8'),
    );
  const actor = (
    await c.query(
      "SELECT m.user_id FROM company_memberships m JOIN users u ON u.id=m.user_id WHERE m.role='ADMIN' AND m.status='active' AND u.status='active' AND NOT u.must_change_password AND u.email_verified_at IS NOT NULL LIMIT 1",
    )
  ).rows[0].user_id;
  const company = randomUUID(),
    token = randomBytes(32).toString('hex'),
    session = randomUUID();
  const code = 'RV-TEST' + randomBytes(2).toString('hex').toUpperCase().replace(/[01]/g, 'A');
  await c.query(
    "INSERT INTO companies(id,legal_name,address_line_1,postal_code,city,country_code,timezone,status,created_by_user_id,owner_user_id,registration_key_hash,employee_login_code,contact_email,vat_id,contact_phone) VALUES($1,'Synthetic Finance Test GmbH','Musterstraße 1','10115','Berlin','DE','Europe/Berlin','active',$2,$2,$3,$4,'billing@example.test','DE123456789','+49 30 1234567')",
    [company, actor, createHash('sha256').update(randomBytes(32)).digest('hex'), code],
  );
  await c.query(
    "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES(gen_random_uuid(),$1,$2,'ADMIN','active')",
    [company, actor],
  );
  await c.query(
    "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES($1,$2,$3,'company_web',now()+interval '15 minutes')",
    [session, actor, createHash('sha256').update(token).digest('hex')],
  );

  const restrictedUser = randomUUID(),
    restrictedToken = randomBytes(32).toString('hex');
  await c.query(
    "INSERT INTO users(id,email,password_hash,status,email_verified_at) VALUES($1,$2,'not-a-password','active',now())",
    [restrictedUser, 'synthetic-' + restrictedUser + '@example.test'],
  );
  await c.query(
    "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES(gen_random_uuid(),$1,$2,'ADMIN','active')",
    [company, restrictedUser],
  );
  await c.query(
    "INSERT INTO company_sessions(id,user_id,token_hash,scope,expires_at) VALUES(gen_random_uuid(),$1,$2,'company_web',now()+interval '15 minutes')",
    [restrictedUser, createHash('sha256').update(restrictedToken).digest('hex')],
  );
  const employees = [];
  for (let i = 0; i < 2; i++) {
    const user = randomUUID(),
      member = randomUUID(),
      employee = randomUUID(),
      mobileToken = randomBytes(32).toString('hex');
    await c.query("INSERT INTO users(id,status) VALUES($1,'active')", [user]);
    await c.query(
      "INSERT INTO company_memberships(id,company_id,user_id,role,status) VALUES($1,$2,$3,'EMPLOYEE','active')",
      [member, company, user],
    );
    await c.query(
      "INSERT INTO employees(id,company_id,personnel_number,user_id,membership_id,first_name,last_name,status,creation_key,created_by_user_id) VALUES($1,$2,$3,$4,$5,'Synthetic','Payroll','active',$6,$7)",
      [employee, company, 900000 + i, user, member, randomUUID(), actor],
    );
    await c.query(
      "INSERT INTO employment_contracts(id,company_id,employee_id,valid_from,employment_type,hours_basis,target_minutes,created_by_user_id) VALUES(gen_random_uuid(),$1,$2,'2026-01-01','full_time','month',9600,$3)",
      [company, employee, actor],
    );
    await c.query(
      "INSERT INTO employee_credentials(employee_id,company_id,password_hash,issued_by_user_id) VALUES($1,$2,'not-a-real-password',$3)",
      [employee, company, actor],
    );
    await c.query(
      "INSERT INTO employee_mobile_sessions(id,company_id,employee_id,token_hash,credential_version,expires_at) VALUES(gen_random_uuid(),$1,$2,$3,1,now()+interval '15 minutes')",
      [company, employee, createHash('sha256').update(mobileToken).digest('hex')],
    );
    employees.push({ employee, user, header: 'Bearer ' + mobileToken });
  }

  const timed = employees[0].employee;
  const timeEntry = (
    await c.query(
      "INSERT INTO time_entries(company_id,employee_id,started_at,ended_at,workday,timezone,pause_mode,pause_policy_version,break_review_status,approval_status) VALUES($1,$2,'2026-11-02T07:00:00Z','2026-11-02T15:00:00Z','2026-11-02','Europe/Berlin','manual',0,'confirmed','confirmed') RETURNING id",
      [company, timed],
    )
  ).rows[0].id;
  await c.query(
    "INSERT INTO time_pauses(company_id,entry_id,source,state,started_at,ended_at,confirmed_by_user_id,confirmed_at) VALUES($1,$2,'stamped','confirmed','2026-11-02T11:00:00Z','2026-11-02T11:30:00Z',$3,now())",
    [company, timeEntry, actor],
  );
  await c.query(
    "INSERT INTO time_entries(company_id,employee_id,started_at,ended_at,workday,timezone,pause_mode,pause_policy_version,break_review_status,approval_status) VALUES($1,$2,'2026-11-03T07:00:00Z','2026-11-03T09:00:00Z','2026-11-03','Europe/Berlin','manual',0,'confirmed','recorded')",
    [company, timed],
  );

  await c.query(
    "INSERT INTO time_entries(company_id,employee_id,started_at,ended_at,workday,timezone,pause_mode,pause_policy_version,planned_pause_snapshot,break_review_status,approval_status) VALUES($1,$2,'2026-11-04T07:00:00Z','2026-11-04T15:00:00Z','2026-11-04','Europe/Berlin','automatic',1,$3,'needs_review','confirmed')",
    [company, timed, JSON.stringify([{ rule: 'duration-v1', deductionMs: 1800000 }])],
  );
  await c.query(
    "INSERT INTO time_entries(company_id,employee_id,started_at,ended_at,workday,timezone,pause_mode,pause_policy_version,break_review_status,approval_status) VALUES($1,$2,'2026-11-05T07:00:00Z','2026-11-05T09:00:00Z','2026-11-05','Europe/Berlin','manual',0,'awaiting_confirmation','confirmed')",
    [company, timed],
  );
  await c.query("SELECT set_config('app.absence_company',$1,true)", [company]);
  await c.query(
    "INSERT INTO absence_requests(company_id,employee_id,kind,start_date,end_date,timezone,status,created_by_user_id,request_id) VALUES($1,$2,'leave','2026-11-06','2026-11-06','Europe/Berlin','pending',$3,gen_random_uuid()),($1,$2,'leave','2026-11-09','2026-11-09','Europe/Berlin','pending',$3,gen_random_uuid()),($1,$2,'leave','2026-12-01','2026-12-01','Europe/Berlin','pending',$3,gen_random_uuid())",
    [company, timed, actor],
  );
  await c.query(
    "UPDATE absence_requests SET status='approved',version=version+1 WHERE company_id=$1 AND start_date IN ('2026-11-06','2026-12-01')",
    [company],
  );
  await c.query("SELECT set_config('app.absence_company','',true)");
  const db = {
    transaction: async (work) => {
      await c.query('SAVEPOINT operation_case');
      try {
        const result = await work(c);
        await c.query('RELEASE SAVEPOINT operation_case');
        return result;
      } catch (e) {
        await c.query('ROLLBACK TO SAVEPOINT operation_case');
        await c.query('RELEASE SAVEPOINT operation_case');
        throw e;
      }
    },
  };
  const companies = new CompanyService(db, {
    get: (key) =>
      key === 'API_HOST' ? '127.0.0.1' : key === 'NODE_ENV' ? 'development' : undefined,
  });
  const people = new PersonnelService(db, companies),
    time = new TimeService(db, companies, people),
    finance = new FinanceService(db, companies),
    ops = new FinanceOps(db, finance),
    payroll = new FinancePayrollService(ops, time, people),
    cash = new FinanceCashService(ops),
    cookie = 'reluvo_company=' + token;
  await c.query('SET LOCAL ROLE reluvo_app');
  await assert.rejects(
    payroll.periods('reluvo_company=' + restrictedToken, company, { year: '2026' }),
    (e) => e.getStatus?.() === 403,
  );
  await assert.rejects(cash.list(cookie, randomUUID(), { month: '2026-11' }));
  const period = (await payroll.create(cookie, company, { month: '2026-11' }, randomUUID())).id;
  const prepkey = randomUUID(),
    prepbody = {};
  const prep = await payroll.prepare(cookie, company, period, prepbody, prepkey);
  assert.equal((await payroll.prepare(cookie, company, period, prepbody, prepkey)).id, prep.id);
  let overview = await payroll.detail(cookie, company, period);
  assert.equal(overview.summary.prepared_count, 2);
  assert.equal(overview.summary.missing, 2);
  for (const e of employees) {
    let detail = await payroll.entry(cookie, company, period, e.employee);
    assert.equal(detail.entry.target_minutes, 9600);
    assert.equal(detail.entry.confirmed_minutes, e === employees[0] ? 900 : 0);
    assert.equal(detail.entry.leave_days, e === employees[0] ? '1' : '0');
    assert.equal(detail.entry.prepared_gross, null);
    await payroll.edit(
      cookie,
      company,
      period,
      e.employee,
      {
        version: detail.entry.version,
        compensation_version: 0,
        pay_basis: 'monthly',
        amount: '3000.00',
        adjustment_gross: '-50.00',
        adjustment_reason: 'Synthetic correction',
      },
      randomUUID(),
    );
    detail = await payroll.entry(cookie, company, period, e.employee);
    assert.equal(detail.entry.prepared_gross, '2950.00');
    await assert.rejects(
      payroll.edit(
        cookie,
        company,
        period,
        e.employee,
        {
          version: 1,
          compensation_version: 0,
          pay_basis: 'monthly',
          amount: '1.00',
          adjustment_gross: '0.00',
        },
        randomUUID(),
      ),
    );
  }
  overview = await payroll.detail(cookie, company, period);
  assert.equal(overview.summary.prepared_gross, '5900.00');
  for (const state of ['reviewed', 'closed', 'draft']) {
    overview = await payroll.detail(cookie, company, period);
    await payroll.state(
      cookie,
      company,
      period,
      {
        version: overview.period.version,
        entries_version: overview.summary.entries_version,
        state,
        confirmed: true,
        note: state === 'draft' ? 'Synthetic reopen' : null,
      },
      randomUUID(),
    );
  }
  assert.ok(
    (await payroll.entry(cookie, company, period, employees[0].employee)).entry.source_snapshot
      .history.length,
  );
  let hourly = await payroll.entry(cookie, company, period, employees[0].employee);
  await payroll.edit(
    cookie,
    company,
    period,
    employees[0].employee,
    {
      version: hourly.entry.version,
      compensation_version: hourly.current_compensation.version,
      pay_basis: 'hourly',
      amount: '20.00',
      adjustment_gross: '0.00',
    },
    randomUUID(),
  );
  assert.equal(
    (await payroll.entry(cookie, company, period, employees[0].employee)).entry.prepared_gross,
    '300.00',
  );
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const buffer = Buffer.from(await pdf.save());
  const upload = await payroll.upload(
    cookie,
    company,
    period,
    employees[0].employee,
    { originalname: 'synthetic.pdf', buffer },
    randomUUID(),
  );
  assert.equal((await payroll.mobileList(employees[0].header, {})).items.length, 0);
  await payroll.documentState(
    cookie,
    company,
    upload.id,
    { version: 1, confirmed: true },
    randomUUID(),
  );
  assert.equal((await payroll.mobileList(employees[0].header, {})).items[0].id, upload.id);
  await new NotificationsService(db, companies, people).list({ token: employees[0].header }, {});
  const notification = (
    await c.query("SELECT id FROM notifications WHERE source_kind='payroll' AND source_id=$1", [
      upload.id,
    ])
  ).rows[0];
  assert.ok(notification);
  assert.equal(
    (await c.query('SELECT notification_target($1) target', [notification.id])).rows[0].target.area,
    'payroll',
  );
  assert.equal((await payroll.mobileList(employees[1].header, {})).items.length, 0);
  await assert.rejects(payroll.mobileDownload(employees[1].header, upload.id));
  assert.ok((await payroll.mobileDownload(employees[0].header, upload.id)).content.length);
  await payroll.documentState(
    cookie,
    company,
    upload.id,
    { version: 2, confirmed: true, withdraw: true, reason: 'Synthetic withdrawal' },
    randomUUID(),
  );
  assert.equal((await payroll.mobileList(employees[0].header, {})).items.length, 0);
  await assert.rejects(payroll.mobileDownload(employees[0].header, upload.id));
  assert.ok((await payroll.export(cookie, company, period)).length);
  const december = (await payroll.create(cookie, company, { month: '2026-12' }, randomUUID())).id;
  await payroll.prepare(cookie, company, december, {}, randomUUID());
  let dec = await payroll.entry(cookie, company, december, employees[0].employee);
  await payroll.edit(
    cookie,
    company,
    december,
    employees[0].employee,
    {
      version: dec.entry.version,
      compensation_version: dec.current_compensation.version,
      pay_basis: 'hourly',
      amount: '25.00',
      adjustment_gross: '0.00',
    },
    randomUUID(),
  );
  assert.equal(
    (await payroll.entry(cookie, company, period, employees[0].employee)).entry.prepared_gross,
    '300.00',
  );
  const payrollPrint = await payroll.print(cookie, company, period);
  assert.equal(payrollPrint.items.length, 2);
  assert.equal(payrollPrint.period.id, period);
  await assert.rejects(
    payroll.print('reluvo_company=' + restrictedToken, company, period),
    (e) => e.getStatus?.() === 403,
  );
  console.log(
    'PASS payroll: preparation, exact gross, versions, review/close/reopen history, protected PDF release/withdrawal, own employee access and export',
  );
  const register = (
    await cash.register(cookie, company, { name: 'Synthetic Register' }, randomUUID())
  ).id;
  const report = {
    register_id: register,
    report_date: '2026-11-24',
    payments: [
      { payment_method: 'cash', gross_sales: '119.00', gross_refunds: '19.00' },
      { payment_method: 'card', gross_sales: '50.00', gross_refunds: '0.00' },
    ],
    opening_cash: '100.00',
    cash_deposits: '20.00',
    cash_withdrawals: '10.00',
    counted_cash: '210.00',
    confirmed: true,
  };
  const key = randomUUID(),
    saved = await cash.save(cookie, company, report, key);
  assert.equal((await cash.save(cookie, company, report, key)).id, saved.id);
  let r = await cash.detail(cookie, company, saved.id);
  assert.equal(r.report.gross_turnover, '150.00');
  assert.equal(r.report.cash_difference, '0.00');
  await assert.rejects(
    cash.save(cookie, company, { ...report, version: r.report.version }, randomUUID(), saved.id),
  );
  const corrected = await cash.save(
    cookie,
    company,
    {
      ...report,
      corrects_report_id: saved.id,
      note: 'Synthetic correction',
      payments: [{ payment_method: 'cash', gross_sales: '100.00', gross_refunds: '0.00' }],
    },
    randomUUID(),
  );
  const list = await cash.list(cookie, company, { month: '2026-11', state: 'all' });
  assert.equal(list.summary.gross_turnover, '100.00');
  assert.equal(Number(list.summary.reports), 1);
  assert.equal(list.items[0].id, corrected.id);
  await assert.rejects(
    cash.save(
      cookie,
      company,
      { ...report, report_date: '2026-11-25', counted_cash: '0.00' },
      randomUUID(),
    ),
  );
  const csv = Buffer.from(
    cashCsvHeaders.map(safeCsv).join(';') +
      '\r\n' +
      [
        '26.11.2026',
        '100.00',
        '20.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '0.00',
        '100.00',
        '',
      ]
        .map(safeCsv)
        .join(';') +
      '\r\n',
    'utf8',
  );
  const file = { originalname: 'synthetic.csv', buffer: csv };
  assert.equal((await cash.preview(cookie, company, register, file)).items.length, 1);
  await cash.import(cookie, company, register, file, randomUUID(), 'true');
  await assert.rejects(cash.import(cookie, company, register, file, randomUUID(), 'true'));
  assert.equal(
    (await cash.list(cookie, company, { month: '2026-11' })).summary.gross_turnover,
    '220.00',
  );
  assert.ok(safeCsv('-cmd').includes("'-cmd"));
  assert.equal(safeCsv('-50.00'), '"-50.00"');
  console.log(
    'PASS cash: exact sums/cash balance, confirmed immutability, corrected monthly totals, mandatory reasons, reviewed atomic CSV import and duplicate protection',
  );
  const printRegister = (
    await cash.register(cookie, company, { name: 'Synthetic Print Pagination' }, randomUUID())
  ).id;
  for (let day = 1; day <= 26; day++)
    await cash.save(
      cookie,
      company,
      {
        ...report,
        register_id: printRegister,
        report_date: '2026-11-' + String(day).padStart(2, '0'),
        confirmed: false,
      },
      randomUUID(),
    );
  assert.equal(
    (await cash.list(cookie, company, { month: '2026-11', register: printRegister })).items.length,
    25,
  );
  const fullCash = await cash.print(cookie, company, {
    month: '2026-11',
    register: printRegister,
    state: 'draft',
  });
  assert.equal(fullCash.items.length, 26);
  assert.equal(new Set(fullCash.items.map((r) => r.id)).size, 26);
  assert.equal(
    (
      await cash.print(cookie, company, {
        month: '2026-11',
        register: register,
        state: 'confirmed',
      })
    ).items.length,
    2,
  );
  await assert.rejects(cash.print(cookie, randomUUID(), { month: '2026-11' }));
  console.log(
    'PASS complete-month printing: more than 25 rows, selected register/status, current corrections and staff/company restrictions',
  );
  await c.query('SET CONSTRAINTS ALL IMMEDIATE');
  console.log(
    'PASS all changes tested with restricted application role and rolled back; no synthetic business data retained',
  );
} finally {
  await c.query('ROLLBACK').catch(() => {});
  await c.end();
}
