import { localDateRange, localTimestampSql, query, todayInVietnam } from '../../utils/postgres.js';

const CONFIG_TABLE = 'flow.config';
const HISTORY_TABLE = 'flow.status_history';
const LOCAL_TIMESTAMP = localTimestampSql('h.timestamp');

function normalizeYear(value) {
    const currentYear = Number(todayInVietnam().slice(0, 4));
    const year = Number(value);
    return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : currentYear;
}

function normalizeMonth(value) {
    const month = Number(value);
    return Number.isInteger(month) && month >= 1 && month <= 12
        ? month
        : Number(todayInVietnam().slice(5, 7));
}

function formatDate(date) {
    return date.toISOString().slice(0, 10);
}

function shiftDate(value, days) {
    const date = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid date: ${value}`);
    date.setUTCDate(date.getUTCDate() + days);
    return formatDate(date);
}

function monthDateRange(month, year) {
    const normalizedYear = normalizeYear(year);
    const normalizedMonth = normalizeMonth(month);
    const firstDay = new Date(Date.UTC(normalizedYear, normalizedMonth - 1, 1));
    const nextMonth = new Date(Date.UTC(normalizedYear, normalizedMonth, 1));

    return {
        fromDate: formatDate(firstDay),
        toDate: formatDate(new Date(nextMonth.getTime() - 86_400_000))
    };
}

function yearDateRange(year) {
    const normalizedYear = normalizeYear(year);
    return {
        fromDate: `${normalizedYear}-01-01`,
        toDate: `${normalizedYear}-12-31`
    };
}

function normalizeLocations(locations) {
    if (!Array.isArray(locations)) return [];
    return locations.map((location) => String(location).trim()).filter(Boolean);
}

function locationFilter(locations, values) {
    const selected = normalizeLocations(locations).filter((location) => location !== 'all');
    if (selected.length === 0) return '';

    values.push(selected);
    return `AND c.fm_location = ANY($${values.length}::text[])`;
}

function mapSummaryRows(rows) {
    return rows.map((row) => ({
        location: row.location,
        consume_m3: Number(row.consume_m3 || 0),
        total: Number(row.total || 0)
    }));
}

async function getPeriodSummary(fromDate, toDate) {
    const range = localDateRange(fromDate, toDate);
    const result = await query(
        `
            WITH meter_totals AS (
                SELECT
                    c.fm_location AS location,
                    h.fm_id,
                    MAX(h.total) FILTER (WHERE h.timestamp < $1) AS previous_total,
                    MAX(h.total) FILTER (
                        WHERE h.timestamp >= $1 AND h.timestamp < $2
                    ) AS current_total,
                    (ARRAY_AGG(h.total ORDER BY h.timestamp) FILTER (
                        WHERE h.timestamp >= $1 AND h.timestamp < $2
                    ))[1] AS first_period_total
                FROM ${HISTORY_TABLE} h
                INNER JOIN ${CONFIG_TABLE} c ON c.fm_id = h.fm_id
                WHERE h.timestamp < $2
                  AND h.total >= 0
                  AND c.is_active = TRUE
                  AND c.fm_location IS NOT NULL
                  AND c.fm_location <> ''
                GROUP BY c.fm_location, h.fm_id
            ),
            location_totals AS (
                SELECT
                    location,
                    SUM(
                        CASE
                            WHEN current_total IS NULL THEN 0
                            -- With no earlier history, measure only from the first reading in the period.
                            WHEN previous_total IS NULL
                                THEN GREATEST(current_total - first_period_total, 0)
                            WHEN current_total >= previous_total
                                THEN current_total - previous_total
                            ELSE 0
                        END
                    ) AS consume_m3,
                    SUM(current_total) AS total
                FROM meter_totals
                WHERE current_total IS NOT NULL
                GROUP BY location
            )
            SELECT location, consume_m3, total
            FROM location_totals
            ORDER BY location
        `,
        [range.from, range.to]
    );

    return mapSummaryRows(result.rows);
}

export function getMonthDateRange(month, year) {
    return monthDateRange(month, year);
}

export async function getAllLocationsSummary(month, year) {
    const range = monthDateRange(month, year);
    return getPeriodSummary(range.fromDate, range.toDate);
}

export async function getYearlyLocationsSummary(year) {
    const range = yearDateRange(year);
    return getPeriodSummary(range.fromDate, range.toDate);
}

export async function getDailyVolumeByLocation(locations, fromDate, toDate) {
    if (!fromDate || !toDate) throw new Error('fromDate and toDate are required');

    // Include the previous local day so the first requested day has a baseline.
    const baselineDate = shiftDate(fromDate, -1);
    const range = localDateRange(baselineDate, toDate);
    const values = [range.from, range.to, fromDate, shiftDate(toDate, 1)];
    const filter = locationFilter(locations, values);
    const result = await query(
        `
            WITH daily_totals AS (
                SELECT
                    c.fm_location AS location,
                    h.fm_id,
                    (${LOCAL_TIMESTAMP})::date AS day,
                    MAX(h.total) AS max_total,
                    (ARRAY_AGG(h.total ORDER BY h.timestamp))[1] AS first_total
                FROM ${HISTORY_TABLE} h
                INNER JOIN ${CONFIG_TABLE} c ON c.fm_id = h.fm_id
                WHERE h.timestamp >= $1
                  AND h.timestamp < $2
                  AND h.total >= 0
                  AND c.is_active = TRUE
                  AND c.fm_location IS NOT NULL
                  AND c.fm_location <> ''
                  ${filter}
                GROUP BY c.fm_location, h.fm_id, (${LOCAL_TIMESTAMP})::date
            ),
            daily_usage AS (
                SELECT
                    day,
                    location,
                    max_total,
                    first_total,
                    MAX(max_total) OVER (
                        PARTITION BY fm_id
                        ORDER BY day
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                    ) AS previous_total
                FROM daily_totals
            )
            SELECT
                TO_CHAR(day, 'YYYY-MM-DD') AS date,
                location,
                SUM(
                    CASE
                        -- If this is the first observed day, measure from its first reading.
                        WHEN previous_total IS NULL THEN GREATEST(max_total - first_total, 0)
                        WHEN max_total >= previous_total THEN max_total - previous_total
                        ELSE 0
                    END
                ) AS consume_m3
            FROM daily_usage
            WHERE day >= $3::date AND day < $4::date
            GROUP BY day, location
            ORDER BY day, location
        `,
        values
    );

    return result.rows.map((row) => ({
        date: row.date,
        location: row.location,
        consume_m3: Number(row.consume_m3 || 0)
    }));
}

export async function getMonthlyVolumeByLocation(locations, year) {
    const normalizedYear = normalizeYear(year);
    const range = localDateRange(`${normalizedYear - 1}-12-01`, `${normalizedYear}-12-31`);
    const values = [range.from, range.to, `${normalizedYear}-01-01`, `${normalizedYear + 1}-01-01`];
    const filter = locationFilter(locations, values);
    const result = await query(
        `
            WITH monthly_totals AS (
                SELECT
                    c.fm_location AS location,
                    h.fm_id,
                    DATE_TRUNC('month', ${LOCAL_TIMESTAMP})::date AS month_start,
                    MAX(h.total) AS max_total,
                    (ARRAY_AGG(h.total ORDER BY h.timestamp))[1] AS first_total
                FROM ${HISTORY_TABLE} h
                INNER JOIN ${CONFIG_TABLE} c ON c.fm_id = h.fm_id
                WHERE h.timestamp >= $1
                  AND h.timestamp < $2
                  AND h.total >= 0
                  AND c.is_active = TRUE
                  AND c.fm_location IS NOT NULL
                  AND c.fm_location <> ''
                  ${filter}
                GROUP BY
                    c.fm_location,
                    h.fm_id,
                    DATE_TRUNC('month', ${LOCAL_TIMESTAMP})::date
            ),
            monthly_usage AS (
                SELECT
                    month_start,
                    location,
                    max_total,
                    first_total,
                    MAX(max_total) OVER (
                        PARTITION BY fm_id
                        ORDER BY month_start
                        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                    ) AS previous_total
                FROM monthly_totals
            )
            SELECT
                EXTRACT(YEAR FROM month_start)::int AS year,
                EXTRACT(MONTH FROM month_start)::int AS month,
                location,
                SUM(
                    CASE
                        WHEN previous_total IS NULL THEN GREATEST(max_total - first_total, 0)
                        WHEN max_total >= previous_total THEN max_total - previous_total
                        ELSE 0
                    END
                ) AS consume_m3
            FROM monthly_usage
            WHERE month_start >= $3::date AND month_start < $4::date
            GROUP BY month_start, location
            ORDER BY month_start, location
        `,
        values
    );

    return result.rows.map((row) => ({
        year: Number(row.year),
        month: Number(row.month),
        location: row.location,
        consume_m3: Number(row.consume_m3 || 0)
    }));
}
