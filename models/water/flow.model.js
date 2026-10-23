import {
    localDateRange,
    localTimestampSql,
    query,
    toVietnamISOString
} from '../../utils/postgres.js';

const CONFIG_TABLE = 'flow.config';
const HISTORY_TABLE = 'flow.status_history';
const REALTIME_TABLE = 'flow.status_realtime';

const PARAM_COLUMNS = Object.freeze({
    flow: 'flow',
    total: 'total'
});

function normalizeDeviceIds(value) {
    if (Array.isArray(value))
        return value
            .map(String)
            .map((id) => id.trim())
            .filter(Boolean);
    return String(value || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
}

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

function normalizeValue(value) {
    return value === null || value === undefined ? null : Number(value);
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

export async function getHistoryData(
    location,
    deviceIdOrList,
    param,
    fromDate,
    toDate,
    granularity = 'hourly'
) {
    const column = PARAM_COLUMNS[param];
    if (!column) throw new Error(`Invalid flow parameter: ${param}`);
    if (!['raw', 'hourly'].includes(granularity)) {
        throw new Error(`Invalid flow granularity: ${granularity}`);
    }

    const range = localDateRange(fromDate, toDate);
    const deviceIds = normalizeDeviceIds(deviceIdOrList);
    const table = param === 'flow' ? REALTIME_TABLE : HISTORY_TABLE;
    const scope = buildScope({ location, deviceIds, ...range });
    const localHour = `EXTRACT(HOUR FROM ${localTimestampSql('h.timestamp')})::int`;

    if (granularity === 'raw') {
        const result = await query(
            `
                SELECT h.timestamp, h."${column}" AS value
                FROM ${table} h
                ${scope.join}
                WHERE ${scope.where}
                ORDER BY h.timestamp
            `,
            scope.values
        );

        return {
            series: result.rows.map((row) => ({
                timestamp: toVietnamISOString(row.timestamp),
                value: normalizeValue(row.value)
            }))
        };
    }

    if (param === 'total') {
        const result = await query(
            `
                SELECT hour, SUM(value) AS value
                FROM (
                    SELECT h.fm_id,
                           ${localHour} AS hour,
                           MAX(h."${column}") - MIN(h."${column}") AS value
                    FROM ${table} h
                    ${scope.join}
                    WHERE ${scope.where}
                    GROUP BY h.fm_id, ${localHour}
                ) hourly
                GROUP BY hour
                ORDER BY hour
            `,
            scope.values
        );

        return {
            series: result.rows.map((row) => ({
                hour: Number(row.hour),
                value: normalizeValue(row.value)
            }))
        };
    }

    const result = await query(
        `
            SELECT ${localHour} AS hour,
                   AVG(COALESCE(h."${column}", 0)) AS value
            FROM ${table} h
            ${scope.join}
            WHERE ${scope.where}
            GROUP BY ${localHour}
            ORDER BY hour
        `,
        scope.values
    );

    return {
        series: result.rows.map((row) => ({
            hour: Number(row.hour),
            value: normalizeValue(row.value)
        }))
    };
}
