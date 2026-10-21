import moment from 'moment-timezone';

import { formatToTime } from '../../utils/helpers.js';
import { todayInVietnam } from '../../utils/postgres.js';

const DATE_TIME_FORMAT = 'HH:mm:ss DD/MM/YYYY';
const FACTORY_ORDER = ['FACTORY1', 'FACTORY2', 'FACTORY3', 'FACTORY4'];
const FACTORY_INDEX = new Map(FACTORY_ORDER.map((factory, index) => [factory, index]));

export class EnvironmentRequestError extends Error {
    constructor(message) {
        super(message);
        this.statusCode = 400;
    }
}

export function formatTimestamp(date) {
    return moment.utc(date).format(DATE_TIME_FORMAT);
}

export function getTodayDateKey() {
    return todayInVietnam();
}

export function getLocalTodayDateKey() {
    return getTodayDateKey();
}

export function resolveDateKey(value) {
    if (value === undefined || value === null || String(value).trim() === '') {
        return getTodayDateKey();
    }

    const input = String(value).trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(input)
        ? input
        : /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(input)
          ? input
                .split('/')
                .map((part) => part.padStart(2, '0'))
                .reverse()
                .join('-')
          : null;

    if (!date || !isValidDate(date)) {
        throw new EnvironmentRequestError('Invalid date');
    }

    return date;
}

export function readOptionalQuery(value, name, maxLength = 200) {
    const normalized = String(value ?? '').trim();
    if (normalized.length > maxLength) {
        throw new EnvironmentRequestError(`Invalid ${name}`);
    }
    return normalized;
}

export function readRequiredQuery(value, name, maxLength = 200) {
    const normalized = readOptionalQuery(value, name, maxLength);
    if (!normalized) {
        throw new EnvironmentRequestError(`${name} is required`);
    }
    return normalized;
}

export function normalizeFactoryLastData(results = []) {
    const factoryLastData = FACTORY_ORDER.map(() => null);

    results.forEach((result) => {
        const key = normalizeFactoryKey(result?.factory);
        const index = FACTORY_INDEX.get(key);
        if (index !== undefined) {
            factoryLastData[index] = {
                ...result,
                max_timestamp: result.max_timestamp
                    ? formatTimestamp(result.max_timestamp)
                    : result.max_timestamp
            };
        }
    });

    return factoryLastData;
}

export function paginateRows(rows = [], page = 1, limit = 10) {
    const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageSize = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));
    const startIndex = (currentPage - 1) * pageSize;

    return {
        paginatedRows: rows.slice(startIndex, startIndex + pageSize),
        currentPage,
        limit: pageSize,
        totalPages: Math.ceil(rows.length / pageSize)
    };
}

export function formatDetailRows(rows = []) {
    return rows.map((row) => ({
        ...row,
        timestamp: row?.timestamp ? formatTimestamp(row.timestamp) : row?.timestamp
    }));
}

export function buildLatestSensorPayload(row) {
    if (!row) {
        return { temperature: 'N/A', humidity: 'N/A' };
    }

    return {
        ...row,
        time: row.timestamp ? formatToTime(row.timestamp) : null,
        timestamp: row.timestamp ? formatTimestamp(row.timestamp) : null
    };
}

export function buildWorkshopSeries(rows = []) {
    const hours = [...new Set(rows.map((row) => Number(row.hour)).filter(Number.isFinite))].sort(
        (left, right) => left - right
    );
    const factorySeries = new Map(FACTORY_ORDER.map((factory) => [factory, new Map()]));

    for (const row of rows) {
        const factory = normalizeFactoryKey(row?.factory);
        const hour = Number(row?.hour);

        if (!factorySeries.has(factory) || !Number.isFinite(hour)) continue;
        factorySeries.get(factory).set(hour, row);
    }

    const buildFactoryPayload = (factory) => ({
        temperatures: hours.map(
            (hour) => factorySeries.get(factory).get(hour)?.avg_temperature ?? null
        ),
        humidities: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_humidity ?? null),
        sounds: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_sound ?? null),
        lights: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_light ?? null)
    });

    return {
        labels: hours.map((hour) => `${hour}h`),
        FACTORY1: buildFactoryPayload('FACTORY1'),
        FACTORY2: buildFactoryPayload('FACTORY2'),
        FACTORY3: buildFactoryPayload('FACTORY3'),
        FACTORY4: buildFactoryPayload('FACTORY4')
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
