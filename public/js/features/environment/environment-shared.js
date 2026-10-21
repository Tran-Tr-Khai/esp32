import { getElement } from '../../core/dom-utils.js';

const CLOCK_TIME_OPTIONS = {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
};
const REALTIME_FACTORY_KEYS = Object.freeze(['FACTORY1', 'FACTORY2', 'FACTORY3', 'FACTORY4']);
const ENVIRONMENT_METRICS = Object.freeze(['temperature', 'humidity', 'sound', 'light']);

function parseEnvironmentDate(value) {
    const input = String(value || '').trim();
    const match = /^(?:(\d{4})-(\d{2})-(\d{2})|(\d{2})\/(\d{2})\/(\d{4}))$/.exec(input);
    if (!match) return null;

    const year = Number(match[1] || match[6]);
    const month = Number(match[2] || match[5]);
    const day = Number(match[3] || match[4]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
        ? { year, month }
        : null;
}

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export function metricValue(value) {
    return value === null || value === undefined || value === '' ? '--' : escapeHtml(value);
}

export function getDaysInMonth(dateKey) {
    const value = String(dateKey ?? '').trim();
    const slashDate = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const year = Number(slashDate?.[3] ?? isoDate?.[1]);
    const month = Number(slashDate?.[2] ?? isoDate?.[2]);

    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
        return 31;
    }

    return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatClockTime(date = new Date()) {
    return date.toLocaleTimeString('en-GB', CLOCK_TIME_OPTIONS);
}

export function getDaysInMonth(date) {
    const parsed = parseEnvironmentDate(date);
    return parsed ? new Date(parsed.year, parsed.month, 0).getDate() : 31;
}

export function buildWeatherWidgetData(data) {
    const weather = data?.weather?.[0];
    const temperature = Number(data?.main?.temp);
    const humidity = Number(data?.main?.humidity);
    const windSpeed = Number(data?.wind?.speed);
    if (
        !weather ||
        !Number.isFinite(temperature) ||
        !Number.isFinite(humidity) ||
        !Number.isFinite(windSpeed)
    ) {
        return null;
    }

    return {
        iconUrl: `https://openweathermap.org/img/wn/${weather.icon}@2x.png`,
        temp: Math.round(temperature),
        main: weather.main || '',
        humidity,
        windSpeed: Math.round(windSpeed * 3.6)
    };
}

export function renderFactoryCardMarkup(data, index) {
    const factoryNum = index + 1;

    if (!data || data.status !== 'connected') {
        return `
            <div class="env-factory-card env-factory-offline">
                <div class="env-factory-header">
                    <div class="env-factory-name"><i class="fas fa-industry"></i> Factory ${factoryNum}</div>
                    <span class="env-status-badge env-status-offline"><i class="fas fa-circle"></i> Offline</span>
                </div>
                <div class="env-metrics-grid">
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-thermometer-half env-m-temp"></i><span class="env-metric-val">--</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-tint env-m-humidity"></i><span class="env-metric-val">--</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-volume-up env-m-sound"></i><span class="env-metric-val">--</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-sun env-m-light"></i><span class="env-metric-val">--</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
                </div>
                <div class="env-factory-foot"><i class="fas fa-clock"></i> No data available</div>
            </div>`;
    }

    return `
        <div class="env-factory-card">
            <div class="env-factory-header">
                <div class="env-factory-name"><i class="fas fa-industry"></i> Factory ${factoryNum}</div>
                <span class="env-status-badge env-status-online"><i class="fas fa-circle"></i> Online</span>
            </div>
            <div class="env-metrics-grid">
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-thermometer-half env-m-temp"></i><span class="env-metric-val">${metricValue(data.avg_temperature)}</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-tint env-m-humidity"></i><span class="env-metric-val">${metricValue(data.avg_humidity)}</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-volume-up env-m-sound"></i><span class="env-metric-val">${metricValue(data.avg_sound)}</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-sun env-m-light"></i><span class="env-metric-val">${metricValue(data.avg_light)}</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
            </div>
            <div class="env-factory-foot"><i class="fas fa-clock"></i> ${escapeHtml(data.max_timestamp || 'No data available')}</div>
        </div>`;
}

export function renderFactoryStatusGrid(target, factoryLastData = [], { factoryCount = 4 } = {}) {
    const grid = getElement(target);

    if (!grid) {
        return null;
    }

    grid.innerHTML = Array.from({ length: factoryCount }, (_, index) =>
        renderFactoryCardMarkup(factoryLastData?.[index], index)
    ).join('');

    return grid;
}

export function buildFactoryStatusFromRealtime(snapshot) {
    const groupedStates = new Map(REALTIME_FACTORY_KEYS.map((factory) => [factory, []]));
    const states = snapshot?.environment_states;

    if (!states || typeof states !== 'object') {
        return REALTIME_FACTORY_KEYS.map((factory) => createDisconnectedFactory(factory));
    }

    for (const [sensorId, rawState] of Object.entries(states)) {
        if (!rawState || typeof rawState !== 'object') continue;

        const factory = normalizeRealtimeFactory(rawState.factory);
        if (!groupedStates.has(factory)) continue;

        groupedStates.get(factory).push({
            ...rawState,
            sensor_id: rawState.sensor_id || sensorId
        });
    }

    return REALTIME_FACTORY_KEYS.map((factory) => {
        const connectedStates = groupedStates
            .get(factory)
            .filter((state) => state.status === 'connected');

        return {
            factory,
            status: connectedStates.length ? 'connected' : 'disconnected',
            ...Object.fromEntries(
                ENVIRONMENT_METRICS.map((metric) => [
                    `avg_${metric}`,
                    averageMetric(connectedStates, metric)
                ])
            ),
            max_timestamp: formatRealtimeTimestamp(findLatestUpdateTime(connectedStates))
        };
    });
}

export function renderWeatherWidgetMarkup({ iconUrl, temp, main, humidity, windSpeed }) {
    return `
        <div class="env-weather-widget">
            <img src="${escapeHtml(iconUrl)}" alt="Weather Icon">
            <div>
                <h1>${metricValue(temp)}&deg;C</h1>
                <p>${metricValue(main)}</p>
            </div>
            <div>
                <p><i class="fas fa-tint"></i> ${metricValue(humidity)}%</p>
                <p><i class="fas fa-wind"></i> ${metricValue(windSpeed)} km/h</p>
            </div>
        </div>
    `;
}

export function buildWeatherWidgetData(data) {
    const weather = data?.weather?.[0];
    const main = data?.main;
    const wind = data?.wind;
    const icon = String(weather?.icon ?? '');
    const numericValues = [main?.temp, main?.humidity, wind?.speed];

    if (
        !weather ||
        !main ||
        !wind ||
        !/^\d{2}[dn]$/.test(icon) ||
        numericValues.some((value) => typeof value !== 'number' || !Number.isFinite(value))
    ) {
        return null;
    }

    return {
        iconUrl: `https://openweathermap.org/img/wn/${icon}@2x.png`,
        temp: Math.round(main.temp),
        main: weather.main,
        humidity: main.humidity,
        windSpeed: Math.round(wind.speed * 3.6)
    };
}

function createDisconnectedFactory(factory) {
    return {
        factory,
        status: 'disconnected',
        avg_temperature: null,
        avg_humidity: null,
        avg_sound: null,
        avg_light: null,
        max_timestamp: null
    };
}

function normalizeRealtimeFactory(value) {
    const match = String(value ?? '')
        .trim()
        .toUpperCase()
        .match(/^(?:F|FACTORY)([1-4])$/);

    return match ? `FACTORY${match[1]}` : '';
}

function averageMetric(states, metric) {
    const values = states
        .map((state) => state[metric])
        .filter((value) => value !== null && value !== undefined && value !== '')
        .map(Number)
        .filter((value) => Number.isFinite(value));

    if (!values.length) return null;
    return Number((values.reduce((total, value) => total + value, 0) / values.length).toFixed(2));
}

function findLatestUpdateTime(states) {
    return states.reduce((latest, state) => {
        const value = String(state.update_time ?? '').trim();
        const timestamp = Date.parse(value);

        if (!Number.isFinite(timestamp)) return latest;
        return !latest || timestamp > latest.timestamp ? { timestamp, value } : latest;
    }, null)?.value;
}

function formatRealtimeTimestamp(value) {
    if (!value) return null;

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;

    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Ho_Chi_Minh',
            hourCycle: 'h23',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        })
            .formatToParts(date)
            .map(({ type, value: part }) => [type, part])
    );

    return `${parts.hour}:${parts.minute}:${parts.second} ${parts.day}/${parts.month}/${parts.year}`;
}
