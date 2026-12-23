import { meterReportRange, meterReportTimeSql } from './meter-report-time.js';
import { counterEvents } from '../../config/counter-events.js';
import { query } from '../../utils/postgres.js';
import { monthlyCostSql, tariffRateSql, tariffTimeFrameSql } from './powermeter-pricing.js';
import {
    previousCounterSamples,
    buildCounterCorrectionCtes,
    buildCounterIntervalsCte,
    buildIntervalAllocationCtes
} from '../shared/counter-interval.js';

const HISTORY_TABLE = 'power.status_history';
const CONFIG_TABLE = 'power.config';

function toNumber(value) {
    return value === null || value === undefined ? 0 : Number(value);
}

function addLocalDays(dateValue, days) {
    const date = new Date(`${dateValue}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function getMonthRange(yearMonth) {
    const match = String(yearMonth).match(/^(\d{4})-(\d{2})$/);
    if (!match) throw new Error('Invalid yearMonth');
    const [, year, month] = match;
    const monthStart = `${year}-${month}-01`;
    const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
    return {
        monthStart,
        monthEnd: `${year}-${month}-${String(lastDay).padStart(2, '0')}`,
        monthEndExclusive: addLocalDays(`${year}-${month}-${String(lastDay).padStart(2, '0')}`, 1)
    };
}

function buildMeterIntervalCtes(meterFilter = '') {
    // Ignored positive readings must not displace the last usable baseline.
    const extra = counterEvents.filter((e) => e.source === 'power' && e.action === 'ignore').length;
    return `
        WITH source_readings AS (
            SELECT pmh.pm_id AS meter_id,
                   pc.pm_location AS location,
                   date_trunc('minute', ${meterReportTimeSql}) AS time_point,
                   pmh."energy_kWh" AS reading
            FROM ${HISTORY_TABLE} pmh
            INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
            WHERE ($5::text IS NULL OR pc.pm_location = $5)
              AND pmh."energy_kWh" >= 0
              AND pmh.timestamp >= $1
              AND pmh.timestamp <= $2
              ${meterFilter}
            UNION ALL
            SELECT pmh.pm_id AS meter_id,
                   pc.pm_location AS location,
                   date_trunc('minute', ${meterReportTimeSql}) AS time_point,
                   pmh."energy_kWh" AS reading
            FROM ${CONFIG_TABLE} pc
            CROSS JOIN LATERAL (
            ${previousCounterSamples(`SELECT timestamp, pm_id, "energy_kWh"
                FROM ${HISTORY_TABLE}
                WHERE pm_id = pc.pm_id AND timestamp < $1`, '"energy_kWh"', 'timestamp', 1 + extra)}
            ) pmh
            WHERE ($5::text IS NULL OR pc.pm_location = $5) ${meterFilter}
            UNION ALL
            SELECT pmh.pm_id AS meter_id,
                   pc.pm_location AS location,
                   date_trunc('minute', ${meterReportTimeSql}) AS time_point,
                   pmh."energy_kWh" AS reading
            FROM ${CONFIG_TABLE} pc
            CROSS JOIN LATERAL (
                SELECT timestamp, pm_id, "energy_kWh"
                FROM ${HISTORY_TABLE}
                WHERE pm_id = pc.pm_id
                  AND timestamp > $2
                  AND "energy_kWh" >= 0
                ORDER BY timestamp LIMIT ${3 + extra}
            ) pmh
            WHERE ($5::text IS NULL OR pc.pm_location = $5) ${meterFilter}
        )${buildCounterCorrectionCtes('power')}${buildCounterIntervalsCte()}${buildIntervalAllocationCtes()}, classified AS (
            SELECT meter_id AS pm_id,
                   location,
                   slot_start AS local_time, sample_minutes,
                   SUM(overlap_seconds) OVER (PARTITION BY meter_id, slot_start) AS covered_seconds,
                   date_only,
                   hour,
                   value AS kwh,
                   estimated,
                   ${tariffTimeFrameSql('slot_start')} AS time_frame
            FROM allocated_intervals
        )
    `;
}

function mapBreakdownRows(rows) {
    return rows.map((row) => ({
        hour: Number(row.hour),
        timeFrame: row.time_frame || '',
        kwh: toNumber(row.kwh),
        cost: toNumber(row.cost),
        longestEstimatedIntervalMinutes: toNumber(row.longest_estimate),
        estimatedIntervals: toNumber(row.estimated_intervals),
        missingIntervals: toNumber(row.missing_intervals),
        ...(row.meter_count == null ? {} : { meterCount: Number(row.meter_count) })
    }));
}

export async function getCostSummary(location, fromDate, toDate, excludeDates = []) {
    const range = meterReportRange(fromDate, toDate);
    const rate = tariffRateSql('time_frame');
    const excludedDates = Array.isArray(excludeDates) ? excludeDates.filter(Boolean) : [];
    const result = await query(
        `${buildMeterIntervalCtes()}
         SELECT COALESCE(SUM(kwh * ${rate}) FILTER (WHERE date_only = $7::date), 0) AS today,
                COALESCE(SUM(kwh) FILTER (WHERE date_only = $7::date), 0) AS "todayKwh",
                COALESCE(SUM(kwh * ${rate}), 0) AS total,
                COALESCE(SUM(kwh), 0) AS "totalKwh",
                COALESCE(SUM(kwh) FILTER (WHERE estimated), 0) AS "estimatedKwh"
         FROM classified
         WHERE date_only <> ALL($6::date[])`,
        [range.from, range.to, fromDate, addLocalDays(toDate, 1), location, excludedDates, toDate]
    );
    const row = result.rows[0] || {};
    return {
        today: toNumber(row.today),
        total: toNumber(row.total),
        todayKwh: toNumber(row.todaykwh ?? row.todayKwh),
        totalKwh: toNumber(row.totalkwh ?? row.totalKwh),
        estimatedKwh: toNumber(row.estimatedkwh ?? row.estimatedKwh)
    };
}

export async function getHourlyCostBreakdown(location, targetDate, compareDate = null, meterIds = []) {
    compareDate = compareDate || addLocalDays(targetDate, -1);
    const firstDate = targetDate < compareDate ? targetDate : compareDate;
    const lastDate = targetDate > compareDate ? targetDate : compareDate;
    const range = meterReportRange(firstDate, lastDate);
    const rate = tariffRateSql('time_frame');
    const meterFilter = 'AND (cardinality($6::text[]) = 0 OR pc.pm_id = ANY($6::text[]))';
    const queryValues = [range.from, range.to, firstDate, addLocalDays(lastDate, 1), location, meterIds,
        targetDate, compareDate];
    const result = await query(
        `${buildMeterIntervalCtes(meterFilter)}, expected_meters AS (
             SELECT COUNT(DISTINCT pm_id)::int AS meter_count
             FROM ${CONFIG_TABLE}
             WHERE pm_location = $5
               AND (cardinality($6::text[]) = 0 OR pm_id = ANY($6::text[]))
         ), calendar_slots AS (
             SELECT generate_series(
                        $7::date::timestamp,
                        $7::date::timestamp + INTERVAL '1 day' - INTERVAL '15 minutes',
                        INTERVAL '15 minutes'
                    ) AS slot_start
             UNION ALL
             SELECT generate_series(
                        $8::date::timestamp,
                        $8::date::timestamp + INTERVAL '1 day' - INTERVAL '15 minutes',
                        INTERVAL '15 minutes'
                    ) AS slot_start
         ), expected AS (
             SELECT slot_start::date AS date_only,
                    EXTRACT(HOUR FROM slot_start)::int AS hour,
                    ${tariffTimeFrameSql('slot_start')} AS time_frame,
                    COUNT(*)::int AS expected_slots
             FROM calendar_slots
             GROUP BY 1, 2, 3
         ), observed AS (
             SELECT date_only, hour, time_frame,
                    MAX(sample_minutes) FILTER (WHERE estimated) AS longest_estimate,
                    SUM(kwh) AS kwh,
                    COUNT(DISTINCT pm_id)::int AS meter_count,
                    COUNT(DISTINCT (pm_id, local_time)) FILTER (WHERE covered_seconds >= 900)::int AS covered_slots,
                    SUM(kwh) FILTER (WHERE estimated) AS estimated_kwh,
                    COUNT(DISTINCT (pm_id, local_time)) FILTER (WHERE estimated)::int AS estimated_intervals
             FROM classified
             WHERE date_only IN ($7::date, $8::date)
             GROUP BY date_only, hour, time_frame
         )
         SELECT CASE WHEN date_only = $7::date THEN 'current' ELSE 'compare' END AS dataset,
                expected.hour, expected.time_frame,
                COALESCE(observed.meter_count, 0) AS meter_count,
                observed.longest_estimate,
                COALESCE(observed.estimated_intervals, 0) AS estimated_intervals,
                GREATEST(expected.expected_slots * expected_meters.meter_count
                    - COALESCE(observed.covered_slots, 0), 0) AS missing_intervals,
                ROUND(COALESCE(observed.kwh, 0)::numeric, 3) AS kwh,
                ROUND((COALESCE(observed.kwh, 0) * ${rate})::numeric)::bigint AS cost
         FROM expected
         CROSS JOIN expected_meters
         LEFT JOIN observed USING (date_only, hour, time_frame)
         ORDER BY dataset DESC, expected.hour, expected.time_frame`,
        queryValues
    );

    const current = [];
    const compare = [];
    for (const row of result.rows) {
        const item = mapBreakdownRows([row])[0];
        (row.dataset === 'current' ? current : compare).push(item);
    }
    return { current, compare };
}

export async function getMonthlyDailyCostBreakdown(location, yearMonth, meterIds = [], endMonth = yearMonth) {
    const { monthStart } = getMonthRange(yearMonth);
    const { monthEnd, monthEndExclusive } = getMonthRange(endMonth);
    const range = meterReportRange(monthStart, monthEnd);
    const rate = tariffRateSql('time_frame');
    const meterFilter = 'AND (cardinality($6::text[]) = 0 OR pc.pm_id = ANY($6::text[]))';
    const queryValues = [range.from, range.to, monthStart, monthEndExclusive, location, meterIds];
    const result = await query(
        `${buildMeterIntervalCtes(meterFilter)}, expected_meters AS (
             SELECT COUNT(DISTINCT pm_id)::int AS meter_count
             FROM ${CONFIG_TABLE}
             WHERE pm_location = $5
               AND (cardinality($6::text[]) = 0 OR pm_id = ANY($6::text[]))
         ), calendar_slots AS (
             SELECT generate_series(
                        $3::date::timestamp,
                        $4::date::timestamp - INTERVAL '15 minutes',
                        INTERVAL '15 minutes'
                    ) AS slot_start
         ), expected AS (
             SELECT slot_start::date AS date_only,
                    ${tariffTimeFrameSql('slot_start')} AS time_frame,
                    COUNT(*)::int AS expected_slots
             FROM calendar_slots
             GROUP BY 1, 2
         ), observed AS (
             SELECT date_only,
                    time_frame,
                    MAX(sample_minutes) FILTER (WHERE estimated) AS longest_estimate,
                    SUM(kwh) AS kwh,
                    COUNT(DISTINCT pm_id)::int AS meter_count,
                    COUNT(DISTINCT (pm_id, local_time)) FILTER (WHERE covered_seconds >= 900)::int AS covered_slots,
                    SUM(kwh) FILTER (WHERE NOT estimated) AS actual_kwh,
                    SUM(kwh) FILTER (WHERE estimated) AS estimated_kwh,
                    COUNT(DISTINCT (pm_id, local_time)) FILTER (WHERE estimated)::int AS estimated_intervals
             FROM classified
             GROUP BY date_only, time_frame
         )
         SELECT expected.date_only::text AS date,
                expected.time_frame,
                COALESCE(observed.meter_count, 0) AS meter_count,
                GREATEST(expected.expected_slots * expected_meters.meter_count
                    - COALESCE(observed.covered_slots, 0), 0) AS missing_intervals,
                ROUND(COALESCE(observed.kwh, 0)::numeric, 2) AS kwh,
                ROUND(COALESCE(observed.actual_kwh, 0)::numeric, 2) AS actual_kwh,
                ROUND(COALESCE(observed.estimated_kwh, 0)::numeric, 2) AS estimated_kwh,
                observed.longest_estimate,
                COALESCE(observed.estimated_intervals, 0) AS estimated_intervals,
                ROUND((COALESCE(observed.kwh, 0) * ${rate}))::bigint AS cost
         FROM expected
         CROSS JOIN expected_meters
         LEFT JOIN observed USING (date_only, time_frame)
         ORDER BY expected.date_only, expected.time_frame`,
        queryValues
    );
    return result.rows.map((row) => ({
        date: row.date,
        timeFrame: row.time_frame || '',
        kwh: toNumber(row.kwh),
        actualKwh: toNumber(row.actual_kwh),
        estimatedKwh: toNumber(row.estimated_kwh),
        longestEstimatedIntervalMinutes: toNumber(row.longest_estimate),
        estimatedIntervals: toNumber(row.estimated_intervals),
        missingIntervals: Number(row.missing_intervals),
        meterCount: Number(row.meter_count),
        cost: toNumber(row.cost)
    }));
}

export async function getLocationTotals(monthStart, monthEnd, today) {
    const monthEndExclusive = addLocalDays(monthEnd, 1);
    const range = meterReportRange(monthStart, monthEnd);
    const rate = tariffRateSql('time_frame');
    const result = await query(
        `${buildMeterIntervalCtes()}
         SELECT location,
                SUM(kwh) FILTER (WHERE date_only = $6::date) AS today_kwh,
                ROUND(SUM(kwh)::numeric, 2) AS monthly_kwh,
                ROUND(SUM(kwh * ${rate}))::bigint AS monthly_cost
         FROM classified
         WHERE date_only >= $3::date AND date_only < $4::date
         GROUP BY location
         ORDER BY location`,
        [range.from, range.to, monthStart, monthEndExclusive, null, today]
    );
    return result.rows.map((row) => ({
        location: row.location,
        today_kwh: toNumber(row.today_kwh),
        monthly_kwh: toNumber(row.monthly_kwh),
        monthly_cost: toNumber(row.monthly_cost)
    }));
}

export async function getPowerMeterEnergyHourly(pmId, location, fromDate, toDate) {
    const range = meterReportRange(fromDate, toDate);
    const meterFilter = pmId ? 'AND pc.pm_id = $6' : '';
    const values = [range.from, range.to, fromDate, addLocalDays(toDate, 1), pmId ? null : location || null];
    if (pmId) values.push(pmId);
    const result = await query(
        `${buildMeterIntervalCtes(meterFilter)}
         SELECT hour, SUM(kwh) AS value
         FROM classified
         GROUP BY hour
         ORDER BY hour`,
        values
    );
    const valuesByHour = new Map(result.rows.map((row) => [Number(row.hour), Number(row.value)]));
    return Array.from({ length: 24 }, (_, hour) => ({
        hour,
        value: valuesByHour.get(hour) ?? null
    }));
}

export async function getMeterMonthlyCosts(location, fromDate, toDate) {
    const range = meterReportRange(fromDate, toDate);
    const result = await query(
        buildMeterIntervalCtes() + monthlyCostSql('ROUND(SUM(kwh)::numeric, 2)'),
        [range.from, range.to, fromDate, addLocalDays(toDate, 1), location]
    );
    return result.rows;
}
