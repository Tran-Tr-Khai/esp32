import { query } from '../utils/postgres.js';

function emptyTenterSnapshot() {
    return {
        current_time: new Date().toISOString(),
        tenter_states: {},
        history: {}
    };
}

// Seek each machine through the existing (machine_id, timestamp) index rather
// than scanning the complete readings table to discover machine IDs.
export async function getTenterSnapshot() {
    let rows;
    try {
        ({ rows } = await query(`
        WITH RECURSIVE machines(machine_id) AS (
            (SELECT machine_id FROM tenter.readings ORDER BY machine_id LIMIT 1)
            UNION ALL
            SELECT next.machine_id FROM machines m
            CROSS JOIN LATERAL (
                SELECT machine_id FROM tenter.readings
                WHERE machine_id > m.machine_id ORDER BY machine_id LIMIT 1
            ) next
        )
        SELECT m.machine_id, latest.timestamp, latest.reading_values,
            COALESCE(history.samples, '[]'::json) AS samples
        FROM machines m
        CROSS JOIN LATERAL (
            SELECT timestamp, reading_values FROM tenter.readings
            WHERE machine_id = m.machine_id ORDER BY timestamp DESC LIMIT 1
        ) latest
        CROSS JOIN LATERAL (
            SELECT json_agg(sample ORDER BY sample.timestamp) AS samples FROM (
                SELECT timestamp AT TIME ZONE 'UTC' AS timestamp, reading_values
                FROM tenter.readings WHERE machine_id = m.machine_id
                    AND timestamp >= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') - INTERVAL '30 minutes'
                    AND timestamp <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
                ORDER BY timestamp DESC LIMIT 120
            ) sample
        ) history
        `));
    } catch (error) {
        // Tenter history is optional during initial setup. Keep the dashboard usable
        // until the collector's readings table has been created.
        if (error?.code === '42P01') return emptyTenterSnapshot();
        throw error;
    }

    return {
        current_time: new Date().toISOString(),
        tenter_states: Object.fromEntries(
            rows.map((row) => [
                row.machine_id,
                {
                    timestamp: row.timestamp,
                    reading_values: row.reading_values,
                    status: 'disconnected'
                }
            ])
        ),
        history: Object.fromEntries(rows.map((row) => [row.machine_id, row.samples]))
    };
}
