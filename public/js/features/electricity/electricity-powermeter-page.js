import { createElectricityApiClient } from './electricity-api-client.js';
import { createSolarApiClient } from '../solar/solar-api-client.js';

// 1. CẤU HÌNH (Giữ nguyên tọa độ của bạn)
const powerMeters = {
    'ws2/PP-05-02': {
        position: [394.5, 142], // [Top%, Left%]
        serverId: 'PM0001'
    },
    'PP-05-01': { position: [394.5, 68], serverId: 'PM0002' },
    'PP-05-03': { position: [548.5, 68], serverId: 'PM0003' },
    'PP-05-05': { position: [548.5, 142], serverId: 'PM0004' },
    'PP-07-03': { position: [394.5, 728], serverId: 'PM0015' },
    'PP-07-01': { position: [394.5, 580], serverId: 'PM0013' },
    'PP-05-06': { position: [394.5, 233], serverId: 'PM0005' },
    'PP-05-08': { position: [548.5, 233], serverId: 'PM0007' },
    'PP-07-02': { position: [394.5, 652], serverId: 'PM0014' },
    'PP-06-01': { position: [394.5, 406.5], serverId: 'PM0009' },
    'PP-06-02': { position: [394.5, 479], serverId: 'PM0010' },
    'PP-06-03': { position: [548.5, 406.5], serverId: 'PM0011' },
    'PP-06-04': { position: [548.5, 479], serverId: 'PM0012' },
    'PP-04': { position: [548.5, 600], serverId: 'PM0016' },
    'Dirty water': { position: [711, 479], serverId: 'PM0023' },
    Domitory: { position: [711, 662], serverId: 'PM0025' },
    'PP-10': { position: [548.5, 715.5], serverId: 'PM0017' },
    Circulation: { position: [711, 406.5], serverId: 'PM0022' },
    'PP-05-10': { position: [548.5, 305], serverId: 'PM0008' },
    'PP-05-7': { position: [394.5, 305], serverId: 'PM0006' },
    'MSB 1': { position: [226, 138], serverId: 'PM0018' },
    'MSB 2': { position: [226, 372], serverId: 'PM0019' },
    'MSB 3': { position: [226, 260], serverId: 'PM0020' },
    'MSB 4': { position: [226, 583], serverId: 'PM0021' }
};

// EVN framed button config (rectangle with label)
const evnButtonConfig = {
    id: 'evn-frame',
    groupId: 'evn-frame-group',
    position: [140, 54], // [top, left] in viewBox units
    width: 80, // viewBox units
    height: 35,
    rx: 1.0, // corner radius
    stroke: '#2e7d32',
    strokeWidth: 0.7,
    fill: 'rgba(255,255,255,0.95)',
    label: 'EVN Dashboard',
    labelColor: '#111'
};

// Solar framed button config
const solarButtonConfig = {
    id: 'solar-frame',
    groupId: 'solar-frame-group',
    position: [150, 715], // [top, left] in viewBox units — right side
    width: 80,
    height: 35,
    rx: 1.0,
    stroke: '#f57c00',
    strokeWidth: 0.7,
    fill: 'rgba(255,255,255,0.95)',
    label: 'Solar Dashboard',
    labelColor: '#111',
    url: 'http://pnsmro.site/solar'
};

const api = createElectricityApiClient();
const solarApi = createSolarApiClient();

