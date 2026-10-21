import { localDateRange, localTimestampSql, query } from '../utils/postgres.js';

const CONFIG_TABLE = 'environment.config';
const CURRENT_STATUS_TABLE = 'environment.current_status';
const HISTORY_TABLE = 'environment.status_history';

const LOCAL_RECORDED_AT = localTimestampSql('h.recorded_at');
const LOCAL_LAST_SEEN_AT = localTimestampSql('cs.last_seen_at');
const HISTORY_FIELDS = `
    h.id,
    h.sensor_id,
    h.temperature,
    h.humidity,
    h.sound,
    h.light,
    c.factory,
    c.location,
    ${LOCAL_RECORDED_AT} AS timestamp
`;

function normalizeMetric(value) {
    return value === null || value === undefined ? null : Number(value);
}

function normalizeSensorRow(row) {
    if (!row) return row;

    return {
        ...row,
        temperature: normalizeMetric(row.temperature),
        humidity: normalizeMetric(row.humidity),
        sound: normalizeMetric(row.sound),
        light: normalizeMetric(row.light)
    };
}

function normalizeChartRow(row) {
    return {
        ...row,
        hour: Number(row.hour),
        avg_temperature: normalizeMetric(row.avg_temperature),
        avg_humidity: normalizeMetric(row.avg_humidity),
        avg_sound: normalizeMetric(row.avg_sound),
        avg_light: normalizeMetric(row.avg_light)
    };
}

function normalizeFactoryRow(row) {
    return {
        ...row,
        avg_temperature: normalizeMetric(row.avg_temperature),
        avg_humidity: normalizeMetric(row.avg_humidity),
        avg_sound: normalizeMetric(row.avg_sound),
        avg_light: normalizeMetric(row.avg_light)
    };
}

function buildHistoryScope({ factory = '', location = '', sensorId = '', range }) {
    const values = [range.from, range.to];
    const conditions = ['h.recorded_at >= $1::timestamp', 'h.recorded_at < $2::timestamp'];

    if (factory) {
        values.push(factoryAliases(factory));
        conditions.push(`c.factory = ANY($${values.length}::text[])`);
    }

    for (const [value, column] of [
        [location, 'c.location'],
        [sensorId, 'h.sensor_id']
    ]) {
        if (!value) continue;
        values.push(value);
        conditions.push(`${column} = $${values.length}`);
    }

    return {
        values,
        where: conditions.join(' AND ')
    };
}

function getMonthRange(date) {
    const match = String(date).match(/^(\d{4})-(\d{2})-\d{2}$/);
    if (!match) throw new Error(`Invalid date: ${date}`);

    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) throw new Error(`Invalid date: ${date}`);

    const nextMonth = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    const lastDay = new Date(Date.UTC(nextMonth.year, nextMonth.month - 1, 0)).getUTCDate();
    const fromDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const toDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    return localDateRange(fromDate, toDate);
}

export async function getListSensors() {
    const result = await query(`
        SELECT sensor_id, factory, location, is_active
        FROM ${CONFIG_TABLE}
        WHERE is_active = TRUE
        ORDER BY factory, location, sensor_id
    `);

    return result.rows;
}

export async function getSensorsByFactory(factory = '') {
    const values = [];
    const conditions = ['is_active = TRUE'];

    if (factory) {
        values.push(factoryAliases(factory));
        conditions.push(`factory = ANY($${values.length}::text[])`);
    }

    const result = await query(
        `
            SELECT sensor_id, factory, location, is_active
            FROM ${CONFIG_TABLE}
            WHERE ${conditions.join(' AND ')}
            ORDER BY factory, location, sensor_id
        `,
        values
    );

    return result.rows;
}

export async function getLastDataEachSensor() {
    const result = await query(`
        SELECT cs.sensor_id,
               cs.temperature,
               cs.humidity,
               cs.sound,
               cs.light,
               c.factory,
               c.location,
               cs.status,
               ${LOCAL_LAST_SEEN_AT} AS timestamp
        FROM ${CURRENT_STATUS_TABLE} cs
        INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = cs.sensor_id
        WHERE c.is_active = TRUE
        ORDER BY c.factory, cs.sensor_id
    `);

    return result.rows.map(normalizeSensorRow);
}

export async function getLastDataEachFactory() {
    const result = await query(`
        SELECT c.factory,
               ROUND(AVG(cs.temperature) FILTER (WHERE cs.status = 'connected')::numeric, 2) AS avg_temperature,
               ROUND(AVG(cs.humidity) FILTER (WHERE cs.status = 'connected')::numeric, 2) AS avg_humidity,
               ROUND(AVG(cs.sound) FILTER (WHERE cs.status = 'connected')::numeric, 2) AS avg_sound,
               ROUND(AVG(cs.light) FILTER (WHERE cs.status = 'connected')::numeric, 2) AS avg_light,
               MAX(${LOCAL_LAST_SEEN_AT}) FILTER (WHERE cs.status = 'connected') AS max_timestamp,
               CASE
                   WHEN COUNT(cs.sensor_id) FILTER (WHERE cs.status = 'connected') > 0
                   THEN 'connected'
                   ELSE 'disconnected'
               END AS status
        FROM ${CONFIG_TABLE} c
        LEFT JOIN ${CURRENT_STATUS_TABLE} cs ON cs.sensor_id = c.sensor_id
        WHERE c.is_active = TRUE
          AND c.factory IS NOT NULL
          AND c.factory <> ''
        GROUP BY c.factory
        ORDER BY c.factory
    `);

    return result.rows.map(normalizeFactoryRow);
}

