export function isValidDateKey(value) {
    const dateKey = String(value || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;

    const date = new Date(`${dateKey}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === dateKey;
}
