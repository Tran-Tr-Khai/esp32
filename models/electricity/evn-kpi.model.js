import { getConnection2 } from "../../db.js";

const EVN_TABLE = 'evncpc_final_2';

// Giá điện EVN theo công thức từ kpi_cost.sql
const EVN_RATES = {
    BT: 1833,  // Off-peak (Bình thường)
    CD: 3398,  // Normal (Cao điểm) 
    TD: 1190   // Rush Hour (Thấp điểm - typo trong SQL gốc, nên là peak giờ cao điểm)
};

/**
 * Get EVN cost summary for today and period
 * @param {string} fromDate - YYYY-MM-DD format
 * @param {string} toDate - YYYY-MM-DD format
 * @param {Array<string>} excludeDates - Array of YYYY-MM-DD dates to exclude
 * @returns {Object} { today: number, total: number }
 */
export async function getEVNCostSummary(fromDate, toDate, excludeDates = []) {
    try {
        const pool = await getConnection2();
        
        // Xác định ngày đầu tháng dựa trên toDate
        const targetDate = new Date(toDate);
        targetDate.setDate(1); // Set về ngày mùng 1
        const monthStart = targetDate.toISOString().slice(0, 10);
        
        // Tính vùng đệm (Lùi 2 tiếng so với ngày đầu tháng để hàm LAG chạy đúng cho ngày mùng 1)
        const bufferDate = new Date(monthStart);
        bufferDate.setHours(bufferDate.getHours() - 2);
        const startBuffer = bufferDate.toISOString().slice(0, 19).replace('T', ' ');
        
        // Build exclusion filter
        let excludeFilter = '';
        if (excludeDates && excludeDates.length > 0) {
            const excludeList = excludeDates.map(d => `'${d}'`).join(',');
            excludeFilter = `AND CAST(timestamp AS DATE) NOT IN (${excludeList})`;
        }

        const query = `
            SET DATEFIRST 7;
            
            WITH ConsumptionData AS (
                SELECT 
                    timestamp,
                    -- Công thức: (Mới - Cũ) * 4000
                    (energy_bt - LAG(energy_bt, 1, energy_bt) OVER (ORDER BY timestamp)) * 4000 AS Kwh_BT,
                    (energy_cd - LAG(energy_cd, 1, energy_cd) OVER (ORDER BY timestamp)) * 4000 AS Kwh_CD,
                    (energy_td - LAG(energy_td, 1, energy_td) OVER (ORDER BY timestamp)) * 4000 AS Kwh_TD
                FROM ${EVN_TABLE}
                WHERE timestamp >= @startBuffer
                  AND timestamp <= @toDateEnd
                  AND Is_Interpolated = 0
                  ${excludeFilter}
            ),
            CostData AS (
                SELECT 
                    timestamp,
                    (Kwh_BT + Kwh_CD + Kwh_TD) AS Total_Kwh,
                    (Kwh_BT * ${EVN_RATES.BT}) + (Kwh_CD * ${EVN_RATES.CD}) + (Kwh_TD * ${EVN_RATES.TD}) AS Total_Money
                FROM ConsumptionData
                WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0
            )
            SELECT 
                ISNULL(SUM(CASE 
                    WHEN CAST(timestamp AS DATE) = @toDate 
                    THEN Total_Money ELSE 0 
                END), 0) as today,
                ISNULL(SUM(CASE 
                    WHEN CAST(timestamp AS DATE) = @toDate 
                    THEN Total_Kwh ELSE 0 
                END), 0) as todayKwh,
                ISNULL(SUM(CASE
                    WHEN timestamp >= @monthStart AND timestamp <= @toDateEnd
                    THEN Total_Money ELSE 0
                END), 0) as total,
                ISNULL(SUM(CASE
                    WHEN timestamp >= @monthStart AND timestamp <= @toDateEnd
                    THEN Total_Kwh ELSE 0
                END), 0) as totalKwh
            FROM CostData;
        `;

        const request = pool.request()
            .input('monthStart', monthStart + ' 00:00:00')
            .input('toDate', toDate)
            .input('toDateEnd', toDate + ' 23:59:59')
            .input('startBuffer', startBuffer);

        const result = await request.query(query);
        return result.recordset[0] || { today: 0, total: 0, todayKwh: 0, totalKwh: 0 };
    } catch (err) {
        console.error('getEVNCostSummary error', err);
        return { today: 0, total: 0, todayKwh: 0, totalKwh: 0 };
    }
}

