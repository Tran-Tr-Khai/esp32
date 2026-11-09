CREATE SCHEMA IF NOT EXISTS tenter;

CREATE TABLE IF NOT EXISTS tenter.plan_orders (
    id BIGSERIAL PRIMARY KEY,
    sop VARCHAR(160) NOT NULL UNIQUE,
    production_date DATE,
    customer VARCHAR(255),
    po_no VARCHAR(160),
    order_no VARCHAR(160),
    item_no VARCHAR(160),
    fabric TEXT,
    spec VARCHAR(255),
    color VARCHAR(255),
    planned_meters NUMERIC(14, 3) NOT NULL CHECK (planned_meters >= 0),
    planned_rolls INTEGER CHECK (planned_rolls IS NULL OR planned_rolls >= 0),
    source_filename VARCHAR(255),
    imported_by VARCHAR(160),
    imported_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_tenter_plan_orders_production_date
    ON tenter.plan_orders (production_date);

CREATE TABLE IF NOT EXISTS tenter.runs (
    id BIGSERIAL PRIMARY KEY,
    machine_id VARCHAR(160) NOT NULL,
    plan_order_id BIGINT NOT NULL REFERENCES tenter.plan_orders(id),
    sop VARCHAR(160) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TIMESTAMPTZ,
    start_counter NUMERIC(16, 3) NOT NULL,
    end_counter NUMERIC(16, 3),
    actual_meters NUMERIC(14, 3) CHECK (actual_meters IS NULL OR actual_meters >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'RUNNING'
        CHECK (status IN ('RUNNING', 'COMPLETED')),
    started_by VARCHAR(160),
    ended_by VARCHAR(160),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_tenter_runs_active_machine
    ON tenter.runs (machine_id)
    WHERE status = 'RUNNING';

CREATE INDEX IF NOT EXISTS idx_tenter_runs_report
    ON tenter.runs (ended_at, machine_id)
    WHERE status = 'COMPLETED';

CREATE INDEX IF NOT EXISTS idx_tenter_runs_sop
    ON tenter.runs (sop);

