const RATES = {
    RUSH_HOUR: 3398,
    NORMAL: 1833,
    OFF_PEAK: 1190
};

export function tariffTimeFrameSql(localTime) {
    const minuteOfDay = `(EXTRACT(HOUR FROM ${localTime}) * 60 + EXTRACT(MINUTE FROM ${localTime}))`;
    return `
        CASE
            WHEN EXTRACT(ISODOW FROM ${localTime}) = 7 THEN
                CASE WHEN ${minuteOfDay} >= 240 AND ${minuteOfDay} < 1320
                    THEN 'Normal' ELSE 'Off-peak' END
            WHEN ${minuteOfDay} >= 1320 OR ${minuteOfDay} < 240 THEN 'Off-peak'
            WHEN (${minuteOfDay} >= 570 AND ${minuteOfDay} < 690)
              OR (${minuteOfDay} >= 1020 AND ${minuteOfDay} < 1200) THEN 'Rush Hour'
            ELSE 'Normal'
        END
    `;
}

export function tariffRateSql(timeFrame) {
    return `CASE ${timeFrame}
        WHEN 'Rush Hour' THEN ${RATES.RUSH_HOUR}
        WHEN 'Off-peak' THEN ${RATES.OFF_PEAK}
        ELSE ${RATES.NORMAL}
    END`;
}

// Preserve the daily tariff rounding used by the monthly report.
export function monthlyCostSql(energy = 'SUM(kwh)') {
    return `, daily_cost AS (
        SELECT date_only, time_frame, ${energy} AS energy,
               ROUND(SUM(kwh * ${tariffRateSql('time_frame')}))::bigint AS cost,
               BOOL_OR(estimated) AS estimated
        FROM classified
        GROUP BY date_only, time_frame
    )
    SELECT TO_CHAR(date_only, 'YYYY-MM') AS period,
           SUM(energy) AS kwh, SUM(cost) AS cost, BOOL_OR(estimated) AS estimated
    FROM daily_cost GROUP BY 1 ORDER BY 1`;
}
