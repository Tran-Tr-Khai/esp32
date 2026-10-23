import { closeConnection, getConnection } from '../db.js';
import { closePostgres, query } from './postgres.js';

const shouldApply = process.argv.includes('--apply');
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

function readField(row, names) {
    const key = Object.keys(row).find((candidate) => names.includes(candidate.toLowerCase()));
    return key ? row[key] : undefined;
}

function readActiveValue(value) {
    if (value === undefined) return true;
    return ![false, 0, '0', 'false', 'no'].includes(
        typeof value === 'string' ? value.toLowerCase() : value
    );
}

function mapLegacyAccount(row, index) {
    const id = readField(row, ['id']);
    const username = String(readField(row, ['username']) ?? '').trim();
    const passwordHash = String(readField(row, ['password_hash', 'password']) ?? '').trim();
    const secondaryHash = String(
        readField(row, ['secondary_password_hash', 'secondary_password']) ?? ''
    ).trim();
    const activeValue = readField(row, ['is_active', 'active']);
    const issues = [];

    if (!/^\d+$/.test(String(id ?? ''))) issues.push('missing or invalid id');
    if (!username) issues.push('missing username');
    if (!BCRYPT_HASH.test(passwordHash)) issues.push('missing or invalid password hash');
    if (secondaryHash && !BCRYPT_HASH.test(secondaryHash)) {
        issues.push('invalid secondary password hash');
    }

    return {
        account: {
            id: String(id),
            username,
            passwordHash,
            secondaryHash: secondaryHash || null,
            role: String(readField(row, ['role']) || 'USER').trim() || 'USER',
            displayName: readField(row, ['display_name', 'displayname']) ?? null,
            isActive: readActiveValue(activeValue)
        },
        issues: issues.map((issue) => `row ${index + 1}: ${issue}`)
    };
}

async function loadLegacyAccounts() {
    const pool = await getConnection();
    const result = await pool.request().query('SELECT * FROM account ORDER BY id');
    return result.recordset;
}

async function findPostgresConflicts(accounts) {
    const result = await query(
        `SELECT id, username
         FROM auth.accounts
         WHERE lower(username) = ANY($1::text[])
            OR id = ANY($2::bigint[])`,
        [accounts.map(({ username }) => username.toLowerCase()), accounts.map(({ id }) => id)]
    );
    return result.rows;
}

async function migrate() {
    const rows = await loadLegacyAccounts();
    const mapped = rows.map(mapLegacyAccount);
    const accounts = mapped.map(({ account }) => account);
    const issues = mapped.flatMap(({ issues: rowIssues }) => rowIssues);
    const usernames = new Set();

    for (const account of accounts) {
        const key = account.username.toLowerCase();
        if (usernames.has(key)) issues.push(`duplicate legacy username: ${account.username}`);
        usernames.add(key);
    }

    if (issues.length) {
        console.error('Account migration aborted:');
        issues.forEach((issue) => console.error(`- ${issue}`));
        return false;
    }

    console.log(`${accounts.length} legacy account(s) are ready to migrate.`);
    if (!shouldApply) {
        console.log('Dry run only. Re-run with --apply to write PostgreSQL.');
        return true;
    }

    const conflicts = await findPostgresConflicts(accounts);
    const conflictKeys = new Set();
    for (const conflict of conflicts) {
        const account = accounts.find(
            ({ id, username }) =>
                String(id) === String(conflict.id) ||
                username.toLowerCase() === conflict.username.toLowerCase()
        );
        if (
            account &&
            (String(account.id) !== String(conflict.id) ||
                account.username.toLowerCase() !== conflict.username.toLowerCase())
        ) {
            throw new Error(`PostgreSQL conflict for username '${account.username}'`);
        }
        if (account) conflictKeys.add(String(account.id));
    }

    for (const account of accounts) {
        if (conflictKeys.has(account.id)) continue;
        await query(
            `INSERT INTO auth.accounts
                (id, username, password_hash, secondary_password_hash, role, display_name, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (id) DO NOTHING`,
            [
                account.id,
                account.username,
                account.passwordHash,
                account.secondaryHash,
                account.role,
                account.displayName,
                account.isActive
            ]
        );
    }

    await query(
        `SELECT setval(
            pg_get_serial_sequence('auth.accounts', 'id'),
            COALESCE(MAX(id), 1),
            MAX(id) IS NOT NULL
         )
         FROM auth.accounts`
    );
    console.log(
        `Migration complete. ${conflictKeys.size} existing account(s) were left unchanged.`
    );
    return true;
}

try {
    const success = await migrate();
    if (!success) process.exitCode = 1;
} catch (error) {
    console.error(`Account migration failed: ${error.message}`);
    process.exitCode = 1;
} finally {
    await closeConnection();
    await closePostgres();
}
