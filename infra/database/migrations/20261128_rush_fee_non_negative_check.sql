-- schemaPixelart.sql declares CHECK (rush_fee_cents >= 0) on orders and
-- photobook_projects. Production only has it on orders
-- (orders_rush_fee_cents_check); photobook_projects has none, and no row there
-- is negative (audit 2026-11-28).
--
-- Adds the CHECK to each table that has no equivalent one, named the way
-- Postgres names the schema's column CHECK (<table>_rush_fee_cents_check). A
-- no-op on a fresh schemaPixelart.sql database, where both already exist.
DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['orders', 'photobook_projects'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE contype = 'c'
        AND conrelid = target::regclass
        AND pg_get_constraintdef(oid) = 'CHECK ((rush_fee_cents >= 0))'
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (rush_fee_cents >= 0)',
        target,
        target || '_rush_fee_cents_check'
      );
    END IF;
  END LOOP;
END
$$;
