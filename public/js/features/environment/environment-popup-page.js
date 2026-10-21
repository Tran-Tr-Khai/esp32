import { createWebSocketClient } from '../../core/websocket-client.js';
import { createPoller } from '../../core/poller.js';
import { createWebSocketClient } from '../../core/websocket-client.js';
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
        factories.forEach((_, index) => {
            const slot = document.querySelector(`[data-factory-slot="${index}"]`);
            if (!slot) {
                return;
            }

            slot.innerHTML = renderFactoryCardMarkup(factoryLastData?.[index], index);
        });
    }

    function handleRealtimeSnapshot(snapshot) {
        renderFactoryStatus(buildFactoryStatusFromRealtime(snapshot));
    }

    function startRealtime() {
        if (typeof window.WebSocket !== 'function') return;

        realtime = createWebSocketClient({
            path: '/ws/environment',
            pauseWhenHidden: true,
            stopOnPageHide: true,
            onMessage: handleRealtimeSnapshot,
            onMessageError: (error) => console.error('Invalid environment status message', error),
            onError: (error) => console.error('Environment WebSocket error', error)
        });
        realtime.start();
    }

    function startRealtimeStatus() {
        const realtime = createWebSocketClient({
            path: '/environment/realtime',
            pauseWhenHidden: true,
            stopOnPageHide: true,
            onMessage: ({ factoryLastData }) => renderFactoryStatus(factoryLastData || []),
            onError: (error) => console.error('Environment realtime connection failed.', error)
        });
        realtime.start();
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

        const labels = response.labels || [];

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
        });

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
        const response = await api.getDailyAverageChartData({
            factory: factory.factory,
            time: date
        });
        createSensorTrendChart(
            factory.chartId,
            buildMonthlyDailyAverageSeries(response.rows || [], date)
        );
    }

    function loadAllCharts() {
        const date = getSelectedDate();
        return Promise.allSettled(factories.map((factory) => loadFactoryChart(factory, date)));
    }

    function refreshPopupData() {
        return loadAllCharts();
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
        const token = localStorage.getItem('pnsmrotoken');

        if (!snapshotImage) {
            return;
        }

        prepareCameraCanvas(snapshotCanvas);

        if (!token) {
            setCameraState(camera.canvasId, 'Camera authentication expired. Please sign in again.');
            return;
        }

        try {
            setCameraState(camera.canvasId, 'Loading snapshot...');
            const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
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
                url: `${protocol}://${getCameraHost()}/camera/stream/${camera.ip}?token=${encodeURIComponent(token)}`,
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
        const token = localStorage.getItem('pnsmrotoken');
        const modal = getLiveModalInstance();

        if (!canvas) {
            return;
        }

        if (!token) {
            setLiveCameraState('Camera authentication expired. Please sign in again.');
            modal?.show();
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
        window.addEventListener('resize', refreshChartDisplaySettings);
    }
})();
