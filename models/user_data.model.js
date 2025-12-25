import { getConnection } from "../db.js";

export async function getUserByUserName(username) {
    let pool;
    try {
        pool = await getConnection();
        const result = await pool.request().query(`
        SELECT * FROM account WHERE username = '${username}'
        `);

        return result.recordset || [];
    } catch (err) {
        console.error(err);
        return [];
    }
}

export async function getUserById(userId) {
    let pool;
    try {
        pool = await getConnection();
        const result = await pool.request().query(`
        SELECT * FROM account WHERE id = ${userId}
        `);

        return result.recordset[0] || null;
    } catch (err) {
        console.error(err);
        return null;
    }
} 