function createEvnButton() {
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;

    // remove old group if present
    const old = svg.querySelector(`#${evnButtonConfig.groupId}`);
    if (old) old.remove();

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', evnButtonConfig.groupId);
    g.setAttribute('class', 'evn-frame-group');
    g.style.cursor = 'pointer';

    const top = Number(evnButtonConfig.position[0]);
    const left = Number(evnButtonConfig.position[1]);
    const w = Number(evnButtonConfig.width);
    const h = Number(evnButtonConfig.height);

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(left - w / 2));
    rect.setAttribute('y', String(top - h / 2));
    rect.setAttribute('width', String(w));
    rect.setAttribute('height', String(h));
    rect.setAttribute('rx', String(evnButtonConfig.rx));
    rect.setAttribute('fill', evnButtonConfig.fill);
    rect.setAttribute('stroke', evnButtonConfig.stroke);
    rect.setAttribute('stroke-width', String(evnButtonConfig.strokeWidth));
    rect.setAttribute('class', 'evn-frame-rect');

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', String(left));
    text.setAttribute('y', String(top));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('class', 'evn-frame-label');
    text.setAttribute('fill', evnButtonConfig.labelColor);
    text.textContent = evnButtonConfig.label;

    g.appendChild(rect);
    g.appendChild(text);

    // Add energy readings below button
    const fontSize = 7.6;
    const rowSpacing = 9.3;
    const startY = top + h / 2 + 8; // Start below the button

    const energyLabels = [
        { id: 'evn-energy-total', label: 'Total:' },
        { id: 'evn-energy-normal', label: 'Normal:' },
        { id: 'evn-energy-rush', label: 'Rush:' },
        { id: 'evn-energy-off', label: 'Off:' }
    ];

    energyLabels.forEach((item, i) => {
        const y = startY + i * rowSpacing;

        // Label text (left-aligned)
        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', String(left - w / 2 + 2));
        labelText.setAttribute('y', String(y));
        labelText.setAttribute('text-anchor', 'start');
        labelText.setAttribute('font-size', String(fontSize));
        labelText.setAttribute('fill', '#333');
        labelText.setAttribute('class', 'evn-energy-label');
        labelText.textContent = item.label;

        // Value text (right-aligned)
        const valueText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        valueText.setAttribute('id', item.id);
        valueText.setAttribute('x', String(left + w / 2 - 2));
        valueText.setAttribute('y', String(y));
        valueText.setAttribute('text-anchor', 'end');
        valueText.setAttribute('font-size', String(fontSize));
        valueText.setAttribute('fill', '#2e7d32');
        valueText.setAttribute('font-weight', 'bold');
        valueText.setAttribute('class', 'evn-energy-value');
        valueText.textContent = '---';

        g.appendChild(labelText);
        g.appendChild(valueText);
    });

    g.addEventListener('click', (e) => {
        e.stopPropagation();
        window.location.href =
            '/electricity/kpi?location=' + encodeURIComponent('EVN (Electricity Company)');
    });

    svg.appendChild(g);
}

function setEvnButtonPosition(top, left) {
    evnButtonConfig.position = [Number(top), Number(left)];
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;
    const g = svg.querySelector(`#${evnButtonConfig.groupId}`);
    if (!g) return;
    const rect = g.querySelector('rect');
    const text = g.querySelector('text');
    const topN = Number(evnButtonConfig.position[0]);
    const leftN = Number(evnButtonConfig.position[1]);
    const w = Number(evnButtonConfig.width);
    const h = Number(evnButtonConfig.height);
    if (rect) {
        rect.setAttribute('x', String(leftN - w / 2));
        rect.setAttribute('y', String(topN - h / 2));
    }
    if (text) {
        text.setAttribute('x', String(leftN));
        text.setAttribute('y', String(topN));
    }
}

function setEvnButtonLabel(label) {
    evnButtonConfig.label = String(label);
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;
    const text = svg.querySelector(`#${evnButtonConfig.groupId} text`);
    if (text) text.textContent = evnButtonConfig.label;
}

window.setEvnButtonPosition = setEvnButtonPosition;
window.setEvnButtonLabel = setEvnButtonLabel;

