$(document).ready(function () {
    $(".camera").hover(
        function () {
            $(this).addClass("hover-effect");
        },
        function () {
            $(this).removeClass("hover-effect");
        }
    );
    adjustCameraPositions();
});

function removeAllChildElementsByClass(parent, className) {
    // Selects all descendants of "parent" with the given class
    const elements = parent.querySelectorAll(`.${className}`);
    elements.forEach(el => el.remove());
}

function loadCameras(cameras) {
    let container = document.getElementById('factory-container');
    removeAllChildElementsByClass(container, 'cameraElement');
    for (let key in cameras) {
        container.innerHTML += createCamera({ ...cameras[key], key });
    }
}

function createCamera(camera) {
    if (camera.key == '14.10' || camera.key == '14.11' || camera.key == '14.12') {
        return `<a class="cameraElement" href="javascript:void(0)" onclick="handleCameraClick('${camera.key}')">
                        <div id=${camera.ip} class="camera floor2" style="left: ${camera.position[0]}%; top: ${camera.position[1]}%;" data-id="${camera.key}">
                        <span class="camera-text">${camera.key}</span>
                        </div>
                    </a>`;
    }
    return `<a class="cameraElement" href="javascript:void(0)" onclick="handleCameraClick('${camera.key}')">
                        <div id=${camera.ip} class="camera" style="left: ${camera.position[0]}%; top: ${camera.position[1]}%;" data-id="${camera.key}">
                        <span class="camera-text">${camera.key}</span>
                        </div>
                    </a>`;
}

function handleCameraClick(key) {
    if (cameras[key].status == "Offline") {
        alert("Camera Offline: " + cameras[key].ip); // Show IP if offline
    } else {
        openModal(cameras[key].ip); // Open modal if online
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

async function adjustCameraPositions() {
    const factoryImage = document.getElementById("factory-layout");
    const cameraElements = document.querySelectorAll(".camera");

    cameraElements.forEach(camera => {
        const dataId = camera.getAttribute("data-id");
        const position = cameras[dataId].position; // Assume cameraPositions is an object storing original positions

        if (factoryImage) {
            const imageWidth = factoryImage.clientWidth;
            const imageHeight = factoryImage.clientHeight;

            const xPos = (position[0] / 100) * imageWidth;
            const yPos = (position[1] / 100) * imageHeight;

            camera.style.left = `${xPos}px`;
            camera.style.top = `${yPos}px`;
        }
    });
}



document.addEventListener("DOMContentLoaded", function () {
    const factoryImage = document.getElementById("factory-layout");

    // Run after image is loaded
    if (factoryImage.complete) {
        adjustCameraPositions();
    } else {
        factoryImage.onload = adjustCameraPositions;
    }

    // Update positions when window resizes
    window.addEventListener("load", adjustCameraPositions);
    window.addEventListener("resize", adjustCameraPositions);
});

let socket = null; // Store WebSocket instance globally
let cameraModalInstance = null;
let currentCameraRequestId = 0;

function getCameraModalInstance() {
    const modalElement = document.getElementById("cameraModal");
    if (!modalElement) {
        return null;
    }

    if (!cameraModalInstance) {
        cameraModalInstance = bootstrap.Modal.getOrCreateInstance(modalElement);
        modalElement.addEventListener("hidden.bs.modal", closeWebSocket);
    }

    return cameraModalInstance;
}

function closeWebSocket() {
    console.log("closeWebSocket");
    if (socket) {
        console.log("close");
        try {
            socket.destroy?.();
        } catch (error) {
            console.warn("Failed to destroy socket", error);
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
        ctx.fillStyle = "grey";
        ctx.fillRect(0, 0, newCanvas.width, newCanvas.height);
        
        console.log("🧹 Canvas Replaced & Reset to prevent context lock!");
    }
}

async function openModal(cameraIP) {
    console.log('openModal', cameraIP);
    const requestId = ++currentCameraRequestId;
    const modal = getCameraModalInstance();

    try {
        let token = localStorage.getItem('pnsmrotoken');
        if (!token) {
            alert("Phiên xác thực camera đã hết hạn. Vui lòng đăng nhập lại.");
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

$(document).ready(function () {
    const ipAddresses = [];
    for (let key in cameras) {
        ipAddresses.push(cameras[key].ip);
    }

    $.ajax({
        url: `http://${location.host}/camera/check-ping`,
        type: "POST",
        contentType: "application/json",
        data: JSON.stringify(ipAddresses),
        success: function (response) {
            for (let ping of response) {
                let element = document.getElementById(ping.ip);
                //set status
                for (let key in cameras) {
                    if (cameras[key].ip == ping.ip) {
                        cameras[key].status = ping.status;
                    }
                }

                if (element) { // Ensure element exists
                    element.classList.remove("ip-online");
                    element.classList.remove("ip-offline");
                    if (ping.status === "Online") {
                        element.classList.add("ip-online");
                    } else {
                        element.classList.add("ip-offline"); // ✅ Adds class
                    }
                } else {
                    console.warn("Element not found:", ping.ip);
                }
            }
        },
        error: function (xhr, status, error) {
            console.error("Error fetching ping results:", error);
        }
    });
});