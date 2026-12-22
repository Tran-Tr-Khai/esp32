import { query } from '../utils/postgres.js';

const MACHINE_LIMIT = 252;
const LOCAL_TIME_ZONE = 'Asia/Ho_Chi_Minh';
const UTC_NOW = "(CURRENT_TIMESTAMP AT TIME ZONE 'UTC')";
const LOCAL_NOW = `(CURRENT_TIMESTAMP AT TIME ZONE '${LOCAL_TIME_ZONE}')`;
const NUMERIC_FIELDS = new Set([
    'changeover_hours',
    'duration_minutes',
    'duration_seconds',
    'low_performance_count_60',
    'low_performance_count_80',
    'machine_count',
    'percent_changeover',
    'percent_running',
    'percent_stopped',
    'running_hours',
    'stopped_hours'
]);

function utcDayStart(value) {
    return `((${value}::date::timestamp AT TIME ZONE '${LOCAL_TIME_ZONE}') AT TIME ZONE 'UTC')`;
}

const CURRENT_LOCAL_DAY_START = utcDayStart(LOCAL_NOW);
const DAY_START = utcDayStart('days.date');
const DAY_END = `${DAY_START} + INTERVAL '1 day'`;

function buildStatusIntervals({ prefix = '', joins = '', where, start, end }) {
    return `
    WITH ${prefix}samples AS (
        SELECT event.machine_id, event.sensor_id, event.status, event.backfill_boot,
               event."timestamp" AS start_time
        FROM machine.status_events AS event
        ${joins}
        WHERE ${where}
          AND event."timestamp" >= ${start}
          AND event."timestamp" < ${end}
          AND event."timestamp" <= ${UTC_NOW}
        UNION ALL
        SELECT event.machine_id, event.sensor_id, 'disconnected', NULL, event."timestamp"
        FROM machine.connection_events AS event
        ${joins}
        WHERE ${where}
          AND NOT event.connected
          AND event."timestamp" >= ${start}
          AND event."timestamp" < ${end}
          AND event."timestamp" <= ${UTC_NOW}
    ),
    boundaries AS (
        SELECT *,
            LAG(backfill_boot) OVER device AS prior_boot,
            LEAD(backfill_boot) OVER device AS following_boot,
            LAG(start_time) OVER device AS prior_time,
            LEAD(start_time) OVER device AS following_time
        FROM samples
        WINDOW device AS (
            PARTITION BY machine_id, sensor_id
            ORDER BY start_time, (status <> 'disconnected')
        )
    ),
    ordered_events AS (
        SELECT machine_id, status, start_time, backfill_boot,
            LEAD(start_time) OVER (
                PARTITION BY machine_id
                ORDER BY start_time, (status <> 'disconnected'), sensor_id
            ) AS next_time
        FROM boundaries
        -- Keep the gap unless two nearby samples bracket it in the same boot.
        WHERE status <> 'disconnected'
           OR prior_boot IS NULL OR following_boot IS NULL
           OR prior_boot <> following_boot
           OR following_time - prior_time > INTERVAL '60 minutes'
    ),
    status_intervals AS (
        SELECT
            machine_id,
            status,
            start_time,
            CASE
                WHEN next_time IS NOT NULL
                    AND next_time - start_time <= INTERVAL '60 minutes'
                    THEN next_time
                WHEN next_time IS NULL
                    AND backfill_boot IS NULL
                    AND start_time >= ${CURRENT_LOCAL_DAY_START}
                    THEN ${UTC_NOW}
            END AS end_time
        FROM ordered_events
    )
`;
}

const MACHINE_INTERVALS = buildStatusIntervals({
    where: 'event.machine_id = $1',
    start: `${utcDayStart('$2')} - INTERVAL '1 hour'`,
    end: `${utcDayStart('$3')} + INTERVAL '1 day' + INTERVAL '1 hour'`
});

const WORKSHOP_INTERVALS = buildStatusIntervals({
    prefix: `active_machines AS (
        SELECT DISTINCT machine_id
        FROM machine.config
        WHERE is_active
          AND CASE
                WHEN machine_id ~ '^[0-9]+$' THEN machine_id::numeric
              END <= ${MACHINE_LIMIT}
    ),`,
    joins: 'JOIN active_machines AS config ON config.machine_id = event.machine_id',
    where: 'TRUE',
    start: `${utcDayStart('$1')} - INTERVAL '1 hour'`,
    end: `${utcDayStart('$2')} + INTERVAL '1 day' + INTERVAL '1 hour'`
});

const MONTH_MACHINE_INTERVALS = buildStatusIntervals({
    prefix: `month AS (
        SELECT date_trunc('month', $2::date)::date AS start_date
    ),`,
    joins: 'CROSS JOIN month',
    where: 'event.machine_id = $1',
    start: `${utcDayStart('month.start_date')} - INTERVAL '1 hour'`,
    end: `${utcDayStart('month.start_date')} + INTERVAL '1 month' + INTERVAL '1 hour'`
});

