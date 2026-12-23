// Verified events only. Use the first affected reading in Vietnam local time.
// { source: 'power' | 'water' | 'evn', meterId, at: 'YYYY-MM-DD HH:mm:ss',
//   action: 'reset' | 'ignore', baseline: 0 }
// baseline is the initial register in raw meter units, before the first reading.
// Use 'ignore' to exclude a confirmed bad sample. EVN uses meterId 'EVN'.
// PM0014 returned to 598.49 after these two samples (previous positive: 598.17).
// Match the raw value too, so corrected upstream readings are automatically used.
export const counterEvents = [
    { source: 'power', meterId: 'PM0014', at: '2026-12-04 14:00:00', action: 'ignore', reading: 576301.4 },
    { source: 'power', meterId: 'PM0014', at: '2026-12-04 14:15:00', action: 'ignore', reading: 576301.9 }
];
