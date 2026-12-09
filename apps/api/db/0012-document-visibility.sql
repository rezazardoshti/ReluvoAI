ALTER POLICY document_platform_read ON document_transfers
  USING (company_id::text=current_setting('app.document_platform_company',true));

ALTER POLICY document_mobile_read ON document_transfers
  USING (company_id::text=current_setting('app.document_mobile_company',true)
    AND employee_id::text=current_setting('app.employee_id',true));

CREATE POLICY document_mobile_archive ON document_transfers FOR UPDATE
  USING (company_id::text=current_setting('app.document_mobile_company',true)
    AND employee_id::text=current_setting('app.employee_id',true))
  WITH CHECK (company_id::text=current_setting('app.document_mobile_company',true)
    AND employee_id::text=current_setting('app.employee_id',true)
    AND (archived_at IS NULL OR archived_by_user_id::text=current_setting('app.user_id',true)));
