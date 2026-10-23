import { query } from '../../utils/postgres.js';
import {
    buildCpcDateRange,
    buildCpcDateTimeRange,
    completeHourlySeries,
    CPC_PARAMS,
    CPC_TABLE,
    cpcTimestampSql,
    getCpcEnergyExpression,
    getCpcParameterExpression,
    toNumber
} from './cpc-query.js';

function buildEnergySourceSql(energyExpression) {
    return `
        WITH source AS (
            SELECT r.recorded_at, ${energyExpression} AS energy
            FROM ${CPC_TABLE} r
            WHERE r.recorded_at >= $1::timestamp
              AND r.recorded_at < $2::timestamp
            UNION ALL
            SELECT r.recorded_at, ${energyExpression} AS energy
            FROM ${CPC_TABLE} r
            WHERE r.recorded_at = (
                SELECT MAX(previous.recorded_at)
                FROM ${CPC_TABLE} previous
                WHERE previous.recorded_at < $1::timestamp
            )
        ), deltas AS (
            SELECT recorded_at,
                   energy - LAG(energy) OVER (ORDER BY recorded_at) AS kwh_used
            FROM source
        )
    `;
}

/** Get the parameters supported by the CPC raw reading schema. */
export async function getEVNParams() {
    return CPC_PARAMS;
}

/** Query a parameter as a 24-hour series in Vietnam local time. */
export async function queryEVNHourly(param, fromDate, toDate) {
    const expression = getCpcParameterExpression(param);
    if (!expression) throw new Error('Invalid parameter');

    if (getCpcEnergyExpression(param)) {
        return queryEVNEnergyHourly(param, fromDate, toDate);
    }

    try {
        const range = buildCpcDateRange(fromDate, toDate);
        const result = await query(
            `
                SELECT EXTRACT(HOUR FROM r.recorded_at)::int AS hour,
                       AVG(${expression}) AS value
                FROM ${CPC_TABLE} r
                WHERE r.recorded_at >= $1::timestamp
                  AND r.recorded_at < $2::timestamp
                GROUP BY 1
                ORDER BY 1
            `,
            [range.from, range.to]
        );
        return completeHourlySeries(result.rows);
    } catch (error) {
        console.error('queryEVNHourly error', error);
        return [];
    }
}

/** Query a parameter without aggregation for the report/chart raw mode. */
export async function queryEVNRaw(param, fromDate, toDate) {
    const expression = getCpcParameterExpression(param);
    if (!expression) throw new Error('Invalid parameter');

    try {
        const range = buildCpcDateRange(fromDate, toDate);
        const result = await query(
            `
                SELECT ${cpcTimestampSql('r')} AS timestamp,
                       ${expression} AS value
                FROM ${CPC_TABLE} r
                WHERE r.recorded_at >= $1::timestamp
                  AND r.recorded_at < $2::timestamp
                ORDER BY r.recorded_at
            `,
            [range.from, range.to]
        );

        return result.rows.map((row) => ({
            timestamp: row.timestamp,
            value: row.value === null ? null : Number(row.value)
        }));
    } catch (error) {
        console.error('queryEVNRaw error', error);
        return [];
    }
}

/** Calculate hourly consumption from a cumulative CPC energy counter. */
export async function queryEVNEnergyHourly(energyParam, fromDate, toDate) {
    const expression = getCpcEnergyExpression(energyParam);
    if (!expression) throw new Error('Invalid energy parameter');

    try {
        const range = buildCpcDateRange(fromDate, toDate);
        const result = await query(
            `${buildEnergySourceSql(expression)}
                SELECT EXTRACT(HOUR FROM recorded_at)::int AS hour,
                       SUM(kwh_used) AS value
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND kwh_used >= 0
                GROUP BY 1
                ORDER BY 1
            `,
            [range.from, range.to]
        );
        return completeHourlySeries(result.rows);
    } catch (error) {
        console.error('queryEVNEnergyHourly error', error);
        return [];
    }
}

