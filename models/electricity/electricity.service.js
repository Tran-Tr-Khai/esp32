const COMPANY_STATION_NUMBERS = Object.freeze(['1', '2']);
const COMPANY_POWER_METER_IDS = Object.freeze(['PM0018', 'PM0019', 'PM0020', 'PM0021']);
const ELECTRICITY_SOURCE = Object.freeze({ scope: 'companyElectricity' });

function createEmptyTimeFrameSeries(length) {
    return {
        offPeak: Array(length).fill(0),
        normal: Array(length).fill(0),
        rushHour: Array(length).fill(0)
    };
}

function roundEnergy(value) {
    return Math.round((Number(value) || 0) * 1000) / 1000;
}

function sumValues(values) {
    return values.reduce((total, value) => total + (Number(value) || 0), 0);
}

export function normalizeLocation(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
}

export function resolveCompanyElectricityStations(
    locations,
    stationNumbers = COMPANY_STATION_NUMBERS
) {
    const list = Array.isArray(locations) ? locations : [];
    const stations = stationNumbers.map((number) =>
        list.find((location) => {
            const normalized = normalizeLocation(location);
            return normalized.includes('electricstation') && normalized.endsWith(String(number));
        })
    );

    if (stations.some((station) => !station)) {
        throw new Error('Electric Station 1 or Electric Station 2 was not found');
    }

    return stations;
}

export function classifyTimeFrame(value) {
    const timeFrame = String(value || '').toLowerCase();
    if (timeFrame.includes('off')) {
        return 'offPeak';
    }
    if (timeFrame.includes('rush')) {
        return 'rushHour';
    }
    return 'normal';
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

export function getPreviousDateKey(dateKey) {
    const [year, month, day] = String(dateKey).split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() - 1);
    return toLocalDateKey(date);
}

function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

