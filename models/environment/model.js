import { query } from '../../utils/postgres.js';

const LOCAL_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const LOCAL_DAY_START = "(($1::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'UTC')";

function factoryCode(factory) {
    const match = /^(?:F|FACTORY)\s*([1-4])$/i.exec(String(factory || '').trim());
    return match ? `F${match[1]}` : String(factory || '').trim();
}

function historyFilters({ factory = '', location = '', sensorId = '' } = {}) {
    return [factoryCode(factory), String(location).trim(), String(sensorId).trim()];
}

const HISTORY_SELECT = `
    SELECT
        history.id,
        history.sensor_id,
        history.temperature,
        history.humidity,
        history.sound,
        history.light,
        config.factory,
        config.location,
        history.recorded_at AS timestamp
    FROM environment.status_history AS history
    JOIN environment.config AS config USING (sensor_id)
`;

const HISTORY_WHERE = `
    WHERE history.recorded_at >= ${LOCAL_DAY_START}
      AND history.recorded_at < ${LOCAL_DAY_START} + INTERVAL '1 day'
      AND ($2 = '' OR regexp_replace(upper(COALESCE(config.factory, '')), '^FACTORY', 'F') = $2)
      AND ($3 = '' OR config.location = $3)
      AND ($4 = '' OR history.sensor_id = $4)
`;

export async function getDataByDate(date, factory = '', location = '', sensorId = '') {
    const { rows } = await query(
        `${HISTORY_SELECT}
        ${HISTORY_WHERE}
        ORDER BY history.recorded_at DESC;`,
        [date, ...historyFilters({ factory, location, sensorId })]
    );
    return rows;
}

export async function getLastDataSensorsInDate(date) {
    const { rows } = await query(
        `WITH daily_history AS (
            SELECT DISTINCT ON (history.sensor_id)
                history.id,
                history.sensor_id,
                history.temperature,
                history.humidity,
                history.sound,
                history.light,
                config.factory,
                config.location,
                history.recorded_at AS timestamp
            FROM environment.status_history AS history
            JOIN environment.config AS config USING (sensor_id)
            WHERE history.recorded_at >= ${LOCAL_DAY_START}
              AND history.recorded_at < ${LOCAL_DAY_START} + INTERVAL '1 day'
            ORDER BY history.sensor_id, history.recorded_at DESC
        )
        SELECT * FROM daily_history ORDER BY sensor_id;`,
        [date]
    );
    return rows;
}

export async function getSensorsByFactory(factory = '') {
    const { rows } = await query(
        `SELECT sensor_id, factory, location
        FROM environment.config
        WHERE is_active
          AND ($1 = '' OR regexp_replace(upper(COALESCE(factory, '')), '^FACTORY', 'F') = $1)
        ORDER BY sensor_id;`,
        [factoryCode(factory)]
    );
    return rows;
}

export async function getDataChartByDate(factory, location, sensorId, date) {
    const { rows } = await query(
        `SELECT
            EXTRACT(HOUR FROM (history.recorded_at AT TIME ZONE 'UTC' AT TIME ZONE '${LOCAL_TIME_ZONE}'))::integer AS hour,
            ROUND(AVG(history.temperature)::numeric, 2) AS avg_temperature,
            ROUND(AVG(history.humidity)::numeric, 2) AS avg_humidity,
            ROUND(AVG(history.sound)::numeric, 2) AS avg_sound,
            ROUND(AVG(history.light)::numeric, 2) AS avg_light
        FROM environment.status_history AS history
        JOIN environment.config AS config USING (sensor_id)
        ${HISTORY_WHERE}
        GROUP BY hour
        ORDER BY hour;`,
        [date, ...historyFilters({ factory, location, sensorId })]
    );
    return rows;
}

export async function getDataChartByFactoryAndDate(factory, date) {
    return getDataChartByDate(factory, '', '', date);
}

export async function getDataChartByFactoryAndMonth(factory, date) {
    const { rows } = await query(
        `SELECT
            (history.recorded_at AT TIME ZONE 'UTC' AT TIME ZONE '${LOCAL_TIME_ZONE}')::date AS date,
            ROUND(AVG(history.temperature)::numeric, 2) AS avg_temperature,
            ROUND(AVG(history.humidity)::numeric, 2) AS avg_humidity,
            ROUND(AVG(history.sound)::numeric, 2) AS avg_sound,
            ROUND(AVG(history.light)::numeric, 2) AS avg_light
        FROM environment.status_history AS history
        JOIN environment.config AS config USING (sensor_id)
        WHERE history.recorded_at >= (date_trunc('month', $1::date)::timestamp AT TIME ZONE '${LOCAL_TIME_ZONE}' AT TIME ZONE 'UTC')
          AND history.recorded_at < ((date_trunc('month', $1::date) + INTERVAL '1 month')::timestamp AT TIME ZONE '${LOCAL_TIME_ZONE}' AT TIME ZONE 'UTC')
          AND ($2 = '' OR regexp_replace(upper(COALESCE(config.factory, '')), '^FACTORY', 'F') = $2)
        GROUP BY date
        ORDER BY date;`,
        [date, factoryCode(factory)]
    );
    return rows;
}
