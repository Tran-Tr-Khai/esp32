const MONTH_OPTIONS = Object.freeze([
    { value: '01', label: 'Jan' },
    { value: '02', label: 'Feb' },
    { value: '03', label: 'Mar' },
    { value: '04', label: 'Apr' },
    { value: '05', label: 'May' },
    { value: '06', label: 'Jun' },
    { value: '07', label: 'Jul' },
    { value: '08', label: 'Aug' },
    { value: '09', label: 'Sep' },
    { value: '10', label: 'Oct' },
    { value: '11', label: 'Nov' },
    { value: '12', label: 'Dec' }
]);

export const MONTH_LABELS_LONG = Object.freeze([
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December'
]);

function padMonth(month) {
    const value = Number(month);
    if (!Number.isFinite(value) || value < 1 || value > 12) {
        return '';
    }

    return String(value).padStart(2, '0');
}

export function getCurrentYearMonthParts(date = new Date()) {
    return {
        year: date.getFullYear(),
        month: padMonth(date.getMonth() + 1)
    };
}

export function populateMonthSelect(select, selectedMonth, { includePlaceholder = false, monthLabels = null } = {}) {
    if (!select) {
        return;
    }

    const normalizedMonth = padMonth(selectedMonth) || '01';
    select.innerHTML = '';

    if (includePlaceholder) {
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Month';
        select.appendChild(placeholder);
    }

    MONTH_OPTIONS.forEach((item) => {
        const option = document.createElement('option');
        option.value = item.value;
        const customLabel = Array.isArray(monthLabels) ? monthLabels[Number(item.value) - 1] : '';
        option.textContent = customLabel ? `${customLabel}` : `${item.value} - ${item.label}`;
        if (item.value === normalizedMonth) {
            option.selected = true;
        }
        select.appendChild(option);
    });

    select.value = normalizedMonth;
}

export function populateYearSelect(select, selectedYear, { startYear, endYear } = {}) {
    if (!select) {
        return;
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const fromYear = Number.isFinite(Number(startYear)) ? Number(startYear) : currentYear - 3;
    const toYear = Number.isFinite(Number(endYear)) ? Number(endYear) : currentYear + 1;
    const normalizedYear = Number(selectedYear) || currentYear;

    select.innerHTML = '';

    for (let year = fromYear; year <= toYear; year += 1) {
        const option = document.createElement('option');
        option.value = String(year);
        option.textContent = String(year);
        if (year === normalizedYear) {
            option.selected = true;
        }
        select.appendChild(option);
    }

    select.value = String(normalizedYear);
}

export function buildYearMonthKey(year, month) {
    const normalizedYear = Number(year);
    const normalizedMonth = padMonth(month);
    if (!Number.isFinite(normalizedYear) || !normalizedMonth) {
        return '';
    }

    return `${normalizedYear}-${normalizedMonth}`;
}

export function syncDateToYearMonth(dateInput, year, month, fallbackDateKey = '') {
    if (!dateInput) {
        return fallbackDateKey;
    }

    const yearValue = Number(year);
    const monthValue = Number(month);
    if (!Number.isFinite(yearValue) || !Number.isFinite(monthValue)) {
        return dateInput.value || fallbackDateKey;
    }

    const currentDay = Number(String(dateInput.value || fallbackDateKey || '').split('-')[2] || 1);
    const lastDay = new Date(yearValue, monthValue, 0).getDate();
    const day = Math.min(Math.max(currentDay, 1), lastDay);
    const nextDate = [
        yearValue,
        padMonth(monthValue),
        String(day).padStart(2, '0')
    ].join('-');

    dateInput.value = nextDate;
    dateInput.max = new Date().toISOString().slice(0, 10);
    return nextDate;
}
