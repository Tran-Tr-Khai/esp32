import { getConnection2 } from "../db.js";

const HISTORY_TABLE = 'pm_status_history';
const CONFIG_TABLE = 'pm_config';

// Rate constants (VND per kWh)
const RATES = {
    RUSH_HOUR: 3398,
    NORMAL: 1833,
    OFF_PEAK: 1190
};

/**
 * Get cost summary for today and this month for a specific location
 * @param {string} location - pm_location value
 * @param {string} fromDate - YYYY-MM-DD format
 * @param {string} toDate - YYYY-MM-DD format
 * @param {Array<string>} excludeDates - Array of YYYY-MM-DD dates to exclude
 * @returns {Object} { today: number, thisMonth: number }
 */
export async function getCostSummary(location, fromDate, toDate, excludeDates = []) {
    try {
        const pool = await getConnection2();
        
        // Build exclusion filter
        let excludeFilter = '';
        if (excludeDates && excludeDates.length > 0) {
            const excludeList = excludeDates.map(d => `'${d}'`).join(',');
            excludeFilter = `AND CAST(timestamp AS DATE) NOT IN (${excludeList})`;
        }

        const query = `
            WITH RawData AS (
                SELECT 
                    pmh.timestamp,
                    pmh.energy_kWh,
                    LAG(pmh.energy_kWh, 1, pmh.energy_kWh) OVER (PARTITION BY pmh.pm_id ORDER BY pmh.timestamp) as prev_energy_kWh
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND pmh.timestamp >= @startBuffer
                  ${excludeFilter}
            ),
            CalculatedDelta AS (
                SELECT 
                    timestamp,
                    energy_kWh - prev_energy_kWh as kWh_used
                FROM RawData
                WHERE timestamp >= @fromDate
            ),
            CostCalculation AS (
                SELECT 
                    timestamp,
                    kWh_used,
                    (kWh_used * CASE 
                        WHEN DATEPART(WEEKDAY, timestamp) = 1 THEN -- Sunday (with DATEFIRST 7)
                            CASE 
                                WHEN (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1320 
                                  OR (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 240 THEN ${RATES.OFF_PEAK}
                                ELSE ${RATES.NORMAL}
                            END
                        ELSE -- Monday - Saturday
                            CASE 
                                WHEN (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1320 
                                  OR (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 240 THEN ${RATES.OFF_PEAK}
                                WHEN ((DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 570 
                                  AND (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 690) THEN ${RATES.RUSH_HOUR}
                                WHEN ((DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1020 
                                  AND (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 1200) THEN ${RATES.RUSH_HOUR}
                                ELSE ${RATES.NORMAL}
                            END
                    END) as Cost_VND
                FROM CalculatedDelta
                WHERE kWh_used >= 0
            )
            SELECT 
                ISNULL(SUM(CASE 
                    WHEN CAST(timestamp AS DATE) = @toDate
                    THEN Cost_VND 
                    ELSE 0 
                END), 0) as today,
                ISNULL(SUM(Cost_VND), 0) as total
            FROM CostCalculation;
        `;

        // Add buffer before start date for LAG calculation
        const startDate = new Date(fromDate);
        startDate.setHours(startDate.getHours() - 2);
        const startBuffer = startDate.toISOString().slice(0, 19).replace('T', ' ');

        const request = pool.request()
            .input('location', location)
            .input('fromDate', fromDate + ' 00:00:00')
            .input('toDate', toDate)
            .input('startBuffer', startBuffer);

        const result = await request.query(query);
        return result.recordset[0] || { today: 0, total: 0 };
    } catch (err) {
        console.error('getCostSummary error', err);
        return { today: 0, total: 0 };
    }
}

/**
 * Get cost breakdown by time frame for a specific date
 * @param {string} location - pm_location value
 * @param {string} targetDate - YYYY-MM-DD format
 * @returns {Array} [{ timeFrame: string, hours: number, mwh: number, percent: number, cost: number }]
 */
