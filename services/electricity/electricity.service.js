import { todayInVietnam } from '../../utils/postgres.js';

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

export function toLocalDateKey(now = null) {
    if (!now) return todayInVietnam();
    const vietnamTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    return [
        vietnamTime.getUTCFullYear(),
        String(vietnamTime.getUTCMonth() + 1).padStart(2, '0'),
        String(vietnamTime.getUTCDate()).padStart(2, '0')
    ].join('-');
}

export function toYearMonthKey(now = new Date()) {
    return toLocalDateKey(now).slice(0, 7);
}

export function getPreviousDateKey(dateKey) {
    const [year, month, day] = String(dateKey).split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
}

function requireProvider(provider, name) {
    if (typeof provider !== 'function') {
        throw new Error(`${name} provider is required`);
    }
    return provider;
}

function getCompletedHourCount(date) {
    const today = toLocalDateKey();
    if (date < today) return 24;
    if (date > today) return 0;
    return new Date(Date.now() + 7 * 60 * 60 * 1000).getUTCHours();
}

function consumptionStatus(hasRows, missingSources, rows) {
    if (!hasRows) return 'empty';
    if (missingSources.length) return 'incomplete';
    return rows.some((row) => row.estimatedIntervals > 0) ? 'estimated' : 'complete';
}

function hasMeterCoverage(rows, expectedMeterCount, expectedHours) {
    if (expectedMeterCount <= 0) return false;
    const completedRows = rows.filter((row) => Number(row.hour) < expectedHours);
    if (expectedHours > 0 && completedRows.length === 0) return false;
    if (completedRows.some((row) =>
        Number(row.meterCount) !== expectedMeterCount || Number(row.missingIntervals) > 0
    )) return false;
    const observedHours = new Set(completedRows.map((row) => Number(row.hour)));
    for (let hour = 0; hour < expectedHours; hour += 1) {
        if (!observedHours.has(hour)) return false;
    }
    return true;
}

async function getExpectedMeterCounts(stations, devicesProvider) {
    const loadDevices = requireProvider(devicesProvider, 'devices');
    const companyMeterIds = new Set(COMPANY_POWER_METER_IDS);
    return Promise.all(stations.map(async (station) => {
        const devices = await loadDevices(station);
        const stationMeterIds = new Set(
            (Array.isArray(devices) ? devices : [])
                .map((device) => String(device.id ?? device.pm_id ?? ''))
                .filter((id) => companyMeterIds.has(id))
        );
        return stationMeterIds.size;
    }));
}

export function buildTodayConsumptionContract({
    date,
    compareDate,
    currentRows,
    compareRows,
    dataStatus = 'complete',
    missingSources = []
}) {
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
        hasData: dataStatus === 'complete' || dataStatus === 'estimated',
        dataStatus,
        missingSources,
        total: dataStatus === 'complete' || dataStatus === 'estimated'
            ? roundEnergy(sumValues(offPeak) + sumValues(normal) + sumValues(rushHour))
            : null,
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
    const longestEstimatedIntervalMinutes = Array(daysInMonth).fill(0);
    const missingIntervals = Array(daysInMonth).fill(0);
    const today = toLocalDateKey();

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
            longestEstimatedIntervalMinutes[index] = Math.max(
                longestEstimatedIntervalMinutes[index], Number(row.longestEstimatedIntervalMinutes) || 0
            );
            estimatedIntervals[index] += Number(row.estimatedIntervals) || 0;
            if (rowDate < today) {
                missingIntervals[index] += Number(row.missingIntervals) || 0;
            }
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
            longestEstimatedIntervalMinutes,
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
    devicesProvider,
    hourlyBreakdownProvider
} = {}) {
    const loadHourlyBreakdown = requireProvider(hourlyBreakdownProvider, 'hourlyBreakdown');
    const stations = await getCompanyElectricityStations({ locationsProvider });
    const expectedMeterCounts = await getExpectedMeterCounts(stations, devicesProvider);
    const responses = await Promise.all(
        stations.map((station) =>
            loadHourlyBreakdown(station, date, compareDate, COMPANY_POWER_METER_IDS)
        )
    );

    const incompleteStations = stations.filter((_, index) => {
        const response = responses[index];
        const currentRows = response.current || [];
        const compareRows = response.compare || [];
        return !hasMeterCoverage(currentRows, expectedMeterCounts[index], getCompletedHourCount(date))
            || !hasMeterCoverage(compareRows, expectedMeterCounts[index], getCompletedHourCount(compareDate));
    });
    const currentRows = responses.flatMap((response) => response.current || []);
    const compareRows = responses.flatMap((response) => response.compare || []);
    const dataStatus = consumptionStatus(
        currentRows.some((row) => row.meterCount > 0),
        incompleteStations,
        [...currentRows, ...compareRows]
    );

    return buildTodayConsumptionContract({
        date,
        compareDate,
        currentRows,
        compareRows,
        dataStatus,
        missingSources: incompleteStations
    });
}

