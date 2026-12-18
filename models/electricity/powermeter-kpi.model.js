import {
    query,
    shiftUtcTimestamp,
    storedLocalDateRange,
    storedLocalTimestampSql
} from '../../utils/postgres.js';
import { tariffRateSql, tariffTimeFrameSql } from './powermeter-pricing.js';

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
    const monthEnd = `${year}-${month}-${String(lastDay).padStart(2, '0')}`;
    return { monthStart, monthEnd };
}

function mapBreakdownRows(rows) {
    return rows.map((row) => ({
        hour: Number(row.hour),
        timeFrame: row.time_frame || '',
        kwh: toNumber(row.kwh),
        cost: toNumber(row.cost)
    }));
}

export async function getCostSummary(location, fromDate, toDate, excludeDates = []) {
    try {
        const range = storedLocalDateRange(fromDate, toDate);
        const startBuffer = shiftUtcTimestamp(range.from, -2);
        const localTime = storedLocalTimestampSql('time_point');
        const timeFrame = tariffTimeFrameSql('local_time');
        const rate = tariffRateSql('time_frame');
        const excludedDates = Array.isArray(excludeDates) ? excludeDates.filter(Boolean) : [];

        const result = await query(
            `
                WITH readings AS (
                    SELECT date_trunc('minute', pmh.timestamp) AS time_point,
                           pmh.pm_id,
                           MAX(pmh."energy_kWh") AS energy
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pc.pm_location = $6
                      AND pmh.timestamp >= $1
                      AND pmh.timestamp < $2
                    GROUP BY 1, pmh.pm_id
                ), deltas AS (
                    SELECT pm_id,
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
                    SELECT time_point,
                           previous_time_point,
                           previous_energy,
                           previous_previous_energy,
                           ${localTime} AS local_time,
                           kwh_used
                    FROM deltas
                ), classified AS (
                    SELECT local_time, kwh_used,
                           ${timeFrame} AS time_frame
                    FROM local_data
                    WHERE local_time >= $3::date
                      AND local_time < ($4::date + INTERVAL '1 day')
                      AND local_time::date <> ALL($5::date[])
                      AND kwh_used >= 0
                      AND previous_time_point IS NOT NULL
                      AND time_point - previous_time_point <= INTERVAL '15 minutes'
                      AND previous_energy > 0
                      AND (
                          previous_previous_energy IS NULL
                          OR previous_energy >= previous_previous_energy
                      )
                )
                SELECT COALESCE(SUM(CASE WHEN local_time::date = $4::date
                    THEN kwh_used * ${rate} ELSE 0 END), 0) AS today,
                       COALESCE(SUM(CASE WHEN local_time::date = $4::date
                    THEN kwh_used ELSE 0 END), 0) AS "todayKwh",
                       COALESCE(SUM(kwh_used * ${rate}), 0) AS total,
                       COALESCE(SUM(kwh_used), 0) AS "totalKwh"
                FROM classified
            `,
            [startBuffer, range.to, fromDate, toDate, excludedDates, location]
        );

        const row = result.rows[0] || {};
        return {
            today: toNumber(row.today),
            total: toNumber(row.total),
            todayKwh: toNumber(row.todayKwh),
            totalKwh: toNumber(row.totalKwh)
        };
    } catch (error) {
        console.error('getCostSummary error', error);
        return { today: 0, total: 0, todayKwh: 0, totalKwh: 0 };
    }
}