export async function getDailyCostBreakdown(location, targetDate) {
    try {
        const pool = await getConnection2();
        
        const query = `
            SET DATEFIRST 7;
            
            WITH RawData_Deduped AS (
                SELECT 
                    CAST(pmh.timestamp AS SMALLDATETIME) as TimePoint, 
                    MAX(pmh.energy_kWh) as Max_Energy
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND pmh.timestamp >= @yesterdayStart
                  AND pmh.timestamp <= @targetEnd
                GROUP BY CAST(pmh.timestamp AS SMALLDATETIME)
            ),
            CalculatedFlow AS (
                SELECT 
                    TimePoint as VN_Time,
                    Max_Energy - LAG(Max_Energy, 1, Max_Energy) OVER (ORDER BY TimePoint) as kWh_used,
                    DATEDIFF(MINUTE, LAG(TimePoint, 1) OVER (ORDER BY TimePoint), TimePoint) / 60.0 as Duration_Raw,
                    LAG(TimePoint, 1) OVER (ORDER BY TimePoint) as Prev_TimePoint
                FROM RawData_Deduped
            ),
            CleanedData AS (
                SELECT 
                    VN_Time,
                    kWh_used,
                    CASE 
                        WHEN Duration_Raw > 1 THEN 0
                        WHEN CAST(Prev_TimePoint AS DATE) < CAST(VN_Time AS DATE)
                        THEN DATEDIFF(MINUTE, CAST(CAST(VN_Time AS DATE) AS DATETIME), VN_Time) / 60.0
                        ELSE Duration_Raw
                    END as Duration_Hours
                FROM CalculatedFlow
                WHERE CAST(VN_Time AS DATE) = @targetDate
            ),
            CostType AS (
                SELECT 
                    kWh_used,
                    Duration_Hours,
                    CASE 
                        WHEN DATEPART(WEEKDAY, VN_Time) = 1 THEN -- Sunday
                            CASE WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 240 AND 1319 THEN 'Normal' ELSE 'Off-peak' END
                        ELSE -- Weekday
                            CASE 
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 570 AND 689 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 1020 AND 1199 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) >= 1320 
                                  OR (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) < 240 THEN 'Off-peak'
                                ELSE 'Normal'
                            END
                    END as Time_Frame
                FROM CleanedData
                WHERE kWh_used >= 0 
            ),
            -- Aggregate first, then compute percent using window function on aggregated totals
            Agg AS (
                SELECT
                    Time_Frame as timeFrame,
                    CAST(SUM(Duration_Hours) AS DECIMAL(10, 1)) as hours,
                    CAST(SUM(kWh_used) / 1000.0 AS DECIMAL(10, 2)) as mwh,
                    SUM(kWh_used) as kwh_total,
                    CAST(SUM(kWh_used * CASE 
                        WHEN Time_Frame = 'Rush Hour' THEN ${RATES.RUSH_HOUR}
                        WHEN Time_Frame = 'Off-peak' THEN ${RATES.OFF_PEAK}
                        ELSE ${RATES.NORMAL}
                    END) AS DECIMAL(18,0)) as cost
                FROM CostType
                GROUP BY Time_Frame
            )
            SELECT
                timeFrame,
                hours,
                mwh,
                CAST(kwh_total * 100.0 / NULLIF(SUM(kwh_total) OVER(), 0) AS DECIMAL(10,1)) as [percent],
                cost
            FROM Agg;
        `;

        const yesterdayStart = new Date(targetDate);
        yesterdayStart.setDate(yesterdayStart.getDate() - 1);
        
        const request = pool.request()
            .input('location', location)
            .input('targetDate', targetDate)
            .input('yesterdayStart', yesterdayStart.toISOString().slice(0, 10))
            .input('targetEnd', targetDate + ' 23:59:59');

        const result = await request.query(query);
        const raw = result.recordset || [];
        const normalized = raw.map(r => {
            if (r.percent === undefined) {
                if (Object.prototype.hasOwnProperty.call(r, '[percent]')) r.percent = r['[percent]'];
                else if (Object.prototype.hasOwnProperty.call(r, 'Percent')) r.percent = r['Percent'];
                else if (Object.prototype.hasOwnProperty.call(r, '%')) r.percent = r['%'];
            }
            return r;
        });
        return normalized;
    } catch (err) {
        console.error('getDailyCostBreakdown error', err);
        return [];
    }
}