function createSolarButton() {
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;

    const old = svg.querySelector(`#${solarButtonConfig.groupId}`);
    if (old) old.remove();

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', solarButtonConfig.groupId);
    g.setAttribute('class', 'solar-frame-group');
    g.style.cursor = 'pointer';

    const top = Number(solarButtonConfig.position[0]);
    const left = Number(solarButtonConfig.position[1]);
    const w = Number(solarButtonConfig.width);
    const h = Number(solarButtonConfig.height);

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(left - w / 2));
    rect.setAttribute('y', String(top - h / 2));
    rect.setAttribute('width', String(w));
    rect.setAttribute('height', String(h));
    rect.setAttribute('rx', String(solarButtonConfig.rx));
    rect.setAttribute('fill', solarButtonConfig.fill);
    rect.setAttribute('stroke', solarButtonConfig.stroke);
    rect.setAttribute('stroke-width', String(solarButtonConfig.strokeWidth));

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', String(left));
    text.setAttribute('y', String(top));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('class', 'evn-frame-label');
    text.setAttribute('fill', solarButtonConfig.labelColor);
    text.textContent = solarButtonConfig.label;

    g.appendChild(rect);
    g.appendChild(text);

    const fontSize = 7.6;
    const rowSpacing = 9.3;
    const startY = top + h / 2 + 8;
    const powerLabels = [
        { id: 'solar-power-total', label: 'Total:', color: '#64748b' },
        { id: 'solar-power-solar', label: 'Solar:', color: '#f57c00' },
        { id: 'solar-power-evn', label: 'EVN:', color: '#2563eb' }
    ];

    powerLabels.forEach((item, i) => {
        const y = startY + i * rowSpacing;

        const labelText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        labelText.setAttribute('x', String(left - w / 2 + 2));
        labelText.setAttribute('y', String(y));
        labelText.setAttribute('text-anchor', 'start');
        labelText.setAttribute('font-size', String(fontSize));
        labelText.setAttribute('fill', '#333');
        labelText.setAttribute('class', 'solar-power-label');
        labelText.textContent = item.label;

        const valueText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        valueText.setAttribute('id', item.id);
        valueText.setAttribute('x', String(left + w / 2 - 2));
        valueText.setAttribute('y', String(y));
        valueText.setAttribute('text-anchor', 'end');
        valueText.setAttribute('font-size', String(fontSize));
        valueText.setAttribute('fill', item.color);
        valueText.setAttribute('font-weight', 'bold');
        valueText.setAttribute('class', 'solar-power-value');
        valueText.textContent = '---';

        g.appendChild(labelText);
        g.appendChild(valueText);
    });

    g.addEventListener('click', (e) => {
        e.stopPropagation();
        window.location.href = '/solar';
    });

    svg.appendChild(g);
}

// --- CẤU HÌNH GRAFANA ---
const GRAFANA_BASE = '/grafana';
const DASH_UID = 'adwxj4n'; // UID Dashboard của bạn

function grafanaUrlFor(serverId, key) {
    const fromTime = 'now/M';
    const toTime = 'now/M%2B1M';
    const refreshRate = '10s';

    return (
        `${GRAFANA_BASE}/d/${DASH_UID}/pwmeter-dashboard?` +
        `orgId=1` +
        `&var-serverId=${encodeURIComponent(serverId)}` +
        `&var-category=Current` +
        `&var-phase=Average` +
        `&theme=light` +
        `&kiosk` +
        `&refresh=${refreshRate}` +
        `&from=${fromTime}` +
        `&to=${toTime}`
    );
}

// --- LOGIC MODAL ---
function showGrafanaModal(url) {
    let modal = document.getElementById('grafana-modal');
    if (!modal) return;
    const iframe = modal.querySelector('iframe#grafana-iframe');
    if (iframe) iframe.src = url;

    modal.style.display = 'flex';
    // Animation fade-in nhẹ
    setTimeout(() => modal.classList.add('active'), 10);
    document.body.style.overflow = 'hidden';
}

function closeGrafanaModal() {
    const modal = document.getElementById('grafana-modal');
    if (!modal) return;

    modal.classList.remove('active');
    setTimeout(() => {
        const iframe = modal.querySelector('iframe#grafana-iframe');
        if (iframe) iframe.src = 'about:blank'; // Reset iframe để dừng tải
        modal.style.display = 'none';
        document.body.style.overflow = '';
    }, 300); // Đợi animation xong
}

