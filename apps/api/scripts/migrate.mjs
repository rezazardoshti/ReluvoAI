import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
const env = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(env)) process.loadEnvFile(env);
const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) throw new Error('MIGRATION_DATABASE_URL oder DATABASE_URL fehlt.');
const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(72491821)');
  const sql = await readFile(new URL('../db/0001-platform.sql', import.meta.url), 'utf8');
  const fingerprint = 'reluvoai:0001:' + createHash('sha256').update(sql).digest('hex');
  const existing = (await client.query("SELECT to_regclass('public.users') AS name")).rows[0].name;
  if (existing) {
    const current = (await client.query("SELECT obj_description('users'::regclass) AS version"))
      .rows[0].version;
    if (current !== fingerprint)
      throw new Error(
        'Bestehendes Schema stimmt nicht mit der freigegebenen Migration überein. Keine Änderung ausgeführt.',
      );
  } else {
    await client.query(sql);
    const comment = (
      await client.query("SELECT format('COMMENT ON TABLE users IS %L', $1::text) AS sql", [
        fingerprint,
      ])
    ).rows[0].sql;
    await client.query(comment);
  }
  const companySql = await readFile(new URL('../db/0002-companies.sql', import.meta.url), 'utf8');
  const companyFingerprint =
    'reluvoai:0002:' + createHash('sha256').update(companySql).digest('hex');
  const companyExists = (await client.query("SELECT to_regclass('public.companies') AS name"))
    .rows[0].name;
  if (companyExists) {
    const current = (await client.query("SELECT obj_description('companies'::regclass) AS version"))
      .rows[0].version;
    if (current !== companyFingerprint)
      throw new Error('Firmenmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(companySql);
    const comment = (
      await client.query("SELECT format('COMMENT ON TABLE companies IS %L',$1::text) AS sql", [
        companyFingerprint,
      ])
    ).rows[0].sql;
    await client.query(comment);
  }
  const staffSql = await readFile(new URL('../db/0003-employees.sql', import.meta.url), 'utf8');
  const staffFingerprint = 'reluvoai:0003:' + createHash('sha256').update(staffSql).digest('hex');
  const staffExists = (await client.query("SELECT to_regclass('public.employees') AS name")).rows[0]
    .name;
  if (staffExists) {
    if (
      (await client.query("SELECT obj_description('employees'::regclass) AS version")).rows[0]
        .version !== staffFingerprint
    )
      throw new Error('Personalmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(staffSql);
    await client.query(
      (
        await client.query("SELECT format('COMMENT ON TABLE employees IS %L',$1::text) AS sql", [
          staffFingerprint,
        ])
      ).rows[0].sql,
    );
  }
  const purgeSql = await readFile(new URL('../db/0004-company-purge.sql', import.meta.url), 'utf8');
  const purgeFingerprint = 'reluvoai:0004:' + createHash('sha256').update(purgeSql).digest('hex');
  const purge = 'public.platform_company_purge(text,uuid,text,text,text)';
  const purgeVersion = (
    await client.query(
      "SELECT to_regprocedure($1) AS installed, obj_description(to_regprocedure($1),'pg_proc') AS version",
      [purge],
    )
  ).rows[0];
  if (purgeVersion.installed) {
    if (purgeVersion.version !== purgeFingerprint)
      throw new Error('Löschmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(purgeSql);
    const comment = (
      await client.query("SELECT format('COMMENT ON FUNCTION %s IS %L',$1::text,$2::text) AS sql", [
        purge,
        purgeFingerprint,
      ])
    ).rows[0].sql;
    await client.query(comment);
  }
  const imageSql = await readFile(
    new URL('../db/0005-company-images.sql', import.meta.url),
    'utf8',
  );
  const imageFingerprint = 'reluvoai:0005:' + createHash('sha256').update(imageSql).digest('hex');
  const imageVersion = (
    await client.query(
      "SELECT to_regclass('public.company_logos') AS installed, obj_description(to_regclass('public.company_logos')) AS version",
    )
  ).rows[0];
  if (imageVersion.installed) {
    if (imageVersion.version !== imageFingerprint)
      throw new Error('Bildmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(imageSql);
    const comment = (
      await client.query("SELECT format('COMMENT ON TABLE company_logos IS %L',$1::text) AS sql", [
        imageFingerprint,
      ])
    ).rows[0].sql;
    await client.query(comment);
  }
  const projectsSql = await readFile(new URL('../db/0006-projects.sql', import.meta.url), 'utf8');
  const projectsFingerprint =
    'reluvoai:0006:' + createHash('sha256').update(projectsSql).digest('hex');
  const projectsVersion = (
    await client.query(
      "SELECT to_regclass('public.projects') AS installed, obj_description(to_regclass('public.projects')) AS version",
    )
  ).rows[0];
  if (projectsVersion.installed) {
    if (projectsVersion.version !== projectsFingerprint)
      throw new Error('Projektmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(projectsSql);
    const comment = (
      await client.query("SELECT format('COMMENT ON TABLE projects IS %L',$1::text) AS sql", [
        projectsFingerprint,
      ])
    ).rows[0].sql;
    await client.query(comment);
  }
  const timeSql = await readFile(new URL('../db/0007-time-tracking.sql', import.meta.url), 'utf8');
  const timeFingerprint = 'reluvoai:0007:' + createHash('sha256').update(timeSql).digest('hex');
  const timeVersion = (
    await client.query(
      "SELECT to_regclass('public.time_company_settings') AS installed, obj_description(to_regclass('public.time_company_settings')) AS version",
    )
  ).rows[0];
  if (timeVersion.installed) {
    if (timeVersion.version !== timeFingerprint)
      throw new Error('Zeiterfassungsmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(timeSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON TABLE time_company_settings IS %L',$1::text) AS sql",
        [timeFingerprint],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const documentsSql = await readFile(new URL('../db/0008-documents.sql', import.meta.url), 'utf8');
  const documentsFingerprint =
    'reluvoai:0008:' + createHash('sha256').update(documentsSql).digest('hex');
  const documentsVersion = (
    await client.query(
      "SELECT to_regclass('public.document_transfers') AS installed, obj_description(to_regclass('public.document_transfers')) AS version",
    )
  ).rows[0];
  if (documentsVersion.installed) {
    if (documentsVersion.version !== documentsFingerprint)
      throw new Error('Dokumentenmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(documentsSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON TABLE document_transfers IS %L',$1::text) AS sql",
        [documentsFingerprint],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const scheduleSql = await readFile(
    new URL('../db/0009-work-schedule.sql', import.meta.url),
    'utf8',
  );
  const scheduleFingerprint =
    'reluvoai:0009:' + createHash('sha256').update(scheduleSql).digest('hex');
  const scheduleVersion = (
    await client.query(
      "SELECT to_regclass('public.work_schedule_versions') AS installed, obj_description(to_regclass('public.work_schedule_versions')) AS version",
    )
  ).rows[0];
  if (scheduleVersion.installed) {
    if (scheduleVersion.version !== scheduleFingerprint)
      throw new Error('Arbeitsplanmigration wurde nach Anwendung verändert.');
  } else {
    await client.query(scheduleSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON TABLE work_schedule_versions IS %L',$1::text) AS sql",
        [scheduleFingerprint],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const numberSql = await readFile(
    new URL('../db/0010-global-numbering.sql', import.meta.url),
    'utf8',
  );
  const numberFingerprint = 'reluvoai:0010:' + createHash('sha256').update(numberSql).digest('hex');
  const numberVersion = (
    await client.query(
      "SELECT to_regclass('public.global_number_cursor') AS installed, obj_description(to_regclass('public.global_number_cursor')) AS version",
    )
  ).rows[0];
  if (numberVersion.installed) {
    if (numberVersion.version !== numberFingerprint)
      throw new Error('Migration für globale Nummern wurde nach Anwendung verändert.');
  } else {
    await client.query(numberSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON TABLE global_number_cursor IS %L', $1::text) AS sql",
        [numberFingerprint],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    const role = (await client.query("SELECT 1 FROM pg_roles WHERE rolname='reluvo_app'")).rowCount;
    const command = (
      await client.query(
        'SELECT format($q$' +
          (role ? 'ALTER' : 'CREATE') +
          ' ROLE reluvo_app LOGIN PASSWORD %L$q$, $1::text) AS sql',
        [process.env.DATABASE_APP_PASSWORD],
      )
    ).rows[0].sql;
    await client.query(command);
    await client.query('GRANT CONNECT ON DATABASE reluvoai TO reluvo_app');
    await client.query('GRANT USAGE ON SCHEMA public TO reluvo_app');
    await client.query(
      'GRANT SELECT,INSERT,UPDATE ON users,platform_admins,platform_sessions,platform_admin_invitations TO reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT ON platform_audit_events TO reluvo_app');
    await client.query(
      'GRANT SELECT,INSERT,UPDATE ON companies,company_memberships,company_sessions,company_email_verifications,referral_codes,company_referrals TO reluvo_app',
    );
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    await client.query(
      'GRANT SELECT,INSERT,UPDATE ON employees,employment_contracts,employee_credentials,employee_mobile_sessions,company_staff_permissions TO reluvo_app',
    );
    await client.query(
      'REVOKE ALL ON employee_number_counters,project_number_counters FROM reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT ON employee_audit_events TO reluvo_app');
    await client.query('GRANT EXECUTE ON FUNCTION employee_counts(text) TO reluvo_app');
    await client.query('GRANT EXECUTE ON FUNCTION ' + purge + ' TO reluvo_app');
    await client.query('GRANT SELECT,INSERT,UPDATE ON projects,project_assignments TO reluvo_app');
    await client.query('GRANT SELECT,INSERT ON project_audit_events TO reluvo_app');
    await client.query(
      'GRANT EXECUTE ON FUNCTION project_employee_directory(text,uuid,uuid,text,boolean,bigint), platform_record_archive(text,uuid,text,text,bigint), platform_record_purge(text,uuid,text,uuid,text,text,text,text) TO reluvo_app',
    );
    await client.query(
      'GRANT SELECT,INSERT,UPDATE,DELETE ON company_logos,employee_profile_photos TO reluvo_app',
    );
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    await client.query(
      'GRANT SELECT,INSERT,UPDATE ON time_company_settings,time_entries,time_project_segments,time_pauses,time_corrections TO reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT ON time_events TO reluvo_app');
    await client.query('GRANT SELECT,INSERT,DELETE ON time_location_points TO reluvo_app');
    await client.query('GRANT UPDATE(expires_at) ON time_location_points TO reluvo_app');
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    await client.query('GRANT SELECT,INSERT,DELETE ON document_transfers TO reluvo_app');
    await client.query(
      'GRANT UPDATE(archived_at,archived_by_user_id) ON document_transfers TO reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT ON document_contents TO reluvo_app');
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    await client.query('GRANT SELECT,INSERT ON work_schedule_versions TO reluvo_app');
    await client.query(
      'GRANT UPDATE(state,edit_version,published_by_user_id,published_at) ON work_schedule_versions TO reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT,UPDATE,DELETE ON work_schedule_shifts TO reluvo_app');
  }
  const recoverySql = await readFile(
    new URL('../db/0011-password-recovery.sql', import.meta.url),
    'utf8',
  );
  const recoveryFingerprint =
    'reluvoai:0011:' + createHash('sha256').update(recoverySql).digest('hex');
  const recoveryVersion = (
    await client.query(
      "SELECT to_regclass('public.company_password_resets') AS installed, obj_description(to_regclass('public.company_password_resets')) AS version",
    )
  ).rows[0];
  if (recoveryVersion.installed) {
    if (recoveryVersion.version !== recoveryFingerprint)
      throw new Error('Passwortwiederherstellung wurde nach Anwendung verändert.');
  } else {
    await client.query(recoverySql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON TABLE company_password_resets IS %L',$1::text) AS sql",
        [recoveryFingerprint],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT SELECT,INSERT,UPDATE,DELETE ON company_password_resets,employee_recovery_tokens TO reluvo_app',
    );
  const documentVisibility = await readFile(
    new URL('../db/0012-document-visibility.sql', import.meta.url),
    'utf8',
  );
  const visibilityVersion =
    'reluvoai:0012:' + createHash('sha256').update(documentVisibility).digest('hex');
  const installedVisibility = (
    await client.query(
      "SELECT obj_description(oid, 'pg_policy') AS version FROM pg_policy WHERE polrelid='public.document_transfers'::regclass AND polname='document_mobile_archive'",
    )
  ).rows[0];
  if (installedVisibility) {
    if (installedVisibility.version !== visibilityVersion)
      throw new Error('Dokumentarchiv-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(documentVisibility);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON POLICY document_mobile_archive ON public.document_transfers IS %L',$1::text) AS sql",
        [visibilityVersion],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const messageSql = await readFile(
    new URL('../db/0013-document-messages.sql', import.meta.url),
    'utf8',
  );
  const messageVersion = 'reluvoai:0013:' + createHash('sha256').update(messageSql).digest('hex');
  const messageConstraint = (
    await client.query(
      "SELECT obj_description(oid, 'pg_constraint') AS version FROM pg_constraint WHERE conrelid='public.document_transfers'::regclass AND conname='document_message_or_attachment'",
    )
  ).rows[0];
  if (messageConstraint) {
    if (messageConstraint.version !== messageVersion)
      throw new Error('Dokumentnachrichten-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(messageSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON CONSTRAINT document_message_or_attachment ON public.document_transfers IS %L',$1::text) AS sql",
        [messageVersion],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const mailboxSql = await readFile(
    new URL('../db/0014-document-mailboxes.sql', import.meta.url),
    'utf8',
  );
  const mailboxVersion = 'reluvoai:0014:' + createHash('sha256').update(mailboxSql).digest('hex');
  const mailboxConstraint = (
    await client.query(
      "SELECT obj_description(oid, 'pg_constraint') AS version FROM pg_constraint WHERE conrelid='public.document_transfers'::regclass AND conname='document_mailbox_deletion'",
    )
  ).rows[0];
  if (mailboxConstraint) {
    if (mailboxConstraint.version !== mailboxVersion)
      throw new Error('Postfach-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(mailboxSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON CONSTRAINT document_mailbox_deletion ON public.document_transfers IS %L',$1::text) AS sql",
        [mailboxVersion],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT UPDATE(employee_archived_at,employee_deleted_at,company_deleted_at) ON document_transfers TO reluvo_app',
    );
  const employmentSql = await readFile(
    new URL('../db/0015-employment-details.sql', import.meta.url),
    'utf8',
  );
  const employmentVersion =
    'reluvoai:0015:' + createHash('sha256').update(employmentSql).digest('hex');
  const employmentConstraint = (
    await client.query(
      "SELECT obj_description(oid, 'pg_constraint') AS version FROM pg_constraint WHERE conrelid='public.employment_contracts'::regclass AND conname='employment_additional_details'",
    )
  ).rows[0];
  if (employmentConstraint) {
    if (employmentConstraint.version !== employmentVersion)
      throw new Error('Beschäftigungsdetails-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(employmentSql);
    const comment = (
      await client.query(
        "SELECT format('COMMENT ON CONSTRAINT employment_additional_details ON public.employment_contracts IS %L',$1::text) AS sql",
        [employmentVersion],
      )
    ).rows[0].sql;
    await client.query(comment);
  }
  const birthSql = await readFile(
    new URL('../db/0016-employee-birth-date.sql', import.meta.url),
    'utf8',
  );
  const birthVersion = 'reluvoai:0016:' + createHash('sha256').update(birthSql).digest('hex');
  const birthConstraint = (
    await client.query(
      "SELECT obj_description(oid, 'pg_constraint') AS version FROM pg_constraint WHERE conrelid='public.employees'::regclass AND conname='employee_birth_date_valid'",
    )
  ).rows[0];
  if (birthConstraint) {
    if (birthConstraint.version !== birthVersion)
      throw new Error('Geburtsdatum-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(birthSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON CONSTRAINT employee_birth_date_valid ON public.employees IS %L', $1::text) AS sql",
          [birthVersion],
        )
      ).rows[0].sql,
    );
  }
  const identitySql = await readFile(
    new URL('../db/0017-person-email-identity.sql', import.meta.url),
    'utf8',
  );
  const identityVersion = 'reluvoai:0017:' + createHash('sha256').update(identitySql).digest('hex');
  const identityExists = (
    await client.query("SELECT to_regclass('public.person_identities') AS name")
  ).rows[0].name;
  if (identityExists) {
    if (
      (await client.query("SELECT obj_description('person_identities'::regclass) AS version"))
        .rows[0].version !== identityVersion
    )
      throw new Error('Personenzuordnung-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(identitySql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON TABLE person_identities IS %L', $1::text) AS sql",
          [identityVersion],
        )
      ).rows[0].sql,
    );
  }
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT EXECUTE ON FUNCTION platform_person_correct(text,uuid,uuid,integer,text,text,date,text) TO reluvo_app',
    );
  const accessSql = await readFile(
    new URL('../db/0018-project-access-mode.sql', import.meta.url),
    'utf8',
  );
  const accessVersion = 'reluvoai:0018:' + createHash('sha256').update(accessSql).digest('hex');
  const accessColumn = (
    await client.query(
      "SELECT col_description('projects'::regclass,attnum) AS version FROM pg_attribute WHERE attrelid='projects'::regclass AND attname='all_employees_allowed' AND NOT attisdropped",
    )
  ).rows[0];
  if (accessColumn) {
    if (accessColumn.version !== accessVersion)
      throw new Error('Projektzugriff-Migration wurde nach Anwendung verändert.');
  } else {
    await client.query(accessSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON COLUMN projects.all_employees_allowed IS %L',$1::text) AS sql",
          [accessVersion],
        )
      ).rows[0].sql,
    );
  }
  const backfillSql = await readFile(
    new URL('../db/0019-time-backfills.sql', import.meta.url),
    'utf8',
  );
  const backfillVersion = 'reluvoai:0019:' + createHash('sha256').update(backfillSql).digest('hex');
  const backfillTable = (await client.query("SELECT to_regclass('public.time_backfills') AS name"))
    .rows[0].name;
  if (!backfillTable) {
    await client.query(backfillSql);
    await client.query("COMMENT ON TABLE time_backfills IS '" + backfillVersion + "'");
  } else if (
    (await client.query("SELECT obj_description('time_backfills'::regclass) AS version")).rows[0]
      .version !== backfillVersion
  ) {
    throw new Error('Nachtragsmigration wurde nach Anwendung verändert.');
  }
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query('GRANT SELECT,INSERT,UPDATE ON time_backfills TO reluvo_app');
  const approvalSql = await readFile(
    new URL('../db/0020-time-approval.sql', import.meta.url),
    'utf8',
  );
  const approvalVersion = 'reluvoai:0020:' + createHash('sha256').update(approvalSql).digest('hex');
  const approvalColumn = (
    await client.query(
      "SELECT col_description('public.time_entries'::regclass,attnum) AS version FROM pg_attribute WHERE attrelid='public.time_entries'::regclass AND attname='approval_status' AND NOT attisdropped",
    )
  ).rows[0];
  if (!approvalColumn) {
    await client.query(approvalSql);
    await client.query(
      "COMMENT ON COLUMN time_entries.approval_status IS '" + approvalVersion + "'",
    );
  } else if (approvalColumn.version !== approvalVersion) {
    throw new Error('Freigabemigration wurde nach Anwendung verändert.');
  }
  const teamSql = await readFile(new URL('../db/0021-team-schedule.sql', import.meta.url), 'utf8');
  const teamVersion = 'reluvoai:0021:' + createHash('sha256').update(teamSql).digest('hex');
  const teamColumn = (
    await client.query(
      "SELECT col_description('companies'::regclass,attnum) AS version FROM pg_attribute WHERE attrelid='companies'::regclass AND attname='team_schedule_hidden' AND NOT attisdropped",
    )
  ).rows[0];
  if (!teamColumn) {
    await client.query(teamSql);
    await client.query("COMMENT ON COLUMN companies.team_schedule_hidden IS '" + teamVersion + "'");
  } else if (teamColumn.version !== teamVersion)
    throw new Error('Teamplan-Migration wurde nach Anwendung verändert.');
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT EXECUTE ON FUNCTION mobile_team_schedule(date),set_team_schedule_hidden(uuid,boolean,text) TO reluvo_app',
    );
  const teamZoneSql = await readFile(
    new URL('../db/0022-team-schedule-timezone.sql', import.meta.url),
    'utf8',
  );
  const teamZoneVersion = 'reluvoai:0022:' + createHash('sha256').update(teamZoneSql).digest('hex');
  const teamZoneCurrent = (
    await client.query(
      "SELECT obj_description('mobile_team_schedule(date)'::regprocedure) AS version",
    )
  ).rows[0].version;
  if (!teamZoneCurrent) {
    await client.query(teamZoneSql);
    await client.query(
      "COMMENT ON FUNCTION mobile_team_schedule(date) IS '" + teamZoneVersion + "'",
    );
  } else if (teamZoneCurrent !== teamZoneVersion)
    throw new Error('Teamplan-Zeitzonenmigration wurde nach Anwendung verändert.');
  const mailboxDeleteSql = await readFile(
    new URL('../db/0023-platform-mailbox-deletion.sql', import.meta.url),
    'utf8',
  );
  const mailboxDeleteVersion =
    'reluvoai:0023:' + createHash('sha256').update(mailboxDeleteSql).digest('hex');
  const mailboxDeletePolicy = (
    await client.query(
      "SELECT obj_description(oid,'pg_policy') AS version FROM pg_policy WHERE polrelid='document_transfers'::regclass AND polname='document_platform_delete'",
    )
  ).rows[0];
  if (!mailboxDeletePolicy) throw new Error('Bestehende Nachrichten-Löschregel fehlt.');
  if (!mailboxDeletePolicy.version) {
    await client.query(mailboxDeleteSql);
    await client.query(
      "COMMENT ON POLICY document_platform_delete ON document_transfers IS '" +
        mailboxDeleteVersion +
        "'",
    );
  } else if (mailboxDeletePolicy.version !== mailboxDeleteVersion) {
    throw new Error('Nachrichten-Löschmigration wurde nach Anwendung verändert.');
  }
  const absenceSql = await readFile(new URL('../db/0024-absences.sql', import.meta.url), 'utf8');
  const absenceVersion = 'reluvoai:0024:' + createHash('sha256').update(absenceSql).digest('hex');
  const absenceTable = (await client.query("SELECT to_regclass('absence_requests') AS name"))
    .rows[0].name;
  if (!absenceTable) {
    await client.query(absenceSql);
    await client.query("COMMENT ON TABLE absence_requests IS '" + absenceVersion + "'");
  } else if (
    (await client.query("SELECT obj_description('absence_requests'::regclass) AS version")).rows[0]
      .version !== absenceVersion
  ) {
    throw new Error('Abwesenheitsmigration wurde nach Anwendung verändert.');
  }
  if (process.env.DATABASE_APP_PASSWORD) {
    await client.query(
      'GRANT SELECT,INSERT,UPDATE ON absence_calendars,leave_year_accounts,absence_requests TO reluvo_app',
    );
    await client.query('GRANT SELECT,INSERT,UPDATE,DELETE ON absence_request_days TO reluvo_app');
    await client.query('GRANT SELECT,INSERT ON absence_events TO reluvo_app');
    await client.query(
      'GRANT EXECUTE ON FUNCTION absence_support_events(text,uuid,integer,integer,integer) TO reluvo_app',
    );
  }
  const absenceIntegritySql = await readFile(
    new URL('../db/0025-absence-workflow-integrity.sql', import.meta.url),
    'utf8',
  );
  const absenceIntegrityVersion =
    'reluvoai:0025:' + createHash('sha256').update(absenceIntegritySql).digest('hex');
  const absenceIntegrityCurrent = (
    await client.query("SELECT obj_description('absence_validate()'::regprocedure) AS version")
  ).rows[0].version;
  if (!absenceIntegrityCurrent) {
    await client.query(absenceIntegritySql);
    await client.query(
      "COMMENT ON FUNCTION absence_validate() IS '" + absenceIntegrityVersion + "'",
    );
  } else if (absenceIntegrityCurrent !== absenceIntegrityVersion)
    throw new Error('Abwesenheits-Schutzmigration wurde nach Anwendung verändert.');
  const leaveOverviewSql = await readFile(
    new URL('../db/0026-leave-overview-read.sql', import.meta.url),
    'utf8',
  );
  const leaveOverviewVersion =
    'reluvoai:0026:' + createHash('sha256').update(leaveOverviewSql).digest('hex');
  const leaveOverviewFunction = 'absence_leave_summary_source(text,uuid,integer,uuid,text,integer)';
  const leaveOverviewCurrent = (
    await client.query('SELECT obj_description(to_regprocedure($1)) AS version', [
      leaveOverviewFunction,
    ])
  ).rows[0].version;
  const leaveOverviewExists = (
    await client.query('SELECT to_regprocedure($1) AS name', [leaveOverviewFunction])
  ).rows[0].name;
  if (!leaveOverviewExists) {
    await client.query(leaveOverviewSql);
    await client.query(
      "COMMENT ON FUNCTION absence_leave_summary_source(text,uuid,integer,uuid,text,integer) IS '" +
        leaveOverviewVersion +
        "'",
    );
  } else if (
    leaveOverviewCurrent !== leaveOverviewVersion &&
    leaveOverviewCurrent !==
      'reluvoai:0028:' +
        createHash('sha256')
          .update(
            await readFile(
              new URL('../db/0028-sickness-total-support.sql', import.meta.url),
              'utf8',
            ),
          )
          .digest('hex')
  ) {
    throw new Error('Urlaubsübersicht-Lesemigration wurde nach Anwendung verändert.');
  }
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT EXECUTE ON FUNCTION absence_leave_summary_source(text,uuid,integer,uuid,text,integer) TO reluvo_app',
    );
  const sicknessDaysSql = await readFile(
    new URL('../db/0027-sickness-days-support.sql', import.meta.url),
    'utf8',
  );
  const sicknessDaysVersion =
    'reluvoai:0027:' + createHash('sha256').update(sicknessDaysSql).digest('hex');
  const sicknessDaysCurrent = (
    await client.query(
      "SELECT obj_description('absence_support_events(text,uuid,integer,integer,integer)'::regprocedure) AS version",
    )
  ).rows[0].version;
  if (!sicknessDaysCurrent) {
    await client.query(sicknessDaysSql);
    await client.query(
      "COMMENT ON FUNCTION absence_support_events(text,uuid,integer,integer,integer) IS '" +
        sicknessDaysVersion +
        "'",
    );
  } else if (sicknessDaysCurrent !== sicknessDaysVersion)
    throw new Error('Krankheitstage-Lesemigration wurde nach Anwendung verändert.');
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT EXECUTE ON FUNCTION absence_support_events(text,uuid,integer,integer,integer) TO reluvo_app',
    );
  const sicknessTotalSql = await readFile(
    new URL('../db/0028-sickness-total-support.sql', import.meta.url),
    'utf8',
  );
  const sicknessTotalVersion =
    'reluvoai:0028:' + createHash('sha256').update(sicknessTotalSql).digest('hex');
  const sicknessTotalCurrent = (
    await client.query(
      "SELECT obj_description('absence_leave_summary_source(text,uuid,integer,uuid,text,integer)'::regprocedure) AS version",
    )
  ).rows[0].version;
  if (sicknessTotalCurrent === leaveOverviewVersion) {
    await client.query(sicknessTotalSql);
    await client.query(
      "COMMENT ON FUNCTION absence_leave_summary_source(text,uuid,integer,uuid,text,integer) IS '" +
        sicknessTotalVersion +
        "'",
    );
  } else if (sicknessTotalCurrent !== sicknessTotalVersion)
    throw new Error('Krankheitstage-Summen wurden unerwartet verändert.');
  if (process.env.DATABASE_APP_PASSWORD)
    await client.query(
      'GRANT EXECUTE ON FUNCTION absence_leave_summary_source(text,uuid,integer,uuid,text,integer) TO reluvo_app',
    );
  const notificationSql = await readFile(
    new URL('../db/0029-notifications.sql', import.meta.url),
    'utf8',
  );
  const notificationVersion =
    'reluvoai:0029:' + createHash('sha256').update(notificationSql).digest('hex');
  const notificationTable = (
    await client.query("SELECT to_regclass('public.notifications') AS name")
  ).rows[0].name;
  if (!notificationTable) {
    await client.query(notificationSql);
    await client.query("SELECT set_config('app.migration_comment',$1,true)", [notificationVersion]);
    await client.query(
      "DO $$ BEGIN EXECUTE format('COMMENT ON TABLE public.notifications IS %L',current_setting('app.migration_comment')); END $$",
    );
  } else if (
    (await client.query("SELECT obj_description('public.notifications'::regclass) AS version"))
      .rows[0].version !== notificationVersion
  ) {
    throw new Error('Angewendete Mitteilungsmigration wurde verändert.');
  }
  const notificationDirectionSql = await readFile(
    new URL('../db/0030-notification-time-direction.sql', import.meta.url),
    'utf8',
  );
  const notificationDirectionVersion =
    'reluvoai:0030:' + createHash('sha256').update(notificationDirectionSql).digest('hex');
  const notificationDirectionCurrent = (
    await client.query(
      "SELECT obj_description('public.notification_business_event()'::regprocedure) AS version",
    )
  ).rows[0].version;
  if (!notificationDirectionCurrent) {
    await client.query(notificationDirectionSql);
    await client.query("SELECT set_config('app.migration_comment',$1,true)", [
      notificationDirectionVersion,
    ]);
    await client.query(
      "DO $$ BEGIN EXECUTE format('COMMENT ON FUNCTION public.notification_business_event() IS %L',current_setting('app.migration_comment')); END $$",
    );
  } else if (notificationDirectionCurrent !== notificationDirectionVersion)
    throw new Error('Mitteilungs-Richtungsfunktion wurde unerwartet verändert.');
  const financeSql = await readFile(new URL('../db/0031-finance.sql', import.meta.url), 'utf8');
  const financeVersion = 'reluvoai:0031:' + createHash('sha256').update(financeSql).digest('hex');
  const financeCurrent = (
    await client.query(
      "SELECT to_regclass('public.finance_documents') installed,obj_description(to_regclass('public.finance_documents')) version",
    )
  ).rows[0];
  if (!financeCurrent.installed) {
    await client.query(financeSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON TABLE public.finance_documents IS %L',$1::text) sql",
          [financeVersion],
        )
      ).rows[0].sql,
    );
  } else if (financeCurrent.version !== financeVersion)
    throw new Error('Angewendete Finanzmigration wurde verändert.');
  const financeSupportSql = await readFile(
    new URL('../db/0032-finance-support.sql', import.meta.url),
    'utf8',
  );
  const financeSupportVersion =
    'reluvoai:0032:' + createHash('sha256').update(financeSupportSql).digest('hex');
  const financeSupportCurrent = (
    await client.query(
      "SELECT to_regprocedure('public.finance_support_meta(text,uuid)') installed,obj_description(to_regprocedure('public.finance_support_meta(text,uuid)'),'pg_proc') version",
    )
  ).rows[0];
  if (!financeSupportCurrent.installed) {
    await client.query(financeSupportSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON FUNCTION public.finance_support_meta(text,uuid) IS %L',$1::text) sql",
          [financeSupportVersion],
        )
      ).rows[0].sql,
    );
  } else if (financeSupportCurrent.version !== financeSupportVersion)
    throw new Error('Angewendete Finanz-Supportmigration wurde verändert.');
  const workflowsSql = await readFile(
    new URL('../db/0033-finance-workflows.sql', import.meta.url),
    'utf8',
  );
  const workflowsVersion =
    'reluvoai:0033:' + createHash('sha256').update(workflowsSql).digest('hex');
  const workflowsCurrent = (
    await client.query(
      "SELECT to_regprocedure('public.finance_workflow_version()') installed,obj_description(to_regprocedure('public.finance_workflow_version()'),'pg_proc') version",
    )
  ).rows[0];
  if (!workflowsCurrent.installed) {
    await client.query(workflowsSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON FUNCTION public.finance_workflow_version() IS %L',$1::text) sql",
          [workflowsVersion],
        )
      ).rows[0].sql,
    );
  } else if (workflowsCurrent.version !== workflowsVersion)
    throw new Error('Angewendete Finanz-Ablaufmigration wurde verändert.');
  const allocationSql = await readFile(
    new URL('../db/0034-finance-allocation-sum.sql', import.meta.url),
    'utf8',
  );
  const allocationVersion =
    'reluvoai:0034:' + createHash('sha256').update(allocationSql).digest('hex');
  const allocationCurrent = (
    await client.query(
      "SELECT obj_description('public.finance_allocation_guard()'::regprocedure,'pg_proc') version",
    )
  ).rows[0].version;
  if (!allocationCurrent) {
    await client.query(allocationSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON FUNCTION public.finance_allocation_guard() IS %L',$1::text) sql",
          [allocationVersion],
        )
      ).rows[0].sql,
    );
  } else if (allocationCurrent !== allocationVersion)
    throw new Error('Angewendete Zahlungsprüfung wurde verändert.');
  const operationsSql = await readFile(
    new URL('../db/0035-finance-payroll-cash.sql', import.meta.url),
    'utf8',
  );
  const operationsVersion =
    'reluvoai:0035:' + createHash('sha256').update(operationsSql).digest('hex');
  const operationsCurrent = (
    await client.query(
      "SELECT to_regclass('public.finance_compensation') installed,obj_description(to_regclass('public.finance_compensation'),'pg_class') version",
    )
  ).rows[0];
  if (!operationsCurrent.installed) {
    await client.query(operationsSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON TABLE public.finance_compensation IS %L',$1::text) sql",
          [operationsVersion],
        )
      ).rows[0].sql,
    );
  } else if (operationsCurrent.version !== operationsVersion)
    throw new Error('Angewendete Lohn-/Kassenmigration wurde verändert.');
  const subscriptionsSql = await readFile(
    new URL('../db/0036-subscriptions.sql', import.meta.url),
    'utf8',
  );
  const subscriptionsVersion =
    'reluvoai:0036:' + createHash('sha256').update(subscriptionsSql).digest('hex');
  const subscriptionsCurrent = (
    await client.query(
      "SELECT to_regclass('public.billing_catalogs') installed,obj_description(to_regclass('public.billing_catalogs'),'pg_class') version",
    )
  ).rows[0];
  if (!subscriptionsCurrent.installed) {
    await client.query(subscriptionsSql);
    await client.query(
      (
        await client.query(
          "SELECT format('COMMENT ON TABLE public.billing_catalogs IS %L',$1::text) sql",
          [subscriptionsVersion],
        )
      ).rows[0].sql,
    );
  } else if (subscriptionsCurrent.version !== subscriptionsVersion)
    throw new Error('Angewendete Abo-Migration wurde verändert.');
  const fixedSql = await readFile(
    new URL('../db/0037-fixed-package-prices.sql', import.meta.url),
    'utf8',
  );
  const fingerprint37 = createHash('sha256').update(fixedSql).digest('hex');
  const fixedRule = (
    await client.query(
      "SELECT obj_description(oid,'pg_constraint') fingerprint FROM pg_constraint WHERE conrelid='billing_prices'::regclass AND conname='billing_package_price_rules'",
    )
  ).rows[0];
  if (!fixedRule) {
    await client.query(fixedSql);
    await client.query(
      "COMMENT ON CONSTRAINT billing_package_price_rules ON billing_prices IS '" +
        fingerprint37 +
        "'",
    );
  } else if (fixedRule.fingerprint !== fingerprint37)
    throw Error('Angewendete Festpreismigration wurde verändert.');
  const referenceSql = await readFile(
    new URL('../db/0038-package-reference-prices.sql', import.meta.url),
    'utf8',
  );
  const fingerprint38 = createHash('sha256').update(referenceSql).digest('hex');
  const referenceRule = (
    await client.query(
      "SELECT obj_description(oid,'pg_constraint') fingerprint FROM pg_constraint WHERE conrelid='billing_prices'::regclass AND conname='billing_price_reference_limits'",
    )
  ).rows[0];
  if (!referenceRule) {
    await client.query(referenceSql);
    await client.query(
      "COMMENT ON CONSTRAINT billing_price_reference_limits ON billing_prices IS '" +
        fingerprint38 +
        "'",
    );
  } else if (referenceRule.fingerprint !== fingerprint38)
    throw Error('Angewendete Vergleichspreismigration wurde verändert.');
  const termsSql = await readFile(
    new URL('../db/0039-contract-terms.sql', import.meta.url),
    'utf8',
  );
  const hash39 = createHash('sha256').update(termsSql).digest('hex');
  const termsRule = (
    await client.query(
      "SELECT obj_description(oid,'pg_constraint') fingerprint FROM pg_constraint WHERE conrelid='billing_subscriptions'::regclass AND conname='billing_free_window'",
    )
  ).rows[0];
  if (!termsRule) {
    await client.query(termsSql);
    await client.query(
      "COMMENT ON CONSTRAINT billing_free_window ON billing_subscriptions IS '" + hash39 + "'",
    );
  } else if (termsRule.fingerprint !== hash39)
    throw Error('Angewendete Vertragsmigration wurde verändert.');
  const offersSql = await readFile(
    new URL('../db/0040-company-offers.sql', import.meta.url),
    'utf8',
  );
  const hash40 = createHash('sha256').update(offersSql).digest('hex');
  const offers = (
    await client.query(
      "SELECT obj_description(oid,'pg_class') fingerprint FROM pg_class WHERE oid=to_regclass('public.billing_offers')",
    )
  ).rows[0];
  if (!offers) {
    await client.query(offersSql);
    await client.query("COMMENT ON TABLE billing_offers IS '" + hash40 + "'");
  } else if (offers.fingerprint !== hash40)
    throw Error('Angewendete Angebotsmigration wurde verändert.');
  const renewalSql = await readFile(
    new URL('../db/0041-offer-order-renewals.sql', import.meta.url),
    'utf8',
  );
  const hash41 = createHash('sha256').update(renewalSql).digest('hex');
  const renewal = (
    await client.query(
      "SELECT obj_description(oid,'pg_constraint') fingerprint FROM pg_constraint WHERE conrelid='billing_catalogs'::regclass AND conname='billing_catalogs_renewal_basis_check'",
    )
  ).rows[0];
  if (!renewal) {
    await client.query(renewalSql);
    await client.query(
      "COMMENT ON CONSTRAINT billing_catalogs_renewal_basis_check ON billing_catalogs IS '" +
        hash41 +
        "'",
    );
  } else if (renewal.fingerprint !== hash41) throw Error('Verlängerungsmigration wurde verändert.');
  const contractSql = await readFile(
    new URL('../db/0042-reviewed-contracts.sql', import.meta.url),
    'utf8',
  );
  const hash42 = createHash('sha256').update(contractSql).digest('hex');
  const existingContracts = (
    await client.query(
      "SELECT obj_description(oid,'pg_class') fingerprint FROM pg_class WHERE oid=to_regclass('public.billing_contract_versions')",
    )
  ).rows[0];
  if (!existingContracts) {
    await client.query(contractSql);
    await client.query("COMMENT ON TABLE billing_contract_versions IS '" + hash42 + "'");
  } else if (existingContracts.fingerprint !== hash42)
    throw Error('Vertragsmigration wurde verändert.');
  const paidAccessSql = await readFile(
    new URL('../db/0043-paid-package-access.sql', import.meta.url),
    'utf8',
  );
  await client.query(paidAccessSql);
  await client.query(
    await readFile(new URL('../db/0044-offer-archive.sql', import.meta.url), 'utf8'),
  );
  if (
    !(await client.query("SELECT to_regclass('dashboard_platform_days') relation")).rows[0].relation
  )
    await client.query(
      await readFile(new URL('../db/0045-dashboard.sql', import.meta.url), 'utf8'),
    );
  if (!(await client.query("SELECT to_regclass('language_usage') relation")).rows[0].relation)
    await client.query(
      await readFile(new URL('../db/0046-language-usage.sql', import.meta.url), 'utf8'),
    );
  await client.query(
    await readFile(
      new URL('../db/0047-notification-mailbox-recipients.sql', import.meta.url),
      'utf8',
    ),
  );
  await client.query(
    await readFile(
      new URL('../db/0048-notification-category-routing.sql', import.meta.url),
      'utf8',
    ),
  );
  await client.query(
    await readFile(new URL('../db/0049-absence-display-duration.sql', import.meta.url), 'utf8'),
  );
  const draftDeletion = 'public.finance_delete_draft(uuid,uuid,integer)';
  if (
    !(await client.query('SELECT to_regprocedure($1) AS installed', [draftDeletion])).rows[0]
      .installed
  )
    await client.query(
      await readFile(new URL('../db/0050-finance-draft-deletion.sql', import.meta.url), 'utf8'),
    );
  await client.query(
    await readFile(new URL('../db/0051-purge-dependencies.sql', import.meta.url), 'utf8'),
  );
  const signedLines = (
    await client.query(
      "SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_document_lines'::regclass AND conname='finance_document_lines_nonzero_quantity'",
    )
  ).rowCount;
  if (!signedLines)
    await client.query(
      await readFile(new URL('../db/0052-finance-negative-positions.sql', import.meta.url), 'utf8'),
    );
  if (
    !(
      await client.query(
        "SELECT 1 FROM pg_constraint WHERE conrelid='public.finance_documents'::regclass AND conname='finance_documents_signed_totals'",
      )
    ).rowCount
  )
    await client.query(
      await readFile(new URL('../db/0053-finance-credit-balances.sql', import.meta.url), 'utf8'),
    );
  if (
    !(await client.query("SELECT to_regclass('public.finance_tenders') AS relation")).rows[0]
      .relation
  )
    await client.query(
      await readFile(new URL('../db/0054-finance-tenders.sql', import.meta.url), 'utf8'),
    );
  await client.query('COMMIT');
  console.log('Migrationen 0001 bis 0054 bereit.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
