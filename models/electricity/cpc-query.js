export const CPC_TABLE = 'cpc.energy_readings';
export const CPC_ENERGY_SCALE = 4000;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

function parseDate(value, fieldName = 'date') {
    const text = String(value ?? '').trim();
    const match = text.match(DATE_PATTERN);
    if (!match) throw new Error(`Invalid ${fieldName}`);

    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (date.toISOString().slice(0, 10) !== text) throw new Error(`Invalid ${fieldName}`);
    return text;
}

function parseTime(value, fieldName = 'time') {
    const text = String(value ?? '').trim();
    const match = text.match(TIME_PATTERN);
    if (!match) throw new Error(`Invalid ${fieldName}`);

    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    const seconds = Number(match[3] ?? 0);
    if (hours > 23 || minutes > 59 || seconds > 59) throw new Error(`Invalid ${fieldName}`);

    return `${match[1]}:${match[2]}:${String(seconds).padStart(2, '0')}`;
}

function parseLocalDateTime(date, time) {
    const [year, month, day] = parseDate(date).split('-').map(Number);
    const [hour, minute, second] = parseTime(time).split(':').map(Number);
    return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
}

function formatLocalDateTime(value) {
    return value.toISOString().slice(0, 19).replace('T', ' ');
}

export function addLocalDays(date, days) {
    const [year, month, day] = parseDate(date).split('-').map(Number);
    const value = new Date(Date.UTC(year, month - 1, day));
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
}

export function buildCpcDateRange(fromDate, toDate) {
    const from = parseDate(fromDate, 'fromDate');
    const to = parseDate(toDate, 'toDate');
    if (from > to) throw new Error('Invalid date range');

    return {
        from: `${from} 00:00:00`,
        to: `${addLocalDays(to, 1)} 00:00:00`
    };
}

export function buildCpcDateTimeRange(dateFrom, dateTo, timeFrom = '00:00', timeTo = '23:59') {
    const fromDateValue = parseDate(dateFrom, 'dateFrom');
    const toDateValue = parseDate(dateTo, 'dateTo');
    const from = parseLocalDateTime(fromDateValue, timeFrom);
    const to = parseLocalDateTime(toDateValue, timeTo);
    to.setUTCMinutes(to.getUTCMinutes() + 1);

    if (from >= to) throw new Error('Invalid date/time range');
    return { from: formatLocalDateTime(from), to: formatLocalDateTime(to) };
}

export function buildCpcMonthRange(yearMonth) {
    const match = String(yearMonth ?? '').match(/^(\d{4})-(\d{2})$/);
    if (!match) throw new Error('Invalid yearMonth');

    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month < 1 || month > 12) throw new Error('Invalid yearMonth');

    const monthStart = `${match[1]}-${match[2]}-01`;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const endDate = `${match[1]}-${match[2]}-${String(lastDay).padStart(2, '0')}`;
    return { monthStart, monthEnd: endDate, range: buildCpcDateRange(monthStart, endDate) };
}

export function normalizeExcludeDates(excludeDates) {
    if (!Array.isArray(excludeDates)) return [];
    return excludeDates.filter(Boolean).map((date) => parseDate(date, 'excludeDate'));
}

function averageSql(columns) {
    const values = columns.map((column) => `r.${column}`);
    const sum = values.map((value) => `COALESCE(${value}, 0)`).join(' + ');
    const count = values.map((value) => `(${value} IS NOT NULL)::int`).join(' + ');
    return `((${sum}) / NULLIF(${count}, 0))`;
}

const PARAMETER_EXPRESSIONS = Object.freeze({
    power_total: 'r.power_total',
    power_A: '(r.voltage_a * r.current_a * r.power_factor_a / 1000)',
    power_B: '(r.voltage_b * r.current_b * r.power_factor_b / 1000)',
    power_C: '(r.voltage_c * r.current_c * r.power_factor_c / 1000)',
    current_A: 'r.current_a',
    current_B: 'r.current_b',
    current_C: 'r.current_c',
    current_avg: averageSql(['current_a', 'current_b', 'current_c']),
    voltage_AN: 'r.voltage_a',
    voltage_BN: 'r.voltage_b',
    voltage_CN: 'r.voltage_c',
    voltage_LN_avg: averageSql(['voltage_a', 'voltage_b', 'voltage_c']),
    power_factor: averageSql(['power_factor_a', 'power_factor_b', 'power_factor_c']),
    energy_kWh: 'r.energy_kwh',
    energy_bt: 'r.energy_bt',
    energy_cd: 'r.energy_cd',
    energy_td: 'r.energy_td'
});

export const CPC_ENERGY_EXPRESSIONS = Object.freeze({
    energy_kWh: 'r.energy_kwh',
    energy_bt: 'r.energy_bt',
    energy_cd: 'r.energy_cd',
    energy_td: 'r.energy_td'
});

export const CPC_PARAMS = Object.freeze([
    { key: 'energy_kWh', label: 'Energy [kWh]', unit: 'kWh' },
    { key: 'energy_bt', label: 'Energy (Normal) [kWh]', unit: 'kWh' },
    { key: 'energy_cd', label: 'Energy (Rush Hour) [kWh]', unit: 'kWh' },
    { key: 'energy_td', label: 'Energy (Off-Peak) [kWh]', unit: 'kWh' },
    { key: 'voltage_LN_avg', label: 'Voltage (LN avg) [V]', unit: 'V' },
    { key: 'voltage_AN', label: 'Voltage (AN) [V]', unit: 'V' },
    { key: 'voltage_BN', label: 'Voltage (BN) [V]', unit: 'V' },
    { key: 'voltage_CN', label: 'Voltage (CN) [V]', unit: 'V' },
    { key: 'power_total', label: 'Power (total) [kW]', unit: 'kW' },
    { key: 'power_A', label: 'Power (A) [kW]', unit: 'kW' },
    { key: 'power_B', label: 'Power (B) [kW]', unit: 'kW' },
    { key: 'power_C', label: 'Power (C) [kW]', unit: 'kW' },
    { key: 'current_avg', label: 'Current (avg) [A]', unit: 'A' },
    { key: 'current_A', label: 'Current (A) [A]', unit: 'A' },
    { key: 'current_B', label: 'Current (B) [A]', unit: 'A' },
    { key: 'current_C', label: 'Current (C) [A]', unit: 'A' },
    { key: 'power_factor', label: 'Power Factor', unit: '' }
]);

export function getCpcParameterExpression(parameter) {
    return PARAMETER_EXPRESSIONS[parameter] || null;
}

export function getCpcEnergyExpression(parameter) {
    return CPC_ENERGY_EXPRESSIONS[parameter] || null;
}

export function cpcTimestampSql(alias = 'r') {
    return `to_char(${alias}.recorded_at, 'YYYY-MM-DD"T"HH24:MI:SS') || '+07:00'`;
}

export function completeHourlySeries(rows) {
    const values = new Map(rows.map((row) => [Number(row.hour), Number(row.value) || 0]));
    return Array.from({ length: 24 }, (_, hour) => ({
        hour,
        value: values.get(hour) ?? 0
    }));
}

export function toNumber(value) {
    return value === null || value === undefined ? 0 : Number(value);
}
