import { parseWaterRealtimeMessage, WATER_OPERATIONAL } from './config.js';
import { createWebSocketClient } from '../../core/websocket-client.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export class WaterMonitor {
    constructor(config, fields, settings = {}) {
        this.config = config;
        this.fields = fields;
        this.destroyed = false;
        this.statusPulseTimers = new Map();
        this.realtime = createWebSocketClient({
            path: settings.wsEndpoint || WATER_OPERATIONAL.settings.wsEndpoint,
            parseMessage: (data) => parseWaterRealtimeMessage(data, 'flowmeter_update'),
            onMessage: (payload) => this.handleIncomingData(payload),
            onError: (error) => {
                console.error('[Water] WebSocket error:', error);
                this.setAllOffline();
            },
            onClose: () => this.setAllOffline(),
            reconnectDelayMs:
                settings.reconnectDelayMs ?? WATER_OPERATIONAL.settings.reconnectDelayMs,
            pauseWhenHidden: true,
            stopOnPageHide: true
        });

        this.renderSVGPlaceholders();
        this.setupEventListeners();
        this.realtime.start();
    }

    renderSVGPlaceholders() {
        const svg = document.getElementById('power-diagram-svg');
        const layer = svg?.querySelector('#sensor-layer');
        if (!layer) return;

        this.sensorLayer = layer;
        layer.innerHTML = '';
        for (const [uiKey, meter] of Object.entries(this.config)) {
            const group = document.createElementNS(SVG_NS, 'g');
            const centerOffset = (this.fields.length - 1) / 2;
            const rowSpacing = 37;
            const topY = -centerOffset * rowSpacing;

            group.id = `group-${uiKey}`;
            group.dataset.posTop = meter.position[0];
            group.dataset.posLeft = meter.position[1];
            group.setAttribute(
                'transform',
                `translate(${meter.position[1]}, ${meter.position[0]})`
            );

            const statusCircle = document.createElementNS(SVG_NS, 'circle');
            statusCircle.id = `status-${uiKey}`;
            statusCircle.setAttribute('class', 'status-indicator');
            statusCircle.setAttribute('cx', '0');
            statusCircle.setAttribute('cy', String(topY - 20));
            statusCircle.setAttribute('r', '6');
            statusCircle.setAttribute('fill', '#999');
            statusCircle.setAttribute('stroke', '#fff');
            statusCircle.setAttribute('stroke-width', '0.8');
            group.appendChild(statusCircle);

            this.fields.forEach((field, index) => {
                const text = document.createElementNS(SVG_NS, 'text');
                text.id = `val-${uiKey}-${field.key}`;
                text.setAttribute('class', 'sensor-text');
                text.setAttribute('x', '0');
                text.setAttribute('y', String((index - centerOffset) * rowSpacing));
                text.setAttribute('font-size', '18');
                text.textContent = '---';
                group.appendChild(text);
            });

            layer.appendChild(group);
        }
    }

    setupEventListeners() {
        this.resizeTimer = null;
        this.handleResize = () => {
            window.clearTimeout(this.resizeTimer);
            this.resizeTimer = window.setTimeout(() => this.updatePositions(), 50);
        };
        window.addEventListener('resize', this.handleResize);
    }

    updatePositions() {
        this.sensorLayer?.querySelectorAll(':scope > g').forEach((group) => {
            const top = Number(group.dataset.posTop || 0);
            const left = Number(group.dataset.posLeft || 0);
            group.setAttribute('transform', `translate(${left}, ${top})`);
        });
    }

    handleIncomingData(payload) {
        const states = payload?.flowmeter_states || {};

        for (const [uiKey, meter] of Object.entries(this.config)) {
            const state = states[meter.serverId];

            this.fields.forEach((field) => {
                const value = state?.[field.dataProp];
                this.updateText(`val-${uiKey}-${field.key}`, value, field.unit, field.decimals);
            });

            this.updateStatusIndicator(uiKey, state?.status === 'connected');
        }

        const timeElement = document.getElementById('current-datetime');
        if (timeElement && payload?.current_time) {
            timeElement.textContent = new Date(payload.current_time).toLocaleString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh'
            });
        }
    }

    updateText(id, value, unit = '', decimals = 1) {
        const element = document.getElementById(id);
        if (!element) return;

        let text = '---';
        const number = Number(value);
        if (value !== null && value !== undefined && Number.isFinite(number)) {
            const formatted =
                Math.abs(number) >= 1e6
                    ? `${(number / 1e6).toFixed(1)}M`
                    : Math.abs(number) >= 1e3 && unit.trim() !== 'm3'
                      ? `${(number / 1e3).toFixed(2)}k`
                      : number.toLocaleString('en-US', { maximumFractionDigits: decimals });
            text = `${formatted}${unit}`;
        }

        if (element.textContent === text) return;
        element.textContent = text;
        element.classList.remove('fm_updated');
        void element.offsetWidth;
        element.classList.add('fm_updated');
    }

    updateStatusIndicator(key, isOnline) {
        const circle = document.getElementById(`status-${key}`);
        if (!circle) return;

        const color = isOnline ? '#4caf50' : '#f44336';
        if (circle.getAttribute('fill') === color) return;

        window.clearTimeout(this.statusPulseTimers.get(key));
        circle.setAttribute('fill', color);
        circle.classList.remove('status-pulse');
        try {
            void circle.getBBox();
        } catch {
            // SVG elements may not have a layout box while the page is hidden.
        }
        circle.classList.add('status-pulse');
        const timer = window.setTimeout(() => {
            circle.classList.remove('status-pulse');
            this.statusPulseTimers.delete(key);
        }, 500);
        this.statusPulseTimers.set(key, timer);
    }

    setAllOffline() {
        Object.keys(this.config).forEach((key) => this.updateStatusIndicator(key, false));
    }

    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        window.removeEventListener('resize', this.handleResize);
        window.clearTimeout(this.resizeTimer);
        this.statusPulseTimers.forEach((timer) => window.clearTimeout(timer));
        this.statusPulseTimers.clear();
        this.realtime.stop();
    }
}
