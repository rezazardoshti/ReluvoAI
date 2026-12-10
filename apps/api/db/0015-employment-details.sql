ALTER TABLE employment_contracts
  ADD COLUMN annual_leave_days double precision,
  ADD COLUMN clearance_available boolean,
  ADD COLUMN clearance_valid_until date,
  ADD CONSTRAINT employment_additional_details CHECK (
    (annual_leave_days IS NULL OR
      (annual_leave_days BETWEEN 0 AND 366 AND annual_leave_days * 2 = trunc(annual_leave_days * 2)))
    AND (clearance_available IS TRUE) = (clearance_valid_until IS NOT NULL)
  );
