import { WATER_OPERATIONAL } from './config.js';
import { WaterMonitor } from './water-monitor.js';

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

function getPopupData() {
    return (typeof window !== 'undefined' && window.waterPopupData) || {};
}

function prepareCameraCanvas(canvas) {
    canvas.width = 1280;
    canvas.height = 720;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.objectFit = 'contain';
    canvas.style.display = 'block';
}

function setCameraState(canvasId, message, isHidden = false) {
    const state = document.querySelector(`[data-water-camera-state="${canvasId}"]`);
    if (!state) return;
    state.textContent = message;
    state.classList.toggle('is-hidden', isHidden);
}

function getSnapshotImageElement(canvasId) {
    return document.querySelector(`[data-water-camera-snapshot="${canvasId}"]`);
}

function getLiveModalInstance() {
    const modalElement = document.getElementById('popup-water-live-modal');
    if (!modalElement || typeof bootstrap === 'undefined') {
        return null;
    }

    return bootstrap.Modal.getOrCreateInstance(modalElement);
}

function setLiveCameraState(message, isHidden = false) {
    const state = document.getElementById('popup-water-live-state');
    if (!state) return;
    state.textContent = message;
    state.classList.toggle('is-hidden', isHidden);
}

function clearLiveCameraState() {
    setLiveCameraState('Connecting...');
}

function getToken() {
    return localStorage.getItem('pnsmrotoken');
}

function getSnapshotCameraList() {
    const popupData = getPopupData();
    return Array.isArray(popupData.cameras) ? popupData.cameras : [];
}

let livePlayer = null;
let snapshotPlayers = new Set();
let popupWaterMonitor = null;

function destroyLiveCamera() {
    if (livePlayer) {
        try {
            livePlayer.destroy?.();
        } catch (error) {
            console.warn('Failed to destroy live popup water camera player', error);
        }
    }
    livePlayer = null;
}

function destroyPopupCameras() {
    popupWaterMonitor?.destroy();
    popupWaterMonitor = null;
    destroyLiveCamera();
    snapshotPlayers.forEach((player) => {
        try {
            player.destroy?.();
        } catch (error) {
            console.warn('Failed to destroy popup water snapshot player', error);
        }
    });
    snapshotPlayers.clear();
}

async function openLiveCamera(camera) {
    const canvas = document.getElementById('popup-water-live-canvas');
    const modal = getLiveModalInstance();
    const token = getToken();

    if (!canvas) return;

    if (!token) {
        setLiveCameraState('Camera authentication expired. Please sign in again.');
        modal?.show();
        return;
    }

    try {
        destroyLiveCamera();
        prepareCameraCanvas(canvas);
        const title = document.getElementById('popup-water-live-title');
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
        console.error('Failed to load live water popup camera', camera, error);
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
                console.warn('Failed to destroy water snapshot player', destroyError);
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
                            'Failed to capture water popup snapshot',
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

                console.warn('Snapshot timeout for water popup camera', camera);
                setCameraState(camera.canvasId, 'Snapshot unavailable');
                destroySnapshotPlayer();
            }, 5000);
        }
    } catch (error) {
        console.error('Failed to load water popup camera snapshot', camera, error);
        setCameraState(camera.canvasId, 'Camera stream unavailable');
    }
}

async function loadPopupCameras() {
    for (const camera of getSnapshotCameraList()) {
        await loadSnapshotCamera(camera);
    }
}

function bindCameraCards() {
    const cameras = getSnapshotCameraList();
    document.querySelectorAll('.popup-water-camera-card').forEach((card) => {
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
}

document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.popup-water') && !popupWaterMonitor) {
        try {
            popupWaterMonitor = new WaterMonitor(
                WATER_OPERATIONAL.meters,
                WATER_OPERATIONAL.fields,
                WATER_OPERATIONAL.settings
            );
        } catch (error) {
            console.error('Failed to start popup water monitor:', error);
        }
    }

    bindCameraCards();
    loadPopupCameras();

    const modalElement = document.getElementById('popup-water-live-modal');
    if (modalElement) {
        modalElement.addEventListener('hidden.bs.modal', () => {
            destroyLiveCamera();
            clearLiveCameraState();
        });
    }
});

window.addEventListener('beforeunload', destroyPopupCameras);
window.addEventListener('pagehide', destroyPopupCameras);
