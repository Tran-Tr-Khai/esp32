import { getElement } from '../../core/dom-utils.js';

const CLOCK_TIME_OPTIONS = {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
};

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
            <div class="env-factory-card app-dashboard-card env-factory-offline">
                <div class="env-factory-header">
                    <div class="env-factory-name">Factory ${factoryNum}</div>
                    <span class="env-status-badge env-status-offline">Offline</span>
                </div>
                <div class="env-metrics-grid">
                    <div class="env-metric env-metric-temperature"><div class="env-metric-row"><span class="env-metric-val">--</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                    <div class="env-metric env-metric-humidity"><div class="env-metric-row"><span class="env-metric-val">--</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                    <div class="env-metric env-metric-sound"><div class="env-metric-row"><span class="env-metric-val">--</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                    <div class="env-metric env-metric-light"><div class="env-metric-row"><span class="env-metric-val">--</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
                </div>
                <div class="env-factory-foot">No data available</div>
            </div>`;
    }

    return `
        <div class="env-factory-card app-dashboard-card">
            <div class="env-factory-header">
                <div class="env-factory-name">Factory ${factoryNum}</div>
                <span class="env-status-badge env-status-online">Online</span>
            </div>
            <div class="env-metrics-grid">
                <div class="env-metric env-metric-temperature"><div class="env-metric-row"><span class="env-metric-val">${metricValue(data.avg_temperature)}</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                <div class="env-metric env-metric-humidity"><div class="env-metric-row"><span class="env-metric-val">${metricValue(data.avg_humidity)}</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                <div class="env-metric env-metric-sound"><div class="env-metric-row"><span class="env-metric-val">${metricValue(data.avg_sound)}</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                <div class="env-metric env-metric-light"><div class="env-metric-row"><span class="env-metric-val">${metricValue(data.avg_light)}</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
            </div>
            <div class="env-factory-foot">${escapeHtml(data.max_timestamp || 'No data available')}</div>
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
