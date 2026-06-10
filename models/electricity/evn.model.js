import { getConnection2 } from "../../db.js";

const EVN_TABLE = 'evncpc_final_2';

/**
 * Get available EVN parameters for frontend display
 */
export async function getEVNParams() {
    return [
        { key: 'energy_kWh', label: 'Energy [kWh]', unit: 'kWh' },
        { key: 'energy_bt', label: 'Energy (Off-Peak) [kWh]', unit: 'kWh' },
        { key: 'energy_cd', label: 'Energy (Normal) [kWh]', unit: 'kWh' },
        { key: 'energy_td', label: 'Energy (Peak) [kWh]', unit: 'kWh' },
        { key: 'voltage_LN_avg', label: 'Voltage (LN avg) [V]', unit: 'V' },
        { key: 'voltage_AN', label: 'Voltage (AN) [V]' },
        { key: 'voltage_BN', label: 'Voltage (BN) [V]' },
        { key: 'voltage_CN', label: 'Voltage (CN) [V]' },
        { key: 'power_total', label: 'Power (total) [kW]', unit: 'kW' },
        { key: 'power_A', label: 'Power (A) [kW]', unit: 'kW' },
        { key: 'power_B', label: 'Power (B) [kW]', unit: 'kW' },
        { key: 'power_C', label: 'Power (C) [kW]', unit: 'kW' },
        { key: 'current_avg', label: 'Current (avg) [A]', unit: 'A' },
        { key: 'current_A', label: 'Current (A) [A]', unit: 'A' },
        { key: 'current_B', label: 'Current (B) [A]', unit: 'A' },
        { key: 'current_C', label: 'Current (C) [A]', unit: 'A' },
        { key: 'power_factor', label: 'Power Factor', unit: '' },
        { key: 'voltage_LL_avg', label: 'Voltage (LL avg) [V]', unit: 'V' }, 
        { key: 'voltage_AB', label: 'Voltage (AB) [V]', unit: 'V' },
        { key: 'voltage_BC', label: 'Voltage (BC) [V]', unit: 'V' },
        { key: 'voltage_CA', label: 'Voltage (CA) [V]', unit: 'V' }
    ];
}

/**
 * Query EVN data aggregated by hour for a specific date range and parameter
 * @param {string} param - Parameter name (e.g., 'energy_kWh', 'voltage_LN_avg')
 * @param {string} fromDate - Start date (YYYY-MM-DD)
 * @param {string} toDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} Array of { hour: 0..23, value }
 */
export async function queryEVNHourly(param, fromDate, toDate) {
    // Whitelist allowed columns to prevent SQL injection
    const allowed = new Set([
        'power_total', 'current_avg', 'power_factor',
        'voltage_AB', 'voltage_BC', 'voltage_CA', 'voltage_LL_avg',
        'voltage_AN', 'voltage_BN', 'voltage_CN', 'voltage_LN_avg',
        'energy_kWh', 'energy_bt', 'energy_cd', 'energy_td'
    ]);
    
    if (!allowed.has(param)) {
        throw new Error('Invalid parameter');
    }

    try {
        // Special handling for energy parameters - compute deltas
        if (param.startsWith('energy_')) {
            return await queryEVNEnergyHourly(param, fromDate, toDate);
        }

        const pool = await getConnection2();
        const query = `
            SELECT 
                DATEPART(HOUR, timestamp) AS hour,
                AVG(ISNULL([${param}], 0)) AS value
            FROM ${EVN_TABLE}
            WHERE timestamp >= @fromDate AND timestamp < DATEADD(DAY, 1, @toDate)
              AND Is_Interpolated = 0
            GROUP BY DATEPART(HOUR, timestamp)
            ORDER BY hour
        `;

        const result = await pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate)
            .query(query);

        // Normalize to ensure all 24 hours are present
        const map = new Map(result.recordset.map(r => [r.hour, Number(r.value)]));
        const out = [];
        for (let h = 0; h < 24; h++) {
            out.push({ hour: h, value: map.has(h) ? map.get(h) : 0 });
        }
        return out;
    } catch (err) {
        console.error('queryEVNHourly error', err);
        return [];
    }
}

/**
 * Query raw timestamped EVN data (no aggregation)
 * @param {string} param - Parameter name
 * @param {string} fromDate - Start date (YYYY-MM-DD)
 * @param {string} toDate - End date (YYYY-MM-DD)
 * @returns {Promise<Array>} Array of { timestamp: ISO string, value }
 */
export async function queryEVNRaw(param, fromDate, toDate) {
    const allowed = new Set([
        'power_total', 'current_avg', 'power_factor',
        'voltage_AB', 'voltage_BC', 'voltage_CA', 'voltage_LL_avg',
        'voltage_AN', 'voltage_BN', 'voltage_CN', 'voltage_LN_avg',
        'energy_kWh', 'energy_bt', 'energy_cd', 'energy_td'
    ]);
    
    if (!allowed.has(param)) {
        throw new Error('Invalid parameter');
    }

    try {
        const pool = await getConnection2();
        const query = `
            SELECT 
                timestamp AS ts,
                [${param}] AS value
            FROM ${EVN_TABLE}
            WHERE timestamp >= @fromDate AND timestamp < DATEADD(DAY, 1, @toDate)
              AND Is_Interpolated = 0
            ORDER BY timestamp
        `;

        const result = await pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate)
            .query(query);

        return result.recordset.map(r => ({
            timestamp: (r.ts instanceof Date) ? r.ts.toISOString() : new Date(r.ts).toISOString(),
            value: r.value === null ? null : Number(r.value)
        }));
    } catch (err) {
        console.error('queryEVNRaw error', err);
        return [];
    }
}

