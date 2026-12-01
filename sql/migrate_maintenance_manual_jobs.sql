-- Keep manually added weeks when a recurring maintenance plan is edited.
ALTER TABLE planning.maintenance_jobs
    ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;
