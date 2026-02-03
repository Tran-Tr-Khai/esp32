import { getConnection2 } from "../db.js";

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
        
        // Use provided month/year or default to current
        if (!year) year = today.getFullYear();
        if (!month || month < 1 || month > 12) month = today.getMonth() + 1;
        
        const monthStr = month.toString().padStart(2, '0');
        const fromDate = `${year}-${monthStr}-01`;
        const lastDay = new Date(year, month, 0).getDate();
        const toDate = `${year}-${monthStr}-${lastDay.toString().padStart(2, '0')} 23:59:59`;

        const query = `
            SELECT 
                fc.fm_location as location,
                CAST(MAX(fh.total) - MIN(fh.total) AS DECIMAL(18, 3)) as consume_m3,
                CAST(MAX(fh.total) AS DECIMAL(18, 3)) as total
            FROM ${HISTORY_TABLE} fh
            INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
            WHERE fh.timestamp >= @fromDate 
                AND fh.timestamp <= @toDate
                AND fc.fm_location IS NOT NULL 
                AND fc.fm_location <> ''
                AND fh.total != 0
            GROUP BY fc.fm_location
            ORDER BY fc.fm_location;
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
        
        // If "all" is in locations, get all available locations
        let locationFilter = '';
        if (locations && locations.length > 0 && !locations.includes('all')) {
            const locationList = locations.map(loc => `'${loc.replace(/'/g, "''")}'`).join(',');
            locationFilter = `AND fc.fm_location IN (${locationList})`;
        }

        const query = `
            SELECT 
                CAST(fh.timestamp AS DATE) as date,
                fc.fm_location as location,
                CAST(MAX(fh.total) - MIN(fh.total) AS DECIMAL(18, 3)) as consume_m3
            FROM ${HISTORY_TABLE} fh
            INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
            WHERE fh.timestamp >= @fromDate 
              AND fh.timestamp <= @toDate
              AND fc.fm_location IS NOT NULL 
              AND fc.fm_location <> ''
              AND fh.total != 0
              ${locationFilter}
            GROUP BY CAST(fh.timestamp AS DATE), fc.fm_location
            ORDER BY date, fc.fm_location;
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
        
        // If "all" is in locations, get all available locations
        let locationFilter = '';
        if (locations && locations.length > 0 && !locations.includes('all')) {
            const locationList = locations.map(loc => `'${loc.replace(/'/g, "''")}'`).join(',');
            locationFilter = `AND fc.fm_location IN (${locationList})`;
        }

        const query = `
            SELECT 
                YEAR(fh.timestamp) as year,
                MONTH(fh.timestamp) as month,
                fc.fm_location as location,
                CAST(MAX(fh.total) - MIN(fh.total) AS DECIMAL(18, 3)) as consume_m3
            FROM ${HISTORY_TABLE} fh
            INNER JOIN ${CONFIG_TABLE} fc ON fc.fm_id = fh.fm_id
            WHERE YEAR(fh.timestamp) = @year
                AND fc.fm_location IS NOT NULL 
                AND fc.fm_location <> ''
                AND fh.total != 0
                ${locationFilter}
            GROUP BY YEAR(fh.timestamp), MONTH(fh.timestamp), fc.fm_location
            ORDER BY year, month, fc.fm_location;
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
