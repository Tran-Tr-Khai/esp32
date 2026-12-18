import { createApiClient } from '../../core/api-client.js';
import { parseWaterRealtimeMessage, WATER_ALARM, WATER_API } from './config.js';
import { createWebSocketClient } from '../../core/websocket-client.js';
import { setupDiagramViewport } from '../../core/diagram-viewport.js';

if (typeof document !== 'undefined') {
    (function () {
        /* ------------------------------------------------------------------ */
        /* Constants                                                            */
        /* ------------------------------------------------------------------ */
        /* Config injected per-page by the HBS template via window.WA_CONFIG */
        const CONFIG = {
            ...WATER_ALARM.defaultConfig,
            ...(window.WA_CONFIG || {})
        };
        const HISTORY_URL = WATER_API.alarm.history;
        const WS_URL = CONFIG.wsEndpoint || WATER_API.alarm.ws;
        const api = createApiClient();
        const t = (value) => window.AppI18n?.t?.(value) || value;

        const RECONNECT_DELAY_MS = WATER_ALARM.reconnectDelayMs;
        const HISTORY_REFRESH_MS = 30_000;
        let realtime = null;
        let historyPromise = null;
        let historySystemId = null;
        let historyLoadedAt = 0;
        let cachedHistory = [];

        const VALID_COMBOS = Object.freeze({
            '000': { height: 0, label: 'EMPTY', fault: false },
            '001': { height: 33, label: 'LOW', fault: false },
            '011': { height: 66, label: 'MID', fault: false },
            111: { height: 100, label: 'FULL', fault: false }
        });

        const FLOAT_LEVEL_FIELDS = Object.freeze([
            'floatlevel1',
            'floatlevel2',
            'floatlevel3',
            'floatlevel4',
            'floatlevel5',
            'floatlevel6'
        ]);
        const TANK_LEVEL_FIELDS = Object.freeze({
            ht: Object.freeze(['floatlevel3', 'floatlevel2', 'floatlevel1']),
            hsc: Object.freeze(['floatlevel6', 'floatlevel5', 'floatlevel4'])
        });

        const DEBUG_SCENARIOS = Object.freeze({
            normal: {
                status: 'online',
                levels: {
                    floatlevel1: 1,
                    floatlevel2: 0,
                    floatlevel3: 0,
                    floatlevel4: 0,
                    floatlevel5: 0,
                    floatlevel6: 0
                }
            },
            overflow_ht: {
                status: 'online',
                levels: {
                    floatlevel1: 1,
                    floatlevel2: 1,
                    floatlevel3: 1,
                    floatlevel4: 0,
                    floatlevel5: 0,
                    floatlevel6: 0
                }
            },
            overflow_hsc: {
                status: 'online',
                levels: {
                    floatlevel1: 0,
                    floatlevel2: 0,
                    floatlevel3: 0,
                    floatlevel4: 1,
                    floatlevel5: 1,
                    floatlevel6: 1
                }
            },
            overflow_both: {
                status: 'online',
                levels: {
                    floatlevel1: 1,
                    floatlevel2: 1,
                    floatlevel3: 1,
                    floatlevel4: 1,
                    floatlevel5: 1,
                    floatlevel6: 1
                }
            },
            fault_ht: {
                status: 'online',
                levels: {
                    floatlevel1: 0,
                    floatlevel2: 0,
                    floatlevel3: 1,
                    floatlevel4: 0,
                    floatlevel5: 0,
                    floatlevel6: 0
                }
            },
            fault_hsc: {
                status: 'online',
                levels: {
                    floatlevel1: 0,
                    floatlevel2: 0,
                    floatlevel3: 0,
                    floatlevel4: 0,
                    floatlevel5: 0,
                    floatlevel6: 1
                }
            },
            offline: {
                status: 'offline',
                levels: {
                    floatlevel1: 0,
                    floatlevel2: 0,
                    floatlevel3: 0,
                    floatlevel4: 0,
                    floatlevel5: 0,
                    floatlevel6: 0
                }
            }
        });

        const debugState = {
            active: false,
            scenario: 'normal',
            visible: false
        };

        /* ------------------------------------------------------------------ */
        /* DOM refs (populated on DOMContentLoaded)                             */
        /* ------------------------------------------------------------------ */

        // Schematic overlay elements — Hố Thu
        let elHtFill, elHtLedH, elHtLedM, elHtLedL, elHtFault;
        // Schematic overlay elements — Hồ Sự Cố
        let elHscFill, elHscLedH, elHscLedM, elHscLedL, elHscFault;

        // Full-screen flash overlay
        let elScreenFlash;

        /* ------------------------------------------------------------------ */
        /* Helpers                                                              */
        /* ------------------------------------------------------------------ */

        /**
         * Decode a 3-bit [High, Mid, Low] array into level info.
         * @param {number} h - High float value (0 or 1)
         * @param {number} m - Mid float value
         * @param {number} l - Low float value
         * @returns {{ height: number, label: string, fault: boolean }}
         */
        function decodeLevel(h, m, l) {
            const key = `${h}${m}${l}`;
            return VALID_COMBOS[key] ?? { height: 100, label: 'FAULT', fault: true };
        }

        function fmtTimestampVN(iso) {
            if (!iso) return 'N/A';

            const date = new Date(iso);
            if (Number.isNaN(date.getTime())) return String(iso);

            return date.toLocaleString('en-GB', {
                timeZone: 'Asia/Ho_Chi_Minh',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            });
        }

        function escapeHtml(value) {
            const element = document.createElement('div');
            element.textContent = String(value);
            return element.innerHTML;
        }

        function cloneLevels(levels) {
            return Object.fromEntries(
                FLOAT_LEVEL_FIELDS.map((field) => [field, Number(levels?.[field] ?? 0)])
            );
        }

        function getTankLevels(levels, tank) {
            return TANK_LEVEL_FIELDS[tank].map((field) => Number(levels?.[field] ?? 0));
        }

        function getDebugSnapshot() {
            if (!debugState.active) return null;

            const scenario = DEBUG_SCENARIOS[debugState.scenario] || DEBUG_SCENARIOS.normal;
            const systemId = CONFIG.systemFilter || 'WS_DEBUG';
            const now = new Date().toISOString();
            const levels = cloneLevels(scenario.levels);

            return {
                data: {
                    [systemId]: {
                        status: scenario.status,
                        last_seen: now,
                        levels
                    }
                },
                history: [{ system_id: systemId, recorded_at: now, ...levels }]
            };
        }

        /**
         * Set screen-wide flash mode.
         * Flash auto-clears after 15 s; passing null cancels immediately.
         * Timer only starts when mode CHANGES — repeated calls with the same mode do not reset it.
         * @param {'overflow-flash'|null} mode
         */
        let _flashTimer = null;
        let _flashCurrent = null;
        function setScreenFlash(mode) {
            if (!elScreenFlash) return;
            if (mode === _flashCurrent) return; // same mode — do not reset the running timer
            _flashCurrent = mode;
            clearTimeout(_flashTimer);
            elScreenFlash.className = 'wa-screen-flash' + (mode ? ' ' + mode : '');
            if (mode) {
                _flashTimer = setTimeout(() => {
                    _flashCurrent = null;
                    if (elScreenFlash) elScreenFlash.className = 'wa-screen-flash';
                }, 15000);
            }
        }

        /**
         * Update a single float LED.
         * @param {boolean} active  — water has reached this sensor
         * @param {boolean} offline — device disconnected (show gray)
         */

        function setLed(el, active, offline) {
            if (!el) return;
            el.classList.toggle('active', !offline && !!active);
            el.classList.toggle('offline', !!offline);
        }

        /**
         * Apply water level and LED state to one tank overlay.
         * @param {boolean} isOffline   — when true, LEDs go gray and fill clears
         * @param {boolean} tankOverflow — when true, show OVERFLOW label and red fill blink
         */
        function applyTankOverlay(
            fillEl,
            ledH,
            ledM,
            ledL,
            faultEl,
            h,
            m,
            l,
            isOffline,
            tankOverflow
        ) {
            if (!fillEl || !faultEl) return; // guard against missing DOM elements
            const info = decodeLevel(h, m, l);
            const showFault = !isOffline && info.fault;

            fillEl.classList.toggle('fault', showFault);
            fillEl.classList.toggle('overflow', !isOffline && !!tankOverflow);
            fillEl.style.height = isOffline ? '0%' : `${info.height}%`;

            setLed(ledH, h === 1, isOffline);
            setLed(ledM, m === 1, isOffline);
            setLed(ledL, l === 1, isOffline);

            faultEl.textContent = !isOffline && tankOverflow ? t('OVERFLOW') : t('SENSOR FAULT');
            faultEl.classList.toggle('visible', showFault || (!isOffline && !!tankOverflow));
        }

        /* ------------------------------------------------------------------ */
        /* Status log builder                                                   */
        /* ------------------------------------------------------------------ */

        /** Render the three float switches and decoded pond level as compact status chips. */
        function floatSummary(h, m, l) {
            const info = decodeLevel(h, m, l);
            const sensor = (name, value) => {
                const isOn = value === 1;
                return `<span class="wa-log-sensor ${isOn ? 'is-on' : 'is-off'}">
                    <span class="wa-log-sensor-name">${name}</span>
                    <span>${escapeHtml(t(isOn ? 'ON' : 'OFF'))}</span>
                </span>`;
            };
            const label = info.fault ? 'FAULT' : info.label;
            const percentage = info.fault ? '' : `<span class="wa-log-level-percent">${info.height}%</span>`;

            return `<div class="wa-log-status-cell">
                <div class="wa-log-sensors" aria-label="${escapeHtml(t('Float sensor states'))}">
                    ${sensor('H', h)}${sensor('M', m)}${sensor('L', l)}
                </div>
                <span class="wa-log-level is-${label.toLowerCase()}">
                    <span>${escapeHtml(t(label))}</span>${percentage}
                </span>
            </div>`;
        }

        /** Build table rows from the newest float-status history records. */
        function buildStatusLog(history) {
            if (!history.length) {
                return (
                    '<tr><td class="wa-status-empty" colspan="3">' +
                    t('No history records found.') +
                    '</td></tr>'
                );
            }

            return history
                .map((record) => {
                    const [htHigh, htMid, htLow] = getTankLevels(record, 'ht');
                    const [hscHigh, hscMid, hscLow] = getTankLevels(record, 'hsc');
                    const timestamp = escapeHtml(fmtTimestampVN(record.recorded_at));
                    const pumpSump = floatSummary(htHigh, htMid, htLow);
                    const emergencyPond = floatSummary(hscHigh, hscMid, hscLow);

                    return `<tr>
                        <td class="wa-status-timestamp">${timestamp}</td>
                        <td class="wa-status-cell">${pumpSump}</td>
                        <td class="wa-status-cell">${emergencyPond}</td>
                    </tr>`;
                })
                .join('');
        }
        /* Overlay renderer                                                     */
        /* ------------------------------------------------------------------ */
        function renderOverlay(state) {
            const isOffline = state.status === 'offline';
            const lvl = state.levels || {};
            const [htH, htM, htL] = getTankLevels(lvl, 'ht');
            const [hscH, hscM, hscL] = getTankLevels(lvl, 'hsc');

            // Per-tank overflow: all 3 floats active simultaneously
            const htFull = !isOffline && htH === 1 && htM === 1 && htL === 1;
            const hscFull = !isOffline && hscH === 1 && hscM === 1 && hscL === 1;

            applyTankOverlay(
                elHtFill,
                elHtLedH,
                elHtLedM,
                elHtLedL,
                elHtFault,
                htH,
                htM,
                htL,
                isOffline,
                htFull
            );

            applyTankOverlay(
                elHscFill,
                elHscLedH,
                elHscLedM,
                elHscLedL,
                elHscFault,
                hscH,
                hscM,
                hscL,
                isOffline,
                hscFull
            );

            // Screen alarm: both tanks full simultaneously → overflow flash, else clear
            if (htFull && hscFull) {
                setScreenFlash('overflow-flash');
            } else {
                setScreenFlash(null);
            }
        }
        /* ------------------------------------------------------------------ */
        /* Data fetch                                                           */
        /* ------------------------------------------------------------------ */
        /**
         * Force all tank overlay elements into the offline (gray) state.
         * Called when the API fetch itself fails so LEDs always reflect unknown state.
         */
        function setAllOffline() {
            [elHtFill, elHscFill].forEach((fillEl) => {
                if (!fillEl) return;
                fillEl.classList.remove('fault', 'overflow');
                fillEl.style.height = '0%';
            });
            [elHtLedH, elHtLedM, elHtLedL, elHscLedH, elHscLedM, elHscLedL].forEach((led) => {
                setLed(led, false, true);
            });
            [elHtFault, elHscFault].forEach((faultEl) => {
                if (!faultEl) return;
                faultEl.classList.remove('visible');
            });
            setScreenFlash(null);
        }

        function initDebugPanel() {
            const panel = document.createElement('div');
            panel.id = 'wa-debug-panel';
            panel.style.cssText = [
                'display:none',
                'position:fixed',
                'right:20px',
                'bottom:20px',
                'z-index:10000',
                'width:260px',
                'padding:14px',
                'border:1px solid #cbd5e1',
                'border-radius:10px',
                'background:#ffffff',
                'box-shadow:0 10px 30px rgba(15, 23, 42, 0.18)',
                'font:12px/1.4 sans-serif',
                'color:#0f172a'
            ].join(';');

            panel.innerHTML = `
            <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:10px;">
                <strong style="font-size:13px;">Simulation</strong>
                <span style="font-size:11px; color:#64748b;">Ctrl+Shift+D</span>
            </div>
            <label style="display:flex; align-items:center; gap:8px; margin-bottom:10px; cursor:pointer;">
                <input id="wa-debug-toggle" type="checkbox">
                <span>Bật chế độ test</span>
            </label>
            <label for="wa-debug-scenario" style="display:block; margin-bottom:6px; color:#475569;">Kịch bản</label>
            <select id="wa-debug-scenario" style="width:100%; padding:7px 8px; border:1px solid #cbd5e1; border-radius:8px; background:#fff; color:#0f172a;">
                <option value="normal">Bình thường</option>
                <option value="overflow_ht">1 bể full - Hố Thu</option>
                <option value="overflow_hsc">1 bể full - Hồ Sự Cố</option>
                <option value="overflow_both">2 bể full</option>
                <option value="fault_ht">Data lỗi - Hố Thu</option>
                <option value="fault_hsc">Data lỗi - Hồ Sự Cố</option>
                <option value="offline">Offline</option>
            </select>
            <div style="margin-top:8px; color:#64748b; font-size:11px;">
                Khi bật test mode, UI dùng dữ liệu giả và không gọi API status/history.
            </div>
        `;
            document.body.appendChild(panel);

            const toggleEl = panel.querySelector('#wa-debug-toggle');
            const scenarioEl = panel.querySelector('#wa-debug-scenario');

            function syncPanel() {
                toggleEl.checked = debugState.active;
                scenarioEl.value = debugState.scenario;
                panel.style.display = debugState.visible ? 'block' : 'none';
            }

            function applyDebugState() {
                debugState.active = toggleEl.checked;
                debugState.scenario = scenarioEl.value;

                if (debugState.active) {
                    stopRealtime();
                    renderDebugSnapshot();
                } else {
                    startRealtime();
                }
            }

            toggleEl.addEventListener('change', applyDebugState);
            scenarioEl.addEventListener('change', () => {
                debugState.scenario = scenarioEl.value;
                if (debugState.active) renderDebugSnapshot();
            });

            document.addEventListener('keydown', (event) => {
                if (!event.ctrlKey || !event.shiftKey || event.key.toLowerCase() !== 'd') return;
                event.preventDefault();
                debugState.visible = !debugState.visible;
                syncPanel();
            });

            syncPanel();
        }

        function selectedState(payload) {
            const data = payload?.data || {};
            const keys = Object.keys(data);
            const key = CONFIG.systemFilter
                ? (keys.find((item) => item === CONFIG.systemFilter) ??
                  keys.find((item) => item.includes(CONFIG.systemFilter)))
                : keys[0];

            return key ? { key, state: data[key] } : null;
        }

        function renderHistory(history = cachedHistory) {
            const log = document.getElementById('wa-status-log');
            if (log) log.innerHTML = buildStatusLog(history);
        }

        async function loadHistory(systemId) {
            const isFresh =
                historySystemId === systemId && Date.now() - historyLoadedAt < HISTORY_REFRESH_MS;

            if (isFresh) {
                renderHistory();
                return;
            }
            if (historyPromise) {
                await historyPromise;
                renderHistory();
                return;
            }

            historyPromise = api
                .get(HISTORY_URL + '?system_id=' + encodeURIComponent(systemId) + '&limit=10', {
                    cache: 'no-store'
                })
                .then((response) => {
                    cachedHistory = response.data || [];
                    historySystemId = systemId;
                    historyLoadedAt = Date.now();
                })
                .catch(() => {
                    cachedHistory = [];
                    historySystemId = systemId;
                    historyLoadedAt = Date.now();
                })
                .finally(() => {
                    historyPromise = null;
                });

            await historyPromise;
            renderHistory();
        }

        async function renderStatusPayload(payload) {
            if (debugState.active) return;

            const selected = selectedState(payload);
            if (!selected?.state) {
                setAllOffline();
                return;
            }

            const { key, state } = selected;
            renderOverlay(state);
            await loadHistory(key);
        }

        function renderDebugSnapshot() {
            const snapshot = getDebugSnapshot();
            if (!snapshot) return;

            const selected = selectedState(snapshot);
            if (!selected) return;

            renderOverlay(selected.state);
            const log = document.getElementById('wa-status-log');
            if (log) log.innerHTML = buildStatusLog(snapshot.history);
        }

        function handleRealtimeError(error) {
            console.error('[WaterAlarm] WebSocket error:', error);
            setAllOffline();
        }

        function startRealtime() {
            if (!debugState.active) realtime?.start();
        }

        function stopRealtime() {
            realtime?.stop();
        }
        /* Init                                                                 */
        /* ------------------------------------------------------------------ */
        document.addEventListener('DOMContentLoaded', () => {
            const cleanupDiagramViewport = setupDiagramViewport({
                wrapper: document.getElementById('alarm-diagram-wrapper'),
                content: document.getElementById('alarm-diagram-content'),
                scrollbar: document.getElementById('alarm-diagram-scrollbar'),
                spacer: document.querySelector('#alarm-diagram-scrollbar > div'),
                minWidth: 1200,
                resizeContentOnSidebarToggle: true
            });
            window.addEventListener('pagehide', cleanupDiagramViewport, { once: true });

            // Screen flash overlay
            elScreenFlash = document.getElementById('wa-screen-flash');

            // Schematic overlay — Hố Thu
            elHtFill = document.getElementById('ht-water-fill');
            elHtLedH = document.getElementById('ht-led-high');
            elHtLedM = document.getElementById('ht-led-mid');
            elHtLedL = document.getElementById('ht-led-low');
            elHtFault = document.getElementById('ht-fault-label');

            // Schematic overlay — Hồ Sự Cố
            elHscFill = document.getElementById('hsc-water-fill');
            elHscLedH = document.getElementById('hsc-led-high');
            elHscLedM = document.getElementById('hsc-led-mid');
            elHscLedL = document.getElementById('hsc-led-low');
            elHscFault = document.getElementById('hsc-fault-label');

            realtime = createWebSocketClient({
                path: WS_URL,
                parseMessage: (data) => parseWaterRealtimeMessage(data, 'water_alarm_update'),
                onMessage: renderStatusPayload,
                onError: handleRealtimeError,
                onMessageError: (error) =>
                    console.error('[WaterAlarm] Invalid WebSocket payload:', error),
                onClose: () => {
                    setAllOffline();
                },
                reconnectDelayMs: RECONNECT_DELAY_MS,
                pauseWhenHidden: true,
                stopOnPageHide: true
            });

            initDebugPanel();
            window.addEventListener('app-language-change', renderHistory);
            startRealtime();
        });
    })();
}
