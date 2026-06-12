/**
 * water-alarm.model.js
 * Reads water alarm history from SQL Server (waterAlarm schema).
 *
 * Real-time status is served by the Python Ingestion Service from its RAM cache.
 * Node.js BFF ONLY queries SQL for history data — never for real-time status.
 */

import { getConnection2, sql } from '../../db.js';

/**
 * Get the last N status history records for a given system.
 */
export async function getWaterAlarmHistory(systemId, limit = 100) {
    const pool = await getConnection2();
    const result = await pool.request()
        .input('system_id', sql.NVarChar, systemId)
        .input('limit', sql.Int, limit)
        .query(`
            SELECT TOP (@limit)
                system_id, floatlevel1, floatlevel2, floatlevel3,
                floatlevel4, floatlevel5, floatlevel6, recorded_at
            FROM waterAlarm.wa_status_history
            WHERE system_id = @system_id
            ORDER BY recorded_at DESC
        `);
    return result.recordset;
}
