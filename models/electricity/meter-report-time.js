import { localDateRange, localTimestampSql, shiftUtcTimestamp } from '../../utils/postgres.js';

// The server migration interleaved UTC readings with a Vietnam-time backfill.
// Normalize before grouping so overlapping samples count only once per meter.
const utcStart = '2026-10-26 08:00:00';
const backfillStart = '2026-10-27 09:00:00';
const backfillEnd = '2026-10-27 15:30:00';

export const meterReportTimeSql = `CASE
    WHEN pmh.timestamp < TIMESTAMP '${utcStart}'
      OR (pmh.timestamp >= TIMESTAMP '${backfillStart}'
          AND pmh.timestamp < TIMESTAMP '${backfillEnd}')
    THEN pmh.timestamp
    ELSE ${localTimestampSql('pmh.timestamp')}
END`;

export function meterReportRange(firstDay, lastDay) {
    const { from, to } = localDateRange(firstDay, lastDay);
    // The same local reporting boundary can be stored either as Vietnam-local
    // wall time (legacy rows) or UTC (current rows). Read a seven-hour envelope
    // on both sides; SQL maps each source timestamp before applying the period.
    return {
        from: shiftUtcTimestamp(from, -7),
        to: shiftUtcTimestamp(to, 7)
    };
}
