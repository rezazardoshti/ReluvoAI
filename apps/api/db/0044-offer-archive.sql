ALTER TABLE billing_offers ADD COLUMN IF NOT EXISTS archived_at timestamptz;
GRANT UPDATE(archived_at), DELETE ON billing_offers TO reluvo_app;
