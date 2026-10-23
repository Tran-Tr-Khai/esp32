import { query, toVietnamISOString } from '../../utils/postgres.js';

const HISTORY_TABLE = 'water_alarm.status_history';
const MAX_HISTORY_LIMIT = 500;

function normalizeLimit(value, fallback = 100) {
    const limit = Number(value);
    if (!Number.isInteger(limit) || limit < 1) return fallback;
    return Math.min(limit, MAX_HISTORY_LIMIT);
}

export async function getWaterAlarmHistory(systemId, limit) {
    const result = await query(
        `
            SELECT
                water_system_id AS system_id,
                floatlevel1,
                floatlevel2,
                floatlevel3,
                floatlevel4,
                floatlevel5,
                floatlevel6,
                recorded_at
            FROM ${HISTORY_TABLE}
            WHERE water_system_id = $1
            ORDER BY recorded_at DESC
            LIMIT $2
        `,
        [systemId, normalizeLimit(limit)]
    );

    return result.rows.map((row) => ({
        ...row,
        recorded_at: toVietnamISOString(row.recorded_at)
    }));
}
