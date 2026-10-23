import { query } from '../../utils/postgres.js';
import { tariffRateSql, tariffTimeFrameSql } from './powermeter-pricing.js';
import {
    addLocalDays,
    buildCpcDateRange,
    buildCpcMonthRange,
    CPC_ENERGY_SCALE,
    CPC_TABLE,
    normalizeExcludeDates,
    toNumber
} from './cpc-query.js';

function buildEnergyDeltaCte(excludeParam = null) {
    const excludeFilter = excludeParam
        ? `AND r.recorded_at::date <> ALL(${excludeParam}::date[])`
        : '';
    const previousExcludeFilter = excludeParam
        ? `AND previous.recorded_at::date <> ALL(${excludeParam}::date[])`
        : '';

    return `
        WITH source AS (
            SELECT r.recorded_at, r.energy_kwh
            FROM ${CPC_TABLE} r
            WHERE r.recorded_at >= $1::timestamp
              AND r.recorded_at < $2::timestamp
              ${excludeFilter}
            UNION ALL
            SELECT r.recorded_at, r.energy_kwh
            FROM ${CPC_TABLE} r
            WHERE r.recorded_at = (
                SELECT MAX(previous.recorded_at)
                FROM ${CPC_TABLE} previous
                WHERE previous.recorded_at < $1::timestamp
                  ${previousExcludeFilter}
            )
        ), ordered AS (
            SELECT recorded_at,
                   energy_kwh,
                   LAG(recorded_at) OVER (ORDER BY recorded_at) AS previous_recorded_at,
                   LAG(energy_kwh) OVER (ORDER BY recorded_at) AS previous_energy_kwh
            FROM source
        ), deltas AS (
            SELECT recorded_at,
                   previous_recorded_at,
                   (energy_kwh - previous_energy_kwh) * ${CPC_ENERGY_SCALE} AS kwh_used,
                   EXTRACT(EPOCH FROM (recorded_at - previous_recorded_at)) / 3600.0 AS hours
            FROM ordered
        )
    `;
}

function mapCostRows(rows, includeHours = false) {
    return rows.map((row) => ({
        timeFrame: row.time_frame || '',
        ...(includeHours ? { hours: toNumber(row.hours) } : {}),
        mwh: toNumber(row.mwh),
        percent: toNumber(row.percent),
        cost: toNumber(row.cost)
    }));
}

function mapHourlyRows(rows) {
    const current = [];
    const compare = [];

    for (const row of rows) {
        const item = {
            hour: Number(row.hour),
            timeFrame: row.time_frame || '',
            kwh: toNumber(row.kwh),
            cost: toNumber(row.cost)
        };
        (row.dataset === 'current' ? current : compare).push(item);
    }

    return { current, compare };
}

function costBreakdownSelect(includeHours = false) {
    const hours = includeHours ? 'SUM(hours) AS hours,' : '';
    return `
        SELECT time_frame,
               ${hours}
               SUM(kwh_used) AS total_kwh,
               SUM(kwh_used * ${tariffRateSql('time_frame')}) AS total_cost
        FROM classified
        GROUP BY time_frame
    `;
}

export async function getEVNCostSummary(fromDate, toDate, excludeDates = []) {
    try {
        const range = buildCpcDateRange(fromDate, toDate);
        const excluded = normalizeExcludeDates(excludeDates);
        const timeFrame = tariffTimeFrameSql('recorded_at');
        const rate = tariffRateSql('time_frame');
        const result = await query(
            `${buildEnergyDeltaCte('$4')}, classified AS (
                SELECT recorded_at,
                       kwh_used,
                       ${timeFrame} AS time_frame
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND kwh_used >= 0
            )
            SELECT COALESCE(SUM(CASE WHEN recorded_at::date = $3::date
                THEN kwh_used * ${rate} ELSE 0 END), 0) AS today,
                   COALESCE(SUM(CASE WHEN recorded_at::date = $3::date
                THEN kwh_used ELSE 0 END), 0) AS "todayKwh",
                   COALESCE(SUM(kwh_used * ${rate}), 0) AS total,
                   COALESCE(SUM(kwh_used), 0) AS "totalKwh"
            FROM classified`,
            [range.from, range.to, toDate, excluded]
        );

        const row = result.rows[0] || {};
        return {
            today: toNumber(row.today),
            total: toNumber(row.total),
            todayKwh: toNumber(row.todaykwh ?? row.todayKwh),
            totalKwh: toNumber(row.totalkwh ?? row.totalKwh)
        };
    } catch (error) {
        console.error('getEVNCostSummary error', error);
        return { today: 0, total: 0, todayKwh: 0, totalKwh: 0 };
    }
}

