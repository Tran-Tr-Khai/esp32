import { getConnection2 } from "../db.js";

const HISTORY_TABLE = 'pm_status_history';
const CONFIG_TABLE = 'pm_config';

export async function getLocations() {
    try {
        const pool = await getConnection2();
        const result = await pool.request().query(`
            SELECT DISTINCT pm_location
            FROM ${CONFIG_TABLE}
            WHERE pm_location IS NOT NULL AND pm_location <> ''
            ORDER BY pm_location
        `);
        return result.recordset.map(r => r.pm_location);
    } catch (err) {
        console.error('getLocations error', err);
        return [];
    }
}

export async function getDevices(location = null) {
    try {
        const pool = await getConnection2();
        let q = `
            SELECT DISTINCT pm_id, pm_name
            FROM ${CONFIG_TABLE}
            WHERE pm_id IS NOT NULL
        `;
        if (location) {
            q += ` AND pm_location = @location`;
        }
        q += ` ORDER BY pm_id`;

        const req = pool.request();
        if (location) req.input('location', location);
        const result = await req.query(q);
        // return array of objects { id: pm_id, name: pm_name }
        return result.recordset.map(r => ({ id: r.pm_id, name: r.pm_name }));
    } catch (err) {
        console.error('getDevices error', err);
        return [];
    }
}


export async function queryHourly(pm_id, location, param, fromDate, toDate) {
    // Basic validation: allow only known columns to avoid SQL injection
    const allowed = new Set([
        'power_total','power_A','power_B','power_C',
        'current_A','current_B','current_C','current_avg',
        'voltage_AB','voltage_BC','voltage_CA','voltage_LL_avg',
        'voltage_AN','voltage_BN','voltage_CN','voltage_LN_avg',
        'power_factor','energy_kWh'
    ]);
    if (!allowed.has(param)) throw new Error('Invalid parameter');

    try {
        // If energy_kWh requested, delegate to specialized energy delta aggregation
        if (param === 'energy_kWh') {
            return await queryEnergyHourly(pm_id, location, fromDate, toDate);
        }
        const pool = await getConnection2();

        // Build SQL dynamically based on whether pm_id is provided
        let q;
        const request = pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate);

        if (pm_id) {
            q = `
                SELECT H.HourOfDay AS hour, AVG(ISNULL(h.[${param}],0)) AS value
                FROM (
                    SELECT pmh.*, DATEPART(HOUR, pmh.timestamp) AS HourOfDay
                    FROM ${HISTORY_TABLE} pmh
                    WHERE pmh.pm_id = @pmid
                      AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                ) H
                GROUP BY H.HourOfDay
                ORDER BY H.HourOfDay
            `;
            request.input('pmid', pm_id);
        } else {
            q = `
                SELECT H.HourOfDay AS hour, AVG(ISNULL(h.[${param}],0)) AS value
                FROM (
                    SELECT pmh.*, DATEPART(HOUR, pmh.timestamp) AS HourOfDay
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pc.pm_location = @location
                      AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                ) H
                GROUP BY H.HourOfDay
                ORDER BY H.HourOfDay
            `;
            request.input('location', location);
        }

        const result = await request.query(q);
        // Normalize to ensure all 24 hours present
        const map = new Map(result.recordset.map(r => [r.hour, Number(r.value)]));
        const out = [];
        for (let h = 0; h < 24; h++) {
            out.push({ hour: h, value: map.has(h) ? map.get(h) : 0 });
        }
        return out;
    } catch (err) {
        console.error('queryHourly error', err);
        return [];
    }
}

export async function getAvailableParams() {
    // Return the friendly list of available parameters the frontend may choose from
    return [
        { key: 'power_total', label: 'Power (total) [kW]' },
        { key: 'energy_kWh', label: 'Energy [kWh]' },
        { key: 'current_avg', label: 'Current (avg) [A]' },
        { key: 'voltage_LL_avg', label: 'Voltage (LL avg) [V]' },
        { key: 'power_factor', label: 'Power Factor' }, 
        { key: 'power_A', label: 'Power (A) [kW]' },
        { key: 'power_B', label: 'Power (B) [kW]' },
        { key: 'power_C', label: 'Power (C) [kW]' },
        { key: 'current_A', label: 'Current (A) [A]' },
        { key: 'current_B', label: 'Current (B) [A]' },
        { key: 'current_C', label: 'Current (C) [A]' },
        { key: 'voltage_AB', label: 'Voltage (AB) [V]' },
        { key: 'voltage_BC', label: 'Voltage (BC) [V]' },
        { key: 'voltage_CA', label: 'Voltage (CA) [V]' },
        { key: 'voltage_AN', label: 'Voltage (AN) [V]' },
        { key: 'voltage_BN', label: 'Voltage (BN) [V]' },
        { key: 'voltage_CN', label: 'Voltage (CN) [V]' },
        { key: 'voltage_LN_avg', label: 'Voltage (LN avg) [V]' }
    ];
}


