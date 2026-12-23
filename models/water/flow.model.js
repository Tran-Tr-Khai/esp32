import { localDateRange, localTimestampSql, query } from '../../utils/postgres.js';

const CONFIG_TABLE = 'flow.config';
const HISTORY_TABLE = 'flow.status_history';
const REALTIME_TABLE = 'flow.status_realtime';

const PARAM_COLUMNS = Object.freeze({ flow: 'flow', total: 'total' });

function buildScope({ location, deviceIds, from, to }) {
    const values = [from, to];
    const conditions = ['h.timestamp >= $1', 'h.timestamp < $2'];
    const join = location ? `INNER JOIN ${CONFIG_TABLE} c ON c.fm_id = h.fm_id` : '';
    if (location) {
        values.push(location);
        conditions.push(`c.fm_location = $${values.length}`);
    }
    if (deviceIds.length > 0) {
        values.push(deviceIds);
        conditions.push(`h.fm_id = ANY($${values.length}::text[])`);
    }
    return { join, values, where: conditions.join(' AND ') };
}

export async function getLocations() {
    const result = await query(`
        SELECT DISTINCT fm_location AS location
        FROM ${CONFIG_TABLE}
        WHERE is_active = TRUE
          AND fm_location IS NOT NULL
          AND fm_location <> ''
        ORDER BY fm_location
    `);
    return result.rows.map((row) => row.location);
}

export function getAvailableParams() {
    return [
        { key: 'flow', label: 'Flow [m3/h]', unit: 'm3/h' },
        { key: 'total', label: 'Total [m3]', unit: 'm3' }
    ];
}

export async function getFlowReadings(location, deviceIds, param, fromDate, toDate, granularity) {
    const column = PARAM_COLUMNS[param];
    if (!column) throw new Error(`Invalid flow parameter: ${param}`);
    const range = localDateRange(fromDate, toDate);
    const table = param === 'flow' ? REALTIME_TABLE : HISTORY_TABLE;
    const scope = buildScope({ location, deviceIds, ...range });

    if (granularity === 'raw') {
        const result = await query(
            `SELECT h.timestamp, h."${column}" AS value
             FROM ${table} h
             ${scope.join}
             WHERE ${scope.where}
             ORDER BY h.timestamp`,
            scope.values
        );
        return result.rows;
    }

    const localHour = `EXTRACT(HOUR FROM ${localTimestampSql('h.timestamp')})::int`;
    const result = await query(
        `SELECT ${localHour} AS hour,
                AVG(h."${column}") AS value
         FROM ${table} h
         ${scope.join}
         WHERE ${scope.where}
         GROUP BY ${localHour}
         ORDER BY hour`,
        scope.values
    );
    return result.rows;
}
