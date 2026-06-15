import { getConnection2 } from "../../db.js";

const HISTORY_TABLE = 'fm_status_history'; 
const REALTIME_TABLE = 'fm_status_realtime';
const CONFIG_TABLE = 'fm_config';
let hasLoggedWaterMeterStatusError = false;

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

export async function getDevices(location = null) {
    try {
        const pool = await getConnection2();
        let q = `
            SELECT DISTINCT fm_id
            FROM ${CONFIG_TABLE}
            WHERE fm_id IS NOT NULL
        `;
        if (location) {
            q += ` AND fm_location = @location`; 
        }
        q += ` ORDER BY fm_id`;

        const req = pool.request(); 
        if (location) req.input('location', location); 
        const result = await req.query(q);

        return result.recordset.map(row => row.fm_id); 
    } catch (error) {
        console.error('Error fetching devices:', error);
        return [];
    } 
}


export async function getAvailableParams(location = null) {
    // You can customize params based on location if needed
    return [
        {key: 'flow', label: 'Flow [m3/h]', unit: 'm3/h'},
        {key: 'total', label: 'Total [m3]', unit: 'm3'}
    ]
}

/**
 * Get online/offline status of all water meters
 * A device is considered online if it has sent data within the last 30 minutes
 * @returns {Object} { fm_id: { is_online: boolean, last_seen: Date } }
 */
export async function getWaterMeterStatuses() {
    try {
        const pool = await getConnection2();
        const query = `
            WITH LatestData AS (
                SELECT 
                    fm_id,
                    MAX(timestamp) as last_seen
                FROM ${REALTIME_TABLE}
                GROUP BY fm_id
            )
            SELECT 
                ld.fm_id,
                ld.last_seen,
                CASE 
                    WHEN DATEDIFF(MINUTE, ld.last_seen, GETDATE()) <= 30 THEN 1
                    ELSE 0
                END as is_online
            FROM LatestData ld
        `;
        
        const result = await pool.request().query(query);
        
        // Convert to object map for easier lookup
        const statusMap = {};
        result.recordset.forEach(row => {
            statusMap[row.fm_id] = {
                is_online: row.is_online === 1,
                last_seen: row.last_seen
            };
        });

        hasLoggedWaterMeterStatusError = false;
        return statusMap;
    } catch (err) {
        if (!hasLoggedWaterMeterStatusError) {
            console.error('getWaterMeterStatuses error', err);
            hasLoggedWaterMeterStatusError = true;
        }
        return {};
    }
}