/**
 * Get EVN daily cost breakdown by time frame
 * @param {string} targetDate - YYYY-MM-DD format
 * @returns {Array} [{ timeFrame: string, hours: number, mwh: number, percent: number, cost: number }]
 */
export async function getEVNDailyCostBreakdown(targetDate) {
    try {
        const pool = await getConnection2();
        
        const query = `
            SET DATEFIRST 7;
            
            WITH RawPoints AS (
                SELECT
                    timestamp,
                    CAST(timestamp AS DATE) as DateOnly,
                    energy_bt,
                    energy_cd,
                    energy_td,
                    LAG(timestamp) OVER (ORDER BY timestamp) as prev_ts,
                    LAG(energy_bt) OVER (ORDER BY timestamp) as prev_energy_bt,
                    LAG(energy_cd) OVER (ORDER BY timestamp) as prev_energy_cd,
                    LAG(energy_td) OVER (ORDER BY timestamp) as prev_energy_td
                FROM ${EVN_TABLE}
                WHERE CAST(timestamp AS DATE) = @targetDate
                  AND Is_Interpolated = 0
            ),
            Calculated AS (
                SELECT
                    timestamp,
                    DateOnly,
                    CASE WHEN prev_ts IS NULL THEN 0 ELSE (energy_bt - prev_energy_bt) * 4000 END AS Kwh_BT,
                    CASE WHEN prev_ts IS NULL THEN 0 ELSE (energy_cd - prev_energy_cd) * 4000 END AS Kwh_CD,
                    CASE WHEN prev_ts IS NULL THEN 0 ELSE (energy_td - prev_energy_td) * 4000 END AS Kwh_TD,
                    CASE WHEN prev_ts IS NULL THEN 0 ELSE DATEDIFF(SECOND, prev_ts, timestamp) END AS Duration_Seconds,
                    CASE WHEN prev_ts IS NULL THEN 0 ELSE DATEDIFF(SECOND, prev_ts, timestamp) / 3600.0 END AS Duration_Hours
                FROM RawPoints
            ),
            ValidData AS (
                SELECT *
                FROM Calculated
                WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0 AND Duration_Seconds > 0
            ),
            Summary AS (
                SELECT
                    'Off-peak' as timeFrame,
                    SUM(CASE WHEN Kwh_TD > 0 THEN Duration_Hours ELSE 0 END) as hours,
                    SUM(Kwh_TD) as total_kwh,
                    SUM(Kwh_TD * ${EVN_RATES.TD}) as cost
                FROM ValidData
                UNION ALL
                SELECT
                    'Normal' as timeFrame,
                    SUM(CASE WHEN Kwh_BT > 0 THEN Duration_Hours ELSE 0 END) as hours,
                    SUM(Kwh_BT) as total_kwh,
                    SUM(Kwh_BT * ${EVN_RATES.BT}) as cost
                FROM ValidData
                UNION ALL
                SELECT
                    'Rush Hour' as timeFrame,
                    SUM(CASE WHEN Kwh_CD > 0 THEN Duration_Hours ELSE 0 END) as hours,
                    SUM(Kwh_CD) as total_kwh,
                    SUM(Kwh_CD * ${EVN_RATES.CD}) as cost
                FROM ValidData
            )
            SELECT
                timeFrame,
                CAST(hours AS DECIMAL(10, 1)) as hours,
                CAST(total_kwh / 1000.0 AS DECIMAL(10, 2)) as mwh,
                CAST(total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER(), 0) AS DECIMAL(10, 1)) as [percent],
                CAST(cost AS DECIMAL(18, 0)) as cost
            FROM Summary
            WHERE total_kwh > 0
            ORDER BY timeFrame DESC;
        `;

        const request = pool.request()
            .input('targetDate', targetDate);

        const result = await request.query(query);
        const raw = result.recordset || [];
        
        // Normalize percent field name
        const normalized = raw.map(r => {
            if (r.percent === undefined) {
                if (Object.prototype.hasOwnProperty.call(r, '[percent]')) r.percent = r['[percent]'];
                else if (Object.prototype.hasOwnProperty.call(r, 'Percent')) r.percent = r['Percent'];
            }
            return r;
        });
        
        return normalized;
    } catch (err) {
        console.error('getEVNDailyCostBreakdown error', err);
        return [];
    }
}

