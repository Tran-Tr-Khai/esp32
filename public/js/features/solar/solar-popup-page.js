import { createPoller } from '../../core/poller.js';
import { formatDate, toLocalDateKey, toLocalMonthKey } from '../../core/date-formatters.js';
import { formatEnergy } from '../../core/number-formatters.js';
import { onReady, setText } from '../../core/dom-utils.js';
import { createSolarApiClient } from './solar-api-client.js';
import { createSolarCharts } from './solar-charts.js';

const REFRESH_INTERVAL_MS = 30 * 60 * 1000;

function getCurrentPeriod(now = new Date()) {
    return {
        now,
        date: toLocalDateKey(now),
        yearMonth: toLocalMonthKey(now)
    };
}

function isLargePresentation() {
    return (
        document.body.classList.contains('popup-pre-page') &&
        window.innerWidth >= 1400 &&
        window.innerHeight >= 900
    );
}

function updateClock() {
    setText(
        'popup-sol-clock',
        new Date().toLocaleTimeString('en-GB', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        })
    );
}

function updatePeriodLabels(period) {
    setText('popup-sol-period', formatDate(period.now));
    setText(
        'popup-sol-month-label',
        formatDate(period.now, {
            locale: 'en-US',
            options: { month: 'long', year: 'numeric' }
        })
    );
}

export function createSolarPopupPage({
    api = createSolarApiClient(),
    charts = createSolarCharts(),
    intervalMs = REFRESH_INTERVAL_MS
} = {}) {
    async function loadTodayGeneration(period) {
        const data = await api.getTodayGeneration(period.date);
        const generation = data.series?.[0]?.values || [];

        charts.renderToday({
            labels: data.labels || [],
            generation,
            isLargePresentation: isLargePresentation()
        });
        setText('popup-sol-today-total', formatEnergy(data.total));
    }

    async function loadPowerChart(period) {
        const data = await api.getPowerChart(period.date);

        charts.renderPower5Min({
            ...buildFiveMinuteChartData(data),
            isLargePresentation: isLargePresentation()
        });

        setText('popup-sol-power-label', formatEnergy(getLatestPowerValue(data.total || [])));
    }

    async function loadMonthGeneration(period) {
        const data = await api.getMonthlyGeneration(period.yearMonth);
        const generation = data.series?.[0]?.values || [];

        charts.renderMonth({
            labels: data.labels || [],
            generation,
            isLargePresentation: isLargePresentation()
        });
        setText('popup-sol-month-total', formatEnergy(data.total));
    }

    async function loadSolarCameraSnapshot() {
        const camera = getSolarCamera();
        if (!camera) {
            return;
        }

        await loadSnapshotCamera(camera);
    }

    async function refresh() {
        const period = getCurrentPeriod();
        updatePeriodLabels(period);

        const results = await Promise.allSettled([
            loadPowerChart(period),
            loadMonthGeneration(period)
        ]);

        results.forEach((result) => {
            if (result.status === 'rejected') {
                console.error('Failed to refresh Solar Pop Up', result.reason);
            }
        });
    }

    const dataPoller = createPoller(refresh, {
        intervalMs,
        runImmediately: true,
        onError: (error) => console.error('Failed to refresh Solar Pop Up', error)
    });
    const clockPoller = createPoller(updateClock, {
        intervalMs: 1000,
        runImmediately: true
    });

    function start() {
        dataPoller.start();
        clockPoller.start();
        dataPoller.bindToPageLifecycle();
        clockPoller.bindToPageLifecycle();
        bindSolarCameraCard();
        loadSolarCameraSnapshot().catch((error) => {
            console.error('Failed to load solar camera snapshot', error);
        });
        const modalElement = document.getElementById('popup-sol-live-modal');
        if (modalElement) {
            modalElement.addEventListener('hidden.bs.modal', () => {
                destroyLiveCamera();
                clearLiveCameraState();
            });
        }
        window.addEventListener('pagehide', charts.destroyAll);
        window.addEventListener('pagehide', destroySolarCameras);
        window.addEventListener('beforeunload', charts.destroyAll);
        window.addEventListener('beforeunload', destroySolarCameras);
    }

    return {
        refresh,
        start,
        stop() {
            dataPoller.stop();
            clockPoller.stop();
            charts.destroyAll();
        }
    };
}

function getLatestPowerValue(values = []) {
    for (let index = values.length - 1; index >= 0; index -= 1) {
        const value = Number(values[index]);
        if (Number.isFinite(value)) {
            return value;
        }
    }

    return 0;
}

function getSolarPopupData() {
    return (typeof window !== 'undefined' && window.solarPopupData) || {};
}

