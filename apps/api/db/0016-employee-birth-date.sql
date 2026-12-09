ALTER TABLE employees ADD COLUMN date_of_birth date;
ALTER TABLE employees ADD CONSTRAINT employee_birth_date_valid
  CHECK (date_of_birth IS NULL OR (isfinite(date_of_birth) AND date_of_birth <= CURRENT_DATE));