/**
 * Get EVN period cost breakdown by time frame
 * @param {string} fromDate - YYYY-MM-DD format
 * @param {string} toDate - YYYY-MM-DD format
 * @param {Array<string>} excludeDates - Array of YYYY-MM-DD dates to exclude
 * @returns {Array} [{ timeFrame: string, mwh: number, percent: number, cost: number }]
 */
export async function getEVNPeriodCostBreakdown(fromDate, toDate, excludeDates = []) {
    try {
        const pool = await getConnection2();
        
        // Xác định ngày đầu tháng dựa trên toDate
        const targetDate = new Date(toDate);
        targetDate.setDate(1); // Set về ngày mùng 1
        const monthStart = targetDate.toISOString().slice(0, 10);
        
        // Tính vùng đệm (Lùi 2 tiếng so với ngày đầu tháng để hàm LAG chạy đúng cho ngày mùng 1)
        const bufferDate = new Date(monthStart);
        bufferDate.setHours(bufferDate.getHours() - 2);
        const startBuffer = bufferDate.toISOString().slice(0, 19).replace('T', ' ');
        
        let excludeFilter = '';
        if (excludeDates && excludeDates.length > 0) {
            const excludeList = excludeDates.map(d => `'${d}'`).join(',');
            excludeFilter = `AND CAST(timestamp AS DATE) NOT IN (${excludeList})`;
        }

        const query = `
            SET DATEFIRST 7;
            
            WITH ConsumptionData AS (
                SELECT 
                    timestamp,
                    (energy_bt - LAG(energy_bt, 1, energy_bt) OVER (ORDER BY timestamp)) * 4000 AS Kwh_BT,
                    (energy_cd - LAG(energy_cd, 1, energy_cd) OVER (ORDER BY timestamp)) * 4000 AS Kwh_CD,
                    (energy_td - LAG(energy_td, 1, energy_td) OVER (ORDER BY timestamp)) * 4000 AS Kwh_TD
                FROM ${EVN_TABLE}
                WHERE timestamp >= @startBuffer
                  AND timestamp <= @toDateEnd
                  AND Is_Interpolated = 0
                  ${excludeFilter}
            ),
            ValidData AS (
                SELECT *
                FROM ConsumptionData
                WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0
                  AND timestamp >= @monthStart
                  AND timestamp <= @toDateEnd
            ),
            Summary AS (
                SELECT
                    'Off-peak' as timeFrame,
                    SUM(Kwh_TD) as total_kwh,
                    SUM(Kwh_TD * ${EVN_RATES.TD}) as cost
                FROM ValidData
                UNION ALL
                SELECT
                    'Normal' as timeFrame,
                    SUM(Kwh_BT) as total_kwh,
                    SUM(Kwh_BT * ${EVN_RATES.BT}) as cost
                FROM ValidData
                UNION ALL
                SELECT
                    'Rush Hour' as timeFrame,
                    SUM(Kwh_CD) as total_kwh,
                    SUM(Kwh_CD * ${EVN_RATES.CD}) as cost
                FROM ValidData
            )
            SELECT
                timeFrame,
                CAST(total_kwh / 1000.0 AS DECIMAL(10, 2)) as mwh,
                CAST(total_kwh * 100.0 / NULLIF(SUM(total_kwh) OVER(), 0) AS DECIMAL(10, 1)) as [percent],
                CAST(cost AS DECIMAL(18, 0)) as cost
            FROM Summary
            WHERE total_kwh > 0
            ORDER BY timeFrame DESC;
        `;

        const request = pool.request()
            .input('monthStart', monthStart + ' 00:00:00')
            .input('toDateEnd', toDate + ' 23:59:59')
            .input('startBuffer', startBuffer);

        const result = await request.query(query);
        const raw = result.recordset || [];
        
        const normalized = raw.map(r => {
            if (r.percent === undefined) {
                if (Object.prototype.hasOwnProperty.call(r, '[percent]')) r.percent = r['[percent]'];
                else if (Object.prototype.hasOwnProperty.call(r, 'Percent')) r.percent = r['Percent'];
            }
            return r;
        });
        
        return normalized;
    } catch (err) {
        console.error('getEVNPeriodCostBreakdown error', err);
        return [];
    }
}