// --- 2. HÀM TẠO SVG & ĐỊNH VỊ ---
function loadPowerSensors(sensors) {
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;
    const layer = svg.querySelector('#sensor-layer');
    if (!layer) return;

    // Xóa cũ
    while (layer.firstChild) layer.removeChild(layer.firstChild);

    // Tạo mới từng trạm
    for (const [key, data] of Object.entries(sensors)) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('id', `group-${key}`);
        g.dataset.posTop = data.position[0];
        g.dataset.posLeft = data.position[1];

        // --- TÍCH HỢP GRAFANA CLICK ---
        if (data.serverId) {
            g.style.cursor = 'pointer'; // Hiển thị con trỏ tay

            // Tạo một hình chữ nhật trong suốt bao quanh để dễ bấm (Hitbox)
            const hitBox = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            hitBox.setAttribute('x', '-15'); // Mở rộng sang trái
            hitBox.setAttribute('y', '-30'); // Mở rộng lên trên
            hitBox.setAttribute('width', '45'); // Chiều rộng vùng bấm
            hitBox.setAttribute('height', '50'); // Chiều cao vùng bấm
            hitBox.setAttribute('fill', 'transparent'); // Trong suốt
            //hitBox.setAttribute('stroke', 'red'); // Bật dòng này nếu muốn debug vùng bấm
            g.appendChild(hitBox);

            // Sự kiện Click
            g.addEventListener('click', (e) => {
                e.stopPropagation();
                const url = grafanaUrlFor(data.serverId, key);
                showGrafanaModal(url);
            });
        }

        // Định vị
        const left = parseFloat(data.position[1] || 0);
        const top = parseFloat(data.position[0] || 0);
        g.setAttribute('transform', `translate(${left}, ${top})`);

        // Cấu hình Text
        const fontSize = 8.75;
        const rowSpacing = 11.8;

        const lines = ['kw', 'v', 'a', 'cos', 'kwh'];
        const centerOffset = (lines.length - 1) / 2;
        const topY = -centerOffset * rowSpacing;
        const circleX = 12;
        const circleY = topY - 21;

        // Add status indicator circle (top-left of the text group)
        const statusCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        statusCircle.setAttribute('id', `status-${key}`);
        statusCircle.setAttribute('class', 'status-indicator');

        // Gán tọa độ đã tính ở trên
        statusCircle.setAttribute('cx', String(circleX));
        statusCircle.setAttribute('cy', String(circleY));

        statusCircle.setAttribute('r', '3.8');
        statusCircle.setAttribute('fill', '#999');
        statusCircle.setAttribute('stroke-width', '0.5');
        g.appendChild(statusCircle);

        lines.forEach((ln, i) => {
            const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            t.setAttribute('id', `val-${key}-${ln}`);
            t.setAttribute('class', 'sensor-text');
            t.setAttribute('x', '0');
            const y = (i - centerOffset) * rowSpacing;
            t.setAttribute('y', `${y}`);
            t.setAttribute('font-size', String(fontSize));
            t.textContent = '---';
            g.appendChild(t);
        });

        layer.appendChild(g);
    }

    setTimeout(() => updateSensorPositions(), 0);
}

function updateSensorPositions() {
    const svg = document.getElementById('power-diagram-svg');
    if (!svg) return;
    const layer = svg.querySelector('#sensor-layer');
    if (!layer) return;

    const groups = layer.querySelectorAll('g');
    groups.forEach((g) => {
        const topPercent = parseFloat(g.dataset.posTop || '0');
        const leftPercent = parseFloat(g.dataset.posLeft || '0');
        g.setAttribute('transform', `translate(${leftPercent}, ${topPercent})`);
    });
}

// Public helper: set the status button state for a sensor key ('online'|'offline'|'customColor')
function setSensorButtonState(key, stateOrColor) {
    const btn = document.querySelector(`#group-${key} .sensor-button`);
    if (!btn) return false;
    btn.classList.remove('online', 'offline');
    if (stateOrColor === 'online') btn.classList.add('online');
    else if (stateOrColor === 'offline') btn.classList.add('offline');
    else {
        // treat as color string (e.g. '#ff0' or 'orange')
        btn.style.fill = String(stateOrColor);
    }
    return true;
}

// 3. CLASS XỬ LÝ DỮ LIỆU (Đã làm sạch rác)
class PowerMeterMonitor {
    constructor() {
        this.updateInterval = null;
        this.updateInFlight = false;
        this.refreshRate = 4790;
        this.init();
    }

