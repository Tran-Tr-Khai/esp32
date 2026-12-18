const CAMERA_MESSAGES = {
    restricted: 'Bạn không có quyền xem camera này.',
    streamUnavailable: 'Không thể kết nối đến luồng camera. Vui lòng thử lại sau.'
};

function removeAllChildElementsByClass(parent, className) {
    if (!parent) return;

    const elements = parent.querySelectorAll(`.${className}`);
    elements.forEach((el) => el.remove());
}

function loadCameras(cameraMap) {
    const container = document.getElementById('factory-container');
    if (!container) return;

    removeAllChildElementsByClass(container, 'cameraElement');

    Object.entries(cameraMap).forEach(([cameraId, camera]) => {
        container.appendChild(createCamera({ ...camera, cameraId }));
    });
}

function createCamera(camera) {
    const link = document.createElement('a');
    const marker = document.createElement('div');
    const label = document.createElement('span');

    link.className = 'cameraElement';
    link.href = '#';
    link.dataset.cameraId = camera.cameraId;
    link.addEventListener('click', (event) => {
        event.preventDefault();
        handleCameraClick(camera.cameraId);
    });

    marker.id = camera.ip;
    marker.className = [
        'camera',
        camera.variant && `camera--${camera.variant}`,
        !camera.canView && 'camera--restricted'
    ]
        .filter(Boolean)
        .join(' ');
    marker.style.left = `${camera.position[0]}%`;
    marker.style.top = `${camera.position[1]}%`;
    marker.dataset.id = camera.cameraId;

    if (!camera.canView) {
        link.setAttribute('aria-label', `Camera ${camera.cameraId}: bạn không có quyền xem`);
        link.title = CAMERA_MESSAGES.restricted;
    }

    label.className = 'camera-text';
    label.textContent = camera.cameraId;

    marker.appendChild(label);
    link.appendChild(marker);
    return link;
}

function handleCameraClick(cameraId) {
    const camera = cameras[cameraId];
    if (!camera) return;

    if (!camera.canView) {
        alert(CAMERA_MESSAGES.restricted);
    } else if (camera.status === 'Offline') {
        alert(`Camera ${cameraId} (${camera.ip}) hiện đang ngoại tuyến.`);
    } else {
        openModal(camera.ip);
    }
}

function adjustCameraPositions() {
    const cameraElements = document.querySelectorAll('.camera');

    cameraElements.forEach((camera) => {
        const dataId = camera.getAttribute('data-id');
        const position = cameras[dataId]?.position;
        if (!position) return;

        camera.style.left = `${position[0]}%`;
        camera.style.top = `${position[1]}%`;
    });
}

document.addEventListener('DOMContentLoaded', () => {
    loadCameras(cameras);

    const factoryImage = document.getElementById('factory-layout');
    if (!factoryImage) return;

    if (factoryImage.complete) {
        adjustCameraPositions();
    } else {
        factoryImage.onload = adjustCameraPositions;
    }

    window.addEventListener('resize', adjustCameraPositions);
    window.addEventListener('beforeunload', closeWebSocket);

    if (window.ResizeObserver) {
        new ResizeObserver(adjustCameraPositions).observe(factoryImage);
    }
});

let player = null;
let cameraModalInstance = null;
let currentCameraRequestId = 0;
let cameraCanvasSizeObserver = null;

function fitCameraCanvas() {
    const canvas = document.getElementById('canvas-camera');
    if (!canvas || !canvas.width || !canvas.height) return;

    const maxWidth = window.innerWidth * 0.96;
    const maxHeight = window.innerHeight * 0.9;
    const scale = Math.min(maxWidth / canvas.width, maxHeight / canvas.height);

    canvas.style.width = `${Math.round(canvas.width * scale)}px`;
    canvas.style.height = `${Math.round(canvas.height * scale)}px`;
}

