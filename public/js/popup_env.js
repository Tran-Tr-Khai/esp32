(function () {
    const popupData = window.popupEnvData || {};
    const factories = Array.isArray(popupData.factories) ? popupData.factories : [];
    const cameras = Array.isArray(popupData.cameras) ? popupData.cameras : [];
    const charts = new Map();
    const players = new Map();
    let chartDisplayResizeTimer = null;

    function getChartDisplaySettings() {
        const isPresentation = document.body.classList.contains('popup-pre-page');

        if (isPresentation && window.innerWidth >= 1400 && window.innerHeight >= 900) {
            return {
                mode: 'large-presentation',
                borderWidth: 3,
                pointHoverRadius: 6,
                legendBoxSize: 12,
                legendFontSize: 13,
                legendPadding: 14,
                tickFontSize: 12,
                tickPadding: 7
            };
        }

        if (isPresentation) {
            return {
                mode: 'presentation',
                borderWidth: 2.5,
                pointHoverRadius: 5,
                legendBoxSize: 10,
                legendFontSize: 11,
                legendPadding: 10,
                tickFontSize: 11,
                tickPadding: 5
            };
        }

        return {
            mode: 'standard',
            borderWidth: 2,
            pointHoverRadius: 4,
            legendBoxSize: 8,
            legendFontSize: 10,
            legendPadding: 8,
            tickFontSize: 10,
            tickPadding: 4
        };
    }

    function applyChartDisplaySettings(chart, settings) {
        if (!chart || chart.$popupEnvDisplayMode === settings.mode) {
            return;
        }

        chart.data.datasets.forEach((dataset) => {
            dataset.borderWidth = settings.borderWidth;
            dataset.pointHoverRadius = settings.pointHoverRadius;
        });

        const legendLabels = chart.options.plugins.legend.labels;
        legendLabels.boxWidth = settings.legendBoxSize;
        legendLabels.boxHeight = settings.legendBoxSize;
        legendLabels.font.size = settings.legendFontSize;
        legendLabels.padding = settings.legendPadding;

        chart.options.scales.x.ticks.font.size = settings.tickFontSize;
        chart.options.scales.x.ticks.padding = settings.tickPadding;
        chart.options.scales.y.ticks.font.size = settings.tickFontSize;
        chart.options.scales.y.ticks.padding = settings.tickPadding;

        chart.$popupEnvDisplayMode = settings.mode;
        chart.update('none');
    }

    function refreshChartDisplaySettings() {
        window.clearTimeout(chartDisplayResizeTimer);
        chartDisplayResizeTimer = window.setTimeout(() => {
            const settings = getChartDisplaySettings();
            charts.forEach((chart) => applyChartDisplaySettings(chart, settings));
        }, 120);
    }

    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function metricValue(value) {
        return value === null || value === undefined || value === '' ? '--' : escapeHtml(value);
    }

    function getSelectedDate() {
        return $('#popup-env-date').val() || new Date().toLocaleDateString('en-GB');
    }

    function updateClock() {
        const clock = document.getElementById('popup-env-clock');
        if (!clock) {
            return;
        }

        const now = new Date();
        clock.textContent = now.toLocaleString('en-GB', {
            hour12: false,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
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
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-thermometer-half env-m-temp"></i><span class="env-metric-val">${metricValue(data.avg_temperature)}</span><span class="env-metric-u">&deg;C</span></div><div class="env-metric-lbl">Temperature</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-tint env-m-humidity"></i><span class="env-metric-val">${metricValue(data.avg_humidity)}</span><span class="env-metric-u">%</span></div><div class="env-metric-lbl">Humidity</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-volume-up env-m-sound"></i><span class="env-metric-val">${metricValue(data.avg_sound)}</span><span class="env-metric-u">dB</span></div><div class="env-metric-lbl">Sound</div></div>
                    <div class="env-metric"><div class="env-metric-row"><i class="fas fa-sun env-m-light"></i><span class="env-metric-val">${metricValue(data.avg_light)}</span><span class="env-metric-u">Lux</span></div><div class="env-metric-lbl">Light</div></div>
                </div>
                <div class="env-factory-foot"><i class="fas fa-clock"></i> ${escapeHtml(data.max_timestamp || 'No data available')}</div>
            </div>`;
    }

    function renderFactoryStatus(factoryLastData) {
        const grid = document.getElementById('popup-env-factory-grid');
        if (!grid) {
            return;
        }

        grid.innerHTML = [0, 1, 2, 3]
            .map((index) => renderFactoryCard(factoryLastData?.[index], index))
            .join('');
    }

    function refreshFactoryStatus() {
        return $.ajax({
            url: '/api/env/factory-status',
            method: 'GET',
            dataType: 'json',
            success(response) {
                renderFactoryStatus(response.factoryLastData || []);
            }
        });
    }

    function loadWeather() {
        $.ajax({
            url: '/api/env/weather',
            method: 'GET',
            dataType: 'json',
            success(data) {
                if (!data) {
                    return;
                }

                const temp = Math.round(data.main.temp);
                const iconUrl = `https://openweathermap.org/img/wn/${data.weather[0].icon}@2x.png`;
                const windSpeed = Math.round(data.wind.speed * 3.6);

                $('#weather-result').html(`
                    <div class="env-weather-widget">
                        <img src="${iconUrl}" alt="Weather Icon">
                        <div>
                            <h1>${temp}&deg;C</h1>
                            <p>${escapeHtml(data.weather[0].main)}</p>
                        </div>
                        <div>
                            <p><i class="fas fa-tint"></i> ${metricValue(data.main.humidity)}%</p>
                            <p><i class="fas fa-wind"></i> ${windSpeed} km/h</p>
                        </div>
                    </div>
                `);
            },
            error() {
                $('#weather-result').html('<span class="env-weather-loading">Weather unavailable</span>');
            }
        });
    }

    function createSensorTrendChart(chartId, response) {
        const canvas = document.getElementById(chartId);
        if (!canvas || typeof Chart === 'undefined') {
            return null;
        }

        const displaySettings = getChartDisplaySettings();
        const oldChart = charts.get(chartId);
        if (oldChart) {
            oldChart.destroy();
        }

        const commonDatasetOptions = {
            fill: true,
            tension: 0.35,
            borderWidth: displaySettings.borderWidth,
            pointRadius: 0,
            pointHoverRadius: displaySettings.pointHoverRadius
        };

        const labels = (response.labels || []).map((hour) => {
            const normalizedHour = String(hour).padStart(2, '0');
            return `${normalizedHour}:00`;
        });

        const chart = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        ...commonDatasetOptions,
                        label: 'Temperature',
                        data: response.temperatures || [],
                        borderColor: '#ef4444',
                        backgroundColor: 'rgba(239, 68, 68, 0.08)'
                    },
                    {
                        ...commonDatasetOptions,
                        label: 'Humidity',
                        data: response.humidities || [],
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59, 130, 246, 0.09)'
                    },
                    {
                        ...commonDatasetOptions,
                        label: 'Sound',
                        data: response.sounds || [],
                        borderColor: '#f97316',
                        backgroundColor: 'rgba(249, 115, 22, 0.08)'
                    },
                    {
                        ...commonDatasetOptions,
                        label: 'Light',
                        data: response.lights || [],
                        borderColor: '#eab308',
                        backgroundColor: 'rgba(234, 179, 8, 0.1)'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            boxWidth: displaySettings.legendBoxSize,
                            boxHeight: displaySettings.legendBoxSize,
                            color: '#6b7280',
                            font: { size: displaySettings.legendFontSize, weight: '600' },
                            padding: displaySettings.legendPadding
                        }
                    },
                    tooltip: {
                        mode: 'index',
                        intersect: false,
                        backgroundColor: 'rgba(17, 24, 39, 0.92)',
                        cornerRadius: 8,
                        padding: 10
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: {
                            color: '#6b7280',
                            font: { size: displaySettings.tickFontSize, weight: '600' },
                            maxRotation: 0,
                            padding: displaySettings.tickPadding
                        }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: 'rgba(148, 163, 184, 0.18)' },
                        ticks: {
                            color: '#6b7280',
                            font: { size: displaySettings.tickFontSize, weight: '600' },
                            padding: displaySettings.tickPadding
                        }
                    }
                }
            }
        });

        chart.$popupEnvDisplayMode = displaySettings.mode;
        charts.set(chartId, chart);
        return chart;
    }

    function loadFactoryChart(factory, date) {
        return $.ajax({
            url: '/api/env/chart-data',
            method: 'GET',
            data: { factory: factory.factory, time: date },
            dataType: 'json',
            success(response) {
                createSensorTrendChart(factory.chartId, response);
            }
        });
    }

    function loadAllCharts() {
        const date = getSelectedDate();
        factories.forEach((factory) => loadFactoryChart(factory, date));
    }

    function refreshPopupData() {
        refreshFactoryStatus();
        loadAllCharts();
    }

    function getCameraHost() {
        let host = window.location.host;
        const match = host.match(/^([\w.-]+):(\d+)$/);

        if (!match) {
            host = `${host}:4344`;
        } else if (match[2] === '80') {
            host = `${match[1]}:4344`;
        }

        return host;
    }

    function setCameraState(canvasId, message, isHidden = false) {
        const state = document.querySelector(`[data-camera-state="${canvasId}"]`);
        if (!state) {
            return;
        }

        state.textContent = message;
        state.classList.toggle('is-hidden', isHidden);
    }

    function prepareCameraCanvas(canvas) {
        canvas.width = 1280;
        canvas.height = 720;
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.objectFit = 'contain';
        canvas.style.display = 'block';
    }

    async function loadCamera(camera) {
        const canvas = document.getElementById(camera.canvasId);
        const token = localStorage.getItem('pnsmrotoken');

        if (!canvas) {
            return;
        }

        prepareCameraCanvas(canvas);

        if (!token) {
            setCameraState(camera.canvasId, 'Camera authentication expired. Please sign in again.');
            return;
        }

        try {
            setCameraState(camera.canvasId, 'Connecting...');
            const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
            const player = await window.loadPlayer({
                url: `${protocol}://${getCameraHost()}/camera/stream/${camera.ip}?token=${encodeURIComponent(token)}`,
                canvas,
                wasmMemorySize: 64 * 1024 * 1024,
                disableGl: true,
                chunkSize: 512 * 1024,
                videoBufferSize: 1024 * 1024 * 8,
                connectionTimeout: 3500,
                disconnectThreshold: 3500
            });

            players.set(camera.canvasId, player);
            setCameraState(camera.canvasId, '', true);
        } catch (error) {
            console.error('Failed to load popup camera', camera, error);
            setCameraState(camera.canvasId, 'Camera stream unavailable');
        }
    }

    async function loadPopupCameras() {
        for (const camera of cameras) {
            await loadCamera(camera);
        }
    }

    function destroyPopupCameras() {
        players.forEach((player) => {
            try {
                player.destroy?.();
            } catch (error) {
                console.warn('Failed to destroy popup camera player', error);
            }
        });
        players.clear();
    }

    $(document).ready(function () {
        renderFactoryStatus(popupData.factoryLastData || []);

        $('#popup-env-date')
            .datepicker({
                format: 'dd/mm/yyyy',
                autoclose: true,
                todayHighlight: true
            })
            .datepicker('setDate', new Date());

        $('#popup-env-refresh').on('click', refreshPopupData);

        updateClock();
        setInterval(updateClock, 1000);
        setInterval(refreshPopupData, 300000);

        loadWeather();
        loadAllCharts();
        loadPopupCameras();
    });

    window.addEventListener('beforeunload', destroyPopupCameras);
    window.addEventListener('resize', refreshChartDisplaySettings);
})();
