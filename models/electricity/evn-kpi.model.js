import { query } from '../../utils/postgres.js';
import { monthlyCostSql, tariffRateSql, tariffTimeFrameSql } from './powermeter-pricing.js';
import {
    previousCounterSamples,
    buildCounterCorrectionCtes,
    buildCounterIntervalsCte,
    buildIntervalAllocationCtes
} from '../shared/counter-interval.js';
import {
    addLocalDays,
    buildCpcDateRange,
    buildCpcMonthRange,
    completeHourlySeries,
    CPC_ENERGY_SCALE,
    CPC_TABLE,
    getCpcEnergyExpression,
    normalizeExcludeDates,
    toNumber
} from './cpc-query.js';

/**
 * One canonical EVN interval calculation for every report endpoint.
 * CPC timestamps are stored as Vietnam local time. Cumulative readings are
 * converted to deltas before being clipped to the requested [from, to) period,
 * then distributed over 15 minute tariff buckets. This keeps midnight and
 * tariff-boundary allocations consistent between cards and charts.
 */
function buildCpcIntervalCtes(energyExpression = 'r.energy_kwh', period = null) {
    // A gap inside the period changes tariff allocation, not the register difference.
    const quality = period ? `
                   NOT BOOL_OR(interval_start = date_trunc('${period}', slot_start)
                               AND NOT start_corrected) OVER period_rows
                   OR NOT BOOL_OR(interval_end = date_trunc('${period}', slot_start)
                                  + INTERVAL '1 ${period}' AND NOT end_corrected) OVER period_rows
                   OR BOOL_OR(counter_reset) OVER period_rows AS estimated,
                   estimated AS allocation_estimated,` : '';
    return `
        WITH raw_readings AS (
            SELECT 'EVN'::text AS meter_id,
                   'EVN'::text AS location,
                   r.recorded_at AS time_point,
                   ${energyExpression} AS reading
            FROM ${CPC_TABLE} r
            WHERE ${energyExpression} IS NOT NULL
              AND ${energyExpression} >= 0
              AND r.recorded_at >= $1::timestamp
              AND r.recorded_at < $2::timestamp
            UNION ALL
            ${previousCounterSamples(`SELECT 'EVN'::text AS meter_id,
                    'EVN'::text AS location,
                    r.recorded_at AS time_point,
                    ${energyExpression} AS reading
             FROM ${CPC_TABLE} r
             WHERE r.recorded_at < $1::timestamp`, energyExpression, 'r.recorded_at')}
            UNION ALL
            (SELECT 'EVN'::text AS meter_id,
                   'EVN'::text AS location,
                   r.recorded_at AS time_point,
                   ${energyExpression} AS reading
            FROM ${CPC_TABLE} r
            WHERE ${energyExpression} IS NOT NULL
              AND ${energyExpression} >= 0
              AND r.recorded_at >= $2::timestamp
             ORDER BY r.recorded_at LIMIT 3)
        ), closing_candidates AS (
            -- CPC records closing readings at 23:59:59 or a few seconds after midnight.
            SELECT *, CASE
                WHEN time_point::time = TIME '23:59:59' THEN time_point + INTERVAL '1 second'
                WHEN time_point::time <= TIME '00:00:05' THEN date_trunc('day', time_point)
                ELSE time_point END AS boundary
            FROM raw_readings
        ), source_readings AS (
            SELECT meter_id, location, reading, boundary AS time_point
            FROM (
                SELECT *, DENSE_RANK() OVER (
                    PARTITION BY boundary ORDER BY ABS(EXTRACT(EPOCH FROM time_point - boundary)), time_point
                ) AS proximity
                FROM closing_candidates
            ) ranked
            WHERE proximity = 1
        )${buildCounterCorrectionCtes('evn')}${buildCounterIntervalsCte({
            estimatedAfterMinutes: 31,
            scale: String(CPC_ENERGY_SCALE)
        })}${buildIntervalAllocationCtes({
            startBoundary: '$1::timestamp',
            endBoundary: '$2::timestamp',
            slotMinutes: 15
        })}, classified AS (
            SELECT slot_start,
                   date_only,
                   hour,
                   value AS kwh,
                   overlap_seconds,
                   ${quality}
                   ${tariffTimeFrameSql('slot_start')} AS time_frame
            FROM allocated_intervals
            ${period ? `WINDOW period_rows AS (PARTITION BY date_trunc('${period}', slot_start))` : ''}
        )
    `;
}