export async function getEVNDailyCostBreakdown(targetDate) {
    try {
        const range = buildCpcDateRange(targetDate, targetDate);
        const timeFrame = tariffTimeFrameSql('recorded_at');
        const result = await query(
            `${buildEnergyDeltaCte()}, classified AS (
                SELECT recorded_at,
                       kwh_used,
                       hours,
                       ${timeFrame} AS time_frame
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND previous_recorded_at IS NOT NULL
                  AND kwh_used >= 0
                  AND hours > 0
            ), summary AS (${costBreakdownSelect(true)})
            SELECT time_frame,
                   ROUND(hours::numeric, 1) AS hours,
                   ROUND((total_kwh / 1000.0)::numeric, 2) AS mwh,
                   ROUND((total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER(), 0))::numeric, 1)
                       AS percent,
                   ROUND(total_cost)::bigint AS cost
            FROM summary
            WHERE total_kwh > 0
            ORDER BY CASE time_frame
                WHEN 'Off-peak' THEN 1
                WHEN 'Normal' THEN 2
                ELSE 3
            END`,
            [range.from, range.to]
        );

        return mapCostRows(result.rows, true);
    } catch (error) {
        console.error('getEVNDailyCostBreakdown error', error);
        return [];
    }
}

export async function getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates = []) {
    try {
        const range = buildCpcDateRange(fromDate, toDate);
        const excluded = normalizeExcludeDates(excludeDates);
        const timeFrame = tariffTimeFrameSql('recorded_at');
        const result = await query(
            `${buildEnergyDeltaCte('$3')}, classified AS (
                SELECT recorded_at,
                       kwh_used,
                       ${timeFrame} AS time_frame
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND kwh_used >= 0
            ), summary AS (${costBreakdownSelect()})
            SELECT time_frame,
                   ROUND((total_kwh / 1000.0)::numeric, 2) AS mwh,
                   ROUND((total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER(), 0))::numeric, 1)
                       AS percent,
                   ROUND(total_cost)::bigint AS cost
            FROM summary
            WHERE total_kwh > 0
            ORDER BY CASE time_frame
                WHEN 'Off-peak' THEN 1
                WHEN 'Normal' THEN 2
                ELSE 3
            END`,
            [range.from, range.to, excluded]
        );

        return mapCostRows(result.rows);
    } catch (error) {
        console.error('getEVNPeriodCostBreakdown error', error);
        return [];
    }
}

export async function getEVNHourlyCostBreakdown(targetDate, compareDate = null) {
    try {
        const compare = compareDate || addLocalDays(targetDate, -1);
        const firstDate = targetDate < compare ? targetDate : compare;
        const lastDate = targetDate > compare ? targetDate : compare;
        const range = buildCpcDateRange(firstDate, lastDate);
        const timeFrame = tariffTimeFrameSql('recorded_at');
        const rate = tariffRateSql('time_frame');
        const result = await query(
            `${buildEnergyDeltaCte()}, classified AS (
                SELECT recorded_at::date AS date_only,
                       EXTRACT(HOUR FROM recorded_at)::int AS hour,
                       kwh_used,
                       ${timeFrame} AS time_frame
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND recorded_at::date IN ($3::date, $4::date)
                  AND kwh_used >= 0
            ), hourly AS (
                SELECT date_only,
                       hour,
                       time_frame,
                       SUM(kwh_used) AS kwh
                FROM classified
                GROUP BY date_only, hour, time_frame
            )
            SELECT CASE WHEN date_only = $3::date THEN 'current' ELSE 'compare' END AS dataset,
                   hour,
                   time_frame,
                   ROUND(kwh::numeric, 3) AS kwh,
                   ROUND((kwh * ${rate})::numeric)::bigint AS cost
            FROM hourly
            ORDER BY dataset DESC, hour`,
            [range.from, range.to, targetDate, compare]
        );

        return mapHourlyRows(result.rows);
    } catch (error) {
        console.error('getEVNHourlyCostBreakdown error', error);
        return { current: [], compare: [] };
    }
}

export async function getEVNMonthlyDailyCostBreakdown(yearMonth) {
    try {
        const { monthStart, monthEnd, range } = buildCpcMonthRange(yearMonth);
        const timeFrame = tariffTimeFrameSql('recorded_at');
        const rate = tariffRateSql('time_frame');
        const result = await query(
            `${buildEnergyDeltaCte()}, classified AS (
                SELECT recorded_at::date AS date_only,
                       kwh_used,
                       ${timeFrame} AS time_frame
                FROM deltas
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                  AND recorded_at::date >= $3::date
                  AND recorded_at::date <= $4::date
                  AND kwh_used >= 0
            ), daily AS (
                SELECT date_only,
                       time_frame,
                       SUM(kwh_used) AS kwh,
                       SUM(kwh_used * ${rate}) AS cost
                FROM classified
                GROUP BY date_only, time_frame
            )
            SELECT date_only::text AS date,
                   time_frame,
                   ROUND(kwh::numeric, 2) AS kwh,
                   ROUND(cost)::bigint AS cost
            FROM daily
            ORDER BY date_only, time_frame`,
            [range.from, range.to, monthStart, monthEnd]
        );

        return result.rows.map((row) => ({
            date: row.date,
            timeFrame: row.time_frame || '',
            kwh: toNumber(row.kwh),
            cost: toNumber(row.cost)
        }));
    } catch (error) {
        console.error('getEVNMonthlyDailyCostBreakdown error', error);
        return [];
    }
}