/**
 * Query raw timestamped values (no aggregation).
 * Returns array of { timestamp: ISO string, value }
 */
export async function queryRaw(pm_id, location, param, fromDate, toDate) {
    const allowed = new Set([
        'power_total','power_A','power_B','power_C',
        'current_A','current_B','current_C','current_avg',
        'voltage_AB','voltage_BC','voltage_CA','voltage_LL_avg',
        'voltage_AN','voltage_BN','voltage_CN','voltage_LN_avg',
        'power_factor','energy_kWh'
    ]);
    if (!allowed.has(param)) throw new Error('Invalid parameter');

    try {
        const pool = await getConnection2();
        let q;
        const request = pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate);

        if (pm_id) {
            q = `
                SELECT pmh.timestamp AS ts, pmh.[${param}] AS value
                FROM ${HISTORY_TABLE} pmh
                WHERE pmh.pm_id = @pmid
                  AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                ORDER BY pmh.timestamp
            `;
            request.input('pmid', pm_id);
        } else {
            q = `
                SELECT pmh.timestamp AS ts, pmh.[${param}] AS value
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pc.pm_location = @location
                  AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                ORDER BY pmh.timestamp
            `;
            request.input('location', location);
        }

        const result = await request.query(q);
        return result.recordset.map(r => ({ timestamp: (r.ts instanceof Date) ? r.ts.toISOString() : new Date(r.ts).toISOString(), value: r.value === null ? null : Number(r.value) }));
    } catch (err) {
        console.error('queryRaw error', err);
        return [];
    }
}

/**
 * Compute per-hour energy consumption by taking lag(delta) of cumulative energy_kWh
 * and summing positive deltas per VN hour (timestamp + 7h). Works for single pm_id
 * or for a location (sums across devices). Returns array of { hour: 0..23, value }
 */
export async function queryEnergyHourly(pm_id, location, fromDate, toDate) {
    try {
        const pool = await getConnection2();
        let q;
        const request = pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate);

        if (pm_id) {
            request.input('pmid', pm_id);
            // For a single device, compute lag over time and group by VN hour
            q = `
                WITH CalculatedData AS (
                    SELECT
                        pmh.timestamp AS VN_Time,
                        pmh.energy_kWh - COALESCE(
                            LAG(pmh.energy_kWh) OVER (ORDER BY pmh.timestamp),
                            (SELECT TOP 1 energy_kWh FROM ${HISTORY_TABLE} WHERE pm_id = @pmid AND timestamp < @fromDate ORDER BY timestamp DESC)
                        ) AS kWh_used
                    FROM ${HISTORY_TABLE} pmh
                    WHERE pmh.pm_id = @pmid
                      AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                )
                SELECT DATEPART(HOUR, VN_Time) AS hour, SUM(kWh_used) AS value
                FROM CalculatedData
                WHERE kWh_used >= 0
                GROUP BY DATEPART(HOUR, VN_Time)
                ORDER BY hour
            `;
        } else {
            request.input('location', location);
            // For a location, compute per-device deltas (partition by pm_id) then sum across devices per VN hour
            q = `
                WITH DeviceDeltas AS (
                    SELECT
                        pmh.timestamp AS VN_Time,
                        pmh.pm_id,
                        pmh.energy_kWh - COALESCE(
                            LAG(pmh.energy_kWh) OVER (PARTITION BY pmh.pm_id ORDER BY pmh.timestamp),
                            (SELECT TOP 1 energy_kWh FROM ${HISTORY_TABLE} h2 WHERE h2.pm_id = pmh.pm_id AND h2.timestamp < @fromDate ORDER BY h2.timestamp DESC)
                        ) AS kWh_used
                    FROM ${HISTORY_TABLE} pmh
                    INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                    WHERE pc.pm_location = @location
                      AND pmh.timestamp >= @fromDate AND pmh.timestamp <= @toDate
                )
                SELECT DATEPART(HOUR, VN_Time) AS hour, SUM(kWh_used) AS value
                FROM DeviceDeltas
                WHERE kWh_used >= 0
                GROUP BY DATEPART(HOUR, VN_Time)
                ORDER BY hour
            `;
        }

        const result = await request.query(q);
        // Normalize to ensure all 24 hours present
        const map = new Map(result.recordset.map(r => [r.hour, Number(r.value)]));
        const out = [];
        for (let h = 0; h < 24; h++) {
            out.push({ hour: h, value: map.has(h) ? map.get(h) : 0 });
        }
        return out;
    } catch (err) {
        console.error('queryEnergyHourly error', err);
        return [];
    }
}