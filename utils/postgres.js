import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

const { Pool, types } = pg;

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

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

export async function withTransaction(work) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await work(client);
        await client.query('COMMIT');
        return result;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackError) {
            console.error('[postgres] Rollback failed:', rollbackError.message);
        }
        throw error;
    } finally {
        client.release();
    }
}

export function closePostgres() {
    return pool.end();
}

function parseLocalDateTime(value) {
    const match = String(value)
        .trim()
        .match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!match) throw new Error(`Invalid local date/time: ${value}`);

    const [, year, month, day, hour = '00', minute = '00', second = '00'] = match;
    return new Date(
        Date.UTC(
            Number(year),
            Number(month) - 1,
            Number(day),
            Number(hour),
            Number(minute),
            Number(second)
        ) - VIETNAM_OFFSET_MS
    );
}

function formatUtcTimestamp(date) {
    return date.toISOString().slice(0, 19).replace('T', ' ');
}

export function localDateRange(fromDate, toDate) {
    const from = parseLocalDateTime(`${fromDate} 00:00:00`);
    const to = parseLocalDateTime(`${toDate} 00:00:00`);
    to.setUTCDate(to.getUTCDate() + 1);
    return { from: formatUtcTimestamp(from), to: formatUtcTimestamp(to) };
}

// Power-meter timestamps are stored as Vietnam-local wall-clock values.
export function storedLocalDateRange(fromDate, toDate) {
    const end = new Date(`${toDate}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + 1);
    return {
        from: `${fromDate} 00:00:00`,
        to: `${end.toISOString().slice(0, 10)} 00:00:00`
    };
}

export function storedLocalTimestampSql(column = 'timestamp') {
    return column;
}

export function localDateTimeRange(date, timeFrom = '00:00:00', timeTo = '23:59:59') {
    const from = parseLocalDateTime(`${date} ${timeFrom}`);
    const to = parseLocalDateTime(`${date} ${timeTo}`);
    to.setUTCSeconds(to.getUTCSeconds() + 1);
    return { from: formatUtcTimestamp(from), to: formatUtcTimestamp(to) };
}

export function shiftUtcTimestamp(value, hours) {
    const date = new Date(`${String(value).replace(' ', 'T')}Z`);
    if (Number.isNaN(date.getTime())) throw new Error(`Invalid UTC timestamp: ${value}`);
    date.setUTCHours(date.getUTCHours() + hours);
    return formatUtcTimestamp(date);
}

export function localTimestampSql(column = 'timestamp') {
    return `((${column} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Ho_Chi_Minh')`;
}

export function toVietnamISOString(value) {
    const date = value instanceof Date ? value : new Date(`${String(value).replace(' ', 'T')}Z`);
    if (Number.isNaN(date.getTime())) return null;
    return new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().replace('Z', '+07:00');
}

export function todayInVietnam() {
    const date = new Date(Date.now() + VIETNAM_OFFSET_MS);
    return [date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]
        .map((part, index) => (index === 0 ? String(part) : String(part).padStart(2, '0')))
        .join('-');
}
