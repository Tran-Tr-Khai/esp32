import { getConnection2 } from "../db.js";

const HISTORY_TABLE = 'fm_status_history_test'; 
const CONFIG_TABLE = 'fm_config';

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


export async function getAvailableParams() {
    return [
        {key: 'flow', label: 'Flow [L/min]', unit: 'L/min'},
        {key: 'total', label: 'Total [L]', unit: 'L'}
    ]
}

export async function getHistoryData(location, deviceId, param, fromDate, toDate) {
    try {
        const pool = await getConnection2();
        let query = `
            SELECT 
                DATEPART(HOUR, timestamp) as hour,
                AVG(CAST([${param}] AS FLOAT)) as value
            FROM ${HISTORY_TABLE}
            WHERE timestamp >= @fromDate 
                AND timestamp < DATEADD(DAY, 1, @toDate)
        `;
        
        if (location) {
            query += ` AND fm_location = @location`;
        }
        if (deviceId) {
            query += ` AND fm_id = @deviceId`;
        }
        
        query += `
            GROUP BY DATEPART(HOUR, timestamp)
            ORDER BY hour
        `;
        
        const req = pool.request();
        req.input('fromDate', fromDate);
        req.input('toDate', toDate);
        if (location) req.input('location', location);
        if (deviceId) req.input('deviceId', deviceId);
        
        const result = await req.query(query);
        
        return {
            series: result.recordset.map(row => ({
                hour: row.hour,
                value: row.value !== null ? parseFloat(row.value) : null
            }))
        };
    } catch (error) {
        console.error('Error fetching history data:', error);
        return { series: [] };
    }
}
