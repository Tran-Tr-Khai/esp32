export function formatNumber(
    value,
    { locale = 'en-US', minimumFractionDigits = 0, maximumFractionDigits = 1 } = {}
) {
    return toFiniteNumber(value).toLocaleString(locale, {
        minimumFractionDigits,
        maximumFractionDigits
    });
}

export function formatEnergy(value, options = {}) {
    return formatNumber(value, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
        ...options
    });
}

export function formatCompactNumber(value, { locale = 'en-US', maximumFractionDigits = 1 } = {}) {
    return new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits
    }).format(toFiniteNumber(value));
}

export function sumNumbers(values = []) {
    return values.reduce((total, value) => total + toFiniteNumber(value), 0);
}

function toFiniteNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}