/**
 * Compute per-hour energy consumption by taking lag(delta) of cumulative energy
 * @param {string} energyParam - Energy parameter (energy_kWh, energy_bt, energy_cd, energy_td)
 * @param {string} fromDate - Start date
 * @param {string} toDate - End date
 * @returns {Promise<Array>} Array of { hour: 0..23, value }
 */
export async function queryEVNEnergyHourly(energyParam, fromDate, toDate) {
    try {
        const pool = await getConnection2();
        const query = `
            WITH CalculatedData AS (
                SELECT
                    timestamp AS VN_Time,
                    [${energyParam}] - COALESCE(
                        LAG([${energyParam}]) OVER (ORDER BY timestamp),
                        (SELECT TOP 1 [${energyParam}] FROM ${EVN_TABLE} 
                         WHERE timestamp < @fromDate 
                         ORDER BY timestamp DESC)
                    ) AS kWh_used
                FROM ${EVN_TABLE}
                WHERE timestamp >= @fromDate AND timestamp < DATEADD(DAY, 1, @toDate)
                  AND Is_Interpolated = 0
            )
            SELECT 
                DATEPART(HOUR, VN_Time) AS hour, 
                SUM(kWh_used) AS value
            FROM CalculatedData
            WHERE kWh_used >= 0
            GROUP BY DATEPART(HOUR, VN_Time)
            ORDER BY hour
        `;

        const result = await pool.request()
            .input('fromDate', fromDate)
            .input('toDate', toDate)
            .query(query);

        // Normalize to ensure all 24 hours present
        const map = new Map(result.recordset.map(r => [r.hour, Number(r.value)]));
        const out = [];
        for (let h = 0; h < 24; h++) {
            out.push({ hour: h, value: map.has(h) ? map.get(h) : 0 });
        }
        return out;
    } catch (err) {
        console.error('queryEVNEnergyHourly error', err);
        return [];
    }
}


/**
 * Get paginated EVN raw data for the report table
 * @param {Object} filters - { dateFrom, dateTo, timeFrom, timeTo, page, pageSize }
 */
export async function getEVNDetailedHistory({ dateFrom, dateTo, timeFrom = '00:00', timeTo = '23:59', page = 1, pageSize = 50 }) {
    try {
        const pool = await getConnection2();
        const from = `${dateFrom}T${timeFrom}:00`;
        const to   = `${dateTo}T${timeTo}:59`;

        const countRes = await pool.request()
            .input('from', from)
            .input('to', to)
            .query(`SELECT COUNT(*) AS total FROM ${EVN_TABLE}
                    WHERE timestamp >= @from AND timestamp <= @to AND Is_Interpolated = 0`);

        const totalRows = countRes.recordset[0].total;
        const offset = (page - 1) * pageSize;

        const result = await pool.request()
            .input('from', from)
            .input('to', to)
            .input('offset', offset)
            .input('pageSize', pageSize)
            .query(`
                SELECT
                    timestamp,
                    power_total,
                    current_avg,
                    voltage_LN_avg,
                    power_factor,
                    energy_kWh,
                    energy_bt,
                    energy_cd,
                    energy_td
                FROM ${EVN_TABLE}
                WHERE timestamp >= @from AND timestamp <= @to AND Is_Interpolated = 0
                ORDER BY timestamp DESC
                OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
            `);

        return {
            data: result.recordset.map(r => ({
                timestamp:      r.timestamp instanceof Date ? r.timestamp.toISOString() : r.timestamp,
                power_total:    r.power_total,
                current_avg:    r.current_avg,
                voltage_LN_avg: r.voltage_LN_avg,
                power_factor:   r.power_factor,
                energy_kWh:     r.energy_kWh,
                energy_bt:      r.energy_bt,
                energy_cd:      r.energy_cd,
                energy_td:      r.energy_td
            })),
            pagination: {
                page,
                pageSize,
                totalRows,
                totalPages: Math.max(1, Math.ceil(totalRows / pageSize))
            }
        };
    } catch (err) {
        console.error('getEVNDetailedHistory error', err);
        return { data: [], pagination: { page: 1, pageSize, totalRows: 0, totalPages: 0 } };
    }
}

/**
 * Get latest EVN energy readings (meter display values)
 * @returns {Promise<Object>} Object with { energy_total, energy_normal, energy_rush, energy_off, timestamp }
 */
export async function getLatestEVNEnergy() {
    try {
        const pool = await getConnection2();
        const query = `
            SELECT TOP 1
                timestamp,
                energy_kWh AS energy_total,
                energy_bt AS energy_normal, 
                energy_cd AS energy_rush,
                energy_td AS energy_off
            FROM ${EVN_TABLE}
            WHERE Is_Interpolated = 0
            ORDER BY timestamp DESC
        `;

        const result = await pool.request().query(query);
        
        if (result.recordset.length > 0) {
            const row = result.recordset[0];
            return {
                energy_total: Number(row.energy_total) || 0,
                energy_normal: Number(row.energy_normal) || 0,
                energy_rush: Number(row.energy_rush) || 0,
                energy_off: Number(row.energy_off) || 0,
                timestamp: row.timestamp
            };
        }
        return {
            energy_total: 0,
            energy_normal: 0,
            energy_rush: 0,
            energy_off: 0,
            timestamp: null
        };
    } catch (err) {
        console.error('getLatestEVNEnergy error', err);
        return {
            energy_total: 0,
            energy_normal: 0,
            energy_rush: 0,
            energy_off: 0,
            timestamp: null
        };
    }
}
