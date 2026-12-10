ALTER TABLE document_transfers
  ADD COLUMN employee_archived_at timestamptz,
  ADD COLUMN employee_deleted_at timestamptz,
  ADD COLUMN company_deleted_at timestamptz,
  ADD CONSTRAINT document_mailbox_deletion CHECK (
    (employee_deleted_at IS NULL OR employee_archived_at IS NOT NULL)
    AND (company_deleted_at IS NULL OR archived_at IS NOT NULL)
  );

UPDATE document_transfers SET employee_archived_at=archived_at WHERE archived_at IS NOT NULL;
