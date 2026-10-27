import { query } from '../../utils/postgres.js';

export async function getAll() {
    const result = await query(`
        SELECT t.id, t.code, t.name, t.description, t.icon,
               (SELECT COUNT(*)::int FROM materials.machine_teams mt WHERE mt.team_id = t.id) AS machine_count
        FROM materials.teams t ORDER BY t.id
    `);
    return result.rows;
}