/**
 * Get EVN hourly cost breakdown with comparison
 * @param {string} targetDate - YYYY-MM-DD format
 * @param {string} compareDate - YYYY-MM-DD format (optional)
 * @returns {Object} { current: [], compare: [] }
 */
export async function getEVNHourlyCostBreakdown(targetDate, compareDate = null) {
    try {
        const pool = await getConnection2();
        
        if (!compareDate) {
            const d = new Date(targetDate);
            d.setDate(d.getDate() - 1);
            compareDate = d.toISOString().slice(0, 10);
        }

        const query = `
            SET DATEFIRST 7;
            
            WITH ConsumptionData AS (
                SELECT 
                    timestamp,
                    DATEPART(HOUR, timestamp) as HourOfDay,
                    CAST(timestamp AS DATE) as DateOnly,
                    (energy_bt - LAG(energy_bt, 1, energy_bt) OVER (ORDER BY timestamp)) * 4000 AS Kwh_BT,
                    (energy_cd - LAG(energy_cd, 1, energy_cd) OVER (ORDER BY timestamp)) * 4000 AS Kwh_CD,
                    (energy_td - LAG(energy_td, 1, energy_td) OVER (ORDER BY timestamp)) * 4000 AS Kwh_TD
                FROM ${EVN_TABLE}
                WHERE (CAST(timestamp AS DATE) = @targetDate OR CAST(timestamp AS DATE) = @compareDate)
                  AND Is_Interpolated = 0
            ),
            ValidData AS (
                SELECT *
                FROM ConsumptionData
                WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0
            ),
            HourlySummary AS (
                SELECT
                    DateOnly,
                    HourOfDay,
                    'Off-peak' as timeFrame,
                    CAST(SUM(Kwh_TD) AS DECIMAL(10,3)) as kwh,
                    SUM(Kwh_TD * ${EVN_RATES.TD}) as cost
                FROM ValidData
                GROUP BY DateOnly, HourOfDay
                UNION ALL
                SELECT
                    DateOnly,
                    HourOfDay,
                    'Normal' as timeFrame,
                    CAST(SUM(Kwh_BT) AS DECIMAL(10,3)) as kwh,
                    SUM(Kwh_BT * ${EVN_RATES.BT}) as cost
                FROM ValidData
                GROUP BY DateOnly, HourOfDay
                UNION ALL
                SELECT
                    DateOnly,
                    HourOfDay,
                    'Rush Hour' as timeFrame,
                    CAST(SUM(Kwh_CD) AS DECIMAL(10,3)) as kwh,
                    SUM(Kwh_CD * ${EVN_RATES.CD}) as cost
                FROM ValidData
                GROUP BY DateOnly, HourOfDay
            )
            SELECT
                CASE WHEN DateOnly = @targetDate THEN 'current' ELSE 'compare' END as dataset,
                HourOfDay as hour,
                timeFrame,
                CAST(kwh AS DECIMAL(10,3)) as kwh,
                CAST(cost AS BIGINT) as cost
            FROM HourlySummary
            ORDER BY dataset DESC, HourOfDay;
        `;

        const request = pool.request()
            .input('targetDate', targetDate)
            .input('compareDate', compareDate);

        const result = await request.query(query);
        const raw = result.recordset || [];

        const current = [];
        const compare = [];

        raw.forEach(r => {
            const item = {
                hour: r.hour,
                timeFrame: r.timeFrame || '',
                kwh: parseFloat(r.kwh) || 0,
                cost: parseFloat(r.cost) || 0
            };
            if (r.dataset === 'current') {
                current.push(item);
            } else {
                compare.push(item);
            }
        });

        return { current, compare };
    } catch (err) {
        console.error('getEVNHourlyCostBreakdown error', err);
        return { current: [], compare: [] };
    }
}