function observeCameraCanvasSize(canvas) {
    cameraCanvasSizeObserver?.disconnect();
    if (!canvas || !window.MutationObserver) return;

    cameraCanvasSizeObserver = new MutationObserver(fitCameraCanvas);
    cameraCanvasSizeObserver.observe(canvas, {
        attributes: true,
        attributeFilter: ['width', 'height']
    });
}

document.addEventListener('DOMContentLoaded', () => {
    observeCameraCanvasSize(document.getElementById('canvas-camera'));
    window.addEventListener('resize', fitCameraCanvas);
});

function getCameraModalInstance() {
    const modalElement = document.getElementById('cameraModal');
    if (!modalElement) {
        return null;
    }

    if (!cameraModalInstance) {
        // Keep the dialog in the same stacking context as Bootstrap's backdrop.
        document.body.appendChild(modalElement);
        cameraModalInstance = bootstrap.Modal.getOrCreateInstance(modalElement);
        modalElement.addEventListener('hidden.bs.modal', closeWebSocket);
    }

    return cameraModalInstance;
}

function closeWebSocket() {
    currentCameraRequestId += 1;
    if (player) {
        try {
            player.destroy?.();
        } catch (error) {
            console.warn('Không thể đóng trình phát camera:', error);
        }
    }
    player = null;
    clearCanvas();
}

function clearCanvas() {
    const oldCanvas = document.getElementById('canvas-camera');
    if (oldCanvas) {
        const newCanvas = document.createElement('canvas');
        newCanvas.id = 'canvas-camera';
        newCanvas.className = oldCanvas.className;

        newCanvas.width = oldCanvas.width;
        newCanvas.height = oldCanvas.height;

        oldCanvas.parentNode.replaceChild(newCanvas, oldCanvas);
        observeCameraCanvasSize(newCanvas);
        const ctx = newCanvas.getContext('2d');
        ctx.fillStyle = 'grey';
        ctx.fillRect(0, 0, newCanvas.width, newCanvas.height);
    }
}

async function openModal(cameraIP) {
    const modal = getCameraModalInstance();
    closeWebSocket();
    const requestId = ++currentCameraRequestId;

    try {
        const canvas = document.getElementById('canvas-camera');
        if (!canvas) {
            throw new Error('Không tìm thấy vùng hiển thị camera');
        }

        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const cameraPlayer = await loadPlayer({
            url: `${protocol}//${window.location.host}/camera/stream/${cameraIP}`,
            canvas: canvas,
            wasmMemorySize: 64 * 1024 * 1024,
            disableGl: true,
            chunkSize: 512 * 1024,
            videoBufferSize: 1024 * 1024 * 8,
            connectionTimeout: 2500,
            disconnectThreshold: 2500
        });

        if (requestId !== currentCameraRequestId) {
            cameraPlayer.destroy?.();
            return;
        }

        player = cameraPlayer;
        fitCameraCanvas();
        modal?.show();
        requestAnimationFrame(fitCameraCanvas);
    } catch (error) {
        if (requestId === currentCameraRequestId) {
            closeWebSocket();
        }
        console.error('Không thể tải luồng camera:', error);
        alert(CAMERA_MESSAGES.streamUnavailable);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const camerasByIp = new Map(Object.values(cameras).map((camera) => [camera.ip, camera]));

    try {
        const response = await fetch(
            `/camera/status?layout=${encodeURIComponent(cameraPage.layoutId)}`,
            { headers: { Accept: 'application/json' } }
        );

        if (!response.ok) {
            throw new Error(`Không thể lấy trạng thái camera: ${response.status}`);
        }

        const statuses = await response.json();
        statuses.forEach((ping) => {
            const camera = camerasByIp.get(ping.ip);
            const element = document.getElementById(ping.ip);
            if (!camera || !element) return;

            camera.status = ping.status;
            element.classList.toggle('ip-online', ping.status === 'Online');
            element.classList.toggle('ip-offline', ping.status !== 'Online');
        });
    } catch (error) {
        console.error('Không thể lấy trạng thái camera:', error);
    }
});
