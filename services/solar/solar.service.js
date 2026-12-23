import { todayInVietnam } from '../../utils/postgres.js';

const SOLAR_SOURCE = Object.freeze({ scope: 'solarGeneration' });
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

function round(value, digits) {
    const factor = 10 ** digits;
    return Math.round((Number(value) || 0) * factor) / factor;
}

function roundEnergy(value) {
    return round(value, 2);
}

function roundGeneration(value) {
    return round(value, 3);
}

function roundPower(value) {
    return round(value, 1);
}

function sumValues(values) {
    return (values || []).reduce((total, value) => total + (Number(value) || 0), 0);
}

function finiteNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function calculateEnergyBalance({ meterProduction, evnExport, evnImport }) {
    const meter = finiteNumber(meterProduction);
    const exported = finiteNumber(evnExport);
    const imported = finiteNumber(evnImport);
    if (meter === null || exported === null || imported === null) {
        return {
            meterProduction: meter,
            evnExport: exported,
            evnImport: imported,
            selfConsumption: null,
            totalDemand: null,
            selfSufficiencyPct: null,
            excessExport: null,
            quality: 'missing'
        };
    }

    const selfConsumption = Math.max(meter - exported, 0);
    const totalDemand = selfConsumption + imported;
    const excessExport = Math.max(exported - meter, 0);
    return {
        meterProduction: meter,
        evnExport: exported,
        evnImport: imported,
        selfConsumption,
        totalDemand,
        selfSufficiencyPct: totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0,
        excessExport,
        quality: excessExport > 0 ? 'anomaly' : 'actual'
    };
}

function wattsToKilowatts(value) {
    if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) return null;
    return roundPower(Number(value) / 1000);
}

function formatTimeLabel(value) {
    if (value === null || value === undefined || value === '') {
        return '';
    }

    const match = String(value || '').match(/(\d{2}):(\d{2})/);
    if (match) return `${match[1]}:${match[2]}`;

    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) {
        return date.toLocaleTimeString('en-GB', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
    }

    return String(value);
}

function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

function getRecordDay(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value.getUTCDate();
    }

    const match = String(value || '').match(/^\d{4}-\d{2}-(\d{2})/);
    return match ? Number(match[1]) : NaN;
}

function parseYearMonth(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})$/);
    const year = Number(match?.[1]);
    const month = Number(match?.[2]);

    if (!Number.isInteger(year) || year < 2000 || year > 2100 || month < 1 || month > 12) {
        throw new Error('Invalid yearMonth');
    }

    return { year, month };
}

export function toLocalDateKey(now = null) {
    if (!now) return todayInVietnam();
    const vietnamTime = new Date(now.getTime() + VIETNAM_OFFSET_MS);
    return [
        vietnamTime.getUTCFullYear(),
        String(vietnamTime.getUTCMonth() + 1).padStart(2, '0'),
        String(vietnamTime.getUTCDate()).padStart(2, '0')
    ].join('-');
}

export function toYearMonthKey(now = new Date()) {
    return toLocalDateKey(now).slice(0, 7);
}

export function buildTodayGenerationContract({ date, rows }) {
    const labels = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
    const values = Array(labels.length).fill(null);
    let validSamples = 0;

    (rows || []).forEach((row) => {
        const hour = Number(row.hour);
        const generation = finiteNumber(row.generation_kwh);
        const rowValidSamples = Number(row.valid_samples) || (generation === null ? 0 : 12);
        validSamples += rowValidSamples;
        if (hour >= 0 && hour < labels.length && rowValidSamples > 0 && generation !== null) {
            values[hour] = (values[hour] ?? 0) + generation;
        }
    });

    const generation = values.map((value) => value === null ? null : roundGeneration(value));
    const presentHours = generation.filter((value) => value !== null).length;
    const today = toLocalDateKey();
    const currentHour = new Date(Date.now() + VIETNAM_OFFSET_MS).getUTCHours();
    const eligibleHours = date < today ? 24 : date === today ? currentHour : 0;

    return {
        period: { type: 'today', date },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: presentHours ? roundGeneration(sumValues(generation)) : null,
        coverage: {
            expectedHours: 24,
            presentHours,
            missingHours: Math.max(eligibleHours - presentHours, 0),
            pendingHours: Math.max(24 - eligibleHours, 0),
            expectedSamples: 288,
            presentSamples: validSamples,
            missingSamples: Math.max(288 - validSamples, 0)
        },
        labels,
        series: [{ key: 'generation', label: 'Generation', type: 'line', values: generation }]
    };
}

