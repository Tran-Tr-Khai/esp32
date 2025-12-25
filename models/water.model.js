import { getConnection2, sql } from '../db.js';

/**
 * Get recent water daily logs (Last 60 records)
 * Changed logic: Instead of strict date filter, we fetch the latest data
 * to support "Last Known Value" logic.
 * 
 * IMPORTANT: Calculates daily deltas for cumulative totalizer fields using LAG()
 * to show actual daily consumption instead of cumulative totals.
 */
export async function getWaterDailyLogs(fromDate, toDate) {
    try {
        const pool = await getConnection2();
        // Fetch latest 60 records with daily delta calculations
        // Using LAG() window function to calculate: Current - Previous
        // Handle meter resets: if delta < 0, use current value as delta
        const result = await pool.request()
            .query(`
                WITH RankedData AS (
                    SELECT TOP 60 *,
                        -- Energy deltas (kWh per day)
                        LAG(dirty_water_system_electric_kwh) OVER (ORDER BY log_date) AS prev_dirty_electric,
                        LAG(ro_water_system_electric_kwh) OVER (ORDER BY log_date) AS prev_ro_electric,
                        LAG(circulating_system_electric_kwh) OVER (ORDER BY log_date) AS prev_circulating_electric,
                        
                        -- Flow deltas (m³ per day)
                        LAG(dirty_water_system_flowmeter_output_m3) OVER (ORDER BY log_date) AS prev_dirty_flow,
                        LAG(ro_water_system_flowmeter_output_m3) OVER (ORDER BY log_date) AS prev_ro_flow,
                        LAG(circulating_system_flowmeter_input_m3) OVER (ORDER BY log_date) AS prev_circulating_flow,
                        
                        -- Water meter deltas (m³ per day)
                        LAG(water_meter_clean_water_input_m3) OVER (ORDER BY log_date) AS prev_clean_input,
                        LAG(water_meter_dirty_water_output) OVER (ORDER BY log_date) AS prev_dirty_output,
                        LAG(water_meter_ro_output) OVER (ORDER BY log_date) AS prev_ro_output,
                        LAG(water_meter_ws2_circulation) OVER (ORDER BY log_date) AS prev_ws2_circulation
                    FROM water_daily_logs_cleaned
                    ORDER BY log_date DESC
                )
                SELECT 
                    log_date,
                    
                    -- Original cumulative values (kept for reference)
                    dirty_water_system_electric_kwh AS dirty_water_system_electric_kwh_cumulative,
                    ro_water_system_electric_kwh AS ro_water_system_electric_kwh_cumulative,
                    circulating_system_electric_kwh AS circulating_system_electric_kwh_cumulative,
                    
                    -- Daily delta calculations for Energy (handle meter resets)
                    CASE 
                        WHEN prev_dirty_electric IS NULL THEN 0
                        WHEN dirty_water_system_electric_kwh < prev_dirty_electric THEN dirty_water_system_electric_kwh
                        ELSE dirty_water_system_electric_kwh - prev_dirty_electric
                    END AS dirty_water_system_electric_kwh,
                    
                    CASE 
                        WHEN prev_ro_electric IS NULL THEN 0
                        WHEN ro_water_system_electric_kwh < prev_ro_electric THEN ro_water_system_electric_kwh
                        ELSE ro_water_system_electric_kwh - prev_ro_electric
                    END AS ro_water_system_electric_kwh,
                    
                    CASE 
                        WHEN prev_circulating_electric IS NULL THEN 0
                        WHEN circulating_system_electric_kwh < prev_circulating_electric THEN circulating_system_electric_kwh
                        ELSE circulating_system_electric_kwh - prev_circulating_electric
                    END AS circulating_system_electric_kwh,
                    
                    -- Daily delta calculations for Flow (handle meter resets)
                    CASE 
                        WHEN prev_dirty_flow IS NULL THEN 0
                        WHEN dirty_water_system_flowmeter_output_m3 < prev_dirty_flow THEN dirty_water_system_flowmeter_output_m3
                        ELSE dirty_water_system_flowmeter_output_m3 - prev_dirty_flow
                    END AS dirty_water_system_flowmeter_output_m3,
                    
                    CASE 
                        WHEN prev_ro_flow IS NULL THEN 0
                        WHEN ro_water_system_flowmeter_output_m3 < prev_ro_flow THEN ro_water_system_flowmeter_output_m3
                        ELSE ro_water_system_flowmeter_output_m3 - prev_ro_flow
                    END AS ro_water_system_flowmeter_output_m3,
                    
                    CASE 
                        WHEN prev_circulating_flow IS NULL THEN 0
                        WHEN circulating_system_flowmeter_input_m3 < prev_circulating_flow THEN circulating_system_flowmeter_input_m3
                        ELSE circulating_system_flowmeter_input_m3 - prev_circulating_flow
                    END AS circulating_system_flowmeter_input_m3,
                    
                    -- Daily delta calculations for Water Meters (handle meter resets)
                    CASE 
                        WHEN prev_clean_input IS NULL THEN 0
                        WHEN water_meter_clean_water_input_m3 < prev_clean_input THEN water_meter_clean_water_input_m3
                        ELSE water_meter_clean_water_input_m3 - prev_clean_input
                    END AS water_meter_clean_water_input_m3,
                    
                    CASE 
                        WHEN prev_dirty_output IS NULL THEN 0
                        WHEN water_meter_dirty_water_output < prev_dirty_output THEN water_meter_dirty_water_output
                        ELSE water_meter_dirty_water_output - prev_dirty_output
                    END AS water_meter_dirty_water_output,
                    
                    CASE 
                        WHEN prev_ro_output IS NULL THEN 0
                        WHEN water_meter_ro_output < prev_ro_output THEN water_meter_ro_output
                        ELSE water_meter_ro_output - prev_ro_output
                    END AS water_meter_ro_output,
                    
                    CASE 
                        WHEN prev_ws2_circulation IS NULL THEN 0
                        WHEN water_meter_ws2_circulation < prev_ws2_circulation THEN water_meter_ws2_circulation
                        ELSE water_meter_ws2_circulation - prev_ws2_circulation
                    END AS water_meter_ws2_circulation,
                    
                    -- Chemical usage (these are already daily amounts, not cumulative)
                    dirty_water_system_chemical_pac_kg,
                    dirty_water_system_chemical_alum_17percent,
                    dirty_water_system_chemical_polymer_anion_kg,
                    dirty_water_system_chemical_mat_ri_duong,
                    dirty_water_system_chemical_h2so4,
                    dirty_water_system_chemical_caoh2_kg,
                    dirty_water_system_chemical_chemical_clorine_70percent_kg,
                    ro_water_system_chemical_antiscale_100percent,
                    ro_water_system_chemical_sbs_10percent,
                    
                    -- Quality indicators
                    dirty_water_system_quality
                FROM RankedData
                ORDER BY log_date ASC
            `);
        return result.recordset;
    } catch (error) {
        console.error('Error fetching water daily logs:', error);
        throw error;
    }
}

