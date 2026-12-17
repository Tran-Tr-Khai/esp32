import { createWebSocketClient } from '../../core/websocket-client.js';
import { createCameraWebSocketUrl } from '../../core/camera-websocket.js';
import { createPoller } from '../../core/poller.js';
import { environmentCameras, environmentFactories } from './environment-config.js';
import { createEnvironmentApiClient } from './environment-api-client.js';
import {
    buildWeatherWidgetData,
    formatClockTime,
    getDaysInMonth,
    renderFactoryCardMarkup,
    renderWeatherWidgetMarkup
} from './environment-shared.js';

(function () {
    const api = createEnvironmentApiClient();
    const $ = typeof window !== 'undefined' ? window.jQuery || window.$ : null;
    const popupData = typeof window !== 'undefined' ? window.environmentPopupData || {} : {};
    const factories = Array.isArray(popupData.factories)
        ? popupData.factories
        : environmentFactories;
    const cameras = Array.isArray(popupData.cameras) ? popupData.cameras : environmentCameras;
    const charts = new Map();
    const chartRequestVersions = new Map();
    const snapshotPlayers = new Set();
    let livePlayer = null;
    let liveCamera = null;
    let liveModalInstance = null;
    let chartDisplayResizeTimer = null;
    let realtime = null;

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

    function setChartState(chartId, message = '') {
        const canvas = document.getElementById(chartId);
        const state = document.querySelector(`[data-chart-state="${chartId}"]`);
        const existingChart = charts.get(chartId);

        if (message && existingChart) {
            existingChart.destroy();
            charts.delete(chartId);
        }

        if (canvas) canvas.hidden = Boolean(message);
        if (state) {
            state.dataset.message = message;
            state.textContent = window.AppI18n?.t?.(message) || message;
            state.hidden = !message;
        }
    }

    function getSelectedDate() {
        return new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Ho_Chi_Minh'
        }).format(new Date());
    }

    function updateClock() {
        const clock = document.getElementById('popup-env-clock');
        if (!clock) {
            return;
        }

        clock.textContent = formatClockTime();
    }

    function renderFactoryStatus(factoryLastData) {
        factories.forEach((_, index) => {
            const slot = document.querySelector(`[data-factory-slot="${index}"]`);
            if (!slot) {
                return;
            }

            slot.innerHTML = renderFactoryCardMarkup(factoryLastData?.[index], index);
        });
    }

    function startRealtimeStatus() {
        if (realtime) return realtime;

        realtime = createWebSocketClient({
            path: '/environment/realtime',
            pauseWhenHidden: true,
            stopOnPageHide: true,
            onMessage: ({ factoryLastData }) => renderFactoryStatus(factoryLastData || []),
            onError: (error) => console.error('Environment realtime connection failed.', error)
        });
        realtime.start();
        return realtime;
    }

    async function loadWeather() {
        try {
            const weather = buildWeatherWidgetData(await api.getWeather());
            if (!weather) throw new Error('Weather payload is invalid');
            $('#weather-result').html(renderWeatherWidgetMarkup(weather));
        } catch (error) {
            console.error('Failed to load popup weather', error);
            $('#weather-result').html(
                '<span class="env-weather-loading">Weather unavailable</span>'
            );
        }
    }

    function createSensorTrendChart(chartId, response) {
        const canvas = document.getElementById(chartId);
        if (!canvas || typeof window.Chart === 'undefined') {
            setChartState(chartId, 'Chart is unavailable');
            return null;
        }

        const temperatures = response.temperatures || [];
        const hasTemperatureData = temperatures.some(
            (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
        );
        if (!hasTemperatureData) {
            setChartState(chartId, 'No data available for this month');
            return null;
        }
        setChartState(chartId);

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

        const labels = response.labels || [];

        const chartConfig = {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        ...commonDatasetOptions,
                        label: 'Temperature',
                        data: temperatures,
                        borderColor: '#ef4444',
                        backgroundColor: 'rgba(239, 68, 68, 0.08)'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                normalized: true,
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
                            padding: displaySettings.tickPadding,
                            autoSkip: true,
                            maxTicksLimit: 10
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
        };
        const i18n = window.AppI18n;
        const preparedChartConfig = i18n?.prepareChartConfig?.(chartConfig) || chartConfig;
        const chart = new window.Chart(canvas, preparedChartConfig);
        i18n?.registerChart?.(chart, preparedChartConfig);

        chart.$popupEnvDisplayMode = displaySettings.mode;
        charts.set(chartId, chart);
        return chart;
    }

    function buildMonthlyDailyAverageSeries(rows = [], dateKey) {
        const daysInMonth = getDaysInMonth(dateKey);
        const labels = Array.from({ length: daysInMonth }, (_, index) => String(index + 1));
        const temperatures = Array.from({ length: daysInMonth }, () => null);
        const humidities = Array.from({ length: daysInMonth }, () => null);
        const sounds = Array.from({ length: daysInMonth }, () => null);
        const lights = Array.from({ length: daysInMonth }, () => null);

        rows.forEach((row) => {
            const rowDate = String(row?.date ?? '');
            const dayNumber = Number.parseInt(rowDate.split('-')[2], 10);

            if (!Number.isFinite(dayNumber) || dayNumber < 1 || dayNumber > daysInMonth) {
                return;
            }

            const index = dayNumber - 1;
            temperatures[index] = row.temperatures;
            humidities[index] = row.humidities;
            sounds[index] = row.sounds;
            lights[index] = row.lights;
        });

        return {
            labels,
            temperatures,
            humidities,
            sounds,
            lights
        };
    }

    async function loadFactoryChart(factory, date) {
        const requestVersion = (chartRequestVersions.get(factory.chartId) || 0) + 1;
        chartRequestVersions.set(factory.chartId, requestVersion);
        if (!charts.has(factory.chartId)) {
            setChartState(factory.chartId, 'Loading chart data...');
        }

        try {
            const response = await api.getDailyAverageChartData({
                factory: factory.factory,
                time: date
            });

            if (requestVersion !== chartRequestVersions.get(factory.chartId)) return;

            createSensorTrendChart(
                factory.chartId,
                buildMonthlyDailyAverageSeries(response.rows || [], date)
            );
        } catch (error) {
            if (requestVersion !== chartRequestVersions.get(factory.chartId)) return;

            setChartState(factory.chartId, 'Unable to load chart data');
            console.error(`Failed to load daily average data for ${factory.factory}`, error);
        }
    }

    function loadAllCharts() {
        const date = getSelectedDate();
        return Promise.allSettled(factories.map((factory) => loadFactoryChart(factory, date)));
    }

    function refreshPopupData() {
        return loadAllCharts();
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

    function getSnapshotImageElement(canvasId) {
        return document.querySelector(`[data-camera-snapshot="${canvasId}"]`);
    }

    function getLiveModalInstance() {
        const modalElement = document.getElementById('popup-env-live-modal');
        if (!modalElement) {
            return null;
        }

        if (!liveModalInstance) {
            liveModalInstance = bootstrap.Modal.getOrCreateInstance(modalElement);
            modalElement.addEventListener('hidden.bs.modal', closeLiveCamera);
        }

        return liveModalInstance;
    }

    function clearLiveCameraState() {
        const state = document.getElementById('popup-env-live-state');
        if (state) {
            state.textContent = 'Connecting...';
            state.classList.remove('is-hidden');
        }
    }

    function setLiveCameraState(message, isHidden = false) {
        const state = document.getElementById('popup-env-live-state');
        if (!state) {
            return;
        }

        state.textContent = message;
        state.classList.toggle('is-hidden', isHidden);
    }

    function destroyLiveCamera() {
        if (livePlayer) {
            try {
                livePlayer.destroy?.();
            } catch (error) {
                console.warn('Failed to destroy live popup camera player', error);
            }
        }
        livePlayer = null;
        liveCamera = null;
    }

    function closeLiveCamera() {
        destroyLiveCamera();
        clearLiveCameraState();
    }

    async function loadSnapshotCamera(camera) {
        const snapshotImage = getSnapshotImageElement(camera.canvasId);
        const snapshotCanvas = document.createElement('canvas');

        if (!snapshotImage) {
            return;
        }

        prepareCameraCanvas(snapshotCanvas);

        try {
            setCameraState(camera.canvasId, 'Loading snapshot...');
            let player = null;
            let shouldDestroyPlayer = false;
            let snapshotReady = false;
            let snapshotTimeout = null;

            const destroySnapshotPlayer = () => {
                if (!player) {
                    shouldDestroyPlayer = true;
                    return;
                }

                try {
                    player.destroy?.();
                } catch (destroyError) {
                    console.warn('Failed to destroy snapshot player', destroyError);
                }
                snapshotPlayers.delete(player);
                player = null;
            };

            const finalizeSnapshot = () => {
                if (snapshotReady) {
                    return;
                }

                snapshotReady = true;
                if (snapshotTimeout) {
                    window.clearTimeout(snapshotTimeout);
                    snapshotTimeout = null;
                }

                window.requestAnimationFrame(() => {
                    window.requestAnimationFrame(() => {
                        try {
                            snapshotImage.src = snapshotCanvas.toDataURL('image/jpeg', 0.82);
                            setCameraState(camera.canvasId, 'Snapshot', true);
                        } catch (snapshotError) {
                            console.error(
                                'Failed to capture popup camera snapshot',
                                camera,
                                snapshotError
                            );
                            setCameraState(camera.canvasId, 'Snapshot unavailable');
                        } finally {
                            destroySnapshotPlayer();
                        }
                    });
                });
            };

            player = await window.loadPlayer({
                url: createCameraWebSocketUrl(camera.ip),
                canvas: snapshotCanvas,
                wasmMemorySize: 64 * 1024 * 1024,
                disableGl: true,
                chunkSize: 512 * 1024,
                videoBufferSize: 1024 * 1024 * 8,
                connectionTimeout: 3500,
                disconnectThreshold: 0,
                onVideoDecode: finalizeSnapshot
            });

            snapshotPlayers.add(player);

            if (shouldDestroyPlayer) {
                destroySnapshotPlayer();
                shouldDestroyPlayer = false;
            }

            if (!snapshotReady) {
                snapshotTimeout = window.setTimeout(() => {
                    if (snapshotReady) {
                        return;
                    }

                    console.warn('Snapshot timeout for popup camera', camera);
                    setCameraState(camera.canvasId, 'Snapshot unavailable');
                    destroySnapshotPlayer();
                }, 5000);
            }
        } catch (error) {
            console.error('Failed to load popup camera snapshot', camera, error);
            setCameraState(camera.canvasId, 'Camera stream unavailable');
        }
    }

    async function loadPopupCameras() {
        for (const camera of cameras) {
            // Load snapshots one by one so the server only sees a single short-lived stream at a time.
            await loadSnapshotCamera(camera);
        }
    }

    function destroyPopupCameras() {
        destroyLiveCamera();
        snapshotPlayers.forEach((player) => {
            try {
                player.destroy?.();
            } catch (error) {
                console.warn('Failed to destroy popup snapshot player', error);
            }
        });
        snapshotPlayers.clear();
    }

    async function openLiveCamera(camera) {
        const canvas = document.getElementById('popup-env-live-canvas');
        const modal = getLiveModalInstance();

        if (!canvas) {
            return;
        }

        try {
            destroyLiveCamera();
            prepareCameraCanvas(canvas);
            liveCamera = camera;
            const title = document.getElementById('popup-env-live-title');
            if (title) {
                title.textContent = `${camera.workshop} ${camera.label}`;
            }
            setLiveCameraState('Connecting...');
            modal?.show();
            const player = await window.loadPlayer({
                url: createCameraWebSocketUrl(camera.ip),
                canvas,
                wasmMemorySize: 64 * 1024 * 1024,
                disableGl: true,
                chunkSize: 512 * 1024,
                videoBufferSize: 1024 * 1024 * 8,
                connectionTimeout: 3500,
                disconnectThreshold: 3500
            });

            livePlayer = player;
            setLiveCameraState('', true);
        } catch (error) {
            console.error('Failed to load live popup camera', camera, error);
            setLiveCameraState('Camera stream unavailable');
            modal?.show();
        }
    }

    const clockPoller = createPoller(updateClock, {
        intervalMs: 1000,
        runImmediately: true
    });
    const dataPoller = createPoller(refreshPopupData, {
        intervalMs: 30000,
        runImmediately: false,
        onError: (error) => console.error('Failed to refresh Environment Pop Up', error)
    });

    if ($ && typeof document !== 'undefined') {
        $(document).ready(function () {
            renderFactoryStatus(popupData.factoryLastData || []);

            clockPoller.start();
            dataPoller.start();
            clockPoller.bindToPageLifecycle();
            dataPoller.bindToPageLifecycle();
            startRealtimeStatus();

            loadWeather();
            loadAllCharts();
            loadPopupCameras();

            document.querySelectorAll('.popup-env-camera-card').forEach((card) => {
                const index = Number.parseInt(card.getAttribute('data-camera-index'), 10);
                const camera = cameras[index];
                if (!camera) {
                    return;
                }

                card.addEventListener('click', () => openLiveCamera(camera));
                card.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openLiveCamera(camera);
                    }
                });
            });
        });
    }

    if (typeof window !== 'undefined') {
        window.addEventListener('beforeunload', destroyPopupCameras);
        window.addEventListener('pagehide', () => {
            realtime?.stop();
            destroyPopupCameras();
        });
        window.addEventListener('pageshow', (event) => {
            if (event.persisted) realtime?.start();
        });
        window.addEventListener('app-language-change', () => {
            document.querySelectorAll('[data-chart-state][data-message]').forEach(state => {
                state.textContent = window.AppI18n.t(state.dataset.message);
            });
        });
        window.addEventListener('resize', refreshChartDisplaySettings);
    }
})();
