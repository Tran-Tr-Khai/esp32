export function isValidIsoDate(value) {
    return (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value
    );
}

export function isValidLocalDateTime(value) {
    return (
        !value ||
        (typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value) &&
            isValidIsoDate(value.slice(0, 10)))
    );
}

const mroDateFormatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Bangkok',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
});
const mroTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
});
const mroDateKeyFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
});

function parseMroDate(value) {
    if (value instanceof Date) return value;
    const text = String(value);
    // Repair timestamps are stored as UTC in PostgreSQL columns without a zone.
    const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text)
        ? `${text.replace(' ', 'T')}Z`
        : text;
    return new Date(normalized);
}

export function formatMroDate(value) {
    if (!value) return '—';
    const date = parseMroDate(value);
    if (Number.isNaN(date.getTime())) return '—';
    return mroDateFormatter.format(date);
}

export function formatMroTime(value) {
    if (!value) return '—';
    const date = parseMroDate(value);
    if (Number.isNaN(date.getTime())) return '—';
    return mroTimeFormatter.format(date);
}

export function formatMroDateKey(value) {
    if (!value) return null;
    const date = parseMroDate(value);
    if (Number.isNaN(date.getTime())) return null;
    const parts = Object.fromEntries(
        mroDateKeyFormatter
            .formatToParts(date)
            .map(({ type, value: partValue }) => [type, partValue])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
}