/**
 * Calculate derived metrics for water analytics
 * @param {Array} logs - Raw water daily logs
 * @returns {Array} Logs with calculated metrics
 */
export function calculateWaterMetrics(logs) {
    // Helper to safely check valid number (checks null/undefined but allows 0)
    const isValid = (val) => val !== null && val !== undefined;

    // First pass: calculate basic metrics for each log
    const logsWithBasicMetrics = logs.map(log => {
        // Fix: Check explicit null/undefined to allow 0 values
        
        // 1. Calculate PAC Dosage (kg per m3)
        // Unit: kg/m3 (Do NOT multiply by 100)
        const pacDosage = isValid(log.dirty_water_system_chemical_pac_kg) && log.dirty_water_system_flowmeter_output_m3
            ? log.dirty_water_system_chemical_pac_kg / log.dirty_water_system_flowmeter_output_m3
            : null;

        // 2. Calculate Microorganism Health
        // Note: rice_bran_kg column removed in cleaned data
        const microHealthRaw = (log.dirty_water_system_chemical_mat_ri_duong || 0);
        const microHealth = log.dirty_water_system_flowmeter_output_m3
            ? microHealthRaw / log.dirty_water_system_flowmeter_output_m3
            : null;

        // 3. Calculate Energy Intensity
        const energyIntensityCirculating = isValid(log.circulating_system_electric_kwh) && log.circulating_system_flowmeter_input_m3
            ? log.circulating_system_electric_kwh / log.circulating_system_flowmeter_input_m3
            : null;

        const energyIntensityDirty = isValid(log.dirty_water_system_electric_kwh) && log.dirty_water_system_flowmeter_output_m3
            ? log.dirty_water_system_electric_kwh / log.dirty_water_system_flowmeter_output_m3
            : null;

        const energyIntensityRO = isValid(log.ro_water_system_electric_kwh) && log.ro_water_system_flowmeter_output_m3
            ? log.ro_water_system_electric_kwh / log.ro_water_system_flowmeter_output_m3
            : null;

        // Defensive: Filter out unrealistic intensity spikes caused by tiny flow values or sensor glitches.
        // If the computed intensity is not finite or exceeds a practical threshold, treat it as null so charts don't show extreme spikes.
        const MAX_REASONABLE_INTENSITY = 50; // kWh per m3 — far above normal for this facility
        const normalizeIntensity = (val) => {
            if (val === null || val === undefined) return null;
            if (!Number.isFinite(val)) return null;
            if (Math.abs(val) > MAX_REASONABLE_INTENSITY) {
                // keep a lightweight server-side debug output for investigation
                console.debug(`energy intensity outlier detected: ${val} (log_date=${log.log_date})`);
                return null;
            }
            return val;
        };

        const energyIntensityCirculatingClean = normalizeIntensity(energyIntensityCirculating);
        const energyIntensityDirtyClean = normalizeIntensity(energyIntensityDirty);
        const energyIntensityROClean = normalizeIntensity(energyIntensityRO);

        // 4. Calculate Water Loss
        const totalInput = (log.water_meter_clean_water_input_m3 || 0);
        const totalOutput = (log.water_meter_dirty_water_output || 0) + 
                            (log.water_meter_ro_output || 0) +
                            (log.water_meter_ws2_circulation || 0);
        const waterLoss = totalInput - totalOutput;

        return {
            ...log,
            pac_dosage: pacDosage,
            micro_health: microHealth,
            energy_intensity_circulating: energyIntensityCirculatingClean,
            energy_intensity_dirty: energyIntensityDirtyClean,
            energy_intensity_ro: energyIntensityROClean,
            water_loss: waterLoss
        };
    });

    // Second pass: calculate fluctuations and anomalies
    return logsWithBasicMetrics.map((log, index, array) => {
        // Calculate 24h fluctuation for PAC dosage
        // Logic: Find the most recent previous record (Last Known Value)
        let pacDosagePrevDay = null;
        let pacDosagePrevDayDate = null;
        if (index > 0) {
            for (let i = index - 1; i >= 0; i--) {
                if (array[i].pac_dosage !== null) {
                    pacDosagePrevDay = array[i].pac_dosage;
                    pacDosagePrevDayDate = array[i].log_date;
                    break;
                }
            }
        }

        // Calculate fluctuation percentage (anomaly)
        // If previous value was 0, avoid division by zero
        const pacAnomaly = (isValid(log.pac_dosage) && pacDosagePrevDay !== null && pacDosagePrevDay !== 0)
            ? ((log.pac_dosage - pacDosagePrevDay) / pacDosagePrevDay) * 100
            : null;

        // Calculate System Health Score (0-100)
        let healthScore = 100;
        
        // Logic: Antiscale Missing (Critical)
        if (log.ro_water_system_chemical_antiscale_100percent === 0) {
            healthScore -= 40; // Critical issue (Zero dosage)
        } else if (log.ro_water_system_chemical_antiscale_100percent === null) {
            healthScore -= 10; // Data missing (Warning only)
        }
        
        // Logic: Microorganism Starvation
        if (log.micro_health === 0) {
            healthScore -= 25;
        }
        
        // Logic: Water Quality
        if (log.dirty_water_system_quality && 
            (log.dirty_water_system_quality.toLowerCase().includes('fail') || 
             log.dirty_water_system_quality.toLowerCase().includes('bad'))) {
            healthScore -= 20;
        }

        healthScore = Math.max(0, healthScore);

        return {
            ...log,
            pac_dosage_prev_day: pacDosagePrevDay,
            pac_dosage_prev_day_date: pacDosagePrevDayDate,
            pac_anomaly: pacAnomaly,
            health_score: healthScore
        };
    });
}

