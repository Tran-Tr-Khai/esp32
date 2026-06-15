export function formatDate(
    date,
    { locale = 'en-GB', options = { day: '2-digit', month: '2-digit', year: 'numeric' } } = {}
) {
    return toDate(date).toLocaleDateString(locale, options);
}

export function formatDateTime(
    date,
    {
        locale = 'en-GB',
        options = {
            hour12: false,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        }
    } = {}
) {
    return toDate(date).toLocaleString(locale, options);
}

export function toLocalDateKey(date = new Date()) {
    const value = toDate(date);
    return [
        value.getFullYear(),
        String(value.getMonth() + 1).padStart(2, '0'),
        String(value.getDate()).padStart(2, '0')
    ].join('-');
}

export function toLocalMonthKey(date = new Date()) {
    return toLocalDateKey(date).slice(0, 7);
}

function toDate(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new TypeError('Invalid date value');
    }
    return date;
}
