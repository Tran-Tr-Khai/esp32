import { meterReportRange, meterReportTimeSql } from './meter-report-time.js';
import {
    localDateTimeRange,
    query,
    shiftUtcTimestamp,
    todayInVietnam
} from '../../utils/postgres.js';
import {
    getAllLocationsMonthlyCostSummary,
    getPowerMeterEnergyHourly
} from './powermeter-kpi.model.js';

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
    const values = new Map(rows.map((row) => [Number(row.hour), row.value == null ? null : toNumber(row.value)]));
    return Array.from({ length: 24 }, (_, hour) => ({
        hour,
        value: values.has(hour) ? values.get(hour) : null
    }));
}

function normalizeHistoryRow(row) {
    return Object.fromEntries([
        ['timestamp', row.timestamp],
        ['pm_name', row.pm_name],
        ['pm_location', row.pm_location],
        ...MEASUREMENT_FIELDS.map((field) => [field, toNumber(row[field])])
    ]);
}

function addLocalDays(dateValue, days) {
    const date = new Date(`${dateValue}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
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
            const rawRange = meterReportRange(dateValue, dateValue);
            const localRange = localDateTimeRange(dateValue, timeFrom, timeTo);
            values.push(
                rawRange.from,
                rawRange.to,
                shiftUtcTimestamp(localRange.from, 7),
                shiftUtcTimestamp(localRange.to, 7)
            );
            const rawFromIndex = values.length - 3;
            const rawToIndex = values.length - 2;
            const localFromIndex = values.length - 1;
            const localToIndex = values.length;
            conditions.push(`(
                pmh.timestamp >= $${rawFromIndex} AND pmh.timestamp <= $${rawToIndex}
                AND ${meterReportTimeSql} >= $${localFromIndex}::timestamp
                AND ${meterReportTimeSql} < $${localToIndex}::timestamp
            )`);
        }
    }
    return conditions.length ? [`(${conditions.join(' OR ')})`] : [];
}

export async function getLocations() {
    const result = await query(`
        SELECT DISTINCT pm_location AS location
        FROM ${CONFIG_TABLE}
        WHERE pm_location IS NOT NULL AND pm_location <> ''
        ORDER BY pm_location
    `);
    return result.rows.map((row) => row.location);
}

export async function getDevices(location = null) {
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
}

export async function queryHourly(pmId, location, param, fromDate, toDate) {
    const column = PARAM_COLUMNS[param];
    if (!column) throw new Error('Invalid parameter');
    if (param === 'energy_kWh') return getPowerMeterEnergyHourly(pmId, location, fromDate, toDate);

    const range = meterReportRange(fromDate, toDate);
    const scope = buildScope({ pmId, location, ...range });
    const localFromIndex = scope.values.length + 1;
    const localToIndex = scope.values.length + 2;
    scope.values.push(`${fromDate} 00:00:00`, `${addLocalDays(toDate, 1)} 00:00:00`);
    const localTime = meterReportTimeSql;
    const result = await query(
        `
            SELECT EXTRACT(HOUR FROM ${localTime})::int AS hour,
                   AVG(pmh.${column}) AS value
            FROM ${HISTORY_TABLE} pmh
            ${scope.join}
            WHERE ${scope.where}
              AND ${localTime} >= $${localFromIndex}::timestamp
              AND ${localTime} < $${localToIndex}::timestamp
            GROUP BY 1
            ORDER BY 1
        `,
        scope.values
    );
    return completeHourlySeries(result.rows);
}

export async function getAllLocationsSummary(month = null, year = null) {
    const today = new Date(`${todayInVietnam()}T00:00:00Z`);
    const targetYear = year ? Number(year) : today.getUTCFullYear();
    const targetMonth = month ? Number(month) : today.getUTCMonth() + 1;
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100
        || !Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
        throw new Error('Invalid month or year');
    }
    const yearMonth = `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
    return getAllLocationsMonthlyCostSummary(yearMonth);
}

export async function getDetailedHistory(filters = {}) {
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
                           ${meterReportTimeSql},
                           'YYYY-MM-DD"T"HH24:MI:SS'
                       ) || '+07:00' AS timestamp,
                       pc.pm_name,
                       pc.pm_location,
                       ${MEASUREMENT_FIELDS.map((field) => `pmh."${field}"`).join(',\n                       ')}
                ${fromClause}
                ORDER BY ${meterReportTimeSql} DESC, pc.pm_name, pc.pm_id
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
    const range = meterReportRange(fromDate, toDate);
    const scope = buildScope({ pmId, location, ...range });
    const localFromIndex = scope.values.length + 1;
    const localToIndex = scope.values.length + 2;
    scope.values.push(`${fromDate} 00:00:00`, `${addLocalDays(toDate, 1)} 00:00:00`);
    const result = await query(
        `
            SELECT to_char(${meterReportTimeSql}, 'YYYY-MM-DD"T"HH24:MI:SS') || '+07:00' AS timestamp,
                   pmh.${column} AS value
            FROM ${HISTORY_TABLE} pmh
            ${scope.join}
            WHERE ${scope.where}
              AND ${meterReportTimeSql} >= $${localFromIndex}::timestamp
              AND ${meterReportTimeSql} < $${localToIndex}::timestamp
            ORDER BY ${meterReportTimeSql}
        `,
        scope.values
    );
    return result.rows.map((row) => ({
        timestamp: row.timestamp,
        value: row.value === null ? null : Number(row.value)
    }));
}
