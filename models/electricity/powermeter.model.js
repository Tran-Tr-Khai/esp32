import { getConnection2 } from "../../db.js";

const HISTORY_TABLE = 'pm_status_history';
const CONFIG_TABLE = 'pm_config';
let hasLoggedPowerMeterStatusError = false;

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
/**
 * Get all location summaries with monthly cost and consumption
 * @returns {Array} [{ location, monthly_cost, monthly_kwh }]
 */
export async function getAllLocationsSummary(month = null, year = null) {
    try {
        const pool = await getConnection2();
        const today = new Date();
        const targetYear = year ? parseInt(year) : today.getFullYear();
        const targetMonth = month ? parseInt(month) : (today.getMonth() + 1);
        const monthStr = targetMonth.toString().padStart(2, '0');
        const fromDate = `${targetYear}-${monthStr}-01`;
        const lastDay = new Date(targetYear, targetMonth, 0).getDate();
        const toDate = `${targetYear}-${monthStr}-${lastDay.toString().padStart(2, '0')} 23:59:59`;

        const query = `
            SET DATEFIRST 7;
            WITH EnergyData AS (
                SELECT 
                    pc.pm_location,
                    pmh.pm_id,
                    pmh.timestamp,
                    pmh.energy_kWh,
                    LAG(pmh.energy_kWh) OVER (PARTITION BY pmh.pm_id ORDER BY pmh.timestamp) as prev_energy
                FROM ${HISTORY_TABLE} pmh
                INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
                WHERE pmh.timestamp >= @fromDate 
                  AND pmh.timestamp <= @toDate
                  AND pc.pm_location IN ('Workshop 1', 'Workshop 2', 'Workshop 3', 'Workshop 4', 'Circulation', 'boiler', 'dirty water', 'Domitory')
            ),
            EnergyDeltas AS (
                SELECT 
                    pm_location,
                    timestamp,
                    CASE 
                        WHEN prev_energy IS NOT NULL AND energy_kWh >= prev_energy
                        THEN energy_kWh - prev_energy
                        ELSE 0
                    END as delta_kwh
                FROM EnergyData
            ),
            CostCalculation AS (
                SELECT 
                    pm_location,
                    delta_kwh,
                    (delta_kwh * CASE 
                        WHEN DATEPART(WEEKDAY, timestamp) = 1 THEN -- Sunday
                            CASE 
                                WHEN (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1320 
                                  OR (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 240 THEN 1190
                                ELSE 1833
                            END
                        ELSE -- Monday - Saturday
                            CASE 
                                WHEN (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1320 
                                  OR (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 240 THEN 1190
                                WHEN ((DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 570 
                                  AND (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 690) THEN 3398
                                WHEN ((DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) >= 1020 
                                  AND (DATEPART(HOUR, timestamp) * 60 + DATEPART(MINUTE, timestamp)) < 1200) THEN 3398
                                ELSE 1833
                            END
                    END) as cost_vnd
                FROM EnergyDeltas
                WHERE delta_kwh >= 0
            )
            SELECT 
                pm_location as location,
                CAST(SUM(cost_vnd) AS BIGINT) as monthly_cost,
                CAST(SUM(delta_kwh) AS DECIMAL(18, 2)) as monthly_kwh
            FROM CostCalculation
            GROUP BY pm_location
            ORDER BY pm_location;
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
 * Get detailed history data with JOIN between pm_status_history and pm_config
 * Returns ALL columns from pm_status_history plus pm_name and pm_location
 * Excludes pm_id from the final result
 * @param {Object} filters - { dateFrom, dateTo, location, name, page, pageSize }
 * @returns {Object} { data: [], pagination: { page, pageSize, totalRows, totalPages } }
 */
export async function getDetailedHistory(filters = {}) {
    try {
        const {
            dateFrom,
            dateTo,
            timeFrom = '00:00:00',
            timeTo = '23:59:59',
            location = null,
            name = null,
            page = 1,
            pageSize = 50
        } = filters;

        const pool = await getConnection2();
        
        // Build WHERE clauses
        let whereConditions = [];
        let havingConditions = [];
        
        if (dateFrom && dateTo) {
            const tFrom = timeFrom.split(':').length === 2 ? timeFrom + ':00' : timeFrom;
            const tTo = timeTo.split(':').length === 2 ? timeTo + ':59' : timeTo;

            // Xây dựng mảng điều kiện OR cho từng ngày
            let startD = new Date(dateFrom);
            let endD = new Date(dateTo);
            let timeRanges = [];
            
            // Lặp qua từng ngày để tạo dải BETWEEN cụ thể (Tuyệt chiêu SARGable)
            for (let d = new Date(startD); d <= endD; d.setDate(d.getDate() + 1)) {
                let dateStr = d.toISOString().split('T')[0];
                timeRanges.push(`(pmh.timestamp >= '${dateStr} ${tFrom}' AND pmh.timestamp <= '${dateStr} ${tTo}')`);
            }

            if (timeRanges.length > 0) {
                // Nhóm tất cả các khoảng thời gian bằng OR
                whereConditions.push(`(${timeRanges.join(' OR ')})`);
            }
        }
        
        if (location) {
            whereConditions.push(`pc.pm_location = @location`);
        }
        
        if (name) {
            whereConditions.push(`pc.pm_name LIKE @name`);
        }

        const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

        // Count query
        const countQuery = `
            SELECT COUNT(*) as total
            FROM ${HISTORY_TABLE} pmh
            INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
            ${whereClause}
        `;

        const request = pool.request();

        if (location) request.input('location', location);
        if (name) request.input('name', `%${name}%`);

        const countResult = await request.query(countQuery);
        const totalRows = countResult.recordset[0].total;
        const totalPages = Math.ceil(totalRows / pageSize);

        // Data query with pagination
        const offset = (page - 1) * pageSize;
        const dataQuery = `
            SELECT 
                FORMAT(pmh.timestamp, 'yyyy-MM-ddTHH:mm:ss+07:00') as timestamp,
                pc.pm_name,
                pc.pm_location,
                pmh.power_total,
                pmh.power_A,
                pmh.power_B,
                pmh.power_C,
                pmh.current_A,
                pmh.current_B,
                pmh.current_C,
                pmh.current_avg,
                pmh.voltage_AB,
                pmh.voltage_BC,
                pmh.voltage_CA,
                pmh.voltage_LL_avg,
                pmh.voltage_AN,
                pmh.voltage_BN,
                pmh.voltage_CN,
                pmh.voltage_LN_avg,
                pmh.power_factor,
                pmh.energy_kWh
            FROM ${HISTORY_TABLE} pmh
            INNER JOIN ${CONFIG_TABLE} pc ON pc.pm_id = pmh.pm_id
            ${whereClause}
            ORDER BY pmh.timestamp DESC, pc.pm_name
            OFFSET @offset ROWS
            FETCH NEXT @pageSize ROWS ONLY
        `;

        const request2 = pool.request();
        if (location) request2.input('location', location);
        if (name) request2.input('name', `%${name}%`);
        request2.input('offset', offset);
        request2.input('pageSize', pageSize);

        const dataResult = await request2.query(dataQuery);

        return {
            data: dataResult.recordset || [],
            pagination: {
                page: parseInt(page),
                pageSize: parseInt(pageSize),
                totalRows: totalRows,
                totalPages: totalPages
            }
        };
    } catch (err) {
        console.error('getDetailedHistory error', err);
        return {
            data: [],
            pagination: { page: 1, pageSize: 50, totalRows: 0, totalPages: 0 }
        };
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
 * Get online/offline status of all powermeters
 * A device is considered online if it has sent data within the last 30 minutes
 * @returns {Object} { pm_id: { is_online: boolean, last_seen: Date } }
 */
export async function getPowerMeterStatuses() {
    try {
        const pool = await getConnection2();
        // Dùng bảng pm_config làm "bảng lái", chọc mũi khoan TOP 1 xuống bảng lịch sử
        const query = `
            WITH LatestData AS (
                SELECT 
                    pc.pm_id,
                    (
                        SELECT TOP 1 timestamp
                        FROM ${HISTORY_TABLE} pmh
                        WHERE pmh.pm_id = pc.pm_id
                        ORDER BY timestamp DESC
                    ) as last_seen
                FROM ${CONFIG_TABLE} pc
            )
            SELECT 
                ld.pm_id,
                ld.last_seen,
                CASE 
                    WHEN DATEDIFF(MINUTE, ld.last_seen, GETDATE()) <= 30 THEN 1
                    ELSE 0
                END as is_online
            FROM LatestData ld
            WHERE ld.last_seen IS NOT NULL; -- Lọc bỏ các máy chưa từng gửi data
        `;
        
        const result = await pool.request().query(query);
        
        const statusMap = {};
        result.recordset.forEach(row => {
            statusMap[row.pm_id] = {
                is_online: row.is_online === 1,
                last_seen: row.last_seen
            };
        });

        hasLoggedPowerMeterStatusError = false;
        return statusMap;
    } catch (err) {
        if (!hasLoggedPowerMeterStatusError) {
            console.error('getPowerMeterStatuses error', err);
            hasLoggedPowerMeterStatusError = true;
        }
        return {};
    }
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
