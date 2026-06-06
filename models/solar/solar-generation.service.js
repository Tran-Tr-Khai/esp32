const SOLAR_SOURCE = Object.freeze({ scope: 'solarGeneration' });

function roundEnergy(value) {
    return Math.round((Number(value) || 0) * 1000) / 1000;
}

function sumValues(values) {
    return values.reduce((total, value) => total + (Number(value) || 0), 0);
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

    const generation = values.map(roundEnergy);

    return {
        period: { type: 'today', date },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: roundEnergy(sumValues(generation)),
        labels,
        series: [{ key: 'generation', label: 'Generation', type: 'line', values: generation }]
    };
}

export function buildMonthGenerationContract({ yearMonth, rows }) {
    const [year, month] = String(yearMonth).split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1));
    const values = Array(daysInMonth).fill(0);

    (rows || []).forEach((row) => {
        const day = getRecordDay(row.record_date);
        if (day >= 1 && day <= daysInMonth) {
            values[day - 1] += Number(row.inverter_production_kwh) || 0;
        }
    });

    const generation = values.map(roundEnergy);

    return {
        period: { type: 'month', yearMonth },
        source: SOLAR_SOURCE,
        unit: 'kWh',
        total: roundEnergy(sumValues(generation)),
        labels,
        series: [{ key: 'generation', label: 'Generation', type: 'bar', values: generation }]
    };
}

export async function getSolarGenerationToday({
    date = toLocalDateKey(),
    hourlyGenerationProvider
} = {}) {
    const loadHourlyGeneration = requireProvider(hourlyGenerationProvider, 'hourlyGeneration');
    const rows = await loadHourlyGeneration(date);
    return buildTodayGenerationContract({ date, rows });
}

export async function getSolarGenerationMonth({
    yearMonth = toYearMonthKey(),
    dailyMetricsForMonthProvider
} = {}) {
    const loadDailyMetricsForMonth = requireProvider(
        dailyMetricsForMonthProvider,
        'dailyMetricsForMonth'
    );
    const [year, month] = String(yearMonth).split('-').map(Number);
    const rows = await loadDailyMetricsForMonth(year, month);
    return buildMonthGenerationContract({ yearMonth, rows });
}