async function loadConsumptionMonths({
    endMonth,
    yearMonth = toYearMonthKey(),
    locationsProvider,
    devicesProvider,
    monthDailyBreakdownProvider
} = {}) {
    const loadMonthDailyBreakdown = requireProvider(
        monthDailyBreakdownProvider,
        'monthDailyBreakdown'
    );
    const stations = await getCompanyElectricityStations({ locationsProvider });
    const expectedMeterCounts = await getExpectedMeterCounts(stations, devicesProvider);
    const responses = await Promise.all(
        stations.map((station) =>
            loadMonthDailyBreakdown(station, yearMonth, COMPANY_POWER_METER_IDS, endMonth)
        )
    );

    const today = toLocalDateKey();
    return { today, stations, expectedMeterCounts, responses };
}

export async function getCompanyElectricityConsumptionMonth(options = {}) {
    const yearMonth = options.yearMonth ?? toYearMonthKey();
    return summarizeMonth(yearMonth, await loadConsumptionMonths({ ...options, yearMonth }));
}

export async function getCompanyElectricityConsumptionYear({ year, ...providers }) {
    const data = await loadConsumptionMonths({
        ...providers, yearMonth: year + '-01', endMonth: year + '-12'
    });
    return Array.from({ length: 12 }, (_, i) => {
        const key = year + '-' + String(i + 1).padStart(2, '0');
        const responses = data.responses.map((rows) => rows.filter((row) => row.date.startsWith(key)));
        return summarizeMonth(key, { ...data, responses });
    });
}

function summarizeMonth(yearMonth, { today, stations, expectedMeterCounts, responses }) {
    const currentYearMonth = today.slice(0, 7);
    const [year, month] = yearMonth.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const completedDayCount = yearMonth < currentYearMonth
        ? daysInMonth
        : yearMonth === currentYearMonth
            ? Number(today.slice(8, 10)) - 1
            : 0;
    const expectedDays = Array.from({ length: completedDayCount }, (_, index) =>
        `${yearMonth}-${String(index + 1).padStart(2, '0')}`
    );
    const expectedDaySet = new Set(expectedDays);
    const missingSources = stations.filter((_, index) => {
        const rows = responses[index];
        if (expectedMeterCounts[index] <= 0) return true;
        const completedRows = rows.filter((row) => expectedDaySet.has(row.date));
        const observedDays = new Set(completedRows.map((row) => row.date));
        return expectedDays.some((date) => !observedDays.has(date)) || completedRows.some((row) =>
            Number(row.meterCount) !== expectedMeterCounts[index] || Number(row.missingIntervals) > 0
        );
    });
    const rows = responses.flat();
    const hasData = rows.some((row) => row.meterCount > 0);
    const dataStatus = consumptionStatus(hasData, missingSources, rows);

    return buildMonthConsumptionContract({
        yearMonth,
        rows,
        hasData: hasData && !missingSources.length,
        dataStatus,
        missingSources
    });
}