/**
 * Get cost breakdown by time frame for date range
 * @param {string} location - pm_location value
 * @param {string} fromDate - YYYY-MM-DD format
 * @param {string} toDate - YYYY-MM-DD format
 * @param {Array<string>} excludeDates - Array of YYYY-MM-DD dates to exclude
 * @returns {Array} [{ timeFrame: string, mwh: number, percent: number, cost: number }]
 */
export async function getPeriodCostBreakdown(location, fromDate, toDate, excludeDates = []) {
    try {
        const pool = await getConnection2();
        
        // Build exclusion filter
        let excludeFilter = '';
        if (excludeDates && excludeDates.length > 0) {
            const excludeList = excludeDates.map(d => `'${d}'`).join(',');
            excludeFilter = `AND CAST(timestamp AS DATE) NOT IN (${excludeList})`;
        }

        const query = `
            SET DATEFIRST 7;
            
            WITH RawData AS (
                SELECT 
                    pmh.timestamp as VN_Time, 
                    pmh.energy_kWh - LAG(pmh.energy_kWh, 1, pmh.energy_kWh) 
                        OVER (PARTITION BY pmh.pm_id ORDER BY pmh.timestamp) as kWh_used
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND pmh.timestamp >= @fromDate
                  AND pmh.timestamp <= @toDate
                  ${excludeFilter}
            ),
            CostType AS (
                SELECT 
                    kWh_used,
                    CASE 
                        WHEN DATEPART(WEEKDAY, VN_Time) = 1 THEN -- Sunday
                            CASE WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 240 AND 1319 THEN 'Normal' ELSE 'Off-peak' END
                        ELSE -- Weekday
                            CASE 
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 570 AND 689 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 1020 AND 1199 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) >= 1320 
                                  OR (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) < 240 THEN 'Off-peak'
                                ELSE 'Normal'
                            END
                    END as Time_Frame
                FROM RawData
                WHERE kWh_used >= 0
            ),
            -- Aggregate first, then compute percent using window function on aggregated totals
            Agg AS (
                SELECT
                    Time_Frame as timeFrame,
                    CAST(SUM(kWh_used) / 1000.0 AS DECIMAL(10, 2)) as mwh,
                    SUM(kWh_used) as kwh_total,
                    CAST(SUM(kWh_used * CASE 
                        WHEN Time_Frame = 'Rush Hour' THEN ${RATES.RUSH_HOUR}
                        WHEN Time_Frame = 'Off-peak' THEN ${RATES.OFF_PEAK}
                        ELSE ${RATES.NORMAL}
                    END) AS DECIMAL(18,0)) as cost
                FROM CostType
                GROUP BY Time_Frame
            )
            SELECT
                timeFrame,
                mwh,
                CAST(kwh_total * 100.0 / NULLIF(SUM(kwh_total) OVER(), 0) AS DECIMAL(10,1)) as [percent],
                cost
            FROM Agg;
        `;

        const request = pool.request()
            .input('location', location)
            .input('fromDate', fromDate + ' 00:00:00')
            .input('toDate', toDate + ' 23:59:59');

        const result = await request.query(query);
        const raw = result.recordset || [];
        const normalized = raw.map(r => {
            if (r.percent === undefined) {
                if (Object.prototype.hasOwnProperty.call(r, '[percent]')) r.percent = r['[percent]'];
                else if (Object.prototype.hasOwnProperty.call(r, 'Percent')) r.percent = r['Percent'];
                else if (Object.prototype.hasOwnProperty.call(r, '%')) r.percent = r['%'];
            }
            return r;
        });
        return normalized;
    } catch (err) {
        console.error('getPeriodCostBreakdown error', err);
        return [];
    }
}

