document.addEventListener('DOMContentLoaded', () => {
    loadCameras(cameras);
    adjustCameraPositions();
});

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
    marker.className = ['camera', camera.variant && `camera--${camera.variant}`]
        .filter(Boolean)
        .join(' ');
    marker.style.left = `${camera.position[0]}%`;
    marker.style.top = `${camera.position[1]}%`;
    marker.dataset.id = camera.cameraId;

    label.className = 'camera-text';
    label.textContent = camera.cameraId;

    marker.appendChild(label);
    link.appendChild(marker);
    return link;
}

function handleCameraClick(cameraId) {
    const camera = cameras[cameraId];
    if (!camera) return;

    if (camera.status === 'Offline') {
        alert('Camera Offline: ' + camera.ip);
    } else {
        openModal(camera.ip);
    }
}

function resizeCanvas() {
    const canvas = document.getElementById('canvas-camera');
    if (canvas) {
        // Gán trực tiếp style qua JS để đảm bảo nó luôn đè lên các thuộc tính khác
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.objectFit = 'contain';
        canvas.style.display = 'block';
    }
}
// Resize on load & window resize
resizeCanvas();
window.addEventListener('resize', resizeCanvas);
window.addEventListener('beforeunload', closeWebSocket);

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

document.addEventListener('DOMContentLoaded', function () {
    const factoryImage = document.getElementById('factory-layout');

    // Run after image is loaded
    if (factoryImage.complete) {
        adjustCameraPositions();
    } else {
        factoryImage.onload = adjustCameraPositions;
    }

    // Update positions when window resizes
    window.addEventListener('load', adjustCameraPositions);
    window.addEventListener('resize', adjustCameraPositions);

    // Sidebar collapse/expand resizes the image without firing a window "resize" event, so watch it directly
    if (window.ResizeObserver) {
        new ResizeObserver(adjustCameraPositions).observe(factoryImage);
    }
});

let socket = null; // Store WebSocket instance globally
let cameraModalInstance = null;
let currentCameraRequestId = 0;

function getCameraModalInstance() {
    const modalElement = document.getElementById('cameraModal');
    if (!modalElement) {
        return null;
    }

    if (!cameraModalInstance) {
        cameraModalInstance = bootstrap.Modal.getOrCreateInstance(modalElement);
        modalElement.addEventListener('hidden.bs.modal', closeWebSocket);
    }

    return cameraModalInstance;
}

function closeWebSocket() {
    console.log('closeWebSocket');
    if (socket) {
        console.log('close');
        try {
            socket.destroy?.();
        } catch (error) {
            console.warn('Failed to destroy socket', error);
        }
    }
    socket = null;
    clearCanvas();
}

function clearCanvas() {
    const oldCanvas = document.getElementById('canvas-camera');
    if (oldCanvas) {
        // 1. Tạo mới hoàn toàn thẻ canvas để giải phóng context bị kẹt
        const newCanvas = document.createElement('canvas');
        newCanvas.id = 'canvas-camera';
        newCanvas.className = oldCanvas.className;

        // Giữ nguyên kích thước buffer nội tại
        newCanvas.width = oldCanvas.width;
        newCanvas.height = oldCanvas.height;

        // 2. Thay thế node cũ trong DOM
        oldCanvas.parentNode.replaceChild(newCanvas, oldCanvas);

        // 3. Khôi phục lại CSS thông qua hàm resizeCanvas đã có
        resizeCanvas();

        // 4. Fill nền xám cho canvas mới
        const ctx = newCanvas.getContext('2d');
        ctx.fillStyle = 'grey';
        ctx.fillRect(0, 0, newCanvas.width, newCanvas.height);

        console.log('🧹 Canvas Replaced & Reset to prevent context lock!');
    }
}

async function openModal(cameraIP) {
    console.log('openModal', cameraIP);
    const requestId = ++currentCameraRequestId;
    const modal = getCameraModalInstance();

    try {
        let token = localStorage.getItem('pnsmrotoken');
        if (!token) {
            alert('Phiên xác thực camera đã hết hạn. Vui lòng đăng nhập lại.');
            return;
        }

        closeWebSocket();
        clearCanvas();

        const canvas = document.getElementById('canvas-camera');
        if (!canvas) {
            throw new Error('Canvas camera not found');
        }

        function getHost() {
            let host = window.location.host;
            let match = host.match(/^([\w.-]+):(\d+)$/);

            if (!match) {
                host = `${host}:4344`;
            } else if (match[2] == '80') {
                host = `${match[1]}:4344`;
            }
            return host;
        }

        const host = getHost();
        const player = await loadPlayer({
            url: `ws://${host}/camera/stream/${cameraIP}?token=${token}`,
            canvas: canvas,
            wasmMemorySize: 64 * 1024 * 1024,
            disableGl: true,
            chunkSize: 512 * 1024,
            videoBufferSize: 1024 * 1024 * 8,
            connectionTimeout: 2500,
            disconnectThreshold: 2500
        });

        if (requestId !== currentCameraRequestId) {
            player.destroy?.();
            return;
        }

        socket = player;
        console.log('🎥 Player loaded:', cameraIP);
        modal?.show();
    } catch (error) {
        if (requestId === currentCameraRequestId) {
            closeWebSocket();
        }
        console.error('❌ Failed to load player:', error);

        const message = String(error?.message || '');
        if (message.includes('timeout') || message.includes('disconnected')) {
            alert('Camera này không được phép xem hoặc luồng camera hiện không khả dụng.');
        }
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
            throw new Error(`Camera status request failed: ${response.status}`);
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
        console.error('Error fetching camera statuses:', error);
    }
});
