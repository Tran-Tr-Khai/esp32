/**
 * POWER METER MONITORING (CLEAN VERSION)
 * - Giữ nguyên logic định vị của bạn (Hỗ trợ tốt thư viện Zoom)
 * - Đã loại bỏ hoàn toàn Mock Data và code rác.
 */

// 1. CẤU HÌNH (Giữ nguyên tọa độ của bạn)
const powerMeters = {

    'ws2/PP-05-02': {position: [75.2, 16.3], serverId: 'PM0001'}
};

const GRAFANA_BASE = '/grafana'; // <-- Đã đổi sang domain
const DASH_UID = 'adwxj4n';

function grafanaUrlFor(serverId, key) {
    // 1. Thời gian: Từ đầu tháng đến Hiện tại (để thấy dữ liệu real-time)
    const fromTime = "now/M";
    const toTime = "now/M%2B1M"; 
    
    // 2. Refresh rate
    const refreshRate = "10s";

    // 3. Các biến cố định bạn muốn (Category=Current, Phase=Average)
    // Tôi thêm var-serverId vào để Grafana biết đang lọc trạm nào
    // Nếu Dashboard của bạn không dùng biến serverId thì bỏ đoạn &var-serverId=${...} đi
    
    return `${GRAFANA_BASE}/d/${DASH_UID}/pwmeter-dashboard?` + 
           `orgId=1` +
           `&var-serverId=${encodeURIComponent(serverId)}` + // Biến động (theo từng trạm)
           `&var-category=Current` +  // Biến cố định
           `&var-phase=Average` +     // Biến cố định
           `&theme=light` +           // Giao diện sáng
           `&kiosk` +                 // <-- QUAN TRỌNG: Ẩn menu để nhúng đẹp hơn
           `&refresh=${refreshRate}` +
           `&from=${fromTime}` +
           `&to=${toTime}`;
}

function showGrafanaModal(url) {
    let modal = document.getElementById('grafana-modal');
    if (!modal) return;
    const iframe = modal.querySelector('iframe#grafana-iframe');
    if (iframe) {
        iframe.src = url;
    }
    modal.style.display = 'flex';
    document.body.style.overflow = 'hidden';
}

function closeGrafanaModal() {
    const modal = document.getElementById('grafana-modal');
    if (!modal) return;
    const iframe = modal.querySelector('iframe#grafana-iframe');
    if (iframe) iframe.src = 'about:blank';
    modal.style.display = 'none';
    document.body.style.overflow = '';
}

// 2. HÀM TẠO HTML & ĐỊNH VỊ (Giữ nguyên logic cũ của bạn vì nó hoạt động tốt nhất)
function loadPowerSensors(sensors) {
    const container = document.getElementById('diagram-wrapper');
    if (!container) return;

    // Xóa cũ
    container.querySelectorAll('.sensor-group').forEach(el => el.remove());

    // Tạo mới
    for (const [key, data] of Object.entries(sensors)) {
        const el = document.createElement('div');
        el.className = 'sensor-group';
        el.id = `group-${key}`; 
        
        // Lưu tọa độ % vào dataset
        el.dataset.posTop = data.position[0];
        el.dataset.posLeft = data.position[1];
        
            // HTML khung hiển thị + visible marker (marker positioned absolutely so it doesn't push data)
            el.innerHTML = `
                <div class="sensor-marker" title="Mở dashboard"></div>
                <div class="sensor-box">
                    <div class="sensor-val" id="val-${key}-kw">---</div>
                    <div class="sensor-val" id="val-${key}-v">---</div>
                    <div class="sensor-val" id="val-${key}-a">---</div>
                    <div class="sensor-val" id="val-${key}-cos">---</div>
                    <div class="sensor-val" id="val-${key}-kwh">---</div>
                </div>
            `;
            container.appendChild(el);

            // Click handler: mở modal Grafana (nút dot sẽ được dùng làm điểm nhấn clickable)
            if (data && data.serverId) {
                const marker = el.querySelector('.sensor-marker');
                const url = grafanaUrlFor(data.serverId, key);
                if (marker) {
                    marker.addEventListener('click', (ev) => {
                        ev.stopPropagation();
                        showGrafanaModal(url);
                    });
                }
                // cũng cho phép click vào toàn bộ group
                el.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    showGrafanaModal(url);
                });
            }
    }

    // Tính toán vị trí ngay lập tức
    setTimeout(() => updateSensorPositions(), 0);
}

// --- LOGIC ĐỊNH VỊ QUAN TRỌNG (CỦA BẠN) ---
function updateSensorPositions() {
    const img = document.getElementById('power-diagram-img');
    const wrapper = document.getElementById('diagram-wrapper');
    if (!img || !wrapper) return;

    const imgRect = img.getBoundingClientRect();
    const dispW = imgRect.width;
    const dispH = imgRect.height;

    // Cập nhật vị trí từng sensor theo %
    const groups = wrapper.querySelectorAll('.sensor-group');
    groups.forEach(g => {
        const topPercent = parseFloat(g.dataset.posTop || '0');
        const leftPercent = parseFloat(g.dataset.posLeft || '0');
        g.style.left = `${leftPercent}%`;
        g.style.top = `${topPercent}%`;
    });

    // Ép kích thước wrapper bằng kích thước ảnh (để tọa độ % hiển thị đúng)
    try {
        wrapper.style.width = `${Math.round(dispW)}px`;
        wrapper.style.height = `${Math.round(dispH)}px`;
        
        // CSS bắt buộc để wrapper hoạt động đúng
        wrapper.style.display = 'block';
        wrapper.style.position = 'relative';
        wrapper.style.marginLeft = 'auto';
        wrapper.style.marginRight = 'auto';
        
        // CSS bắt buộc cho ảnh
        img.style.position = 'absolute';
        img.style.left = '0';
        img.style.top = '0';
        img.style.width = '100%';
        img.style.height = '100%';
    } catch (e) {}
}

