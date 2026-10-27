import { query } from '../../utils/postgres.js';

export async function getAll() {
    const result = await query(`
        SELECT w.id, w.code, w.name, w.description, COUNT(m.id)::int AS machine_count
        FROM materials.workshops w
        LEFT JOIN materials.machines m ON m.workshop_id = w.id
        GROUP BY w.id ORDER BY w.id
    `);
    return result.rows;
}

export async function getById(id) {
    const result = await query(
        'SELECT id, code, name, description FROM materials.workshops WHERE id = $1',
        [id]
    );
    return result.rows[0] || null;
}