export function buildMonthGenerationContract({ yearMonth, rows }) {
    const { year, month } = parseYearMonth(yearMonth);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1));
    const values = Array(daysInMonth).fill(null);

    (rows || []).forEach((row) => {
        const day = getRecordDay(row.record_date);
        const generation = finiteNumber(row.inverter_production_kwh);
        if (day >= 1 && day <= daysInMonth && generation !== null) {
            values[day - 1] = (values[day - 1] ?? 0) + generation;
        }
    });

    const generation = values.map((value) => value === null ? null : roundGeneration(value));
    const presentDays = generation.filter((value) => value !== null).length;
    const today = toLocalDateKey();
    const currentYearMonth = today.slice(0, 7);
    const eligibleDays = yearMonth < currentYearMonth
        ? daysInMonth
        : yearMonth === currentYearMonth
            ? Number(today.slice(8, 10)) - 1
            : 0;

    return {
        period: { type: 'month', yearMonth },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: presentDays ? roundGeneration(sumValues(generation)) : null,
        coverage: {
            expectedDays: daysInMonth,
            presentDays,
            missingDays: Math.max(eligibleDays - presentDays, 0),
            pendingDays: Math.max(daysInMonth - eligibleDays, 0)
        },
        labels,
        series: [{ key: 'generation', label: 'Generation', type: 'bar', values: generation }]
    };
}

export async function getSolarGenerationToday({
    date = toLocalDateKey(),
    hourlyGenerationProvider
} = {}) {
    const loadHourlyGeneration = requireProvider(hourlyGenerationProvider, 'hourlyGeneration');
    return buildTodayGenerationContract({ date, rows: await loadHourlyGeneration(date) });
}

export async function getSolarGenerationMonth({
    yearMonth = toYearMonthKey(),
    dailyMetricsForMonthProvider
} = {}) {
    const loadDailyMetricsForMonth = requireProvider(
        dailyMetricsForMonthProvider,
        'dailyMetricsForMonth'
    );
    const { year, month } = parseYearMonth(yearMonth);
    const rows = await loadDailyMetricsForMonth(year, month);
    return buildMonthGenerationContract({ yearMonth, rows });
}

export function buildLatestPowerResponse(row) {
    if (!row) {
        return { success: false, data: null };
    }

    const solar = wattsToKilowatts(row.solar_power_w);
    const total = wattsToKilowatts(row.total_power_w);

    return {
        success: true,
        data: {
            total,
            solar,
            evn: total == null || solar == null ? null : roundPower(total - solar),
            time_label: row.time_label || formatTimeLabel(row.record_datetime)
        }
    };
}

export async function getSolarLatestPower({ latestPowerProvider } = {}) {
    const loadLatestPower = requireProvider(latestPowerProvider, 'latestPower');
    return buildLatestPowerResponse(await loadLatestPower());
}

export async function getSolarDailyKpi({ date, dailyMetricsProvider } = {}) {
    const loadDailyMetrics = requireProvider(dailyMetricsProvider, 'dailyMetrics');
    const data = await loadDailyMetrics(date);
    if (data?.meter_production_kwh == null || data.evn_export_kwh == null) {
        return { success: false, message: 'No data for this date', data: null };
    }
    return { success: true, data: buildDailyMetricsResponse(data) };
}

export async function getSolarMonthlyKpi({ year, month, monthlySummaryProvider } = {}) {
    const loadMonthlySummary = requireProvider(monthlySummaryProvider, 'monthlySummary');
    const data = await loadMonthlySummary(year, month);
    if (data?.total_meter_kwh == null || data.total_evn_export == null) {
        return { success: false, message: 'No data for this month', data: null };
    }
    return { success: true, data: buildMonthlySummaryResponse(data) };
}

export async function getSolarYearlyKpi({ year, yearlySummaryProvider } = {}) {
    const loadYearlySummary = requireProvider(yearlySummaryProvider, 'yearlySummary');
    const data = await loadYearlySummary(year);
    if (data?.total_meter_kwh == null || data.total_evn_export == null) {
        return { success: false, message: 'No data for this year', data: null };
    }
    return { success: true, data: buildYearlySummaryResponse(data) };
}

export async function getSolarProductionChart({
    mode,
    year,
    month,
    monthlyMetricsForYearProvider,
    dailyMetricsForMonthProvider
} = {}) {
    if (mode === 'monthly') {
        const loadMonthlyMetrics = requireProvider(monthlyMetricsForYearProvider, 'monthlyMetricsForYear');
        const rows = await loadMonthlyMetrics(year);
        const labels = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        const rowsByMonth = new Map(rows.map((row) => [Number(row.month), row]));
        const monthlyRows = labels.map((_, index) => rowsByMonth.get(index + 1) || {
            month: index + 1,
            meter_production_kwh: null,
            evn_export_kwh: null
        });
        return buildSolarBarChartResponse({ mode, labels, rows: monthlyRows });
    }

    const loadDailyMetrics = requireProvider(dailyMetricsForMonthProvider, 'dailyMetricsForMonth');
    const rows = await loadDailyMetrics(year, month);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const rowsByDay = new Map(rows.map((row) => {
        const recordDate = row.record_date instanceof Date
            ? row.record_date.toISOString().slice(0, 10)
            : String(row.record_date).slice(0, 10);
        return [Number(recordDate.slice(8, 10)), row];
    }));
    const dailyRows = Array.from({ length: daysInMonth }, (_, index) => rowsByDay.get(index + 1) || {
        record_date: `${year}-${String(month).padStart(2, '0')}-${String(index + 1).padStart(2, '0')}`,
        meter_production_kwh: null,
        evn_export_kwh: null
    });
    return buildSolarBarChartResponse({
        mode: 'daily',
        labels: dailyRows.map((_, index) => String(index + 1)),
        rows: dailyRows
    });
}

