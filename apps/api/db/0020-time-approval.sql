ALTER TABLE time_entries ADD COLUMN approval_status text NOT NULL DEFAULT 'recorded'
  CHECK (approval_status IN ('recorded','confirmed'));
ALTER TABLE time_entries ADD CONSTRAINT time_entries_approval_closed
  CHECK (approval_status<>'confirmed' OR ended_at IS NOT NULL);
ALTER TABLE time_events DROP CONSTRAINT time_events_kind_check;
ALTER TABLE time_events ADD CONSTRAINT time_events_kind_check
  CHECK (kind IN ('start','end','pause_start','pause_end','project_switch','confirm_breaks','settings','correction','approval'));
