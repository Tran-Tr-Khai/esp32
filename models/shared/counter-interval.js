// Keep a positive baseline even if the last samples before midnight were
// all zero. Normalization merges the anchor when it is already in the tail.
export function previousCounterSamples(select, column, timestamp = 'timestamp') {
    return `(${select} AND ${column} >= 0 ORDER BY ${timestamp} DESC LIMIT 3)
            UNION ALL
            (${select} AND ${column} > 0 ORDER BY ${timestamp} DESC LIMIT 1)`;
}

export function buildCounterCorrectionCtes() {
    return `,
        normalized_readings AS (
            SELECT meter_id,
                   location,
                   time_point,
                   MIN(reading) AS min_reading,
                   MAX(reading) AS max_reading
            FROM source_readings
            GROUP BY meter_id, location, time_point
        ), readings AS (
            -- Conflicting values at one timestamp are ambiguous. Exclude that
            -- point so its surrounding interval is marked as estimated.
            SELECT meter_id, location, time_point, min_reading AS reading
            FROM normalized_readings
            WHERE min_reading = max_reading
        ), checked_readings AS (
            SELECT meter_id,
                   location,
                   time_point,
                   reading,
                   LAG(reading) OVER w AS previous_reading,
                   LEAD(reading) OVER w AS next_reading,
                   LEAD(reading, 2) OVER w AS second_reading
            FROM readings
            WINDOW w AS (PARTITION BY meter_id ORDER BY time_point)
        ), reset_marked AS (
            SELECT meter_id,
                   location,
                   time_point,
                   reading,
                   previous_reading IS NOT NULL
                       AND reading < previous_reading * 0.5
                       -- Require continued growth on the new counter. A flat
                       -- outage or an isolated low sample is inconclusive.
                       AND second_reading IS NOT NULL
                       AND next_reading > reading
                       AND second_reading > next_reading
                       AND second_reading < previous_reading
                       AS counter_reset
            FROM checked_readings
        ), reset_epochs AS (
            SELECT meter_id,
                   location,
                   time_point,
                   reading,
                   counter_reset,
                   SUM(counter_reset::int) OVER (
                       PARTITION BY meter_id ORDER BY time_point
                   ) AS counter_epoch
            FROM reset_marked
        ), watermarked_readings AS (
            SELECT meter_id,
                   location,
                   time_point,
                   reading,
                   counter_reset,
                   MAX(reading) OVER (
                       PARTITION BY meter_id, counter_epoch ORDER BY time_point
                       ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                   ) AS previous_peak
            FROM reset_epochs
        ), corrected_readings AS (
            SELECT meter_id,
                   location,
                   time_point,
                   CASE
                       -- Clamp small counter regressions within an epoch.
                       WHEN previous_peak IS NOT NULL
                           AND reading < previous_peak
                           AND NOT counter_reset THEN previous_peak
                       ELSE reading
                   END AS counter_value,
                   COALESCE(reading < previous_peak, FALSE) AS regressed,
                   counter_reset
            FROM watermarked_readings
        )`;
}

function buildCounterDeltaSql({
    current,
    previous,
    resetExpression = 'FALSE',
    scale = '1'
}) {
    return `CASE
        WHEN ${resetExpression} THEN (${current}) * (${scale})
        WHEN ${current} >= ${previous} THEN ((${current}) - (${previous})) * (${scale})
        ELSE 0
    END`;
}

export function buildCounterIntervalsCte({
    estimatedAfterMinutes = 15,
    scale = '1'
} = {}) {
    return `,
        intervals AS (
            SELECT meter_id,
                   location,
                   LAG(time_point) OVER w AS interval_start,
                   time_point AS interval_end,
                   ${buildCounterDeltaSql({
                       current: 'counter_value',
                       previous: 'LAG(counter_value) OVER w',
                       resetExpression: 'counter_reset',
                       scale
                   })} AS interval_value,
                   time_point - LAG(time_point) OVER w > INTERVAL '${estimatedAfterMinutes} minutes'
                       OR regressed OR LAG(regressed) OVER w AS estimated
            FROM corrected_readings
            WINDOW w AS (PARTITION BY meter_id ORDER BY time_point)
        )`;
}

export function buildIntervalAllocationCtes({
    startBoundary = '$3::timestamp',
    endBoundary = '$4::timestamp',
    slotMinutes = 15
} = {}) {
    return `, clipped_intervals AS (
        SELECT meter_id,
               location,
               GREATEST(interval_start, ${startBoundary}) AS clipped_start,
               LEAST(interval_end, ${endBoundary}) AS clipped_end,
               interval_start,
               interval_end,
               interval_value,
               estimated
        FROM intervals
        WHERE interval_start IS NOT NULL
          AND interval_end > ${startBoundary}
          AND interval_start < ${endBoundary}
          AND interval_end > interval_start
          AND interval_value >= 0
    ), allocation_slots AS (
        SELECT c.*,
               slot_start,
               EXTRACT(EPOCH FROM (
                   LEAST(c.clipped_end, slot_start + INTERVAL '${slotMinutes} minutes')
                   - GREATEST(c.clipped_start, slot_start)
               )) AS overlap_seconds,
               EXTRACT(EPOCH FROM (c.interval_end - c.interval_start)) AS interval_seconds
        FROM clipped_intervals c
        CROSS JOIN LATERAL generate_series(
            date_trunc('hour', c.clipped_start)
                + FLOOR(EXTRACT(MINUTE FROM c.clipped_start) / ${slotMinutes})
                    * INTERVAL '${slotMinutes} minutes',
            c.clipped_end - INTERVAL '1 microsecond',
            INTERVAL '${slotMinutes} minutes'
        ) AS bucket(slot_start)
        WHERE c.clipped_end > c.clipped_start
    ), allocated_intervals AS (
        SELECT meter_id,
               location,
               slot_start,
               slot_start::date AS date_only,
               EXTRACT(HOUR FROM slot_start)::int AS hour,
               interval_value * overlap_seconds / NULLIF(interval_seconds, 0) AS value,
               overlap_seconds,
               estimated
        FROM allocation_slots
        WHERE overlap_seconds > 0
    )`;
}
