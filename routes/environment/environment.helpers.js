import moment from 'moment-timezone';

import { convertDateFormat, formatToTime } from '../../utils/helpers.js';

const DATE_TIME_FORMAT = 'HH:mm:ss DD/MM/YYYY';
const FACTORY_ORDER = ['F1', 'F2', 'F3', 'F4'];
const FACTORY_INDEX = new Map(FACTORY_ORDER.map((factory, index) => [factory, index]));

export function formatTimestamp(date) {
    return moment.utc(date).format(DATE_TIME_FORMAT);
}

export function getTodayDateKey() {
    return new Date().toISOString().split('T')[0];
}

export function getLocalTodayDateKey() {
    return new Date().toLocaleDateString('en-CA');
}

export function resolveDateKey(time) {
    return time && String(time).trim() ? convertDateFormat(time) : getTodayDateKey();
}

export function normalizeFactoryLastData(results = []) {
    const factoryLastData = FACTORY_ORDER.map(() => null);

    results.forEach((result) => {
        const key = String(result?.factory ?? '').trim();
        const index = FACTORY_INDEX.get(key);
        if (index !== undefined) {
            factoryLastData[index] = result;
        }
    });

    return factoryLastData.map((data) => {
        if (!data) {
            return null;
        }

        return {
            ...data,
            max_timestamp: data.max_timestamp ? formatTimestamp(data.max_timestamp) : data.max_timestamp
        };
    });
}

export function paginateRows(rows = [], page = 1, limit = 10) {
    const currentPage = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageSize = Math.max(1, Number.parseInt(limit, 10) || 10);
    const startIndex = (currentPage - 1) * pageSize;
    const endIndex = currentPage * pageSize;

    return {
        paginatedRows: rows.slice(startIndex, endIndex),
        currentPage,
        limit: pageSize,
        totalPages: Math.ceil(rows.length / pageSize)
    };
}

export function formatDetailRows(rows = []) {
    return rows.map((row) => {
        if (!row?.timestamp) {
            return row;
        }

        return {
            ...row,
            timestamp: formatTimestamp(row.timestamp)
        };
    });
}

export function buildLatestSensorPayload(row) {
    if (!row) {
        return { temperature: 'N/A', humidity: 'N/A' };
    }

    return {
        ...row,
        time: formatToTime(row.timestamp),
        timestamp: formatTimestamp(row.timestamp)
    };
}

export function buildWorkshopSeries(rows = []) {
    const factories = ['F1', 'F2', 'F3', 'F4'];
    const hours = [...new Set(rows.map((row) => Number(row.hour)).filter(Number.isFinite))].sort(
        (left, right) => left - right
    );
    const factorySeries = new Map(factories.map((factory) => [factory, new Map()]));

    for (const row of rows) {
        const factory = String(row?.factory ?? '').trim();
        const hour = Number(row?.hour);

        if (!factorySeries.has(factory) || !Number.isFinite(hour)) {
            continue;
        }

        factorySeries.get(factory).set(hour, row);
    }

    const buildFactoryPayload = (factory) => ({
        temperatures: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_temperature ?? null),
        humidities: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_humidity ?? null),
        sounds: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_sound ?? null),
        lights: hours.map((hour) => factorySeries.get(factory).get(hour)?.avg_light ?? null)
    });

    return {
        labels: hours.map((hour) => `${hour}h`),
        F1: buildFactoryPayload('F1'),
        F2: buildFactoryPayload('F2'),
        F3: buildFactoryPayload('F3'),
        F4: buildFactoryPayload('F4')
    };
}
