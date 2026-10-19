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