/** Get paginated CPC readings for the EVN report table. */
export async function getEVNDetailedHistory({
    dateFrom,
    dateTo,
    timeFrom = '00:00',
    timeTo = '23:59',
    page = 1,
    pageSize = 50
}) {
    try {
        const range = buildCpcDateTimeRange(dateFrom, dateTo, timeFrom, timeTo);
        const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
        const limit = Math.min(500, Math.max(1, Number.parseInt(pageSize, 10) || 50));
        const offset = (currentPage - 1) * limit;
        const currentAverage = getCpcParameterExpression('current_avg');
        const voltageAverage = getCpcParameterExpression('voltage_LN_avg');
        const powerFactor = getCpcParameterExpression('power_factor');

        const [countResult, dataResult] = await Promise.all([
            query(
                `
                    SELECT COUNT(*) AS total
                    FROM ${CPC_TABLE} r
                    WHERE r.recorded_at >= $1::timestamp
                      AND r.recorded_at < $2::timestamp
                `,
                [range.from, range.to]
            ),
            query(
                `
                    SELECT ${cpcTimestampSql('r')} AS timestamp,
                           r.power_total,
                           ${currentAverage} AS current_avg,
                           ${voltageAverage} AS voltage_LN_avg,
                           ${powerFactor} AS power_factor,
                           r.energy_kwh,
                           r.energy_bt,
                           r.energy_cd,
                           r.energy_td
                    FROM ${CPC_TABLE} r
                    WHERE r.recorded_at >= $1::timestamp
                      AND r.recorded_at < $2::timestamp
                    ORDER BY r.recorded_at DESC
                    OFFSET $3
                    LIMIT $4
                `,
                [range.from, range.to, offset, limit]
            )
        ]);

        const totalRows = Number(countResult.rows[0]?.total || 0);
        return {
            data: dataResult.rows.map((row) => ({
                timestamp: row.timestamp,
                power_total: toNumber(row.power_total),
                current_avg: toNumber(row.current_avg),
                voltage_LN_avg: toNumber(row.voltage_ln_avg ?? row.voltage_LN_avg),
                power_factor: toNumber(row.power_factor),
                energy_kWh: toNumber(row.energy_kwh),
                energy_bt: toNumber(row.energy_bt),
                energy_cd: toNumber(row.energy_cd),
                energy_td: toNumber(row.energy_td)
            })),
            pagination: {
                page: currentPage,
                pageSize: limit,
                totalRows,
                totalPages: Math.ceil(totalRows / limit)
            }
        };
    } catch (error) {
        console.error('getEVNDetailedHistory error', error);
        return {
            data: [],
            pagination: { page: 1, pageSize: 50, totalRows: 0, totalPages: 0 }
        };
    }
}

/** Get the latest cumulative CPC energy values for the dashboard. */
export async function getLatestEVNEnergy() {
    try {
        const result = await query(
            `
                SELECT ${cpcTimestampSql('r')} AS timestamp,
                       r.energy_kwh AS energy_total,
                       r.energy_bt AS energy_normal,
                       r.energy_cd AS energy_rush,
                       r.energy_td AS energy_off
                FROM ${CPC_TABLE} r
                ORDER BY r.recorded_at DESC
                LIMIT 1
            `
        );
        const row = result.rows[0];
        return row
            ? {
                  energy_total: toNumber(row.energy_total),
                  energy_normal: toNumber(row.energy_normal),
                  energy_rush: toNumber(row.energy_rush),
                  energy_off: toNumber(row.energy_off),
                  timestamp: row.timestamp
              }
            : emptyLatestEnergy();
    } catch (error) {
        console.error('getLatestEVNEnergy error', error);
        return emptyLatestEnergy();
    }
}

function emptyLatestEnergy() {
    return {
        energy_total: 0,
        energy_normal: 0,
        energy_rush: 0,
        energy_off: 0,
        timestamp: null
    };
}
