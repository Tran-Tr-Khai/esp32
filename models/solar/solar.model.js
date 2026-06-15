import { getConnection2 } from '../../db.js';

/**
 * Lấy daily metrics cho 1 ngày cụ thể
 */
export async function getDailyMetrics(date) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('date', date)
            .query(`
                SELECT 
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
                    total_t3_kwh
                FROM solar.daily_metrics
                WHERE record_date = @date
            `);
        return result.recordset[0] || null;
    } catch (err) {
        console.error('getDailyMetrics error', err);
        return null;
    }
}

/**
 * Lấy daily metrics theo khoảng thời gian (cho biểu đồ trend)
 */
export async function getDailyMetricsRange(fromDate, toDate) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('from', fromDate)
            .input('to', toDate)
            .query(`
                SELECT 
                    record_date,
                    inverter_production_kwh,
                    meter_production_kwh,
                    evn_import_kwh,
                    evn_export_kwh,
                    saving_cost_vnd,
                    co2_reduction_tons,
                    radiation_peak_w_m2,
                    pr_guaranteed_pct,
                    today_t1_kwh,
                    today_t2_kwh,
                    today_t3_kwh
                FROM solar.daily_metrics
                WHERE record_date BETWEEN @from AND @to
                ORDER BY record_date ASC
            `);
        return result.recordset;
    } catch (err) {
        console.error('getDailyMetricsRange error', err);
        return [];
    }
}

/**
 * Lấy dữ liệu 5 phút cho biểu đồ Area Chart
 */
export async function get5MinData(date) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('date', date)
            .query(`
                SELECT 
                    record_datetime,
                    CONVERT(char(5), record_datetime, 108) AS time_label,
                    total_solar_power AS solar_power_w,
                    total_grid_power AS total_power_w
                FROM solar.fac_power_5min
                WHERE CAST(record_datetime AS DATE) = @date
                ORDER BY record_datetime ASC
            `);
        return result.recordset;
    } catch (err) {
        console.error('get5MinData error', err);
        return [];
    }
}

/**
 * Aggregate 5-minute Solar power samples into hourly generation (kWh).
 */
export async function getHourlyGeneration(date) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('date', date)
            .query(`
                SELECT
                    DATEPART(HOUR, record_datetime) AS hour,
                    SUM(CAST(total_solar_power AS FLOAT)) / 1000.0 / 12.0 AS generation_kwh
                FROM solar.fac_power_5min
                WHERE CAST(record_datetime AS DATE) = @date
                GROUP BY DATEPART(HOUR, record_datetime)
                ORDER BY DATEPART(HOUR, record_datetime)
            `);
        return result.recordset;
    } catch (err) {
        console.error('getHourlyGeneration error', err);
        return [];
    }
}

/**
 * Lấy bản ghi công suất 5 phút mới nhất
 */
export async function getLatest5MinPower() {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .query(`
                SELECT TOP 1
                    record_datetime,
                    CONVERT(char(5), record_datetime, 108) AS time_label,
                    total_solar_power AS solar_power_w,
                    total_grid_power AS total_power_w
                FROM solar.fac_power_5min
                ORDER BY record_datetime DESC
            `);
        return result.recordset[0] || null;
    } catch (err) {
        console.error('getLatest5MinPower error', err);
        return null;
    }
}

/**
 * Lấy daily metrics theo tháng (cho bar chart mode=daily)
 */
export async function getDailyMetricsForMonth(year, month) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('year', year)
            .input('month', month)
            .query(`
                SELECT 
                    record_date,
                    inverter_production_kwh,
                    meter_production_kwh,
                    evn_export_kwh
                FROM solar.daily_metrics
                WHERE YEAR(record_date) = @year AND MONTH(record_date) = @month
                ORDER BY record_date ASC
            `);
        return result.recordset;
    } catch (err) {
        console.error('getDailyMetricsForMonth error', err);
        return [];
    }
}

/**
 * Lấy monthly aggregated metrics theo năm (cho bar chart mode=monthly)
 */
export async function getMonthlyMetricsForYear(year) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('year', year)
            .query(`
                SELECT 
                    MONTH(record_date) as month,
                    SUM(meter_production_kwh) as meter_production_kwh,
                    SUM(evn_export_kwh) as evn_export_kwh
                FROM solar.daily_metrics
                WHERE YEAR(record_date) = @year
                GROUP BY MONTH(record_date)
                ORDER BY MONTH(record_date) ASC
            `);
        return result.recordset;
    } catch (err) {
        console.error('getMonthlyMetricsForYear error', err);
        return [];
    }
}

/**
 * Lấy tổng hợp monthly metrics (cho report tháng)
 */
export async function getMonthlySummary(year, month) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('year', year)
            .input('month', month)
            .query(`
                SELECT 
                    COUNT(*) as total_days,
                    SUM(meter_production_kwh) as total_meter_kwh,
                    SUM(inverter_production_kwh) as total_inverter_kwh,
                    SUM(evn_import_kwh) as total_evn_import,
                    SUM(evn_export_kwh) as total_evn_export,
                    SUM(saving_cost_vnd) as total_saving_vnd,
                    SUM(co2_reduction_tons) as total_co2,
                    AVG(pr_guaranteed_pct) as avg_pr,
                    SUM(today_t1_kwh) as total_t1,
                    SUM(today_t2_kwh) as total_t2,
                    SUM(today_t3_kwh) as total_t3
                FROM solar.daily_metrics
                WHERE YEAR(record_date) = @year AND MONTH(record_date) = @month
            `);
        return result.recordset[0] || null;
    } catch (err) {
        console.error('getMonthlySummary error', err);
        return null;
    }
}

/**
 * Lấy tổng hợp metrics theo năm (cho KPI Year)
 */
export async function getYearlySummary(year) {
    try {
        const pool = await getConnection2();
        const result = await pool.request()
            .input('year', year)
            .query(`
                SELECT 
                    COUNT(*) as total_days,
                    SUM(meter_production_kwh) as total_meter_kwh,
                    SUM(inverter_production_kwh) as total_inverter_kwh,
                    SUM(evn_import_kwh) as total_evn_import,
                    SUM(evn_export_kwh) as total_evn_export,
                    SUM(saving_cost_vnd) as total_saving_vnd,
                    SUM(co2_reduction_tons) as total_co2,
                    AVG(pr_guaranteed_pct) as avg_pr
                FROM solar.daily_metrics
                WHERE YEAR(record_date) = @year
            `);
        return result.recordset[0] || null;
    } catch (err) {
        console.error('getYearlySummary error', err);
        return null;
    }
}