function normalizeNumericFields(rows) {
    return rows.map((row) =>
        Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
                key,
                NUMERIC_FIELDS.has(key) && value !== null ? Number(value) : value
            ])
        )
    );
}

export async function getListMachines() {
    const { rows } = await query(`
        SELECT
            sensor_id,
            machine_id,
            line,
            'disconnected' AS status,
            NULL AS update_time
        FROM machine.config
        WHERE is_active
        ORDER BY sensor_id;
    `);

    return normalizeNumericFields(rows);
}

export async function getHoursMachineWorkingByStatus(machineId, fromDate, toDate) {
    const { rows } = await query(
        `${MACHINE_INTERVALS},
        days AS (
            SELECT day::date AS date
            FROM generate_series($2::date, $3::date, INTERVAL '1 day') AS day
        ),
        daily_durations AS (
            SELECT
                days.date,
                status_intervals.status,
                EXTRACT(EPOCH FROM (
                    LEAST(status_intervals.end_time, ${DAY_END})
                    - GREATEST(status_intervals.start_time, ${DAY_START})
                )) AS duration_seconds
            FROM days
            JOIN status_intervals
              ON status_intervals.end_time > ${DAY_START}
             AND status_intervals.start_time < ${DAY_END}
        )
        SELECT
            days.date,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'running'), 0)::numeric / 3600, 2)
                AS running_hours,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'stopped'), 0)::numeric / 3600, 2)
                AS stopped_hours,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'changeover'), 0)::numeric / 3600, 2)
                AS changeover_hours
        FROM days
        LEFT JOIN daily_durations ON daily_durations.date = days.date
        GROUP BY days.date
        ORDER BY days.date;
        `,
        [machineId, fromDate, toDate]
    );

    return normalizeNumericFields(rows);
}

export async function getTimeLineMachineWorking(machineId, date) {
    const dateStart = utcDayStart('$2');
    const dateEnd = `${dateStart} + INTERVAL '1 day'`;
    const { rows } = await query(
        `${MACHINE_INTERVALS}
        SELECT
            status,
            GREATEST(start_time, ${dateStart}) AS start_time,
            LEAST(end_time, ${dateEnd}) AS end_time,
            EXTRACT(EPOCH FROM (
                LEAST(end_time, ${dateEnd})
                - GREATEST(start_time, ${dateStart})
            ))::integer AS duration_seconds,
            ROUND((EXTRACT(EPOCH FROM (
                LEAST(end_time, ${dateEnd})
                - GREATEST(start_time, ${dateStart})
            )) / 60)::numeric, 2) AS duration_minutes
        FROM status_intervals
        WHERE end_time > ${dateStart}
          AND start_time < ${dateEnd}
        ORDER BY start_time;
        `,
        [machineId, date, date]
    );

    return normalizeNumericFields(rows);
}

export async function getTimeMachineRunningInMonth(machineId, date) {
    const { rows } = await query(
        `${MONTH_MACHINE_INTERVALS},
        days AS (
            SELECT day::date AS date
            FROM month,
                 generate_series(
                     month.start_date,
                     month.start_date + INTERVAL '1 month' - INTERVAL '1 day',
                     INTERVAL '1 day'
                 ) AS day
        ),
        daily_durations AS (
            SELECT
                days.date,
                status_intervals.status,
                EXTRACT(EPOCH FROM (
                    LEAST(status_intervals.end_time, ${DAY_END})
                    - GREATEST(status_intervals.start_time, ${DAY_START})
                )) AS duration_seconds
            FROM days
            JOIN status_intervals
              ON status_intervals.end_time > ${DAY_START}
             AND status_intervals.start_time < ${DAY_END}
        )
        SELECT
            days.date,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'running'), 0)::numeric / 3600, 2)
                AS running_hours,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'changeover'), 0)::numeric / 3600, 2)
                AS changeover_hours,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'stopped'), 0)::numeric / 3600, 2)
                AS stopped_hours,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'running'), 0)::numeric / 864, 2)
                AS percent_running,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'changeover'), 0)::numeric / 864, 2)
                AS percent_changeover,
            ROUND(COALESCE(SUM(daily_durations.duration_seconds)
                FILTER (WHERE daily_durations.status = 'stopped'), 0)::numeric / 864, 2)
                AS percent_stopped
        FROM days
        LEFT JOIN daily_durations ON daily_durations.date = days.date
        GROUP BY days.date
        ORDER BY days.date;
        `,
        [machineId, date]
    );

    return normalizeNumericFields(rows);
}