export async function getHourlyCostBreakdown(
    location,
    targetDate,
    compareDate = null,
    meterIds = []
) {
    try {
        compareDate = compareDate || addLocalDays(targetDate, -1);
        const firstDate = targetDate < compareDate ? targetDate : compareDate;
        const lastDate = targetDate > compareDate ? targetDate : compareDate;
        const range = storedLocalDateRange(firstDate, lastDate);
        const startBuffer = shiftUtcTimestamp(range.from, -2);
        const localTime = storedLocalTimestampSql('time_point');
        const timeFrame = tariffTimeFrameSql('local_time');
        const rate = tariffRateSql('time_frame');
        const meterIdFilter =
            Array.isArray(meterIds) && meterIds.length ? 'AND pc.pm_id = ANY($6::text[])' : '';
        const queryValues = [startBuffer, range.to, targetDate, compareDate, location];
        if (meterIdFilter) queryValues.push(meterIds);

        const result = await query(
            `
                WITH readings AS (
                    SELECT date_trunc('minute', pmh.timestamp) AS time_point,
                           pmh.pm_id,
                           MAX(pmh."energy_kWh") AS energy
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pc.pm_location = $5
                      AND pmh.timestamp >= $1
                      AND pmh.timestamp < $2
                      ${meterIdFilter}
                    GROUP BY 1, pmh.pm_id
                ), deltas AS (
                    SELECT pm_id,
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
                    SELECT time_point,
                           previous_time_point,
                           previous_energy,
                           previous_previous_energy,
                           ${localTime} AS local_time,
                           kwh_used
                    FROM deltas
                ), classified AS (
                    SELECT local_time::date AS date_only,
                           EXTRACT(HOUR FROM local_time)::int AS hour,
                           kwh_used,
                           ${timeFrame} AS time_frame
                    FROM local_data
                    WHERE local_time::date IN ($3::date, $4::date)
                      AND kwh_used >= 0
                      AND previous_time_point IS NOT NULL
                      AND time_point - previous_time_point <= INTERVAL '15 minutes'
                      AND previous_energy > 0
                      AND (
                          previous_previous_energy IS NULL
                          OR previous_energy >= previous_previous_energy
                      )
                ), hourly AS (
                    SELECT date_only, hour, time_frame, SUM(kwh_used) AS kwh
                    FROM classified
                    GROUP BY date_only, hour, time_frame
                )
                SELECT CASE WHEN date_only = $3::date THEN 'current' ELSE 'compare' END AS dataset,
                       hour,
                       time_frame,
                       ROUND(kwh, 3) AS kwh,
                       ROUND(kwh * ${rate})::bigint AS cost
                FROM hourly
                ORDER BY dataset DESC, hour
            `,
            queryValues
        );

        const current = [];
        const compare = [];
        for (const row of result.rows) {
            const item = mapBreakdownRows([row])[0];
            (row.dataset === 'current' ? current : compare).push(item);
        }
        return { current, compare };
    } catch (error) {
        console.error('getHourlyCostBreakdown error', error);
        return { current: [], compare: [] };
    }
}

