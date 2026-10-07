import { getConnection2 } from "../../db.js";

const HISTORY_TABLE = 'fm_status_history';
const CONFIG_TABLE = 'fm_config';

/**
 * Get monthly summary for all locations
 * Returns total volume and count for each location in specified month
 * @param {number} month - Month (1-12), defaults to current month
 * @param {number} year - Year, defaults to current year
 */
export async function getAllLocationsSummary(month = null, year = null) {
    try {
        const pool = await getConnection2();
        const today = new Date();
        
        if (!year) year = today.getFullYear();
        if (!month || month < 1 || month > 12) month = today.getMonth() + 1;
        
        const monthStr = month.toString().padStart(2, '0');
        const fromDate = `${year}-${monthStr}-01 00:00:00`;
        const lastDay = new Date(year, month, 0).getDate();
        const toDate = `${year}-${monthStr}-${lastDay.toString().padStart(2, '0')} 23:59:59`;

        // SỬA LẠI: Lấy Max(total) trong tháng trừ đi Max(total) tính đến trước thời điểm đầu tháng
        const query = `
            WITH PeriodMax AS (
                SELECT 
                    fc.fm_location as location,
                    MAX(CASE WHEN fh.timestamp <= @toDate THEN fh.total END) as current_total,
                    MAX(CASE WHEN fh.timestamp < @fromDate THEN fh.total END) as previous_total
                FROM ${HISTORY_TABLE} fh
                INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
                WHERE fh.timestamp <= @toDate
                  AND fc.fm_location IS NOT NULL 
                  AND fc.fm_location <> ''
                GROUP BY fc.fm_location
            )
            SELECT 
                location,
                CAST(current_total - ISNULL(previous_total, 0) AS DECIMAL(18, 3)) as consume_m3,
                CAST(current_total AS DECIMAL(18, 3)) as total
            FROM PeriodMax
            WHERE (current_total - ISNULL(previous_total, 0)) >= 0
            ORDER BY location;
        `;

        const request = pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate);

        const result = await request.query(query);
        return result.recordset || [];
    } catch (err) {
        console.error('getAllLocationsSummary error', err);
        return [];
    }
}
/**
 * Get daily volume breakdown by location
 * Used for daily bar chart
 * Calculates volume as difference between max and min total for each day
 */
export async function getDailyVolumeByLocation(locations, fromDate, toDate) {
    try {
        const pool = await getConnection2();
        
        let locationFilter = '';
        if (locations && locations.length > 0 && !locations.includes('all')) {
            const locationList = locations.map(loc => `'${loc.replace(/'/g, "''")}'`).join(',');
            locationFilter = `AND fc.fm_location IN (${locationList})`;
        }

        // SỬA LẠI: Lùi @fromDate lại 1 ngày để lấy mốc trừ cho ngày đầu tiên, sau đó dùng hàm LAG()
        const query = `
            WITH DailyMax AS (
                SELECT 
                    CAST(fh.timestamp AS DATE) as date,
                    fc.fm_location as location,
                    MAX(fh.total) as max_total
                FROM ${HISTORY_TABLE} fh
                INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
                WHERE fh.timestamp >= DATEADD(day, -1, @fromDate)
                    AND fh.timestamp <= @toDate
                    AND fh.total > 0
                    AND fc.fm_location IS NOT NULL
                    AND fc.fm_location <> ''
                    ${locationFilter}
                GROUP BY CAST(fh.timestamp AS DATE), fc.fm_location
            ),
            DailyUsage AS (
                SELECT 
                    date,
                    location,
                    CAST(max_total - LAG(max_total) OVER(PARTITION BY location ORDER BY date) AS DECIMAL(18, 3)) as consume_m3
                FROM DailyMax
            )
            SELECT * FROM DailyUsage
            WHERE date >= CAST(@fromDate AS DATE) 
              AND consume_m3 IS NOT NULL 
              AND consume_m3 >= 0
            ORDER BY date, location;
        `;

        const request = pool.request()
            .input('fromDate', fromDate + ' 00:00:00')
            .input('toDate', toDate + ' 23:59:59');

        const result = await request.query(query);
        return result.recordset || [];
    } catch (err) {
        console.error('getDailyVolumeByLocation error', err);
        return [];
    }
}

