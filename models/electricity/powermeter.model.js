import {
    localDateRange,
    localDateTimeRange,
    localTimestampSql,
    query,
    shiftUtcTimestamp,
    todayInVietnam,
    toVietnamISOString
} from '../../utils/postgres.js';
import { tariffRateSql, tariffTimeFrameSql } from './powermeter-pricing.js';

const HISTORY_TABLE = 'power.status_history';
const CONFIG_TABLE = 'power.config';

const MEASUREMENT_FIELDS = [
    'power_total',
    'power_A',
    'power_B',
    'power_C',
    'current_A',
    'current_B',
    'current_C',
    'current_avg',
    'voltage_AB',
    'voltage_BC',
    'voltage_CA',
    'voltage_LL_avg',
    'voltage_AN',
    'voltage_BN',
    'voltage_CN',
    'voltage_LN_avg',
    'power_factor',
    'energy_kWh'
];

const PARAM_COLUMNS = Object.freeze(
    Object.fromEntries(MEASUREMENT_FIELDS.map((field) => [field, `"${field}"`]))
);

function toNumber(value) {
    return value === null || value === undefined ? 0 : Number(value);
}

function completeHourlySeries(rows) {
    const values = new Map(rows.map((row) => [Number(row.hour), toNumber(row.value)]));
    return Array.from({ length: 24 }, (_, hour) => ({
        hour,
        value: values.get(hour) ?? 0
    }));
}

function getMonthRange(month, year) {
    const today = todayInVietnam();
    const [todayYear, todayMonth] = today.split('-').map(Number);
    const targetYear = year ? Number(year) : todayYear;
    const targetMonth = month ? Number(month) : todayMonth;

    if (!Number.isInteger(targetYear) || !Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
        throw new Error('Invalid month or year');
    }

    const monthStart = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const monthEnd = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return { monthStart, monthEnd };
}

function normalizeHistoryRow(row) {
    return Object.fromEntries([
        ['timestamp', row.timestamp],
        ['pm_name', row.pm_name],
        ['pm_location', row.pm_location],
        ...MEASUREMENT_FIELDS.map((field) => [field, toNumber(row[field])])
    ]);
}

function buildScope({ pmId, location, from, to }) {
    const values = [from, to];
    const conditions = ['pmh.timestamp >= $1', 'pmh.timestamp < $2'];
    let join = '';

    if (pmId) {
        values.push(pmId);
        conditions.push(`pmh.pm_id = $${values.length}`);
    } else {
        join = `INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id`;
        values.push(location);
        conditions.push(`pc.pm_location = $${values.length}`);
    }

    return { join, values, where: conditions.join(' AND ') };
}

function buildDateFilters(filters, values) {
    const { dateFrom, dateTo, timeFrom = '00:00:00', timeTo = '23:59:59' } = filters;
    const conditions = [];
    if (dateFrom && dateTo) {
        const start = new Date(`${dateFrom}T00:00:00Z`);
        const end = new Date(`${dateTo}T00:00:00Z`);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
            throw new Error('Invalid date range');
        }

        for (const date = new Date(start); date <= end; date.setUTCDate(date.getUTCDate() + 1)) {
            const dateValue = date.toISOString().slice(0, 10);
            const range = localDateTimeRange(dateValue, timeFrom, timeTo);
            values.push(range.from, range.to);
            const fromIndex = values.length - 1;
            const toIndex = values.length;
            conditions.push(`(pmh.timestamp >= $${fromIndex} AND pmh.timestamp < $${toIndex})`);
        }
    }
    return conditions;
}

export async function getLocations() {
    try {
        const result = await query(`
            SELECT DISTINCT pm_location AS location
            FROM ${CONFIG_TABLE}
            WHERE pm_location IS NOT NULL AND pm_location <> ''
            ORDER BY pm_location
        `);
        return result.rows.map((row) => row.location);
    } catch (error) {
        console.error('getLocations error', error);
        return [];
    }
}

export async function getDevices(location = null) {
    try {
        const values = [];
        const condition = location ? 'WHERE pm_location = $1' : '';
        if (location) values.push(location);
        const result = await query(
            `
                SELECT pm_id AS id, pm_name AS name
                FROM ${CONFIG_TABLE}
                ${condition}
                ORDER BY pm_id
            `,
            values
        );
        return result.rows;
    } catch (error) {
        console.error('getDevices error', error);
        return [];
    }
}