export async function getMonthlyDailyCostBreakdown(location, yearMonth, meterIds = []) {
    try {
        const { monthStart, monthEnd } = getMonthRange(yearMonth);
        const range = storedLocalDateRange(monthStart, monthEnd);
        const startBuffer = shiftUtcTimestamp(range.from, -2);
        const localTime = storedLocalTimestampSql('time_point');
        const timeFrame = tariffTimeFrameSql('local_time');
        const rate = tariffRateSql('time_frame');
        const meterIdFilter =
            Array.isArray(meterIds) && meterIds.length ? 'AND pc.pm_id = ANY($6::text[])' : '';
        const queryValues = [startBuffer, range.to, monthStart, monthEnd, location];
        if (meterIdFilter) queryValues.push(meterIds);

        const result = await query(
            `
                WITH readings AS (
                    SELECT date_trunc('minute', pmh.timestamp) AS time_point,
                           pmh.pm_id,
                           MAX(pmh."energy_kWh") AS energy
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pc.pm_location = $5
                      AND pmh.timestamp >= $1
                      AND pmh.timestamp < $2
                      ${meterIdFilter}
                    GROUP BY 1, pmh.pm_id
                ), deltas AS (
                    SELECT pm_id,
                           time_point,
                           energy,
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
                ), deltas_with_quality AS (
                    SELECT d.*,
                           ROUND(EXTRACT(EPOCH FROM (
                               d.time_point - d.previous_time_point
                           )) / 900)::int AS interval_count,
                           CASE
                               WHEN d.previous_time_point IS NULL THEN 'MISSING'
                               WHEN d.previous_energy > 0
                                AND d.energy >= d.previous_energy
                                AND (
                                    d.previous_previous_energy IS NULL
                                    OR d.previous_energy >= d.previous_previous_energy
                                )
                                AND MOD(EXTRACT(EPOCH FROM (
                                    d.time_point - d.previous_time_point
                                ))::bigint, 900) = 0
                                AND d.time_point - d.previous_time_point = INTERVAL '15 minutes'
                                   THEN 'ACTUAL'
                               WHEN d.previous_energy > 0
                                AND d.energy >= d.previous_energy
                                AND (
                                    d.previous_previous_energy IS NULL
                                    OR d.previous_energy >= d.previous_previous_energy
                                )
                                AND MOD(EXTRACT(EPOCH FROM (
                                    d.time_point - d.previous_time_point
                                ))::bigint, 900) = 0
                                AND d.time_point - d.previous_time_point > INTERVAL '15 minutes'
                                   THEN 'ESTIMATED'
                               ELSE 'MISSING'
                           END AS quality
                    FROM deltas d
                ), interval_data AS (
                    SELECT d.time_point,
                           d.kwh_used,
                           d.interval_count,
                           d.quality,
                           slot.slot_time - INTERVAL '15 minutes' AS local_time,
                           CASE
                               WHEN d.quality = 'ACTUAL' THEN d.kwh_used
                               WHEN d.quality = 'ESTIMATED' THEN d.kwh_used / NULLIF(d.interval_count, 0)
                               ELSE 0
                           END AS allocated_kwh
                    FROM deltas_with_quality d
                    CROSS JOIN LATERAL generate_series(
                        GREATEST(d.previous_time_point + INTERVAL '15 minutes', $3::date + INTERVAL '15 minutes'),
                        LEAST(d.time_point, $4::date + INTERVAL '1 day'),
                        INTERVAL '15 minutes'
                    ) AS slot(slot_time)
                    WHERE d.previous_time_point IS NOT NULL
                ), classified AS (
                    SELECT local_time::date AS date_only,
                           allocated_kwh,
                           quality,
                           ${timeFrame} AS time_frame
                    FROM interval_data
                    WHERE local_time >= $3::date
                      AND local_time < ($4::date + INTERVAL '1 day')
                )
                SELECT date_only::text AS date,
                       time_frame,
                       ROUND(SUM(allocated_kwh), 2) AS kwh,
                       ROUND(SUM(allocated_kwh) FILTER (WHERE quality = 'ACTUAL'), 2) AS actual_kwh,
                       ROUND(SUM(allocated_kwh) FILTER (WHERE quality = 'ESTIMATED'), 2) AS estimated_kwh,
                       COUNT(*) FILTER (WHERE quality = 'ESTIMATED') AS estimated_intervals,
                       COUNT(*) FILTER (WHERE quality = 'MISSING') AS missing_intervals,
                       ROUND(SUM(allocated_kwh * ${rate}))::bigint AS cost
                FROM classified
                GROUP BY date_only, time_frame
                ORDER BY date_only, time_frame
            `,
            queryValues
        );

        return result.rows.map((row) => ({
            date: row.date,
            timeFrame: row.time_frame || '',
            kwh: toNumber(row.kwh),
            actualKwh: toNumber(row.actual_kwh),
            estimatedKwh: toNumber(row.estimated_kwh),
            estimatedIntervals: toNumber(row.estimated_intervals),
            missingIntervals: toNumber(row.missing_intervals),
            cost: toNumber(row.cost)
        }));
    } catch (error) {
        console.error('getMonthlyDailyCostBreakdown error', error);
        throw error;
    }
}
