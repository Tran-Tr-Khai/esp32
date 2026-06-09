import { createApiClient } from '../../core/api-client.js';

const api = createApiClient();
let sensorChart;

function loadWeather() {
    api.get('/api/env/weather')
        .then((data) => {
            if (!data) return;

            const temp = Math.round(data.main.temp);
            const icon = data.weather[0].icon;
            const iconUrl = `https://openweathermap.org/img/wn/${icon}@2x.png`;
            const windSpeed = Math.round(data.wind.speed * 3.6);

            $('#weather-result').html(`
                <div class="env-weather-widget">
                    <img src="${iconUrl}" alt="Weather Icon">
                    <div>
                        <h1>${temp}&deg;C</h1>
                        <p>${data.weather[0].main}</p>
                    </div>
                    <div>
                        <p><i class="fas fa-tint"></i> ${data.main.humidity}%</p>
                        <p><i class="fas fa-wind"></i> ${windSpeed} km/h</p>
                    </div>
                </div>
            `);
        })
        .catch(() => {
            $('#weather-result').html('<span class="env-weather-loading">Weather unavailable</span>');
        });
}

function getDataChart(factory, time) {
    const params = new URLSearchParams({ factory, time });

    api.get(`/api/env/chart-data?${params.toString()}`)
        .then((response) => {
            const { labels, temperatures, humidities, sounds, lights } = response;
            if (sensorChart) {
                sensorChart.destroy();
            }
            sensorChart = window.createDashboardSensorDataLineChart(
                'chartjs-dashboard-line',
                labels,
                temperatures,
                humidities,
                sounds,
                lights
            );
        })
        .catch((error) => {
            console.error('Error loading dashboard chart data.', error);
        });
}

function renderFactoryCard(data, index) {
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
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-thermometer-half env-m-temp"></i><span class="env-metric-val">${data.avg_temperature}</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-tint env-m-humidity"></i><span class="env-metric-val">${data.avg_humidity}</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-volume-up env-m-sound"></i><span class="env-metric-val">${data.avg_sound}</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                <div class="env-metric"><div class="env-metric-row"><i class="fas fa-sun env-m-light"></i><span class="env-metric-val">${data.avg_light}</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
            </div>
            <div class="env-factory-foot"><i class="fas fa-clock"></i> ${data.max_timestamp}</div>
        </div>`;
}

function refreshFactoryStatus() {
    api.get('/api/env/factory-status')
        .then((response) => {
            const grid = $('#factory-grid');
            grid.empty();
            response.factoryLastData.forEach((data, index) => {
                grid.append(renderFactoryCard(data, index));
            });
        })
        .catch((error) => {
            console.error('Error loading factory status.', error);
        });
}

$(document).ready(() => {
    $('#chart-time')
        .datepicker({
            format: 'dd/mm/yyyy',
            autoclose: true,
            todayHighlight: true
        })
        .datepicker('setDate', new Date());

    $('#btnViewChart').click((event) => {
        event.preventDefault();
        const selectedFactory = document.querySelector('input[name="options-outlined"]:checked').id;
        const factory = selectedFactory.replace('factory', 'F').replace('-chart', '');
        const time = $('#chart-time').val() || new Date().toLocaleDateString('en-GB');
        getDataChart(factory, time);
    });

    loadWeather();

    document.querySelectorAll('input[name="options-outlined"]').forEach((radio) => {
        radio.addEventListener('change', function () {
            const factory = this.id.replace('factory', 'F').replace('-chart', '');
            const time = $('#chart-time').val();
            getDataChart(factory, time);
        });
    });

    document.querySelector('input[name="options-outlined"]:checked').dispatchEvent(new Event('change'));
});

setInterval(refreshFactoryStatus, 300000);
