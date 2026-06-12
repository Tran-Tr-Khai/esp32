import { createApiClient } from '../../core/api-client.js';
import { createPoller } from '../../core/poller.js';
import { environmentCameras, environmentFactories } from './environment-config.js';
import {
    formatClockTime,
    renderFactoryStatusGrid,
    renderWeatherWidgetMarkup
} from './environment-shared.js';

(function () {
    const api = createApiClient();
    const $ = typeof window !== 'undefined' ? (window.jQuery || window.$) : null;
    const popupData = typeof window !== 'undefined' ? (window.environmentPopupData || {}) : {};
    const factories = Array.isArray(popupData.factories) ? popupData.factories : environmentFactories;
    const cameras = Array.isArray(popupData.cameras) ? popupData.cameras : environmentCameras;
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

    function getSelectedDate() {
        return $('#popup-env-date').val() || new Date().toLocaleDateString('en-GB');
    }

    function updateClock() {
        const clock = document.getElementById('popup-env-clock');
        if (!clock) {
            return;
        }

        clock.textContent = formatClockTime();
    }

    function renderFactoryStatus(factoryLastData) {
        renderFactoryStatusGrid('popup-env-factory-grid', factoryLastData || []);
    }

    async function refreshFactoryStatus() {
        const response = await api.get('/api/environment/factory-status');
        renderFactoryStatus(response.factoryLastData || []);
    }

    async function loadWeather() {
        try {
            const data = await api.get('/api/environment/weather');
            if (!data) {
                return;
            }

            const temp = Math.round(data.main.temp);
            const iconUrl = `https://openweathermap.org/img/wn/${data.weather[0].icon}@2x.png`;
            const windSpeed = Math.round(data.wind.speed * 3.6);

            $('#weather-result').html(renderWeatherWidgetMarkup({
                iconUrl,
                temp,
                main: data.weather[0].main,
                humidity: data.main.humidity,
                windSpeed
            }));
        } catch (error) {
            console.error('Failed to load popup weather', error);
            $('#weather-result').html('<span class="env-weather-loading">Weather unavailable</span>');
        }
    }

    function createSensorTrendChart(chartId, response) {
        const canvas = document.getElementById(chartId);
        if (!canvas || typeof window.Chart === 'undefined') {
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
            borderWidth: 1,
            pointRadius: 0,
            pointHoverRadius: displaySettings.pointHoverRadius
        };

        const labels = (response.labels || []).map((hour) => {
            const normalizedHour = String(hour).padStart(2, '0');
            return `${normalizedHour}:00`;
        });

        const chart = new window.Chart(canvas, {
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

    async function loadFactoryChart(factory, date) {
        const params = new URLSearchParams({
            factory: factory.factory,
            time: date
        });
        const response = await api.get(`/api/environment/chart-data?${params.toString()}`);
        createSensorTrendChart(factory.chartId, response);
    }

    function loadAllCharts() {
        const date = getSelectedDate();
        return Promise.allSettled(factories.map((factory) => loadFactoryChart(factory, date)));
    }

    function refreshPopupData() {
        return Promise.allSettled([refreshFactoryStatus(), loadAllCharts()]);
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

    const clockPoller = createPoller(updateClock, {
        intervalMs: 1000,
        runImmediately: true
    });
    const dataPoller = createPoller(refreshPopupData, {
        intervalMs: 300000,
        runImmediately: false,
        onError: (error) => console.error('Failed to refresh Environment Pop Up', error)
    });

    if ($ && typeof document !== 'undefined') {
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

            clockPoller.start();
            dataPoller.start();
            clockPoller.bindToPageLifecycle();
            dataPoller.bindToPageLifecycle();

            loadWeather();
            loadAllCharts();
            loadPopupCameras();
        });
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('beforeunload', destroyPopupCameras);
        window.addEventListener('pagehide', destroyPopupCameras);
        window.addEventListener('resize', refreshChartDisplaySettings);
    }
})();
