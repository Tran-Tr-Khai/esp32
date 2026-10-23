import { query } from '../utils/postgres.js';

const ACCOUNT_FIELDS = `
    id,
    username,
    password_hash,
    secondary_password_hash,
    role,
    display_name,
    is_active
`;

export async function findAccountByUsername(username) {
    const result = await query(
        `SELECT ${ACCOUNT_FIELDS}
         FROM auth.accounts
         WHERE lower(username) = lower($1)
         LIMIT 1`,
        [username]
    );

    return result.rows[0] || null;
}

export async function findAccountById(id) {
    const result = await query(
        `SELECT ${ACCOUNT_FIELDS}
         FROM auth.accounts
         WHERE id = $1
         LIMIT 1`,
        [id]
    );

    return result.rows[0] || null;
}

export async function markAccountLogin(id) {
    await query(
        `UPDATE auth.accounts
         SET last_login_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [id]
    );
}