export async function getDataByDate(date, factory = '', location = '', sensorId = '') {
    const scope = buildHistoryScope({
        factory,
        location,
        sensorId,
        range: localDateRange(date, date)
    });
    const result = await query(
        `
            SELECT ${HISTORY_FIELDS}
            FROM ${HISTORY_TABLE} h
            INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = h.sensor_id
            WHERE c.is_active = TRUE
              AND ${scope.where}
            ORDER BY h.recorded_at DESC, h.sensor_id
        `,
        scope.values
    );

    return result.rows.map(normalizeSensorRow);
}

export async function getDataChartByDate(factory, location, sensorId, date) {
    const scope = buildHistoryScope({
        factory,
        location,
        sensorId,
        range: localDateRange(date, date)
    });
    const result = await query(
        `
            SELECT TO_CHAR(${LOCAL_RECORDED_AT}, 'YYYY-MM-DD') AS date,
                   EXTRACT(HOUR FROM ${LOCAL_RECORDED_AT})::int AS hour,
                   ROUND(AVG(h.temperature)::numeric, 2) AS avg_temperature,
                   ROUND(AVG(h.humidity)::numeric, 2) AS avg_humidity,
                   ROUND(AVG(h.sound)::numeric, 2) AS avg_sound,
                   ROUND(AVG(h.light)::numeric, 2) AS avg_light
            FROM ${HISTORY_TABLE} h
            INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = h.sensor_id
            WHERE c.is_active = TRUE
              AND ${scope.where}
            GROUP BY 1, 2
            ORDER BY 1, 2
        `,
        scope.values
    );

    return result.rows.map(normalizeChartRow);
}

export async function getDataChartByFactoryAndDate(factory, date) {
    return getDataChartByDate(factory, '', '', date);
}

export async function getDataChartByFactoryAndMonth(factory, date) {
    const scope = buildHistoryScope({
        factory,
        range: getMonthRange(date)
    });
    const result = await query(
        `
            SELECT TO_CHAR(${LOCAL_RECORDED_AT}, 'YYYY-MM-DD') AS date,
                   ROUND(AVG(h.temperature)::numeric, 2) AS avg_temperature,
                   ROUND(AVG(h.humidity)::numeric, 2) AS avg_humidity,
                   ROUND(AVG(h.sound)::numeric, 2) AS avg_sound,
                   ROUND(AVG(h.light)::numeric, 2) AS avg_light
            FROM ${HISTORY_TABLE} h
            INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = h.sensor_id
            WHERE c.is_active = TRUE
              AND ${scope.where}
            GROUP BY 1
            ORDER BY 1
        `,
        scope.values
    );

    return result.rows.map((row) => ({
        ...row,
        avg_temperature: normalizeMetric(row.avg_temperature),
        avg_humidity: normalizeMetric(row.avg_humidity),
        avg_sound: normalizeMetric(row.avg_sound),
        avg_light: normalizeMetric(row.avg_light)
    }));
}

export async function getDataChartForWorkshop(date) {
    const scope = buildHistoryScope({ range: localDateRange(date, date) });
    const result = await query(
        `
        SELECT c.factory,
               TO_CHAR(${LOCAL_RECORDED_AT}, 'YYYY-MM-DD') AS date,
               EXTRACT(HOUR FROM ${LOCAL_RECORDED_AT})::int AS hour,
               ROUND(AVG(h.temperature)::numeric, 2) AS avg_temperature,
               ROUND(AVG(h.humidity)::numeric, 2) AS avg_humidity,
               ROUND(AVG(h.sound)::numeric, 2) AS avg_sound,
               ROUND(AVG(h.light)::numeric, 2) AS avg_light
        FROM ${HISTORY_TABLE} h
        INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = h.sensor_id
        WHERE c.is_active = TRUE
          AND ${scope.where}
        GROUP BY c.factory, 2, 3
        ORDER BY c.factory, 2, 3
    `,
        scope.values
    );

    return result.rows.map(normalizeChartRow);
}

export async function getLastDataSensorsInDate(date) {
    const scope = buildHistoryScope({ range: localDateRange(date, date) });
    const result = await query(
        `
        SELECT DISTINCT ON (h.sensor_id) ${HISTORY_FIELDS}
        FROM ${HISTORY_TABLE} h
        INNER JOIN ${CONFIG_TABLE} c ON c.sensor_id = h.sensor_id
        WHERE c.is_active = TRUE
          AND ${scope.where}
        ORDER BY h.sensor_id, h.recorded_at DESC
    `,
        scope.values
    );

    return result.rows.map(normalizeSensorRow);
}

function factoryAliases(value) {
    const normalized = String(value).trim().toUpperCase();
    const match = normalized.match(/^(?:F|FACTORY)([1-4])$/);

    return match ? [`F${match[1]}`, `FACTORY${match[1]}`] : [value];
}
