ALTER TABLE document_transfers
  ALTER COLUMN original_filename DROP NOT NULL,
  ALTER COLUMN media_type DROP NOT NULL,
  ALTER COLUMN byte_size DROP NOT NULL,
  ADD CONSTRAINT document_message_or_attachment CHECK (
    (original_filename IS NULL AND media_type IS NULL AND byte_size IS NULL AND note IS NOT NULL)
    OR (original_filename IS NOT NULL AND media_type IS NOT NULL AND byte_size IS NOT NULL)
  );