export async function queryHourly(pmId, location, param, fromDate, toDate) {
    const column = PARAM_COLUMNS[param];
    if (!column) throw new Error('Invalid parameter');
    if (param === 'energy_kWh') return queryEnergyHourly(pmId, location, fromDate, toDate);

    try {
        const range = localDateRange(fromDate, toDate);
        const scope = buildScope({ pmId, location, ...range });
        const localTime = localTimestampSql('pmh.timestamp');
        const result = await query(
            `
                SELECT EXTRACT(HOUR FROM ${localTime})::int AS hour,
                       AVG(COALESCE(pmh.${column}, 0)) AS value
                FROM ${HISTORY_TABLE} pmh
                ${scope.join}
                WHERE ${scope.where}
                GROUP BY 1
                ORDER BY 1
            `,
            scope.values
        );
        return completeHourlySeries(result.rows);
    } catch (error) {
        console.error('queryHourly error', error);
        return [];
    }
}

export async function getAllLocationsSummary(month = null, year = null) {
    try {
        const { monthStart, monthEnd } = getMonthRange(month, year);
        const range = localDateRange(monthStart, monthEnd);
        const startBuffer = shiftUtcTimestamp(range.from, -2);
        const localTime = localTimestampSql('time_point');
        const timeFrame = tariffTimeFrameSql('local_time');
        const rate = tariffRateSql('time_frame');

        const result = await query(
            `
                WITH readings AS (
                    SELECT date_trunc('minute', pmh.timestamp) AS time_point,
                           pmh.pm_id,
                           pc.pm_location,
                           MAX(pmh."energy_kWh") AS energy
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pmh.timestamp >= $1
                      AND pmh.timestamp < $2
                      AND pc.pm_location IS NOT NULL
                    GROUP BY 1, pmh.pm_id, pc.pm_location
                ), deltas AS (
                    SELECT pm_location,
                           pm_id,
                           time_point,
                           LAG(time_point) OVER (
                               PARTITION BY pm_id ORDER BY time_point
                           ) AS previous_time_point,
                           LAG(energy) OVER (
                               PARTITION BY pm_id ORDER BY time_point
                           ) AS previous_energy,
                           LAG(energy, 2) OVER (
                               PARTITION BY pm_id ORDER BY time_point
                           ) AS previous_previous_energy,
                           energy - LAG(energy) OVER (
                               PARTITION BY pm_id ORDER BY time_point
                           ) AS kwh_used
                    FROM readings
                ), local_data AS (
                    SELECT pm_location,
                           time_point,
                           previous_time_point,
                           previous_energy,
                           previous_previous_energy,
                           ${localTime} AS local_time,
                           kwh_used
                    FROM deltas
                ), classified AS (
                    SELECT pm_location, local_time, kwh_used,
                           ${timeFrame} AS time_frame
                    FROM local_data
                    WHERE local_time >= $3::date
                      AND local_time < ($4::date + INTERVAL '1 day')
                      AND kwh_used >= 0
                      AND previous_time_point IS NOT NULL
                      AND time_point - previous_time_point <= INTERVAL '15 minutes'
                      AND previous_energy > 0
                      AND (
                          previous_previous_energy IS NULL
                          OR previous_energy >= previous_previous_energy
                      )
                )
                SELECT pm_location AS location,
                       ROUND(SUM(kwh_used * ${rate}))::bigint AS monthly_cost,
                       ROUND(SUM(kwh_used), 2) AS monthly_kwh
                FROM classified
                GROUP BY pm_location
                ORDER BY pm_location
            `,
            [startBuffer, range.to, monthStart, monthEnd]
        );

        return result.rows.map((row) => ({
            location: row.location,
            monthly_cost: toNumber(row.monthly_cost),
            monthly_kwh: toNumber(row.monthly_kwh)
        }));
    } catch (error) {
        console.error('getAllLocationsSummary error', error);
        return [];
    }
}

export async function getDetailedHistory(filters = {}) {
    try {
        const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
        const pageSize = Math.min(500, Math.max(1, Number.parseInt(filters.pageSize, 10) || 50));
        const values = [];
        const where = buildDateFilters(filters, values);

        if (filters.location) {
            values.push(filters.location);
            where.push(`pc.pm_location = $${values.length}`);
        }
        if (filters.name) {
            values.push(`%${filters.name}%`);
            where.push(`pc.pm_name ILIKE $${values.length}`);
        }

        const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
        const fromClause = `
            FROM ${HISTORY_TABLE} pmh
            INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
            ${whereClause}
        `;

        const countResult = await query(`SELECT COUNT(*) AS total ${fromClause}`, values);
        const totalRows = Number(countResult.rows[0]?.total || 0);
        const offset = (page - 1) * pageSize;
        const dataValues = [...values, offset, pageSize];

        const dataResult = await query(
            `
                SELECT to_char(
                           ${localTimestampSql('pmh.timestamp')},
                           'YYYY-MM-DD"T"HH24:MI:SS'
                       ) || '+07:00' AS timestamp,
                       pc.pm_name,
                       pc.pm_location,
                       ${MEASUREMENT_FIELDS.map((field) => `pmh."${field}"`).join(',\n                       ')}
                ${fromClause}
                ORDER BY pmh.timestamp DESC, pc.pm_name
                OFFSET $${dataValues.length - 1}
                LIMIT $${dataValues.length}
            `,
            dataValues
        );

        return {
            data: dataResult.rows.map(normalizeHistoryRow),
            pagination: {
                page,
                pageSize,
                totalRows,
                totalPages: Math.ceil(totalRows / pageSize)
            }
        };
    } catch (error) {
        console.error('getDetailedHistory error', error);
        return {
            data: [],
            pagination: { page: 1, pageSize: 50, totalRows: 0, totalPages: 0 }
        };
    }
}

