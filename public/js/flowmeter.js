class UniversalMonitor {
    /**
     * @param {Object} config - Cấu hình thiết bị & tọa độ { 'UI_KEY': { serverId, position } }
     * @param {Array} fields - Định nghĩa các dòng hiển thị [{ key, dataProp, unit, decimals }]
     * @param {Object} settings - Các cài đặt khác (API URL, Data Key...)
     */
    constructor(config, fields, settings) {
        this.config = config;
        this.fields = fields;
        
        // Cài đặt mặc định (theo routes/water/index.route.js)
        this.wsEndpoint = settings.wsEndpoint || '/water/ws';
        this.apiEndpoint = settings.apiEndpoint || '/water/flowmeter_data';
        this.dataKey = settings.dataKey || 'flowmeter_states'; // Key trong JSON trả về
        this.updateMsgType = settings.updateMsgType || 'flowmeter_update'; // Key type của WS

        this.pollInterval = null;
        this.refreshRate = 5000;

        this.init();
    }

    init() {
        this.renderSVGPlaceholders(); // Tự động vẽ các dòng text ---
        this.setupEventListeners();   // Resize, Visibility...
        //this.startWebSocket();        // Kết nối WS
        this.startPolling();          // Fallback Polling
    }

    // --- 1. XỬ LÝ GIAO DIỆN SVG ---
    renderSVGPlaceholders() {
        const svg = document.getElementById('power-diagram-svg');
        const layer = svg?.querySelector('#sensor-layer');
        if (!layer) return;

        layer.innerHTML = ''; // Xóa sạch layer cũ

        for (const [uiKey, data] of Object.entries(this.config)) {
            const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            // Set ID và tọa độ
            g.setAttribute('id', `group-${uiKey}`);
            g.dataset.posTop = data.position[0];
            g.dataset.posLeft = data.position[1];
            g.setAttribute('transform', `translate(${data.position[1]}, ${data.position[0]})`);

            // Tạo các dòng text dựa trên mảng 'fields'
            const fontSize = 18.0;
            const rowSpacing = 37;
            const centerOffset = (this.fields.length - 1) / 2;

            this.fields.forEach((field, i) => {
                const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                t.setAttribute('id', `val-${uiKey}-${field.key}`); // VD: val-WT01-flow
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
    }

    // Giữ nguyên logic update vị trí khi resize của bạn
    setupEventListeners() {
        const updatePos = () => {
            const layer = document.querySelector('#sensor-layer');
            if(!layer) return;
            layer.querySelectorAll('g').forEach(g => {
                const top = parseFloat(g.dataset.posTop || 0);
                const left = parseFloat(g.dataset.posLeft || 0);
                g.setAttribute('transform', `translate(${left}, ${top})`);
            });
        };

        window.addEventListener('resize', () => setTimeout(updatePos, 50));
        
        // Tự động dừng/chạy khi ẩn tab
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.stopPolling();
            else this.startPolling();
        });
    }

    // --- 2. XỬ LÝ DỮ LIỆU ---
    handleIncomingData(payload) {
        // Lấy đúng cục data (ví dụ: payload.flowmeter_states)
        const states = payload[this.dataKey] || {}; 
        
        // Update từng thiết bị
        for (const [uiKey, cfg] of Object.entries(this.config)) {
            const rawData = states[cfg.serverId];
            if (rawData) {
                // Update từng trường (field) đã định nghĩa
                this.fields.forEach(field => {
                    const val = rawData[field.dataProp]; // Lấy value từ backend
                    this.updateText(`val-${uiKey}-${field.key}`, val, field.unit, field.decimals);
                });
            }
        }

        // Update thời gian chung
        if (payload.current_time) {
            const el = document.getElementById('current-datetime');
            if (el) el.innerText = new Date(payload.current_time).toLocaleString('vi-VN');
        }
    }

    updateText(id, value, unit = '', decimals = 1) {
        const el = document.getElementById(id);
        if (!el || value === undefined) return;
        
        // Format số liệu
        const n = Number(value);
        let text = '---';
        if (!isNaN(n)) {
            // Logic format rút gọn (1M, 1k...) giữ nguyên của bạn
            if (Math.abs(n) >= 1e6) text = (n / 1e6).toFixed(1) + 'M';
            else if (Math.abs(n) >= 1e3 && unit !== ' m³') text = (n / 1e3).toFixed(2); // m3 thường để nguyên
            else text = n.toLocaleString('en-US', { maximumFractionDigits: decimals });
            text += unit;
        }

        if (el.textContent !== text) {
            el.textContent = text;
            // Animation flash
            el.classList.remove('fm_updated');
            void el.offsetWidth; // Force reflow
            el.classList.add('fm_updated');
        }
    }

    // --- 3. KẾT NỐI MẠNG (WS + POLLING) ---
    startWebSocket() {
        const protocol = (location.protocol === 'https:') ? 'wss://' : 'ws://';
        const wsUrl = protocol + location.host + this.wsEndpoint;

        const connect = () => {
            const ws = new WebSocket(wsUrl);
            ws.onopen = () => {
                console.log(`[${this.dataKey}] WS Connected`);
                this.stopPolling(); // Có WS thì tắt polling
            };
            ws.onmessage = (evt) => {
                try {
                    const msg = JSON.parse(evt.data);
                    // Accept messages with either `payload` or misspelled `playload` (route uses playload)
                    const body = msg && (msg.payload || msg.playload || null);
                    if (msg && (msg.type === this.updateMsgType || msg.type === 'flowmeter_states' || msg.type === 'flowmeter_update') && body) {
                        this.handleIncomingData(body);
                    }
                } catch (e) {}
            };
            ws.onclose = () => {
                console.warn(`[${this.dataKey}] WS Closed. Polling fallback...`);
                this.startPolling(); // Mất WS thì bật polling
                setTimeout(connect, 3000);
            };
        };
        connect();
    }

    startPolling() {
        if (this.pollInterval) return;
        const fetchData = async () => {
            try {
                const res = await fetch(this.apiEndpoint);
                if (res.ok) {
                    const data = await res.json();
                    this.handleIncomingData(data);
                }
            } catch (e) {}
        };
        fetchData(); // Gọi ngay lần đầu
        this.pollInterval = setInterval(fetchData, this.refreshRate);
    }

    stopPolling() {
        if (this.pollInterval) {
            clearInterval(this.pollInterval);
            this.pollInterval = null;
        }
    }
}