// 3. CLASS XỬ LÝ DỮ LIỆU (Đã làm sạch rác)
class PowerMeterMonitor {
    constructor() {
        this.updateInterval = null;
        this.refreshRate = 5000; 
        this.init();
    }

    init() {
        this.setupEventListeners(); // Cài đặt sự kiện Zoom/Resize
        this.fetchPowerData();      // Lấy dữ liệu lần đầu
        this.startWebSocket();      // Kết nối WebSocket
    }

    // Thiết lập các sự kiện để đảm bảo vị trí luôn đúng khi Zoom/Resize
    setupEventListeners() {
        // Resize window
        let resizeTimeout;
        const triggerUpdate = () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => updateSensorPositions(), 50);
        };

        window.addEventListener('resize', triggerUpdate);
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', triggerUpdate);
            window.visualViewport.addEventListener('scroll', triggerUpdate);
        }

        // Image load
        const img = document.getElementById('power-diagram-img');
        if (img) img.addEventListener('load', triggerUpdate);

        // ResizeObserver (cho các thay đổi layout khác)
        try {
            const ro = new ResizeObserver(triggerUpdate);
            if (img) ro.observe(img);
            const wrapper = document.getElementById('diagram-wrapper');
            if (wrapper) ro.observe(wrapper);
            ro.observe(document.body);
        } catch (e) {}

        // Auto update data fallback (Polling)
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.stopAutoUpdate();
            else {
                this.startAutoUpdate();
                this.fetchPowerData();
            }
        });
        this.startAutoUpdate();
    }

    // --- DATA HANDLING ---

    startAutoUpdate() {
        if (this.updateInterval) clearInterval(this.updateInterval);
        this.updateInterval = setInterval(() => this.fetchPowerData(), this.refreshRate);
    }

    stopAutoUpdate() {
        if (this.updateInterval) {
            clearInterval(this.updateInterval);
            this.updateInterval = null;
        }
    }

    async fetchPowerData() {
        try {
            const response = await fetch('/powermeter/powermeter_data'); 
            if (response.ok) {
                const serverData = await response.json();
                // Dùng chung hàm xử lý với WebSocket
                this.handleIncomingStates(serverData); 
            }
        } catch (error) {
            console.error('Lỗi API:', error);
        }
    }

    startWebSocket() {
        const scheme = (location.protocol === 'https:') ? 'wss://' : 'ws://';
        const wsUrl = scheme + location.host + '/powermeter/ws';
        let ws;

        const connect = () => {
            ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                console.log('[WS] Connected');
                // Có WS thì tắt polling đỡ tốn tài nguyên
                this.stopAutoUpdate(); 
            };
            ws.onmessage = (evt) => {
                try {
                    const msg = JSON.parse(evt.data);
                    if (msg && msg.type === 'powermeter_update' && msg.payload) {
                        this.handleIncomingStates(msg.payload);
                    }
                } catch (e) {}
            };
            ws.onclose = () => {
                console.log('[WS] Closed. Reconnecting & Polling...');
                this.startAutoUpdate(); // Mất WS thì bật lại polling
                setTimeout(connect, 3000);
            };
        };
        connect();
    }

    // Hàm xử lý trung tâm (API và WS đều đổ về đây)
    handleIncomingStates(payload) {
        const pmStates = payload.powermeter_states || {};
        
        // Update từng trạm
        for (const [uiKey, config] of Object.entries(powerMeters)) {
            const raw = pmStates[config.serverId];
            if (raw) {
                this.updateText(`val-${uiKey}-kw`, raw.power_total);
                this.updateText(`val-${uiKey}-v`, raw.voltage_LL_avg);
                this.updateText(`val-${uiKey}-a`, raw.current_avg);
                this.updateText(`val-${uiKey}-cos`, raw.power_factor, '', 2);
                this.updateText(`val-${uiKey}-kwh`, raw.energy_kWh, '', 0);
            }
            // Set marker color: green if data exists, red if not
            try {
                const groupEl = document.getElementById(`group-${uiKey}`);
                if (groupEl) {
                    const marker = groupEl.querySelector('.sensor-marker');
                    if (marker) {
                        marker.classList.remove('marker-ok', 'marker-alert');
                        if (raw) marker.classList.add('marker-ok');
                        else marker.classList.add('marker-alert');
                    }
                }
            } catch (e) {}
        }
        
        // Update thời gian
        if (payload.current_time) {
            const el = document.getElementById('current-datetime');
            if (el) el.innerText = new Date(payload.current_time).toLocaleString('vi-VN');
        }
    }

    updateText(id, value, unit = '', decimals = 1) {
        const el = document.getElementById(id);
        if (el && value !== undefined) {
            const valNum = parseFloat(value);
            const text = isNaN(valNum) ? value : valNum.toFixed(decimals) + unit;
            
            if (el.innerText !== text) {
                el.innerText = text;
                el.classList.remove('updated');
                void el.offsetWidth; 
                el.classList.add('updated');
            }
        }
    }
}

// Khởi chạy
document.addEventListener('DOMContentLoaded', () => {
    loadPowerSensors(powerMeters);
    window.powerMeterMonitor = new PowerMeterMonitor();

    // Modal close bindings
    const grafanaClose = document.getElementById('grafana-close');
    const grafanaBackdrop = document.getElementById('grafana-backdrop');
    const grafanaModal = document.getElementById('grafana-modal');
    if (grafanaClose) grafanaClose.addEventListener('click', closeGrafanaModal);
    if (grafanaBackdrop) grafanaBackdrop.addEventListener('click', closeGrafanaModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeGrafanaModal();
    });
});