export async function getAvailableParams() {
    return [
        { key: 'power_total', label: 'Power (total) [kW]' },
        { key: 'energy_kWh', label: 'Energy [kWh]' },
        { key: 'current_avg', label: 'Current (avg) [A]' },
        { key: 'voltage_LL_avg', label: 'Voltage (LL avg) [V]' },
        { key: 'power_factor', label: 'Power Factor' },
        { key: 'power_A', label: 'Power (A) [kW]' },
        { key: 'power_B', label: 'Power (B) [kW]' },
        { key: 'power_C', label: 'Power (C) [kW]' },
        { key: 'current_A', label: 'Current (A) [A]' },
        { key: 'current_B', label: 'Current (B) [A]' },
        { key: 'current_C', label: 'Current (C) [A]' },
        { key: 'voltage_AB', label: 'Voltage (AB) [V]' },
        { key: 'voltage_BC', label: 'Voltage (BC) [V]' },
        { key: 'voltage_CA', label: 'Voltage (CA) [V]' },
        { key: 'voltage_AN', label: 'Voltage (AN) [V]' },
        { key: 'voltage_BN', label: 'Voltage (BN) [V]' },
        { key: 'voltage_CN', label: 'Voltage (CN) [V]' },
        { key: 'voltage_LN_avg', label: 'Voltage (LN avg) [V]' }
    ];
}

export async function queryRaw(pmId, location, param, fromDate, toDate) {
    const column = PARAM_COLUMNS[param];
    if (!column) throw new Error('Invalid parameter');

    try {
        const range = localDateRange(fromDate, toDate);
        const scope = buildScope({ pmId, location, ...range });
        const result = await query(
            `
                SELECT pmh.timestamp AS ts, pmh.${column} AS value
                FROM ${HISTORY_TABLE} pmh
                ${scope.join}
                WHERE ${scope.where}
                ORDER BY pmh.timestamp
            `,
            scope.values
        );
        return result.rows.map((row) => ({
            timestamp: toVietnamISOString(row.ts),
            value: row.value === null ? null : Number(row.value)
        }));
    } catch (error) {
        console.error('queryRaw error', error);
        return [];
    }
}

export async function queryEnergyHourly(pmId, location, fromDate, toDate) {
    try {
        const range = localDateRange(fromDate, toDate);
        const values = [range.from, range.to];
        const conditions = ['pmh.timestamp < $2'];
        let join = '';

        if (pmId) {
            values.push(pmId);
            conditions.push(`pmh.pm_id = $${values.length}`);
        } else {
            join = `INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id`;
            values.push(location);
            conditions.push(`pc.pm_location = $${values.length}`);
        }

        const localTime = localTimestampSql('timestamp');
        const result = await query(
            `
                WITH readings AS (
                    SELECT pmh.pm_id,
                           pmh.timestamp,
                           pmh."energy_kWh" AS energy,
                           LAG(pmh.timestamp) OVER (
                               PARTITION BY pmh.pm_id ORDER BY pmh.timestamp
                           ) AS previous_timestamp,
                           LAG(pmh."energy_kWh") OVER (
                               PARTITION BY pmh.pm_id ORDER BY pmh.timestamp
                           ) AS previous_energy,
                           LAG(pmh."energy_kWh", 2) OVER (
                               PARTITION BY pmh.pm_id ORDER BY pmh.timestamp
                           ) AS previous_previous_energy
                    FROM ${HISTORY_TABLE} pmh
                    ${join}
                    WHERE ${conditions.join(' AND ')}
                ), deltas AS (
                    SELECT timestamp, energy - previous_energy AS kwh_used
                    FROM readings
                    WHERE timestamp >= $1
                      AND timestamp < $2
                      AND previous_timestamp IS NOT NULL
                      AND timestamp - previous_timestamp <= INTERVAL '15 minutes'
                      AND previous_energy > 0
                      AND (
                          previous_previous_energy IS NULL
                          OR previous_energy >= previous_previous_energy
                      )
                      AND energy >= previous_energy
                )
                SELECT EXTRACT(HOUR FROM ${localTime})::int AS hour,
                       SUM(kwh_used) AS value
                FROM deltas
                GROUP BY 1
                ORDER BY 1
            `,
            values
        );
        return completeHourlySeries(result.rows);
    } catch (error) {
        console.error('queryEnergyHourly error', error);
        return [];
    }
}