/**
 * Get EVN monthly daily cost breakdown
 * @param {string} yearMonth - YYYY-MM format
 * @returns {Array} [{ date: string, timeFrame: string, cost: number }]
 */
export async function getEVNMonthlyDailyCostBreakdown(yearMonth) {
    try {
        const pool = await getConnection2();
        
        const [year, month] = yearMonth.split('-');
        const fromDate = `${yearMonth}-01`;
        const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
        const toDate = `${yearMonth}-${lastDay.toString().padStart(2, '0')}`;
        
        // Tính vùng đệm (Lùi 2 tiếng so với ngày đầu tháng để hàm LAG chạy đúng cho ngày mùng 1)
        const startDate = new Date(fromDate + ' 00:00:00');
        startDate.setHours(startDate.getHours() - 2);
        const startBuffer = startDate.toISOString().slice(0, 19).replace('T', ' ');

        const query = `
            SET DATEFIRST 7;
            
            WITH ConsumptionData AS (
                SELECT 
                    timestamp,
                    CAST(timestamp AS DATE) as DateOnly,
                    (energy_bt - LAG(energy_bt, 1, energy_bt) OVER (ORDER BY timestamp)) * 4000 AS Kwh_BT,
                    (energy_cd - LAG(energy_cd, 1, energy_cd) OVER (ORDER BY timestamp)) * 4000 AS Kwh_CD,
                    (energy_td - LAG(energy_td, 1, energy_td) OVER (ORDER BY timestamp)) * 4000 AS Kwh_TD
                FROM ${EVN_TABLE}
                WHERE timestamp >= @startBuffer
                  AND timestamp <= @toDate
                  AND Is_Interpolated = 0
            ),
            ValidData AS (
                SELECT *
                FROM ConsumptionData
                WHERE Kwh_BT >= 0 AND Kwh_CD >= 0 AND Kwh_TD >= 0
                  AND timestamp >= @fromDate
            ),
            DailySummary AS (
                SELECT
                    DateOnly,
                    'Off-peak' as timeFrame,
                    CAST(SUM(Kwh_TD) AS DECIMAL(10,2)) as kwh,
                    SUM(Kwh_TD * ${EVN_RATES.TD}) as cost
                FROM ValidData
                GROUP BY DateOnly
                UNION ALL
                SELECT
                    DateOnly,
                    'Normal' as timeFrame,
                    CAST(SUM(Kwh_BT) AS DECIMAL(10,2)) as kwh,
                    SUM(Kwh_BT * ${EVN_RATES.BT}) as cost
                FROM ValidData
                GROUP BY DateOnly
                UNION ALL
                SELECT
                    DateOnly,
                    'Rush Hour' as timeFrame,
                    CAST(SUM(Kwh_CD) AS DECIMAL(10,2)) as kwh,
                    SUM(Kwh_CD * ${EVN_RATES.CD}) as cost
                FROM ValidData
                GROUP BY DateOnly
            )
            SELECT
                FORMAT(DateOnly, 'yyyy-MM-dd') as date,
                timeFrame,
                CAST(kwh AS DECIMAL(10,2)) as kwh,
                CAST(cost AS BIGINT) as cost
            FROM DailySummary
            ORDER BY DateOnly, timeFrame;
        `;

        const request = pool.request()
            .input('fromDate', fromDate + ' 00:00:00')
            .input('toDate', toDate + ' 23:59:59')
            .input('startBuffer', startBuffer);

        const result = await request.query(query);
        const raw = result.recordset || [];

        return raw.map(r => ({
            date: r.date,
            timeFrame: r.timeFrame || '',
            kwh: parseFloat(r.kwh) || 0,
            cost: parseFloat(r.cost) || 0
        }));
    } catch (err) {
        console.error('getEVNMonthlyDailyCostBreakdown error', err);
        return [];
    }
}
