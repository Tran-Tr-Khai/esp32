import { query, todayInVietnam } from '../../utils/postgres.js';

const DAILY_METRIC_COLUMNS = `
    record_date,
    inverter_production_kwh,
    meter_production_kwh,
    evn_import_kwh,
    evn_export_kwh,
    saving_cost_vnd,
    co2_reduction_tons,
    radiation_peak_w_m2,
    pr_guaranteed_pct,
    total_meter_production_kwh,
    total_evn_import_kwh,
    total_evn_export_kwh,
    today_t1_kwh,
    today_t2_kwh,
    today_t3_kwh,
    total_t1_kwh,
    total_t2_kwh,
    total_t3_kwh`;

function parseDateKey(value, fieldName = 'date') {
    const dateKey = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
        throw new Error(`Invalid ${fieldName}`);
    }

    const parsed = new Date(`${dateKey}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateKey) {
        throw new Error(`Invalid ${fieldName}`);
    }

    return dateKey;
}

function addDays(dateKey, days) {
    const date = new Date(`${dateKey}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
}

function getMonthRange(year, month) {
    const targetYear = Number(year);
    const targetMonth = Number(month);

    if (
        !Number.isInteger(targetYear) ||
        !Number.isInteger(targetMonth) ||
        targetMonth < 1 ||
        targetMonth > 12
    ) {
        throw new Error('Invalid year or month');
    }

    const monthStart = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
    const nextMonthStart = new Date(Date.UTC(targetYear, targetMonth, 1))
        .toISOString()
        .slice(0, 10);
    return { monthStart, nextMonthStart };
}

function getYearRange(year) {
    const targetYear = Number(year);
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
        throw new Error('Invalid year');
    }

    return {
        yearStart: `${targetYear}-01-01`,
        nextYearStart: `${targetYear + 1}-01-01`
    };
}

function getDateRange(date) {
    const dateKey = parseDateKey(date);
    return { dateKey, nextDateKey: addDays(dateKey, 1) };
}

export async function getDailyMetrics(date = todayInVietnam()) {
    try {
        const dateKey = parseDateKey(date);
        const result = await query(
            `SELECT ${DAILY_METRIC_COLUMNS}
             FROM solar.daily_metrics
             WHERE record_date = $1::date`,
            [dateKey]
        );
        return result.rows[0] || null;
    } catch (error) {
        console.error('getDailyMetrics error', error);
        return null;
    }
}

export async function get5MinData(date = todayInVietnam()) {
    try {
        const { dateKey, nextDateKey } = getDateRange(date);
        const result = await query(
            `
                SELECT recorded_at AS record_datetime,
                       TO_CHAR(recorded_at, 'HH24:MI') AS time_label,
                       solar_power_w,
                       load_power_w AS total_power_w
                FROM solar.power_5min
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                ORDER BY recorded_at ASC
            `,
            [dateKey, nextDateKey]
        );
        return result.rows;
    } catch (error) {
        console.error('get5MinData error', error);
        return [];
    }
}

export async function getHourlyGeneration(date = todayInVietnam()) {
    try {
        const { dateKey, nextDateKey } = getDateRange(date);
        const result = await query(
            `
                SELECT EXTRACT(HOUR FROM recorded_at)::int AS hour,
                       SUM(COALESCE(solar_power_w, 0)) / 1000.0 / 12.0 AS generation_kwh
                FROM solar.power_5min
                WHERE recorded_at >= $1::timestamp
                  AND recorded_at < $2::timestamp
                GROUP BY 1
                ORDER BY 1
            `,
            [dateKey, nextDateKey]
        );
        return result.rows;
    } catch (error) {
        console.error('getHourlyGeneration error', error);
        return [];
    }
}

export async function getLatest5MinPower() {
    try {
        const result = await query(`
            SELECT recorded_at AS record_datetime,
                   TO_CHAR(recorded_at, 'HH24:MI') AS time_label,
                   solar_power_w,
                   load_power_w AS total_power_w
            FROM solar.power_5min
            ORDER BY recorded_at DESC
            LIMIT 1
        `);
        return result.rows[0] || null;
    } catch (error) {
        console.error('getLatest5MinPower error', error);
        return null;
    }
}

export async function getDailyMetricsForMonth(year, month) {
    try {
        const { monthStart, nextMonthStart } = getMonthRange(year, month);
        const result = await query(
            `
                SELECT record_date,
                       inverter_production_kwh,
                       meter_production_kwh,
                       evn_export_kwh
                FROM solar.daily_metrics
                WHERE record_date >= $1::date
                  AND record_date < $2::date
                ORDER BY record_date ASC
            `,
            [monthStart, nextMonthStart]
        );
        return result.rows;
    } catch (error) {
        console.error('getDailyMetricsForMonth error', error);
        return [];
    }
}

export async function getMonthlyMetricsForYear(year) {
    try {
        const { yearStart, nextYearStart } = getYearRange(year);
        const result = await query(
            `
                SELECT EXTRACT(MONTH FROM record_date)::int AS month,
                       SUM(meter_production_kwh) AS meter_production_kwh,
                       SUM(evn_export_kwh) AS evn_export_kwh
                FROM solar.daily_metrics
                WHERE record_date >= $1::date
                  AND record_date < $2::date
                GROUP BY 1
                ORDER BY 1
            `,
            [yearStart, nextYearStart]
        );
        return result.rows;
    } catch (error) {
        console.error('getMonthlyMetricsForYear error', error);
        return [];
    }
}

export async function getMonthlySummary(year, month) {
    try {
        const { monthStart, nextMonthStart } = getMonthRange(year, month);
        const result = await query(
            `
                SELECT COUNT(*)::int AS total_days,
                       SUM(meter_production_kwh) AS total_meter_kwh,
                       SUM(inverter_production_kwh) AS total_inverter_kwh,
                       SUM(evn_import_kwh) AS total_evn_import,
                       SUM(evn_export_kwh) AS total_evn_export,
                       SUM(saving_cost_vnd) AS total_saving_vnd,
                       SUM(co2_reduction_tons) AS total_co2,
                       AVG(pr_guaranteed_pct) AS avg_pr,
                       SUM(today_t1_kwh) AS total_t1,
                       SUM(today_t2_kwh) AS total_t2,
                       SUM(today_t3_kwh) AS total_t3
                FROM solar.daily_metrics
                WHERE record_date >= $1::date
                  AND record_date < $2::date
            `,
            [monthStart, nextMonthStart]
        );
        return result.rows[0] || null;
    } catch (error) {
        console.error('getMonthlySummary error', error);
        return null;
    }
}

export async function getYearlySummary(year) {
    try {
        const { yearStart, nextYearStart } = getYearRange(year);
        const result = await query(
            `
                SELECT COUNT(*)::int AS total_days,
                       SUM(meter_production_kwh) AS total_meter_kwh,
                       SUM(inverter_production_kwh) AS total_inverter_kwh,
                       SUM(evn_import_kwh) AS total_evn_import,
                       SUM(evn_export_kwh) AS total_evn_export,
                       SUM(saving_cost_vnd) AS total_saving_vnd,
                       SUM(co2_reduction_tons) AS total_co2,
                       AVG(pr_guaranteed_pct) AS avg_pr
                FROM solar.daily_metrics
                WHERE record_date >= $1::date
                  AND record_date < $2::date
            `,
            [yearStart, nextYearStart]
        );
        return result.rows[0] || null;
    } catch (error) {
        console.error('getYearlySummary error', error);
        return null;
    }
}