/**
 * Get monthly volume breakdown by location
 * Calculates volume as difference between max and min total for each month
 */
export async function getMonthlyVolumeByLocation(locations, year) {
    try {
        const pool = await getConnection2();
        
        let locationFilter = '';
        if (locations && locations.length > 0 && !locations.includes('all')) {
            const locationList = locations.map(loc => `'${loc.replace(/'/g, "''")}'`).join(',');
            locationFilter = `AND fc.fm_location IN (${locationList})`;
        }

        // SỬA LẠI: Dùng LAG() theo tháng. Không filter cứng theo năm ở bước đầu để LAG() lấy được tháng 12 năm ngoái
        const query = `
            WITH MonthlyMax AS (
                SELECT 
                    YEAR(fh.timestamp) as year,
                    MONTH(fh.timestamp) as month,
                    fc.fm_location as location,
                    MAX(fh.total) as max_total,
                    MIN(fh.total) as min_total -- BỔ SUNG LẤY THÊM SỐ MIN TRONG THÁNG
                FROM ${HISTORY_TABLE} fh
                INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
                WHERE fc.fm_location IS NOT NULL 
                  AND fc.fm_location <> ''
                  ${locationFilter}
                GROUP BY YEAR(fh.timestamp), MONTH(fh.timestamp), fc.fm_location
            ),
            MonthlyUsage AS (
                SELECT 
                    year,
                    month,
                    location,
                    -- SỬA LẠI LOGIC TÍNH TOÁN Ở ĐÂY
                    CAST(
                        COALESCE(
                            max_total - LAG(max_total) OVER (PARTITION BY location ORDER BY year, month),
                            max_total - min_total
                        ) AS DECIMAL(18, 3)
                    ) as consume_m3
                FROM MonthlyMax
            )
            SELECT * FROM MonthlyUsage
            WHERE year = @year 
              AND consume_m3 IS NOT NULL 
              AND consume_m3 >= 0
            ORDER BY year, month, location;
        `;
        const request = pool.request()
            .input('year', year);

        const result = await request.query(query);
        return result.recordset || [];
    } catch (err) {
        console.error('getMonthlyVolumeByLocation error', err);
        return [];
    }
}

export async function getYearlyLocationsSummary(year = null) {
    try {
        const pool = await getConnection2();
        const today = new Date();
        
        // Nếu không truyền năm, mặc định lấy năm hiện tại
        if (!year) year = today.getFullYear();
        
        // Cố định từ 01/01 đến 31/12 của năm đó
        const fromDate = `${year}-01-01 00:00:00`;
        const toDate = `${year}-12-31 23:59:59`;

        const query = `
            WITH PeriodMax AS (
                SELECT 
                    fc.fm_location as location,
                    MAX(CASE WHEN fh.timestamp <= @toDate THEN fh.total END) as current_total,
                    MAX(CASE WHEN fh.timestamp < @fromDate THEN fh.total END) as previous_total
                FROM ${HISTORY_TABLE} fh
                INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
                WHERE fh.timestamp <= @toDate
                  AND fc.fm_location IS NOT NULL 
                  AND fc.fm_location <> ''
                GROUP BY fc.fm_location
            )
            SELECT 
                location,
                CAST(current_total - ISNULL(previous_total, 0) AS DECIMAL(18, 3)) as consume_m3,
                CAST(current_total AS DECIMAL(18, 3)) as total
            FROM PeriodMax
            WHERE (current_total - ISNULL(previous_total, 0)) > 0
            ORDER BY location;
        `;

        const request = pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate);

        const result = await request.query(query);
        return result.recordset || [];
    } catch (err) {
        console.error('getYearlyLocationsSummary error', err);
        return [];
    }
}

/**
 * Get all available locations from config
 */
export async function getLocations() {
    try {
        const pool = await getConnection2();
        const result = await pool.request().query(`
            SELECT DISTINCT fm_location
            FROM ${CONFIG_TABLE}
            WHERE fm_location IS NOT NULL AND fm_location <> ''
            ORDER BY fm_location
        `);
        return result.recordset.map(row => row.fm_location);
    } catch (error) {
        console.error('Error fetching locations:', error);
        return [];
    }
}
