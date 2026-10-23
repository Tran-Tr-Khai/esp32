import bcrypt from 'bcrypt';

import { closePostgres, query } from './postgres.js';

const [, , username, password] = process.argv;

if (!username || !password) {
    console.error('Usage: node utils/set-secondary-password.js <username> <password>');
    process.exitCode = 1;
} else {
    try {
        const result = await query(
            `SELECT id
             FROM auth.accounts
             WHERE lower(username) = lower($1)
             LIMIT 1`,
            [username]
        );
        const account = result.rows[0];

        if (!account) {
            throw new Error(`User '${username}' not found`);
        }

        const passwordHash = await bcrypt.hash(password, 12);
        await query(
            `UPDATE auth.accounts
             SET secondary_password_hash = $1,
                 updated_at = CURRENT_TIMESTAMP
             WHERE id = $2`,
            [passwordHash, account.id]
        );

        console.log(`Secondary password updated for '${username}'.`);
    } catch (error) {
        console.error(`Failed to update secondary password: ${error.message}`);
        process.exitCode = 1;
    } finally {
        await closePostgres();
    }
}
