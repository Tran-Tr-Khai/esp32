import { getElement } from '../../core/dom-utils.js';

const CLOCK_TIME_OPTIONS = {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
};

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

export function formatClockTime(date = new Date()) {
    return date.toLocaleTimeString('en-GB', CLOCK_TIME_OPTIONS);
}

export function renderFactoryCardMarkup(data, index) {
    const factoryNum = index + 1;

    if (!data) {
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

export function renderWeatherWidgetMarkup({ iconUrl, temp, main, humidity, windSpeed }) {
    return `
        <div class="env-weather-widget">
            <img src="${iconUrl}" alt="Weather Icon">
            <div>
                <h1>${temp}&deg;C</h1>
                <p>${escapeHtml(main)}</p>
            </div>
            <div>
                <p><i class="fas fa-tint"></i> ${metricValue(humidity)}%</p>
                <p><i class="fas fa-wind"></i> ${windSpeed} km/h</p>
            </div>
        </div>
    `;
}
