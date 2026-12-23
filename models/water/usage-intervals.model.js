import { localDateRange, localTimestampSql, query } from '../../utils/postgres.js';
import {
    previousCounterSamples,
    buildCounterCorrectionCtes,
    buildCounterIntervalsCte,
    buildIntervalAllocationCtes
} from '../shared/counter-interval.js';

const CONFIG_TABLE = 'flow.config';
const HISTORY_TABLE = 'flow.status_history';
const LOCAL_TIME = localTimestampSql('h.timestamp');

function normalizeFilters(values) {
    return Array.isArray(values)
        ? values.map((value) => String(value).trim()).filter(Boolean)
        : [];
}

function buildIntervalCtes() {
    return `
        WITH scoped_devices AS (
            SELECT fm_id, fm_location
            FROM ${CONFIG_TABLE}
            WHERE is_active = TRUE
              AND fm_location IS NOT NULL
              AND fm_location <> ''
              AND ($5::text[] IS NULL OR cardinality($5::text[]) = 0 OR fm_location = ANY($5::text[]))
              AND ($6::text[] IS NULL OR cardinality($6::text[]) = 0 OR fm_id = ANY($6::text[]))
        ), source_readings AS (
            SELECT d.fm_id AS meter_id,
                   d.fm_location AS location,
                   ${LOCAL_TIME} AS time_point,
                   h.total AS reading
            FROM scoped_devices d
            INNER JOIN ${HISTORY_TABLE} h ON h.fm_id = d.fm_id
            WHERE h.timestamp >= $1 AND h.timestamp <= $2 AND h.total >= 0
            UNION ALL
            SELECT d.fm_id AS meter_id,
                   d.fm_location AS location,
                   ${LOCAL_TIME} AS time_point,
                   h.total AS reading
            FROM scoped_devices d
            INNER JOIN LATERAL (
            ${previousCounterSamples(`SELECT timestamp, total
                FROM ${HISTORY_TABLE}
                WHERE fm_id = d.fm_id AND timestamp < $1`, 'total')}
            ) h ON TRUE
            UNION ALL
            SELECT d.fm_id AS meter_id,
                   d.fm_location AS location,
                   ${LOCAL_TIME} AS time_point,
                   h.total AS reading
            FROM scoped_devices d
            CROSS JOIN LATERAL (
                SELECT timestamp, total FROM ${HISTORY_TABLE}
                WHERE fm_id = d.fm_id AND timestamp > $2 AND total >= 0
                ORDER BY timestamp LIMIT 3
            ) h
        )${buildCounterCorrectionCtes('water')}${buildCounterIntervalsCte()}${buildIntervalAllocationCtes()}, classified AS (
            SELECT meter_id AS fm_id,
                   location,
                   slot_start, sample_minutes,
                   value AS usage_m3,
                   estimated
            FROM allocated_intervals
        )
    `;
}

function getRangeValues(fromDate, toDate, locations, deviceIds) {
    if (!fromDate || !toDate || fromDate > toDate) {
        throw new Error('A valid fromDate and toDate range is required');
    }
    const range = localDateRange(fromDate, toDate);
    const nextDay = new Date(`${toDate}T00:00:00Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    const toLocal = nextDay.toISOString().slice(0, 10);
    return [range.from, range.to, `${fromDate} 00:00:00`, `${toLocal} 00:00:00`,
        normalizeFilters(locations), normalizeFilters(deviceIds)];
}

const BUCKET_EXPRESSIONS = Object.freeze({
    hour: 'EXTRACT(HOUR FROM slot_start)::int',
    day: "TO_CHAR(slot_start::date, 'YYYY-MM-DD')",
    month: "TO_CHAR(DATE_TRUNC('month', slot_start)::date, 'YYYY-MM-DD')",
    period: "'period'::text"
});

export async function getWaterUsageBuckets({
    fromDate,
    toDate,
    bucket = 'day',
    locations = [],
    deviceIds = []
}) {
    const bucketExpression = BUCKET_EXPRESSIONS[bucket];
    if (!bucketExpression) throw new Error(`Invalid water usage bucket: ${bucket}`);
    const result = await query(
        `${buildIntervalCtes()}
         SELECT location,
                ${bucketExpression} AS bucket,
                SUM(usage_m3) AS consume_m3,
                SUM(usage_m3) FILTER (WHERE estimated) AS estimated_m3,
                MAX(sample_minutes) FILTER (WHERE estimated) AS longest_estimate,
                COUNT(DISTINCT (fm_id, slot_start)) FILTER (WHERE estimated) AS estimated_intervals
         FROM classified
         GROUP BY location, bucket
         ORDER BY location, bucket`,
        getRangeValues(fromDate, toDate, locations, deviceIds)
    );
    return result.rows.map((row) => ({
        location: row.location,
        bucket: row.bucket,
        consume_m3: Number(row.consume_m3 || 0),
        estimated_m3: Number(row.estimated_m3 || 0),
        longest_estimated_interval_minutes: Number(row.longest_estimate || 0),
        estimated_intervals: Number(row.estimated_intervals || 0)
    }));
}

export async function getWaterPeriodUsageSummary(fromDate, toDate) {
    const result = await query(
        `${buildIntervalCtes()}, usage_by_location AS (
             SELECT location,
                    SUM(usage_m3) AS consume_m3,
                    SUM(usage_m3) FILTER (WHERE estimated) AS estimated_m3
             FROM classified
             GROUP BY location
         ), latest_readings AS (
             SELECT meter_id AS fm_id,
                    location,
                    counter_value AS total,
                    ROW_NUMBER() OVER (PARTITION BY meter_id ORDER BY time_point DESC) AS row_number
             FROM corrected_readings
             WHERE time_point >= $3::timestamp AND time_point < $4::timestamp
         ), totals_by_location AS (
             SELECT location, SUM(total) AS total
             FROM latest_readings
             WHERE row_number = 1
             GROUP BY location
         )
         SELECT usage_by_location.location,
                usage_by_location.consume_m3,
                usage_by_location.estimated_m3,
                totals_by_location.total
         FROM usage_by_location
         LEFT JOIN totals_by_location USING (location)
         ORDER BY usage_by_location.location`,
        getRangeValues(fromDate, toDate, [], [])
    );
    return result.rows.map((row) => ({
        location: row.location,
        consume_m3: Number(row.consume_m3 || 0),
        estimated_m3: Number(row.estimated_m3 || 0),
        total: Number(row.total || 0)
    }));
}
