const SOLAR_SOURCE = Object.freeze({ scope: 'solarGeneration' });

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

export function toLocalDateKey(now = new Date()) {
    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')
    ].join('-');
}

export function toYearMonthKey(now = new Date()) {
    return toLocalDateKey(now).slice(0, 7);
}

export function buildTodayGenerationContract({ date, rows }) {
    const labels = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
    const values = Array(labels.length).fill(0);

    (rows || []).forEach((row) => {
        const hour = Number(row.hour);
        if (hour >= 0 && hour < labels.length) {
            values[hour] += Number(row.generation_kwh) || 0;
        }
    });

    const generation = values.map(roundGeneration);

    return {
        period: { type: 'today', date },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: roundGeneration(sumValues(generation)),
        labels,
        series: [{ key: 'generation', label: 'Generation', type: 'line', values: generation }]
    };
}

export function buildMonthGenerationContract({ yearMonth, rows }) {
    const { year, month } = parseYearMonth(yearMonth);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1));
    const values = Array(daysInMonth).fill(0);

    (rows || []).forEach((row) => {
        const day = getRecordDay(row.record_date);
        if (day >= 1 && day <= daysInMonth) {
            values[day - 1] += Number(row.inverter_production_kwh) || 0;
        }
    });

    const generation = values.map(roundGeneration);

    return {
        period: { type: 'month', yearMonth },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: roundGeneration(sumValues(generation)),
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

export function buildDailyMetricsResponse(data) {
    if (!data) return null;

    const meterProd = Number(data.meter_production_kwh || 0);
    const evnExport = Number(data.evn_export_kwh || 0);
    const evnImport = Number(data.evn_import_kwh || 0);
    const selfConsumption = meterProd - evnExport;
    const totalDemand = selfConsumption + evnImport;

    return {
        ...data,
        self_consumption_kwh: roundEnergy(selfConsumption),
        self_sufficiency_pct: roundEnergy(
            totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0
        ),
        total_demand_kwh: roundEnergy(totalDemand)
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
    const meterProd = Number(data[`${fieldPrefix}meter_kwh`] || 0);
    const evnExport = Number(data[`${fieldPrefix}evn_export`] || 0);
    const evnImport = Number(data[`${fieldPrefix}evn_import`] || 0);
    const selfConsumption = meterProd - evnExport;
    const totalDemand = selfConsumption + evnImport;

    return {
        ...data,
        self_consumption_kwh: roundEnergy(selfConsumption),
        self_sufficiency_pct: roundEnergy(
            totalDemand > 0 ? (selfConsumption / totalDemand) * 100 : 0
        ),
        total_demand_kwh: roundEnergy(totalDemand),
        evn_export_kwh: roundEnergy(evnExport)
    };
}

export function buildSolarBarChartResponse({ mode, labels, rows }) {
    const solarUsed = rows.map(row =>
        row.meter_production_kwh == null || row.evn_export_kwh == null
            ? null
            : Math.max(0, roundEnergy(row.meter_production_kwh - row.evn_export_kwh))
    );
    const surplus = rows.map(row => row.evn_export_kwh == null ? null : roundEnergy(row.evn_export_kwh));
    const solarTotal = solarUsed.map((used, index) =>
        used == null ? null : roundEnergy(used + surplus[index])
    );

    return { success: true, mode, labels, solarUsed, surplus, solarTotal };
}

export function buildFiveMinuteChartResponse(rows) {
    const labels = (rows || []).map(
        (row) => row.time_label || formatTimeLabel(row.record_datetime)
    );
    const solar = (rows || []).map((row) => wattsToKilowatts(row.solar_power_w));
    const total = (rows || []).map((row) => wattsToKilowatts(row.total_power_w));
    const evn = total.map((value, index) =>
        value == null || solar[index] == null ? null : roundPower(value - solar[index]));

    return { success: true, labels, total, solar, evn };
}
