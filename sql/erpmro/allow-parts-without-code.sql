-- Existing codes remain available to resolve older repair records.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE erpmro.parts_items ALTER COLUMN code DROP NOT NULL;
COMMIT;