export async function getEVNEnergyHourly(parameter, fromDate, toDate) {
    const energyExpression = getCpcEnergyExpression(parameter);
    if (!energyExpression) throw new Error('Invalid energy parameter');

    const range = buildCpcDateRange(fromDate, toDate);
    const result = await query(
        `${buildCpcIntervalCtes(energyExpression)}
         SELECT hour, SUM(kwh) AS value
         FROM classified
         WHERE date_only >= $3::date AND date_only < $4::date
         GROUP BY hour
         ORDER BY hour`,
        [range.from, range.to, fromDate, addLocalDays(toDate, 1)]
    );
    return completeHourlySeries(result.rows);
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

function costBreakdownSelect(includeHours = false, where = '') {
    const hours = includeHours ? 'SUM(overlap_seconds) / 3600.0 AS hours,' : '';
    const rate = tariffRateSql('time_frame');
    return `
        SELECT time_frame,
               ${hours}
               SUM(kwh) AS total_kwh,
               SUM(kwh * ${rate}) AS total_cost
        FROM classified
        ${where}
        GROUP BY time_frame
    `;
}

export async function getEVNCostSummary(fromDate, toDate, excludeDates = [], summaryDate = toDate) {
    const range = buildCpcDateRange(fromDate, toDate);
    const excluded = normalizeExcludeDates(excludeDates);
    const rate = tariffRateSql('time_frame');
    const result = await query(
        `${buildCpcIntervalCtes()}
         SELECT COALESCE(SUM(kwh * ${rate}) FILTER (WHERE date_only = $3::date), 0) AS today,
                COALESCE(SUM(kwh) FILTER (WHERE date_only = $3::date), 0) AS "todayKwh",
                COALESCE(SUM(kwh * ${rate}), 0) AS total,
                COALESCE(SUM(kwh), 0) AS "totalKwh",
                COUNT(*) > 0 AS "hasData"
         FROM classified
         WHERE date_only <> ALL($4::date[])`,
        [range.from, range.to, summaryDate, excluded]
    );
    const row = result.rows[0] || {};
    return {
        today: toNumber(row.today),
        total: toNumber(row.total),
        todayKwh: toNumber(row.todaykwh ?? row.todayKwh),
        totalKwh: toNumber(row.totalkwh ?? row.totalKwh),
        hasData: Boolean(row.hasdata ?? row.hasData)
    };
}

export async function getEVNDailyCostBreakdown(targetDate) {
    const range = buildCpcDateRange(targetDate, targetDate);
    const result = await query(
        `${buildCpcIntervalCtes()}, summary AS (${costBreakdownSelect(true)})
         SELECT time_frame,
                ROUND(hours::numeric, 2) AS hours,
                ROUND((total_kwh / 1000.0)::numeric, 2) AS mwh,
                ROUND((total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER (), 0))::numeric, 1) AS percent,
                ROUND(total_cost)::bigint AS cost
         FROM summary
         WHERE total_kwh > 0
         ORDER BY CASE time_frame WHEN 'Off-peak' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END`,
        [range.from, range.to]
    );
    return mapCostRows(result.rows, true);
}

export async function getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates = []) {
    const range = buildCpcDateRange(fromDate, toDate);
    const excluded = normalizeExcludeDates(excludeDates);
    const result = await query(
        `${buildCpcIntervalCtes()}, summary AS (
             ${costBreakdownSelect(false, 'WHERE date_only <> ALL($3::date[])')}
         )
         SELECT time_frame,
                ROUND((total_kwh / 1000.0)::numeric, 2) AS mwh,
                ROUND((total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER (), 0))::numeric, 1) AS percent,
                ROUND(total_cost)::bigint AS cost
         FROM summary
         WHERE total_kwh > 0
         ORDER BY CASE time_frame WHEN 'Off-peak' THEN 1 WHEN 'Normal' THEN 2 ELSE 3 END`,
        [range.from, range.to, excluded]
    );
    return mapCostRows(result.rows);
}

export async function getEVNHourlyCostBreakdown(targetDate, compareDate = null) {
    const compare = compareDate || addLocalDays(targetDate, -1);
    const firstDate = targetDate < compare ? targetDate : compare;
    const lastDate = targetDate > compare ? targetDate : compare;
    const range = buildCpcDateRange(firstDate, lastDate);
    const rate = tariffRateSql('time_frame');
    const result = await query(
        `${buildCpcIntervalCtes()}, hourly AS (
             SELECT date_only, hour, time_frame, SUM(kwh) AS kwh
             FROM classified
             GROUP BY date_only, hour, time_frame
         )
         SELECT CASE WHEN date_only = $3::date THEN 'current' ELSE 'compare' END AS dataset,
                hour, time_frame, ROUND(kwh::numeric, 3) AS kwh,
                ROUND((kwh * ${rate})::numeric)::bigint AS cost
         FROM hourly
         WHERE date_only IN ($3::date, $4::date)
         ORDER BY dataset DESC, hour`,
        [range.from, range.to, targetDate, compare]
    );
    return mapHourlyRows(result.rows);
}

export async function getEVNMonthlyDailyCostBreakdown(yearMonth) {
    const { monthStart, monthEnd, range } = buildCpcMonthRange(yearMonth);
    const rate = tariffRateSql('time_frame');
    const result = await query(
        `${buildCpcIntervalCtes('r.energy_kwh', 'day')}
         SELECT date_only::text AS date,
                time_frame,
                BOOL_OR(estimated) AS estimated,
                BOOL_OR(allocation_estimated) AS allocation_estimated,
                SUM(kwh) AS kwh,
                ROUND(SUM(kwh * ${rate}))::bigint AS cost
         FROM classified
         WHERE date_only BETWEEN $3::date AND $4::date
         GROUP BY date_only, time_frame
         ORDER BY date_only, time_frame`,
        [range.from, range.to, monthStart, monthEnd]
    );
    return result.rows.map((row) => ({
        date: row.date,
        estimated: row.estimated,
        allocationEstimated: row.allocation_estimated,
        timeFrame: row.time_frame || '',
        kwh: toNumber(row.kwh),
        cost: toNumber(row.cost)
    }));
}

export async function getEVNMonthlyCosts(fromDate, toDate) {
    const range = buildCpcDateRange(fromDate, toDate);
    const result = await query(buildCpcIntervalCtes('r.energy_kwh', 'month') + monthlyCostSql(), [range.from, range.to]);
    return result.rows;
}