export async function getTimeWorkshop2RunningInDate(fromDate, toDate, excludeDates = []) {
    const { rows } = await query(
        `${WORKSHOP_INTERVALS},
        days AS (
            SELECT day::date AS date
            FROM generate_series($1::date, $2::date, INTERVAL '1 day') AS day
            WHERE day::date <> ALL($3::date[])
        ),
        daily_machine AS (
            SELECT
                days.date,
                status_intervals.machine_id,
                COALESCE(SUM(EXTRACT(EPOCH FROM (
                    LEAST(status_intervals.end_time, ${DAY_END})
                    - GREATEST(status_intervals.start_time, ${DAY_START})
                ))) FILTER (WHERE status_intervals.status = 'running'), 0) AS running_seconds,
                COALESCE(SUM(EXTRACT(EPOCH FROM (
                    LEAST(status_intervals.end_time, ${DAY_END})
                    - GREATEST(status_intervals.start_time, ${DAY_START})
                ))) FILTER (WHERE status_intervals.status = 'changeover'), 0) AS changeover_seconds,
                COALESCE(SUM(EXTRACT(EPOCH FROM (
                    LEAST(status_intervals.end_time, ${DAY_END})
                    - GREATEST(status_intervals.start_time, ${DAY_START})
                ))) FILTER (WHERE status_intervals.status = 'stopped'), 0) AS stopped_seconds
            FROM days
            JOIN status_intervals
              ON status_intervals.end_time > ${DAY_START}
             AND status_intervals.start_time < ${DAY_END}
            GROUP BY days.date, status_intervals.machine_id
        ),
        machine_metrics AS (
            SELECT
                daily_machine.*,
                CASE
                    WHEN daily_machine.date = ${LOCAL_NOW}::date
                        THEN GREATEST(EXTRACT(EPOCH FROM (
                            ${LOCAL_NOW} - daily_machine.date::timestamp
                        )), 1)
                    ELSE 86400
                END AS elapsed_seconds
            FROM daily_machine
        ),
        workshop AS (
            SELECT
                date,
                COUNT(*) AS machine_count,
                SUM(running_seconds) AS running_seconds,
                SUM(changeover_seconds) AS changeover_seconds,
                SUM(stopped_seconds) AS stopped_seconds,
                AVG(running_seconds * 100 / elapsed_seconds) AS percent_running_today,
                AVG(running_seconds * 100 / 86400) AS percent_running_day
            FROM machine_metrics
            GROUP BY date
        ),
        comparisons AS (
            SELECT
                metrics.*,
                workshop.machine_count,
                workshop.percent_running_today,
                workshop.percent_running_day,
                (metrics.date = ${LOCAL_NOW}::date
                    AND metrics.running_seconds * 100 / metrics.elapsed_seconds
                        < workshop.percent_running_today - 10) AS low_80_today,
                (metrics.date = ${LOCAL_NOW}::date
                    AND metrics.running_seconds * 100 / metrics.elapsed_seconds
                        < workshop.percent_running_today - 20) AS low_60_today
            FROM machine_metrics AS metrics
            JOIN workshop ON workshop.date = metrics.date
        ),
        low_performance AS (
            SELECT
                date,
                COUNT(*) FILTER (WHERE
                    CASE WHEN date = ${LOCAL_NOW}::date
                        THEN low_60_today
                        ELSE running_seconds * 100 / 86400 < 60
                    END
                ) AS low_performance_count_60,
                STRING_AGG(machine_id, ', ' ORDER BY machine_id::integer) FILTER (WHERE
                    CASE WHEN date = ${LOCAL_NOW}::date
                        THEN low_60_today
                        ELSE running_seconds * 100 / 86400 < 60
                    END
                ) AS low_performing_list_60,
                COUNT(*) FILTER (WHERE
                    CASE WHEN date = ${LOCAL_NOW}::date
                        THEN low_80_today
                        ELSE running_seconds * 100 / 86400 < 80
                    END
                ) AS low_performance_count_80,
                STRING_AGG(machine_id, ', ' ORDER BY machine_id::integer) FILTER (WHERE
                    CASE WHEN date = ${LOCAL_NOW}::date
                        THEN low_80_today
                        ELSE running_seconds * 100 / 86400 < 80
                    END
                ) AS low_performing_list_80
            FROM comparisons
            GROUP BY date
        )
        SELECT
            workshop.date,
            ROUND(workshop.running_seconds::numeric / 3600, 2) AS running_hours,
            ROUND(workshop.changeover_seconds::numeric / 3600, 2) AS changeover_hours,
            ROUND(workshop.stopped_seconds::numeric / 3600, 2) AS stopped_hours,
            ROUND((CASE WHEN workshop.date = ${LOCAL_NOW}::date
                THEN workshop.percent_running_today
                ELSE workshop.percent_running_day
            END)::numeric, 2) AS percent_running,
            ROUND((workshop.changeover_seconds * 100 / (86400 * workshop.machine_count))::numeric, 2)
                AS percent_changeover,
            ROUND((workshop.stopped_seconds * 100 / (86400 * workshop.machine_count))::numeric, 2)
                AS percent_stopped,
            low_performance.low_performance_count_60,
            low_performance.low_performance_count_80,
            COALESCE(low_performance.low_performing_list_60, '') AS low_performing_list_60,
            COALESCE(low_performance.low_performing_list_80, '') AS low_performing_list_80,
            workshop.machine_count
        FROM workshop
        JOIN low_performance ON low_performance.date = workshop.date
        ORDER BY workshop.date;
        `,
        [fromDate, toDate, excludeDates]
    );

    return normalizeNumericFields(rows);
}