export function buildTodayConsumptionContract({ date, compareDate, currentRows, compareRows }) {
    const labels = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, '0')}:00`);
    const current = createEmptyTimeFrameSeries(labels.length);
    const compare = Array(labels.length).fill(0);

    (currentRows || []).forEach((row) => {
        const hour = Number(row.hour);
        if (hour >= 0 && hour < labels.length) {
            current[classifyTimeFrame(row.timeFrame)][hour] += Number(row.kwh) || 0;
        }
    });

    (compareRows || []).forEach((row) => {
        const hour = Number(row.hour);
        if (hour >= 0 && hour < labels.length) {
            compare[hour] += Number(row.kwh) || 0;
        }
    });

    const offPeak = current.offPeak.map(roundEnergy);
    const normal = current.normal.map(roundEnergy);
    const rushHour = current.rushHour.map(roundEnergy);
    const yesterday = compare.map(roundEnergy);

    return {
        period: { type: 'today', date, compareDate },
        source: ELECTRICITY_SOURCE,
        unit: 'kWh',
        total: roundEnergy(sumValues(offPeak) + sumValues(normal) + sumValues(rushHour)),
        labels,
        series: [
            { key: 'offPeak', label: 'Off-peak', type: 'bar', values: offPeak },
            { key: 'normal', label: 'Normal', type: 'bar', values: normal },
            { key: 'rushHour', label: 'Rush Hour', type: 'bar', values: rushHour },
            { key: 'yesterday', label: 'Yesterday', type: 'line', values: yesterday }
        ]
    };
}

export function buildMonthConsumptionContract({
    yearMonth,
    rows,
    hasData = rows?.length > 0,
    dataStatus = hasData ? 'complete' : 'empty',
    missingSources = []
}) {
    const [year, month] = String(yearMonth).split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1));
    const values = createEmptyTimeFrameSeries(daysInMonth);
    const actualValues = createEmptyTimeFrameSeries(daysInMonth);
    const estimatedValues = createEmptyTimeFrameSeries(daysInMonth);
    const estimatedIntervals = Array(daysInMonth).fill(0);
    const missingIntervals = Array(daysInMonth).fill(0);

    (rows || []).forEach((row) => {
        const rowDate = String(row.date || '');
        const day = Number(rowDate.slice(-2));
        if (rowDate.startsWith(`${yearMonth}-`) && day >= 1 && day <= daysInMonth) {
            const timeFrame = classifyTimeFrame(row.timeFrame);
            const index = day - 1;
            const kwh = Number(row.kwh) || 0;
            const estimatedKwh = Number(row.estimatedKwh);
            const actualKwh = Number(row.actualKwh);
            const normalizedEstimated = Number.isFinite(estimatedKwh)
                ? estimatedKwh
                : String(row.quality || '').toUpperCase() === 'ESTIMATED'
                  ? kwh
                  : 0;
            const normalizedActual = Number.isFinite(actualKwh)
                ? actualKwh
                : Math.max(0, kwh - normalizedEstimated);

            values[timeFrame][index] += kwh;
            actualValues[timeFrame][index] += normalizedActual;
            estimatedValues[timeFrame][index] += normalizedEstimated;
            estimatedIntervals[index] += Number(row.estimatedIntervals) || 0;
            missingIntervals[index] += Number(row.missingIntervals) || 0;
        }
    });

    const offPeak = values.offPeak.map(roundEnergy);
    const normal = values.normal.map(roundEnergy);
    const rushHour = values.rushHour.map(roundEnergy);
    const actual = labels.map((_, index) =>
        roundEnergy(
            actualValues.offPeak[index] + actualValues.normal[index] + actualValues.rushHour[index]
        )
    );
    const estimated = labels.map((_, index) =>
        roundEnergy(
            estimatedValues.offPeak[index] +
                estimatedValues.normal[index] +
                estimatedValues.rushHour[index]
        )
    );
    const missing = missingIntervals.map((value) => Number(value) || 0);
    const interpolated = estimatedIntervals.map((value) => Number(value) || 0);
    const dailyTotals = labels.map((_, index) => offPeak[index] + normal[index] + rushHour[index]);
    const activeTotals = dailyTotals.filter((value) => value > 0);
    const average = activeTotals.length ? sumValues(activeTotals) / activeTotals.length : 0;

    return {
        period: { type: 'month', yearMonth },
        source: ELECTRICITY_SOURCE,
        unit: 'kWh',
        hasData: Boolean(hasData),
        dataStatus,
        missingSources,
        total: hasData ? roundEnergy(sumValues(dailyTotals)) : null,
        labels,
        quality: {
            actualValues: actual,
            estimatedValues: estimated,
            estimatedIntervals: interpolated,
            missingIntervals: missing
        },
        series: [
            { key: 'offPeak', label: 'Off-peak', type: 'bar', values: offPeak },
            { key: 'normal', label: 'Normal', type: 'bar', values: normal },
            { key: 'rushHour', label: 'Rush Hour', type: 'bar', values: rushHour },
            {
                key: 'average',
                label: 'Average',
                type: 'line',
                values: Array(daysInMonth).fill(roundEnergy(average))
            }
        ]
    };
}

export async function getCompanyElectricityStations({ locationsProvider } = {}) {
    const loadLocations = requireProvider(locationsProvider, 'locations');
    return resolveCompanyElectricityStations(await loadLocations());
}

export async function getCompanyElectricityConsumptionToday({
    date = toLocalDateKey(),
    compareDate = getPreviousDateKey(date),
    locationsProvider,
    hourlyBreakdownProvider
} = {}) {
    const loadHourlyBreakdown = requireProvider(hourlyBreakdownProvider, 'hourlyBreakdown');
    const stations = await getCompanyElectricityStations({ locationsProvider });
    const responses = await Promise.all(
        stations.map((station) =>
            loadHourlyBreakdown(station, date, compareDate, COMPANY_POWER_METER_IDS)
        )
    );

    return buildTodayConsumptionContract({
        date,
        compareDate,
        currentRows: responses.flatMap((response) => response.current || []),
        compareRows: responses.flatMap((response) => response.compare || [])
    });
}

export async function getCompanyElectricityConsumptionMonth({
    yearMonth = toYearMonthKey(),
    locationsProvider,
    monthDailyBreakdownProvider
} = {}) {
    const loadMonthDailyBreakdown = requireProvider(
        monthDailyBreakdownProvider,
        'monthDailyBreakdown'
    );
    const stations = await getCompanyElectricityStations({ locationsProvider });
    const responses = await Promise.all(
        stations.map((station) =>
            loadMonthDailyBreakdown(station, yearMonth, COMPANY_POWER_METER_IDS)
        )
    );

    const missingSources = stations.filter((_, index) => responses[index].length === 0);
    const dataStatus = missingSources.length === 0
        ? 'complete'
        : missingSources.length === stations.length ? 'empty' : 'incomplete';

    return buildMonthConsumptionContract({
        yearMonth,
        rows: dataStatus === 'complete' ? responses.flat() : [],
        hasData: dataStatus === 'complete',
        dataStatus,
        missingSources: dataStatus === 'incomplete' ? missingSources : []
    });
}