    init() {
        this.setupEventListeners(); // Cài đặt sự kiện Zoom/Resize
        this.fetchPowerData(); // Lấy dữ liệu lần đầu
        //this.startWebSocket();      // Kết nối WebSocket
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
        // SVG image / SVG element (we moved to an SVG-based diagram)
        const svgImg = document.getElementById('power-diagram-img-svg');
        const svg = document.getElementById('power-diagram-svg');
        if (svgImg) {
            try {
                svgImg.addEventListener('load', triggerUpdate);
            } catch (e) {}
        }
        if (svg) {
            try {
                svg.addEventListener('load', triggerUpdate);
            } catch (e) {}
        }

        // ResizeObserver (cho các thay đổi layout khác)
        try {
            const ro = new ResizeObserver(triggerUpdate);
            // observe the svg and the wrapper for layout changes
            if (svg) ro.observe(svg);
            if (svgImg) ro.observe(svgImg);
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
        if (this.updateInFlight) return;
        this.updateInFlight = true;

        try {
            const serverData = await api.getPowermeterData();
            // Dùng chung hàm xử lý với WebSocket
            this.handleIncomingStates(serverData);
        } catch (error) {
            console.error('Lỗi API:', error);
        }

        try {
            await this.fetchSolarLatestPower();
        } finally {
            this.updateInFlight = false;
        }
    }

    async fetchSolarLatestPower() {
        try {
            const json = await solarApi.getLatestPower();
            if (!json.success || !json.data) return;

            this.updateText('solar-power-total', json.data.total, ' kW', 1, true);
            this.updateText('solar-power-solar', json.data.solar, ' kW', 1, true);
            this.updateText('solar-power-evn', json.data.evn, ' kW', 1, true);
        } catch (error) {
            console.error('Lỗi API solar latest:', error);
        }
    }

    startWebSocket() {
        const scheme = location.protocol === 'https:' ? 'wss://' : 'ws://';
        const wsUrl = scheme + location.host + '/electricity/ws';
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
        const deviceStatuses = payload.device_statuses || {};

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

            // Update status indicator color
            const statusInfo = deviceStatuses[config.serverId];
            if (statusInfo) {
                this.updateStatusIndicator(uiKey, statusInfo.is_online);
            }
        }

        // Update EVN energy readings
        if (payload.evn_energy) {
            this.updateText('evn-energy-total', payload.evn_energy.energy_total, '', 0, true);
            this.updateText('evn-energy-normal', payload.evn_energy.energy_normal, '', 0, true);
            this.updateText('evn-energy-rush', payload.evn_energy.energy_rush, '', 0, true);
            this.updateText('evn-energy-off', payload.evn_energy.energy_off, '', 0, true);
        }

        // Update thời gian
        if (payload.current_time) {
            const el = document.getElementById('current-datetime');
            if (el) el.innerText = new Date(payload.current_time).toLocaleString('vi-VN');
        }
    }

    updateText(id, value, unit = '', decimals = 1, noShortFormat = false) {
        // Works for both HTML elements and SVG <text> elements
        const el = document.getElementById(id);
        if (!el || value === undefined) return;

        const formatShort = (v, d) => {
            const n = Number(v);
            if (isNaN(n)) return String(v);
            const mag = Math.abs(n);
            // if (mag >= 1e6) return (n / 1e6).toFixed(1) + 'M';
            if (mag >= 1e3) return (n / 1e3).toFixed(2);
            return n.toLocaleString(undefined, { maximumFractionDigits: d });
        };

        const formatFull = (v, d) => {
            const n = Number(v);
            if (isNaN(n)) return String(v);
            return n.toLocaleString('en-US', {
                minimumFractionDigits: d,
                maximumFractionDigits: d
            });
        };

        const isNumberLike = !isNaN(parseFloat(value)) && isFinite(value);
        const text = isNumberLike
            ? (noShortFormat ? formatFull(value, decimals) : formatShort(value, decimals)) + unit
            : String(value);

        // Update SVG textContent or HTML innerText
        const prev = el.textContent || el.innerText || '';
        if (prev !== text) {
            if (typeof el.textContent !== 'undefined') el.textContent = text;
            else el.innerText = text;

            // simple update animation using class toggle (works for SVG via CSS)
            el.classList.remove('updated');
            // Force reflow for animation
            void (el.getBBox && el.getBBox());
            el.classList.add('updated');
        }
    }

    updateStatusIndicator(key, isOnline) {
        const circle = document.getElementById(`status-${key}`);
        if (!circle) return;

        // Update color: green for online, red for offline
        const color = isOnline ? '#4caf50' : '#f44336'; // Green / Red
        const prevColor = circle.getAttribute('fill');

        if (prevColor !== color) {
            circle.setAttribute('fill', color);

            // Add pulse animation for state changes
            circle.classList.remove('status-pulse');
            void circle.getBBox(); // Force reflow
            circle.classList.add('status-pulse');

            // Remove animation class after animation completes
            setTimeout(() => circle.classList.remove('status-pulse'), 500);
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Create SVG sensor overlays first, then start monitor
    try {
        loadPowerSensors(powerMeters);
    } catch (e) {}
    try {
        createEvnButton();
    } catch (e) {}
    try {
        createSolarButton();
    } catch (e) {}
    window.powerMeterMonitor = new PowerMeterMonitor();

    // Event listener cho Modal
    const closeBtn = document.getElementById('grafana-close');
    const backdrop = document.getElementById('grafana-backdrop');

    if (closeBtn) closeBtn.addEventListener('click', closeGrafanaModal);
    if (backdrop) backdrop.addEventListener('click', closeGrafanaModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeGrafanaModal();
    });
    // enableCoordinateFinder();
});
