-- Approved 14.11.2026: docs/project-access-mode-review.md.
-- Keep existing access restricted; default applies only to newly created projects.
ALTER TABLE projects ADD COLUMN all_employees_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE projects ALTER COLUMN all_employees_allowed SET DEFAULT true;
ALTER POLICY time_project_read ON projects USING (
 company_id::text=current_setting('app.time_mobile_company',true)
 AND (all_employees_allowed OR EXISTS(
   SELECT 1 FROM project_assignments a WHERE a.company_id=projects.company_id AND a.project_id=projects.id
     AND a.employee_id::text=current_setting('app.time_mobile_employee',true)
 ))
);