function getSolarCamera() {
    const popupData = getSolarPopupData();
    return popupData.camera || null;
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

function getToken() {
    return localStorage.getItem('pnsmrotoken');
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
    return document.querySelector(`[data-solar-camera-snapshot="${canvasId}"]`);
}

function setCameraState(canvasId, message, isHidden = false) {
    const state = document.querySelector(`[data-solar-camera-state="${canvasId}"]`);
    if (!state) {
        return;
    }

    state.textContent = message;
    state.classList.toggle('is-hidden', isHidden);
}

function getLiveModalInstance() {
    const modalElement = document.getElementById('popup-sol-live-modal');
    if (!modalElement || typeof bootstrap === 'undefined') {
        return null;
    }

    return bootstrap.Modal.getOrCreateInstance(modalElement);
}

function setLiveCameraState(message, isHidden = false) {
    const state = document.getElementById('popup-sol-live-state');
    if (!state) {
        return;
    }

    state.textContent = message;
    state.classList.toggle('is-hidden', isHidden);
}

function clearLiveCameraState() {
    setLiveCameraState('Connecting...');
}

let livePlayer = null;
let snapshotPlayer = null;

function destroyLiveCamera() {
    if (livePlayer) {
        try {
            livePlayer.destroy?.();
        } catch (error) {
            console.warn('Failed to destroy live solar popup camera player', error);
        }
    }

    livePlayer = null;
}

function destroySnapshotCamera() {
    if (snapshotPlayer) {
        try {
            snapshotPlayer.destroy?.();
        } catch (error) {
            console.warn('Failed to destroy solar popup snapshot player', error);
        }
    }

    snapshotPlayer = null;
}

function destroySolarCameras() {
    destroyLiveCamera();
    destroySnapshotCamera();
}

async function openLiveCamera(camera) {
    const canvas = document.getElementById('popup-sol-live-canvas');
    const modal = getLiveModalInstance();
    const token = getToken();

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
        const title = document.getElementById('popup-sol-live-title');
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
        console.error('Failed to load live solar popup camera', camera, error);
        setLiveCameraState('Camera stream unavailable');
        modal?.show();
    }
}

async function loadSnapshotCamera(camera) {
    const snapshotImage = getSnapshotImageElement(camera.canvasId);
    const snapshotCanvas = document.createElement('canvas');
    const token = getToken();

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
                console.warn('Failed to destroy solar snapshot player', destroyError);
            }
            player = null;
            snapshotPlayer = null;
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
                            'Failed to capture solar popup snapshot',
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

        snapshotPlayer = player;

        if (shouldDestroyPlayer) {
            destroySnapshotPlayer();
            shouldDestroyPlayer = false;
        }

        if (!snapshotReady) {
            snapshotTimeout = window.setTimeout(() => {
                if (snapshotReady) {
                    return;
                }

                console.warn('Snapshot timeout for solar popup camera', camera);
                setCameraState(camera.canvasId, 'Snapshot unavailable');
                destroySnapshotPlayer();
            }, 5000);
        }
    } catch (error) {
        console.error('Failed to load solar popup camera snapshot', camera, error);
        setCameraState(camera.canvasId, 'Camera stream unavailable');
    }
}

function bindSolarCameraCard() {
    const camera = getSolarCamera();
    const card = document.querySelector('[data-solar-camera-card]');

    if (!card || !camera) {
        return;
    }

    card.addEventListener('click', () => openLiveCamera(camera));
    card.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openLiveCamera(camera);
        }
    });
}

function buildFiveMinuteChartData(json) {
    const labels = buildFiveMinuteLabels();
    const indexByLabel = new Map(labels.map((label, index) => [label, index]));
    const total = Array.from({ length: labels.length }, () => null);
    const solar = Array.from({ length: labels.length }, () => null);
    const evn = Array.from({ length: labels.length }, () => null);

    (json.labels || []).forEach((label, index) => {
        const normalizedLabel = normalizeTimeLabel(label);
        const targetIndex = indexByLabel.get(normalizedLabel);

        if (targetIndex === undefined) {
            return;
        }

        const totalValue = Number(json.total?.[index]);
        const solarValue = Number(json.solar?.[index]);
        const evnValue = Number(json.evn?.[index]);

        total[targetIndex] = Number.isFinite(totalValue) ? totalValue : null;
        solar[targetIndex] = Number.isFinite(solarValue) ? solarValue : null;
        evn[targetIndex] = Number.isFinite(evnValue) ? evnValue : null;
    });

    return { labels, total, solar, evn };
}

function buildFiveMinuteLabels() {
    const labels = [];

    for (let hour = 0; hour < 24; hour += 1) {
        for (let minute = 0; minute < 60; minute += 5) {
            labels.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
        }
    }

    return labels;
}

function normalizeTimeLabel(label) {
    const text = String(label || '').trim();
    const match = text.match(/^(\d{2}):(\d{2})/);

    if (match) {
        return `${match[1]}:${match[2]}`;
    }

    const date = new Date(text);
    if (!Number.isNaN(date.getTime())) {
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    }

    return text;
}

onReady(() => {
    createSolarPopupPage().start();
});
