import { query, withTransaction } from '../utils/postgres.js';

function normalizeSop(value) {
    return String(value || '')
        .trim()
        .toUpperCase();
}

export async function importTenterPlan(orders, { filename, importedBy } = {}) {
    return withTransaction(async (client) => {
        const imported = [];
        for (const order of orders) {
            const { rows } = await client.query(
                `INSERT INTO tenter.plan_orders (
                    sop, production_date, customer, po_no, order_no, item_no,
                    fabric, spec, color, planned_meters, planned_rolls,
                    source_filename, imported_by, imported_at, updated_at
                ) VALUES (
                    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
                    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
                )
                ON CONFLICT (sop) DO UPDATE SET
                    production_date = EXCLUDED.production_date,
                    customer = EXCLUDED.customer,
                    po_no = EXCLUDED.po_no,
                    order_no = EXCLUDED.order_no,
                    item_no = EXCLUDED.item_no,
                    fabric = EXCLUDED.fabric,
                    spec = EXCLUDED.spec,
                    color = EXCLUDED.color,
                    planned_meters = EXCLUDED.planned_meters,
                    planned_rolls = EXCLUDED.planned_rolls,
                    source_filename = EXCLUDED.source_filename,
                    imported_by = EXCLUDED.imported_by,
                    imported_at = CURRENT_TIMESTAMP,
                    updated_at = CURRENT_TIMESTAMP
                RETURNING *`,
                [
                    order.sop,
                    order.productionDate,
                    order.customer,
                    order.poNo,
                    order.orderNo,
                    order.itemNo,
                    order.fabric,
                    order.spec,
                    order.color,
                    order.plannedMeters,
                    order.plannedRolls,
                    filename || null,
                    importedBy || null
                ]
            );
            imported.push(rows[0]);
        }
        return imported;
    });
}

export async function findTenterPlanOrder(sop) {
    const normalized = normalizeSop(sop);
    if (!normalized) return null;
    const { rows } = await query(
        `SELECT id, sop, production_date, customer, po_no, order_no, item_no,
            fabric, spec, color, planned_meters, planned_rolls, source_filename, imported_at
         FROM tenter.plan_orders
         WHERE sop = $1`,
        [normalized]
    );
    return rows[0] || null;
}

export async function searchTenterPlanOrders(search = '', limit = 20) {
    const normalized = normalizeSop(search);
    const { rows } = await query(
        `SELECT sop, fabric, color, planned_meters
         FROM tenter.plan_orders
         WHERE ($1 = '' OR sop LIKE $1 || '%')
         ORDER BY imported_at DESC, sop
         LIMIT $2`,
        [normalized, limit]
    );
    return rows;
}

function counterFromReading(readingValues) {
    const value = readingValues?.speed_and_width?.['Counter Total'];
    const counter = Number(String(value ?? '').replace(/,/g, ''));
    return Number.isFinite(counter) ? counter : null;
}

async function latestCounter(client, machineId) {
    const { rows } = await client.query(
        `SELECT timestamp, reading_values
         FROM tenter.readings
         WHERE machine_id = $1
         ORDER BY timestamp DESC
         LIMIT 1`,
        [machineId]
    );
    if (!rows[0]) return null;
    return { timestamp: rows[0].timestamp, value: counterFromReading(rows[0].reading_values) };
}

function counterIsFresh(counter, maximumAgeMs = 3 * 60 * 1000) {
    const timestamp = Date.parse(counter?.timestamp);
    return Number.isFinite(timestamp) && Date.now() - timestamp <= maximumAgeMs;
}

async function runMetersFromReadings(client, run, finalCounter) {
    const { rows } = await client.query(
        `SELECT reading_values
         FROM tenter.readings
         WHERE machine_id = $1
           AND timestamp >= ($2::timestamptz AT TIME ZONE 'UTC')
           AND timestamp <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
         ORDER BY timestamp`,
        [run.machine_id, run.started_at]
    );
    const counters = rows
        .map((row) => counterFromReading(row.reading_values))
        .filter((value) => value != null);
    counters.push(finalCounter);

    let previous = Number(run.start_counter);
    let meters = 0;
    for (const current of counters) {
        if (current >= previous) meters += current - previous;
        else meters += current;
        previous = current;
    }
    return meters;
}