/**
 * Get water analytics data with calculated metrics (Last Known Value approach)
 */
export async function getWaterAnalytics(fromDate, toDate) {
    try {
        const rawLogs = await getWaterDailyLogs(fromDate, toDate);
        const logsWithMetrics = calculateWaterMetrics(rawLogs);
        
        // Helper to find latest non-null value for a field
        const getLatestValue = (field) => {
            for (let i = logsWithMetrics.length - 1; i >= 0; i--) {
                if (logsWithMetrics[i][field] !== null && logsWithMetrics[i][field] !== undefined) {
                    return { 
                        value: logsWithMetrics[i][field], 
                        date: logsWithMetrics[i].log_date 
                    };
                }
            }
            return { value: null, date: null };
        };

        const getLatestLogEntry = (field) => {
            for (let i = logsWithMetrics.length - 1; i >= 0; i--) {
                if (logsWithMetrics[i][field] !== null && logsWithMetrics[i][field] !== undefined) {
                    return logsWithMetrics[i];
                }
            }
            return null;
        };

        // Get latest available values for each KPI
        const kpis = {
            water_loss: getLatestValue('water_loss'),
            energy_intensity: { value: null, date: null },
            pac_dosage: getLatestValue('pac_dosage'),
            pac_anomaly: getLatestValue('pac_anomaly')
        };

        // Calculate average energy intensity from latest available data
        // Search backwards for the first log that has ANY energy data
        for (let i = logsWithMetrics.length - 1; i >= 0; i--) {
            const log = logsWithMetrics[i];
            const values = [
                log.energy_intensity_circulating, 
                log.energy_intensity_dirty, 
                log.energy_intensity_ro
            ].filter(v => v !== null && v !== undefined);
            
            if (values.length > 0) {
                kpis.energy_intensity.value = values.reduce((a, b) => a + b, 0) / values.length;
                kpis.energy_intensity.date = log.log_date;
                break;
            }
        }
        
        // Generate alerts based on LATEST metrics (Last Known Value)
        const latestLog = logsWithMetrics[logsWithMetrics.length - 1]; // This is the absolute latest date record
        const alerts = [];

        // Note: For alerts, we should check the specific 'Latest Known Value' for each metric, 
        // not just the 'latestLog' row, because 'latestLog' might have nulls.

        // 1. Critical Alert: Antiscale Dosage ZERO (Pump Failure/Off)
        // Find latest antiscale entry
        const latestAntiscale = getLatestValue('ro_water_system_chemical_antiscale_100percent');
        if (latestAntiscale.value === 0) {
            alerts.push({
                type: 'critical',
                category: 'RO System',
                message: 'Antiscale dosage is ZERO!',
                detail: `Recorded on ${new Date(latestAntiscale.date).toLocaleDateString()}. Membrane risk!`,
                icon: 'fas fa-flask'
            });
        }

        // 2. Critical Alert: Microorganism Nutrition ZERO
        const microHealth = getLatestValue('micro_health');
        if (microHealth.value === 0) {
            alerts.push({
                type: 'critical',
                category: 'Wastewater',
                message: 'Microorganism nutrition depleted',
                detail: 'Add molasses or rice bran immediately.',
                icon: 'fas fa-bacteria'
            });
        }

        // 3. Warning: PAC Fluctuation
        const latestPacLog = getLatestLogEntry('pac_dosage');
        const previousPac = latestPacLog ? {
            value: latestPacLog.pac_dosage_prev_day,
            date: latestPacLog.pac_dosage_prev_day_date
        } : { value: null, date: null };
        if (latestPacLog && previousPac.value !== null && previousPac.value !== 0) {
            const pacChange = ((latestPacLog.pac_dosage - previousPac.value) / previousPac.value) * 100;
            kpis.pac_anomaly.value = pacChange;
            kpis.pac_change = pacChange;
        } else {
            kpis.pac_change = null;
        }

        if (kpis.pac_anomaly.value !== null && Math.abs(kpis.pac_anomaly.value) > 20) {
            alerts.push({
                type: 'warning',
                category: 'Wastewater',
                message: `PAC dosage fluctuation: ${kpis.pac_anomaly.value > 0 ? '+' : ''}${kpis.pac_anomaly.value.toFixed(1)}%`,
                detail: 'Significant change vs previous record. Check operation.',
                icon: 'fas fa-vial'
            });
        }

        kpis.pac_previous = previousPac;

        return {
            logs: logsWithMetrics,
            alerts: alerts,
            kpis: kpis,
            summary: {
                totalRecords: logsWithMetrics.length,
                latestDate: latestLog ? latestLog.log_date : null
            }
        };
    } catch (error) {
        console.error('Error getting water analytics:', error);
        throw error;
    }
}