export async function getHistoryData(location, deviceIdOrList, param, fromDate, toDate, granularity = 'hourly') {
    try {
        const pool = await getConnection2();
        let query;

        // Normalize deviceIdOrList to array of ids (if provided)
        let deviceIds = null;
        if (deviceIdOrList) {
            if (Array.isArray(deviceIdOrList)) deviceIds = deviceIdOrList;
            else if (typeof deviceIdOrList === 'string') {
                // Accept comma-separated list
                deviceIds = deviceIdOrList.split(',').map(s => s.trim()).filter(Boolean);
            }
        }

        // Helper to safely quote identifiers for IN-list (simple sanitization)
        const quote = (s) => s.replace(/'/g, "''");

        // Use realtime table for 'flow' parameter (5-second interval data)
        // Use standard history table for other parameters (15-minute interval data)
        const dataTable = (param === 'flow') ? REALTIME_TABLE : HISTORY_TABLE;

        // Prepare FROM clause: join config table only when filtering by location
        const fromClause = location
            ? `FROM ${dataTable} h INNER JOIN ${CONFIG_TABLE} c ON c.fm_id = h.fm_id`
            : `FROM ${dataTable} h`;

        if (granularity === 'raw') {
            // Return raw timestamped data
            query = `
                SELECT 
                    h.timestamp,
                    CAST(h.[${param}] AS FLOAT) as value
                ${fromClause}
                WHERE h.timestamp >= @fromDate 
                    AND h.timestamp < DATEADD(DAY, 1, @toDate)
            `;

            if (location) query += ` AND c.fm_location = @location`;
            if (deviceIds && deviceIds.length > 0) {
                const inList = deviceIds.map(d => `'${quote(d)}'`).join(',');
                query += ` AND h.fm_id IN (${inList})`;
            }
            query += ` ORDER BY h.timestamp`;
        } else {
            // Return hourly aggregated data
            if (param === 'total') {
                if (deviceIds && deviceIds.length > 1) {
                    // Compute per-device hourly delta then sum across devices
                    const inList = deviceIds.map(d => `'${quote(d)}'`).join(',');
                    query = `
                        SELECT hour, SUM(delta) as value FROM (
                            SELECT DATEPART(HOUR, h.timestamp) as hour,
                                   (MAX(CAST(h.[${param}] AS FLOAT)) - MIN(CAST(h.[${param}] AS FLOAT))) as delta
                            FROM ${dataTable} h
                            WHERE h.timestamp >= @fromDate
                              AND h.timestamp < DATEADD(DAY, 1, @toDate)
                              AND h.fm_id IN (${inList})
                            GROUP BY DATEPART(HOUR, h.timestamp), h.fm_id
                        ) X
                        GROUP BY hour
                        ORDER BY hour
                    `;
                } else if (deviceIds && deviceIds.length === 1) {
                    query = `
                        SELECT DATEPART(HOUR, h.timestamp) as hour,
                               (MAX(CAST(h.[${param}] AS FLOAT)) - MIN(CAST(h.[${param}] AS FLOAT))) as value
                        FROM ${HISTORY_TABLE} h
                        WHERE h.timestamp >= @fromDate
                          AND h.timestamp < DATEADD(DAY, 1, @toDate)
                          AND h.fm_id = @deviceId
                        GROUP BY DATEPART(HOUR, h.timestamp)
                        ORDER BY hour
                    `;
                } else {
                    // Aggregate across location (or all devices if location not provided)
                    query = `
                        SELECT DATEPART(HOUR, h.timestamp) as hour,
                               (MAX(CAST(h.[${param}] AS FLOAT)) - MIN(CAST(h.[${param}] AS FLOAT))) as value
                        ${fromClause}
                        WHERE h.timestamp >= @fromDate
                          AND h.timestamp < DATEADD(DAY, 1, @toDate)
                    `;
                    if (location) query += ` AND c.fm_location = @location`;
                    query += ` GROUP BY DATEPART(HOUR, h.timestamp) ORDER BY hour`;
                }
            } else {
                // flow and other params: average across matching rows
                query = `
                    SELECT DATEPART(HOUR, h.timestamp) as hour,
                           AVG(CAST(h.[${param}] AS FLOAT)) as value
                    ${fromClause}
                    WHERE h.timestamp >= @fromDate
                      AND h.timestamp < DATEADD(DAY, 1, @toDate)
                `;

                if (deviceIds && deviceIds.length > 0) {
                    const inList = deviceIds.map(d => `'${quote(d)}'`).join(',');
                    query += ` AND h.fm_id IN (${inList})`;
                } else if (location) {
                    query += ` AND c.fm_location = @location`;
                }

                query += ` GROUP BY DATEPART(HOUR, h.timestamp) ORDER BY hour`;
            }
        }

        const req = pool.request();
        req.input('fromDate', fromDate);
        req.input('toDate', toDate);
        if (location) req.input('location', location);
        if (deviceIds && deviceIds.length === 1) req.input('deviceId', deviceIds[0]);

        const result = await req.query(query);

        if (granularity === 'raw') {
            return {
                series: result.recordset.map(row => ({
                    timestamp: row.timestamp,
                    value: row.value !== null ? parseFloat(row.value) : null
                }))
            };
        } else {
            return {
                series: result.recordset.map(row => ({
                    hour: row.hour,
                    value: row.value !== null ? parseFloat(row.value) : null
                }))
            };
        }
    } catch (error) {
        console.error('Error fetching history data:', error);
        return { series: [] };
    }
}