export async function startTenterRun({ machineId, sop, startedBy }) {
    return withTransaction(async (client) => {
        const normalizedSop = normalizeSop(sop);
        const orderResult = await client.query(
            'SELECT id, sop FROM tenter.plan_orders WHERE sop = $1',
            [normalizedSop]
        );
        if (!orderResult.rows[0]) {
            const error = new Error('Không tìm thấy SOP trong kế hoạch đã upload');
            error.status = 404;
            throw error;
        }
        const active = await client.query(
            `SELECT id, sop FROM tenter.runs
             WHERE machine_id = $1 AND status = 'RUNNING'
             FOR UPDATE`,
            [machineId]
        );
        if (active.rows[0]) {
            const error = new Error(`${machineId} đang chạy SOP ${active.rows[0].sop}`);
            error.status = 409;
            throw error;
        }
        const counter = await latestCounter(client, machineId);
        if (counter?.value == null) {
            const error = new Error(`Chưa có Counter Total hợp lệ cho ${machineId}`);
            error.status = 409;
            throw error;
        }
        if (!counterIsFresh(counter)) {
            const error = new Error(`Dữ liệu Counter Total của ${machineId} đã quá cũ`);
            error.status = 409;
            throw error;
        }
        const { rows } = await client.query(
            `INSERT INTO tenter.runs (
                machine_id, plan_order_id, sop, started_at, start_counter, status, started_by
             ) VALUES ($1, $2, $3, CURRENT_TIMESTAMP, $4, 'RUNNING', $5)
             RETURNING *`,
            [machineId, orderResult.rows[0].id, normalizedSop, counter.value, startedBy || null]
        );
        return rows[0];
    });
}

export async function completeTenterRun(runId, endedBy) {
    return withTransaction(async (client) => {
        const runResult = await client.query(
            `SELECT * FROM tenter.runs WHERE id = $1 AND status = 'RUNNING' FOR UPDATE`,
            [runId]
        );
        const run = runResult.rows[0];
        if (!run) {
            const error = new Error('Không tìm thấy lần chạy đang hoạt động');
            error.status = 404;
            throw error;
        }
        const counter = await latestCounter(client, run.machine_id);
        if (counter?.value == null) {
            const error = new Error(`Chưa có Counter Total hợp lệ cho ${run.machine_id}`);
            error.status = 409;
            throw error;
        }
        if (!counterIsFresh(counter)) {
            const error = new Error(`Dữ liệu Counter Total của ${run.machine_id} đã quá cũ`);
            error.status = 409;
            throw error;
        }
        const actualMeters = await runMetersFromReadings(client, run, counter.value);
        const { rows } = await client.query(
            `UPDATE tenter.runs SET
                ended_at = CURRENT_TIMESTAMP,
                end_counter = $2,
                actual_meters = $3,
                status = 'COMPLETED',
                ended_by = $4,
                updated_at = CURRENT_TIMESTAMP
             WHERE id = $1
             RETURNING *`,
            [runId, counter.value, actualMeters, endedBy || null]
        );
        return rows[0];
    });
}

export async function getActiveTenterRuns() {
    const { rows } = await query(
        `SELECT r.*, p.production_date, p.customer, p.item_no,
            p.fabric, p.spec, p.color, p.planned_meters
         FROM tenter.runs r
         JOIN tenter.plan_orders p ON p.id = r.plan_order_id
         WHERE r.status = 'RUNNING'
         ORDER BY r.machine_id`
    );
    return rows;
}

export async function getTenterDashboardRuns({ from, to, machineId } = {}) {
    const values = [from, to];
    let machineFilter = '';
    if (machineId) {
        values.push(machineId);
        machineFilter = `AND r.machine_id = $${values.length}`;
    }
    const { rows } = await query(
        `SELECT r.id, r.machine_id, r.sop, r.started_at, r.ended_at,
            r.start_counter, r.actual_meters, p.fabric, p.spec, p.color, p.planned_meters
         FROM tenter.runs r
         JOIN tenter.plan_orders p ON p.id = r.plan_order_id
         WHERE r.status = 'COMPLETED'
           AND r.started_at < $2 AND r.ended_at >= $1
           ${machineFilter}
         ORDER BY r.ended_at DESC`,
        values
    );
    return Promise.all(
        rows.map(async (run) => {
            const rangeStart = new Date(Math.max(Date.parse(run.started_at), Date.parse(from)));
            const rangeEnd = new Date(Math.min(Date.parse(run.ended_at), Date.parse(to)));
            const baselineResult = await query(
                `SELECT reading_values
                 FROM tenter.readings
                 WHERE machine_id = $1
                   AND timestamp <= ($2::timestamptz AT TIME ZONE 'UTC')
                 ORDER BY timestamp DESC
                 LIMIT 1`,
                [run.machine_id, rangeStart.toISOString()]
            );
            const samplesResult = await query(
                `SELECT reading_values
                 FROM tenter.readings
                 WHERE machine_id = $1
                   AND timestamp > ($2::timestamptz AT TIME ZONE 'UTC')
                   AND timestamp <= ($3::timestamptz AT TIME ZONE 'UTC')
                 ORDER BY timestamp`,
                [run.machine_id, rangeStart.toISOString(), rangeEnd.toISOString()]
            );
            let previous = counterFromReading(baselineResult.rows[0]?.reading_values);
            if (previous == null && rangeStart.getTime() === Date.parse(run.started_at)) {
                previous = Number(run.start_counter);
            }
            let meters = 0;
            for (const sample of samplesResult.rows) {
                const current = counterFromReading(sample.reading_values);
                if (current == null) continue;
                if (previous != null) meters += current >= previous ? current - previous : current;
                previous = current;
            }
            return { ...run, actual_meters: meters };
        })
    );
}
