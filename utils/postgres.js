import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Pool, types } = pg;

// PostgreSQL stores machine event timestamps as UTC without a timezone.
types.setTypeParser(1114, (value) => new Date(`${value}Z`));

function getConnectionString() {
    const value = process.env.POSTGRES_DATABASE_URL || process.env.DATABASE_URL;
    return value?.replace('postgresql+asyncpg://', 'postgresql://');
}

const connectionString = getConnectionString();
const pool = new Pool(connectionString ? { connectionString } : undefined);

pool.on('error', (error) => {
    console.error('[postgres] Unexpected idle client error:', error.message);
});

export function query(text, values) {
    return pool.query(text, values);
}

export function closePostgres() {
    return pool.end();
}
