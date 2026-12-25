const dayMs = 86400000;

function utcDate(value) {
    return new Date(`${value}T00:00:00Z`);
}

function isoDate(value) {
    if (!Number.isFinite(value.getTime()) || value.getUTCFullYear() > 9999) return null;
    return value.toISOString().slice(0, 10);
}

function addDays(value, days) {
    return isoDate(new Date(utcDate(value).getTime() + days * dayMs));
}

/** Keep the original day of month and clamp dates that do not exist. */
export function dueDateFor(plan, occurrence) {
    const interval = Number(plan.frequency_interval);
    if (!Number.isSafeInteger(interval) || interval < 1 || !plan.first_due_date) return null;
    const unit = plan.frequency_unit;
    const step = Number(plan.frequency_interval) * occurrence;
    if (unit === 'day' || unit === 'week')
        return addDays(plan.first_due_date, step * (unit === 'week' ? 7 : 1));
    if (unit === 'month' || unit === 'year') {
        const anchor = utcDate(plan.first_due_date);
        const months = step * (unit === 'year' ? 12 : 1);
        const year = anchor.getUTCFullYear();
        const month = anchor.getUTCMonth() + months;
        const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
        return isoDate(new Date(Date.UTC(year, month, Math.min(anchor.getUTCDate(), lastDay))));
    }
    return null;
}

function wholeDayDifference(firstDate, targetDate) {
    return (utcDate(targetDate).getTime() - utcDate(firstDate).getTime()) / dayMs;
}

function monthDifference(firstDate, targetDate) {
    const first = utcDate(firstDate);
    const target = utcDate(targetDate);
    return (target.getUTCFullYear() - first.getUTCFullYear()) * 12 +
        target.getUTCMonth() - first.getUTCMonth();
}

function periodSize(plan) {
    const interval = Number(plan.frequency_interval);
    if (plan.frequency_unit === 'day') return { unit: 'day', size: interval };
    if (plan.frequency_unit === 'week') return { unit: 'day', size: interval * 7 };
    if (plan.frequency_unit === 'month') return { unit: 'month', size: interval };
    if (plan.frequency_unit === 'year') return { unit: 'month', size: interval * 12 };
    return null;
}

export function occurrenceIndexForDate(plan, targetDate) {
    if (!plan?.first_due_date || targetDate < plan.first_due_date) return null;
    const period = periodSize(plan);
    if (!period || !Number.isInteger(period.size) || period.size <= 0) return null;
    const difference =
        period.unit === 'day'
            ? wholeDayDifference(plan.first_due_date, targetDate)
            : monthDifference(plan.first_due_date, targetDate);
    if (!Number.isInteger(difference) || difference < 0 || difference % period.size !== 0)
        return null;
    const occurrence = difference / period.size;
    return dueDateFor(plan, occurrence) === targetDate ? occurrence : null;
}

export function firstOccurrenceIndexOnOrAfter(plan, targetDate) {
    if (!plan?.first_due_date || targetDate <= plan.first_due_date) return 0;
    const period = periodSize(plan);
    if (!period || !Number.isInteger(period.size) || period.size <= 0) return 0;
    const difference =
        period.unit === 'day'
            ? wholeDayDifference(plan.first_due_date, targetDate)
            : monthDifference(plan.first_due_date, targetDate);
    return Math.max(0, Math.ceil(difference / period.size));
}