export function buildDailyMetricsResponse(data) {
    if (!data) return null;
    const balance = calculateEnergyBalance({
        meterProduction: data.meter_production_kwh,
        evnExport: data.evn_export_kwh,
        evnImport: data.evn_import_kwh
    });

    return {
        ...data,
        self_consumption_kwh: balance.selfConsumption === null ? null : roundEnergy(balance.selfConsumption),
        self_sufficiency_pct: balance.selfSufficiencyPct === null ? null : roundEnergy(balance.selfSufficiencyPct),
        total_demand_kwh: balance.totalDemand === null ? null : roundEnergy(balance.totalDemand),
        excess_export_kwh: balance.excessExport === null ? null : roundEnergy(balance.excessExport),
        data_quality: balance.quality
    };
}

export function buildMonthlySummaryResponse(data) {
    if (!data) return null;
    return buildSummaryResponse(data, 'total_');
}

export function buildYearlySummaryResponse(data) {
    if (!data) return null;
    return buildSummaryResponse(data, 'total_');
}

function buildSummaryResponse(data, fieldPrefix) {
    const balance = calculateEnergyBalance({
        meterProduction: data[`${fieldPrefix}meter_kwh`],
        evnExport: data[`${fieldPrefix}evn_export`],
        evnImport: data[`${fieldPrefix}evn_import`]
    });

    return {
        ...data,
        self_consumption_kwh: balance.selfConsumption === null ? null : roundEnergy(balance.selfConsumption),
        self_sufficiency_pct: balance.selfSufficiencyPct === null ? null : roundEnergy(balance.selfSufficiencyPct),
        total_demand_kwh: balance.totalDemand === null ? null : roundEnergy(balance.totalDemand),
        evn_export_kwh: balance.evnExport === null ? null : roundEnergy(balance.evnExport),
        excess_export_kwh: balance.excessExport === null ? null : roundEnergy(balance.excessExport),
        data_quality: balance.quality
    };
}

export function buildSolarBarChartResponse({ mode, labels, rows }) {
    const balances = (rows || []).map((row) => calculateEnergyBalance({
        meterProduction: row.meter_production_kwh,
        evnExport: row.evn_export_kwh,
        evnImport: row.evn_import_kwh ?? 0
    }));
    const solarUsed = balances.map((balance) =>
        balance.selfConsumption === null ? null : roundEnergy(balance.selfConsumption));
    const surplus = balances.map((balance) =>
        balance.evnExport === null ? null : roundEnergy(balance.evnExport));
    const solarTotal = balances.map((balance) =>
        balance.meterProduction === null ? null : roundEnergy(balance.meterProduction));

    return {
        success: true,
        mode,
        labels,
        solarUsed,
        surplus,
        solarTotal,
        excessExport: balances.map((balance) => balance.excessExport === null ? null : roundEnergy(balance.excessExport)),
        quality: balances.map((balance) => balance.quality)
    };
}

export function buildFiveMinuteChartResponse(rows, date = null) {
    const normalizedRows = rows || [];
    const chartRows = date
        ? (() => {
            const byTime = new Map(normalizedRows.map((row) => [
                row.time_label || formatTimeLabel(row.record_datetime),
                row
            ]));
            return Array.from({ length: 288 }, (_, index) => {
                const hour = String(Math.floor(index / 12)).padStart(2, '0');
                const minute = String((index % 12) * 5).padStart(2, '0');
                const label = `${hour}:${minute}`;
                return { time_label: label, ...(byTime.get(label) || {}) };
            });
        })()
        : normalizedRows;
    const labels = chartRows.map((row) => row.time_label || formatTimeLabel(row.record_datetime));
    const solar = chartRows.map((row) => wattsToKilowatts(row.solar_power_w));
    const total = chartRows.map((row) => wattsToKilowatts(row.total_power_w));
    const evn = total.map((value, index) =>
        value == null || solar[index] == null ? null : roundPower(value - solar[index]));

    return {
        success: true,
        labels,
        total,
        solar,
        evn,
        coverage: { expectedSamples: date ? 288 : chartRows.length, presentSamples: normalizedRows.length }
    };
}
