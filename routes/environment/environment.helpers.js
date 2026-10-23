import moment from 'moment-timezone';

const DATE_TIME_FORMAT = 'HH:mm:ss DD/MM/YYYY';
const LOCAL_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const FACTORY_COUNT = 4;

export class EnvironmentRequestError extends Error {
    constructor(message) {
        super(message);
        this.name = 'EnvironmentRequestError';
    }
}

function factoryIndex(factory) {
    const match = /^(?:F|FACTORY)\s*([1-4])$/i.exec(String(factory || '').trim());
    return match ? Number(match[1]) - 1 : -1;
}

function isValidDate(year, month, day) {
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseDateKey(value) {
    const input = String(value).trim();
    const match = /^(?:(\d{4})-(\d{2})-(\d{2})|(\d{2})\/(\d{2})\/(\d{4}))$/.exec(input);
    if (!match) throw new EnvironmentRequestError('Date must use YYYY-MM-DD or DD/MM/YYYY format');

    const year = Number(match[1] || match[6]);
    const month = Number(match[2] || match[5]);
    const day = Number(match[3] || match[4]);
    if (!isValidDate(year, month, day)) throw new EnvironmentRequestError('Invalid date');

    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function average(rows, key) {
    const values = rows.map((row) => Number(row[key])).filter(Number.isFinite);
    if (!values.length) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function formatTimestamp(date) {
    return moment.utc(date).tz(LOCAL_TIME_ZONE).format(DATE_TIME_FORMAT);
}

export function getLocalTodayDateKey() {
    return moment().tz(LOCAL_TIME_ZONE).format('YYYY-MM-DD');
}

export function resolveDateKey(time) {
    return time && String(time).trim() ? parseDateKey(time) : getLocalTodayDateKey();
}

export function normalizeFactoryLastData(results = []) {
    const factoryLastData = Array.from({ length: FACTORY_COUNT }, () => null);

    for (const result of results) {
        const index = factoryIndex(result?.factory);
        if (index === -1) continue;

        factoryLastData[index] = {
            ...result,
            max_timestamp: result.max_timestamp ? formatTimestamp(result.max_timestamp) : null
        };
    }

    return factoryLastData;
}

export function buildFactoryStatusFromRealtime(snapshot) {
    const groups = Array.from({ length: FACTORY_COUNT }, () => []);

    for (const state of Object.values(snapshot?.environment_states || {})) {
        const index = factoryIndex(state?.factory);
        if (index !== -1) groups[index].push(state);
    }

    return groups.map((states, index) => {
        if (!states.length) return null;

        const connectedStates = states.filter((state) => state.status === 'connected');
        const latestState = states.reduce((latest, state) =>
            !latest || new Date(state.update_time) > new Date(latest.update_time) ? state : latest
        );

        return {
            factory: `FACTORY${index + 1}`,
            status: connectedStates.length ? 'connected' : 'disconnected',
            avg_temperature: average(connectedStates, 'temperature'),
            avg_humidity: average(connectedStates, 'humidity'),
            avg_sound: average(connectedStates, 'sound'),
            avg_light: average(connectedStates, 'light'),
            max_timestamp: latestState?.update_time ? formatTimestamp(latestState.update_time) : null
        };
    });
}

export function paginateRows(rows = [], page = 1, limit = 10) {
    const pageSize = Math.max(1, Number.parseInt(limit, 10) || 10);
    const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
    const currentPage = Math.min(totalPages, Math.max(1, Number.parseInt(page, 10) || 1));
    const startIndex = (currentPage - 1) * pageSize;

    return {
        paginatedRows: rows.slice(startIndex, startIndex + pageSize),
        currentPage,
        limit: pageSize,
        totalPages
    };
}

export function formatDetailRows(rows = []) {
    return rows.map((row) => ({
        ...row,
        timestamp: row.timestamp ? formatTimestamp(row.timestamp) : null
    }));
}

export function buildLatestSensorPayload(row) {
    if (!row) return { temperature: 'N/A', humidity: 'N/A' };

    return {
        ...row,
        time: row.timestamp ? moment.utc(row.timestamp).tz(LOCAL_TIME_ZONE).format('HH:mm:ss') : null,
        timestamp: row.timestamp ? formatTimestamp(row.timestamp) : null
    };
}

function normalizeFactoryKey(value) {
    const match = String(value ?? '')
        .trim()
        .toUpperCase()
        .match(/^(?:F|FACTORY)([1-4])$/);

    return match ? `FACTORY${match[1]}` : String(value ?? '').trim();
}

function isValidDate(value) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}