/**
 * Get RO Chemical Efficiency by Refill Events (Batch-based aggregation)
 * Groups data by periods between chemical refills instead of calendar months
 */
export async function getROChemicalEfficiencyByRefill() {
    try {
        const pool = await getConnection2();
        const result = await pool.request().query(`
            -- Compute per-row RO output deltas first, then aggregate by refill periods
            WITH RefillDates AS (
                SELECT 
                    log_date AS refill_date,
                    LEAD(log_date) OVER (ORDER BY log_date) AS next_refill_date
                FROM water_daily_logs_cleaned
                WHERE ro_water_system_chemical_antiscale_100percent > 0
            ),
            RowDeltas AS (
                SELECT
                    log_date,
                    water_meter_ro_output,
                    ro_water_system_chemical_antiscale_100percent,
                    ro_water_system_chemical_sbs_10percent,
                    LAG(water_meter_ro_output) OVER (ORDER BY log_date) AS prev_ro_output
                FROM water_daily_logs_cleaned
            ),
            RowDeltas2 AS (
                SELECT
                    log_date,
                    water_meter_ro_output,
                    ro_water_system_chemical_antiscale_100percent,
                    ro_water_system_chemical_sbs_10percent,
                    CASE
                        WHEN prev_ro_output IS NULL THEN 0
                        WHEN water_meter_ro_output < prev_ro_output THEN water_meter_ro_output
                        ELSE water_meter_ro_output - prev_ro_output
                    END AS ro_output_delta
                FROM RowDeltas
            ),
            ConsumptionPeriods AS (
                SELECT
                    rd.refill_date,
                    rd.next_refill_date,
                    SUM(r.ro_output_delta) AS total_ro_output,
                    -- Sum all antiscale and sbs additions that occur within the refill period
                    SUM(ISNULL(r.ro_water_system_chemical_antiscale_100percent, 0)) AS antiscale_refilled,
                    SUM(ISNULL(r.ro_water_system_chemical_sbs_10percent, 0)) AS sbs_refilled
                FROM RefillDates rd
                LEFT JOIN RowDeltas2 r
                    ON r.log_date >= rd.refill_date
                    AND (rd.next_refill_date IS NULL OR r.log_date < rd.next_refill_date)
                GROUP BY rd.refill_date, rd.next_refill_date
            )
            SELECT
                refill_date,
                next_refill_date,
                total_ro_output,
                antiscale_refilled,
                sbs_refilled,
                CASE WHEN total_ro_output > 0 THEN antiscale_refilled / total_ro_output ELSE 0 END AS antiscale_rate,
                CASE WHEN total_ro_output > 0 THEN sbs_refilled / total_ro_output ELSE 0 END AS sbs_rate,
                DATEDIFF(day, refill_date, ISNULL(next_refill_date, GETDATE())) AS period_days
            FROM ConsumptionPeriods
            WHERE total_ro_output > 0
            ORDER BY refill_date DESC
        `);
        return result.recordset;
    } catch (error) {
        console.error('Error fetching RO chemical efficiency by refill:', error);
        throw error;
    }
}