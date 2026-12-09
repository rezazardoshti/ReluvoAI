ALTER TABLE billing_prices ADD COLUMN reference_cents bigint,
 ADD CONSTRAINT billing_price_reference_limits CHECK (
   reference_cents IS NULL OR (
     code IN ('fixed_basis','fixed_team','fixed_komplett')
     AND reference_cents > unit_cents AND reference_cents <= 10000000
   )
 );