/**
 * Get hourly cost breakdown for a specific date with comparison
 * @param {string} location - pm_location value
 * @param {string} targetDate - YYYY-MM-DD format
 * @param {string} compareDate - YYYY-MM-DD format (optional, defaults to yesterday)
 * @returns {Object} { current: [], compare: [] }
 */
export async function getHourlyCostBreakdown(location, targetDate, compareDate = null) {
    try {
        const pool = await getConnection2();
        
        // Default compare to yesterday if not provided
        if (!compareDate) {
            const d = new Date(targetDate);
            d.setDate(d.getDate() - 1);
            compareDate = d.toISOString().slice(0, 10);
        }

        const query = `
            SET DATEFIRST 7;
            
            WITH RawData_Deduped AS (
                SELECT 
                    CAST(pmh.timestamp AS SMALLDATETIME) as TimePoint, 
                    MAX(pmh.energy_kWh) as Max_Energy
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND (
                    (pmh.timestamp >= @targetDateStart AND pmh.timestamp <= @targetDateEnd)
                    OR
                    (pmh.timestamp >= @compareDateStart AND pmh.timestamp <= @compareDateEnd)
                  )
                GROUP BY CAST(pmh.timestamp AS SMALLDATETIME)
            ),
            CalculatedFlow AS (
                SELECT 
                    TimePoint,
                    CAST(TimePoint AS DATE) as DateOnly,
                    DATEPART(HOUR, TimePoint) as HourOfDay,
                    Max_Energy - LAG(Max_Energy, 1, Max_Energy) OVER (PARTITION BY CAST(TimePoint AS DATE) ORDER BY TimePoint) as kWh_used
                FROM RawData_Deduped
            ),
            CostType AS (
                SELECT 
                    DateOnly,
                    HourOfDay,
                    SUM(kWh_used) as kWh_used,
                    CASE 
                        WHEN DATEPART(WEEKDAY, TimePoint) = 1 THEN -- Sunday
                            CASE WHEN (DATEPART(HOUR, TimePoint)*60 + DATEPART(MINUTE, TimePoint)) BETWEEN 240 AND 1319 THEN 'Normal' ELSE 'Off-peak' END
                        ELSE -- Weekday
                            CASE 
                                WHEN (DATEPART(HOUR, TimePoint)*60 + DATEPART(MINUTE, TimePoint)) BETWEEN 570 AND 689 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, TimePoint)*60 + DATEPART(MINUTE, TimePoint)) BETWEEN 1020 AND 1199 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, TimePoint)*60 + DATEPART(MINUTE, TimePoint)) >= 1320 
                                  OR (DATEPART(HOUR, TimePoint)*60 + DATEPART(MINUTE, TimePoint)) < 240 THEN 'Off-peak'
                                ELSE 'Normal'
                            END
                    END as Time_Frame
                FROM CalculatedFlow
                WHERE kWh_used >= 0
                GROUP BY DateOnly, HourOfDay, DATEPART(WEEKDAY, TimePoint), DATEPART(HOUR, TimePoint), DATEPART(MINUTE, TimePoint)
            ),
            AggByHour AS (
                SELECT
                    DateOnly,
                    HourOfDay,
                    Time_Frame,
                    SUM(kWh_used) as kWh_used,
                    CAST(SUM(kWh_used * CASE 
                        WHEN Time_Frame = 'Rush Hour' THEN ${RATES.RUSH_HOUR}
                        WHEN Time_Frame = 'Off-peak' THEN ${RATES.OFF_PEAK}
                        ELSE ${RATES.NORMAL}
                    END) AS DECIMAL(18,0)) as cost
                FROM CostType
                GROUP BY DateOnly, HourOfDay, Time_Frame
            )
            SELECT
                CASE WHEN DateOnly = @targetDate THEN 'current' ELSE 'compare' END as dataset,
                HourOfDay as hour,
                Time_Frame as timeFrame,
                CAST(cost AS BIGINT) as cost
            FROM AggByHour
            ORDER BY dataset DESC, HourOfDay;
        `;

        const request = pool.request()
            .input('location', location)
            .input('targetDate', targetDate)
            .input('compareDate', compareDate)
            .input('targetDateStart', targetDate + ' 00:00:00')
            .input('targetDateEnd', targetDate + ' 23:59:59')
            .input('compareDateStart', compareDate + ' 00:00:00')
            .input('compareDateEnd', compareDate + ' 23:59:59');

        const result = await request.query(query);
        const raw = result.recordset || [];

        // Organize data by dataset
        const current = [];
        const compare = [];

        raw.forEach(r => {
            const item = {
                hour: r.hour,
                timeFrame: r.timeFrame || '',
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
        console.error('getHourlyCostBreakdown error', err);
        return { current: [], compare: [] };
    }
}

/**
 * Get daily cost breakdown for entire month
 * @param {string} location - pm_location value
 * @param {string} yearMonth - YYYY-MM format
 * @returns {Array} [{ date: string, timeFrame: string, cost: number }]
 */
export async function getMonthlyDailyCostBreakdown(location, yearMonth) {
    try {
        const pool = await getConnection2();
        
        const [year, month] = yearMonth.split('-');
        const fromDate = `${yearMonth}-01`;
        const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
        const toDate = `${yearMonth}-${lastDay.toString().padStart(2, '0')}`;

        const query = `
            SET DATEFIRST 7;
            
            WITH RawData AS (
                SELECT 
                    pmh.timestamp as VN_Time,
                    pmh.energy_kWh - LAG(pmh.energy_kWh, 1, pmh.energy_kWh) 
                        OVER (PARTITION BY pmh.pm_id ORDER BY pmh.timestamp) as kWh_used
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND pmh.timestamp >= @fromDate
                  AND pmh.timestamp <= @toDate
            ),
            CostType AS (
                SELECT 
                    CAST(VN_Time AS DATE) as DateOnly,
                    kWh_used,
                    CASE 
                        WHEN DATEPART(WEEKDAY, VN_Time) = 1 THEN -- Sunday
                            CASE WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 240 AND 1319 THEN 'Normal' ELSE 'Off-peak' END
                        ELSE -- Weekday
                            CASE 
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 570 AND 689 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) BETWEEN 1020 AND 1199 THEN 'Rush Hour'
                                WHEN (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) >= 1320 
                                  OR (DATEPART(HOUR, VN_Time)*60 + DATEPART(MINUTE, VN_Time)) < 240 THEN 'Off-peak'
                                ELSE 'Normal'
                            END
                    END as Time_Frame
                FROM RawData
                WHERE kWh_used >= 0
            ),
            DailyAgg AS (
                SELECT
                    DateOnly,
                    Time_Frame as timeFrame,
                    CAST(SUM(kWh_used * CASE 
                        WHEN Time_Frame = 'Rush Hour' THEN ${RATES.RUSH_HOUR}
                        WHEN Time_Frame = 'Off-peak' THEN ${RATES.OFF_PEAK}
                        ELSE ${RATES.NORMAL}
                    END) AS DECIMAL(18,0)) as cost
                FROM CostType
                GROUP BY DateOnly, Time_Frame
            )
            SELECT
                FORMAT(DateOnly, 'yyyy-MM-dd') as date,
                timeFrame,
                CAST(cost AS BIGINT) as cost
            FROM DailyAgg
            ORDER BY DateOnly, timeFrame;
        `;

        const request = pool.request()
            .input('location', location)
            .input('fromDate', fromDate + ' 00:00:00')
            .input('toDate', toDate + ' 23:59:59');

        const result = await request.query(query);
        const raw = result.recordset || [];

        return raw.map(r => ({
            date: r.date,
            timeFrame: r.timeFrame || '',
            cost: parseFloat(r.cost) || 0
        }));
    } catch (err) {
        console.error('getMonthlyDailyCostBreakdown error', err);
        return [];
    }
}
