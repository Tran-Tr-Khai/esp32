import { createElectricityApiClient } from './api-client.js';
import { parsePowerMeterMessage } from './powermeter-config.js';
import { onReady, setText } from '../../core/dom-utils.js';
import { createWebSocketClient } from '../../core/websocket-client.js';
const CARD_WIDTH = 150;
const CARD_HEIGHT = 70;

const SENSOR_LAYOUT = [
    {
        location: 'electric station 1',
        matchLocations: ['Electric station 1'],
        deviceIds: ['PM0018', 'PM0019', 'PM0020'],
        cardScale: 1.5,
        isStation: true,
        position: [112, 210]
    },
    {
        location: 'electric station 2',
        matchLocations: ['Electric station 2'],
        deviceIds: ['PM0021'],
        cardScale: 1.5,
        isStation: true,
        position: [620, 1100]
    },
    { location: 'Workshop 2', matchLocations: ['Workshop 2'], position: [205, 760] },
    { location: 'Workshop 3', matchLocations: ['Workshop 3'], position: [340, 500] },
    { location: 'boiler', matchLocations: ['boiler', 'Boiler'], position: [630, 265] },
    {
        location: 'Circulation',
        matchLocations: ['Circulation', 'Circulation '],
        position: [115, 610]
    },
    {
        location: 'dirty water',
        matchLocations: ['dirty water', 'Dirty water', 'Dirty Water'],
        position: [465, 100]
    },
    { location: 'Workshop 4', matchLocations: ['Workshop 4'], position: [425, 650] },
    { location: 'Workshop 1', matchLocations: ['Workshop 1'], position: [290, 910] },
    { location: 'Domitory', matchLocations: ['Domitory'], position: [641.728, 698.58667] }
];

function slugify(value) {
    return String(value || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function formatValue(value, fractionDigits = 1) {
    const number = Number(value);
    if (!Number.isFinite(number)) {
        return '--';
    }

    return number.toLocaleString('vi-VN', {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits
    });
}

function getSvgRoot() {
    return document.getElementById('power-diagram-svg');
}

function getSensorLayer() {
    return getSvgRoot()?.querySelector('#sensor-layer') || null;
}

function getNoteElement() {
    return document.getElementById('popup-electric-note');
}

function getClockElement() {
    return document.getElementById('popup-electric-clock');
}

function updateClock() {
    setText(
        getClockElement(),
        new Date().toLocaleTimeString('en-GB', {
            hour12: false,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
        })
    );
}

function setNote(message, isError = false) {
    const note = getNoteElement();
    if (!note) {
        return;
    }

    note.textContent = message;
    note.classList.toggle('is-error', Boolean(isError));
}

function buildLocationCard(spec) {
    const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const id = slugify(spec.location);
    const cardWidth = CARD_WIDTH;
    const cardHeight = CARD_HEIGHT;
    const cardScale = spec.cardScale || 1;
    const left = -cardWidth / 2;
    const top = -cardHeight / 2;
    const titleY = top + 17;
    const dividerY = top + 26;
    const row1Y = top + 41;
    const row2Y = top + 58;
    const indicatorX = cardWidth / 2 - 15;
    const indicatorY = top + 15;

    group.setAttribute('class', 'popup-electric-diagram__sensor');
    if (spec.isStation) {
        group.classList.add('is-station');
    }
    group.setAttribute('data-electric-location', spec.location);
    group.setAttribute(
        'transform',
        `translate(${spec.position[1]}, ${spec.position[0]}) scale(${cardScale})`
    );
    group.setAttribute('role', 'img');
    group.setAttribute('aria-label', `${spec.location} electricity card`);

    const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    background.setAttribute('x', String(left));
    background.setAttribute('y', String(top));
    background.setAttribute('width', String(cardWidth));
    background.setAttribute('height', String(cardHeight));
    background.setAttribute('rx', '10');
    background.setAttribute('class', 'popup-electric-diagram__sensor-bg');
    group.appendChild(background);

    const titleText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    titleText.setAttribute('x', String(left + 12));
    titleText.setAttribute('y', String(titleY));
    titleText.setAttribute('class', 'popup-electric-diagram__sensor-title');
    titleText.textContent = spec.location;
    group.appendChild(titleText);

    const indicator = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    indicator.setAttribute('cx', String(indicatorX));
    indicator.setAttribute('cy', String(indicatorY));
    indicator.setAttribute('r', '4.25');
    indicator.setAttribute('id', `popup-electric-status-${id}`);
    indicator.setAttribute('class', 'popup-electric-diagram__sensor-status');
    group.appendChild(indicator);

    const divider = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    divider.setAttribute('x1', String(left + 10));
    divider.setAttribute('y1', String(dividerY));
    divider.setAttribute('x2', String(cardWidth / 2 - 11));
    divider.setAttribute('y2', String(dividerY));
    divider.setAttribute('class', 'popup-electric-diagram__sensor-divider');
    group.appendChild(divider);

    const makeText = (x, y, text, className, attrs = {}) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        element.setAttribute('x', String(x));
        element.setAttribute('y', String(y));
        element.setAttribute('class', className);
        Object.entries(attrs).forEach(([key, value]) => {
            element.setAttribute(key, String(value));
        });
        element.textContent = text;
        return element;
    };

    const makeTspan = (text, className, attrs = {}) => {
        const element = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        element.setAttribute('class', className);
        Object.entries(attrs).forEach(([key, value]) => {
            element.setAttribute(key, String(value));
        });
        element.textContent = text;
        return element;
    };

    group.appendChild(makeText(left + 12, row1Y, 'Power', 'popup-electric-diagram__sensor-label'));

    const kwValue = makeText(
        cardWidth / 2 - 12,
        row1Y,
        '',
        'popup-electric-diagram__sensor-value',
        { id: `popup-electric-kw-${id}`, 'text-anchor': 'end' }
    );
    kwValue.appendChild(makeTspan('--', 'popup-electric-diagram__sensor-value-number'));
    kwValue.appendChild(makeTspan('kW', 'popup-electric-diagram__sensor-value-unit', { dx: '4' }));
    group.appendChild(kwValue);

    group.appendChild(makeText(left + 12, row2Y, 'Energy', 'popup-electric-diagram__sensor-label'));

    const kwhValue = makeText(
        cardWidth / 2 - 12,
        row2Y,
        '',
        'popup-electric-diagram__sensor-value',
        { id: `popup-electric-kwh-${id}`, 'text-anchor': 'end' }
    );
    kwhValue.appendChild(makeTspan('--', 'popup-electric-diagram__sensor-value-number'));
    kwhValue.appendChild(
        makeTspan('kWh', 'popup-electric-diagram__sensor-value-unit', { dx: '4' })
    );
    group.appendChild(kwhValue);

    return group;
}

function setSensorOnlineStatus(spec, isOnline) {
    const indicator = document.getElementById(`popup-electric-status-${slugify(spec.location)}`);
    if (!indicator) {
        return;
    }

    indicator.setAttribute(
        'class',
        `popup-electric-diagram__sensor-status ${isOnline ? 'is-online' : 'is-offline'}`
    );
}

function setSensorValues(spec, values) {
    const id = slugify(spec.location);
    setText(`popup-electric-kw-${id}`, formatValue(values.kw, 1));
    setText(`popup-electric-kwh-${id}`, formatValue(values.kwh, 1));
}

function resetSensorValues(spec) {
    const id = slugify(spec.location);
    setText(`popup-electric-kw-${id}`, '--');
    setText(`popup-electric-kwh-${id}`, '--');
    setSensorOnlineStatus(spec, false);
}

function aggregateLocation(snapshot, deviceIds) {
    const states = snapshot?.powermeter_states || {};
    const statuses = snapshot?.device_statuses || {};

    return deviceIds.reduce(
        (acc, id) => {
            const raw = states[id];
            if (raw) {
                acc.kw += Number(raw.power_total) || 0;
                acc.kwh += Number(raw.energy_kWh) || 0;
                acc.hasData = true;
            }

            const isOnline = statuses[id]?.is_online ?? raw?.status === 'connected';
            if (isOnline) {
                acc.onlineCount += 1;
            }

            return acc;
        },
        { kw: 0, kwh: 0, onlineCount: 0, hasData: false }
    );
}

export function createElectricityPopupDiagramPage({ api = createElectricityApiClient() } = {}) {
    const deviceMap = new Map();
    let clockTimer = null;
    let wsClient = null;
    let started = false;
    let startPromise = null;
    let removePageLifecycle = null;
    let stopped = false;

    async function loadDeviceMap() {
        await Promise.all(
            SENSOR_LAYOUT.map(async (spec) => {
                const locationsToTry =
                    Array.isArray(spec.matchLocations) && spec.matchLocations.length > 0
                        ? spec.matchLocations
                        : [spec.location];
                let ids = [];

                for (const locationName of locationsToTry) {
                    try {
                        const response = await api.meters.list(locationName);
                        ids = Array.isArray(response.devices)
                            ? response.devices
                                  .map((device) => String(device.id || device.pm_id || '').trim())
                                  .filter(Boolean)
                            : [];

                        if (ids.length > 0) {
                            break;
                        }
                    } catch (error) {
                        console.warn(
                            `Failed to load electricity devices for ${locationName}`,
                            error
                        );
                    }
                }

                deviceMap.set(spec.location, ids.length > 0 ? ids : spec.deviceIds || []);
            })
        );
    }

    function renderSensorLayer() {
        const layer = getSensorLayer();
        if (!layer) {
            return;
        }

        layer.replaceChildren(...SENSOR_LAYOUT.map((spec) => buildLocationCard(spec)));
    }

    function applySnapshot(snapshot) {
        if (stopped) return;

        SENSOR_LAYOUT.forEach((spec) => {
            const deviceIds = deviceMap.get(spec.location) || [];
            const totals = aggregateLocation(snapshot, deviceIds);
            setSensorValues(spec, totals);
            setSensorOnlineStatus(spec, totals.onlineCount > 0);
        });

        setNote('');
    }

    function startClock() {
        stopClock();
        clockTimer = window.setInterval(updateClock, 1000);
    }

    function stopClock() {
        if (clockTimer !== null) {
            window.clearInterval(clockTimer);
            clockTimer = null;
        }
    }

    function stop() {
        started = false;
        stopped = true;
        stopClock();

        wsClient?.stop();
        wsClient = null;
        removePageLifecycle?.();
        removePageLifecycle = null;
    }

    async function start() {
        if (startPromise) return startPromise;
        if (started) return;

        started = true;
        stopped = false;
        startPromise = (async () => {
            updateClock();
            renderSensorLayer();
            await loadDeviceMap();
            if (stopped) return;

            startClock();
            wsClient = createWebSocketClient({
                path: '/ws/power-status',
                parseMessage: parsePowerMeterMessage,
                onOpen: () => setNote(''),
                onMessage: applySnapshot,
                onError: (error) => console.error('Electricity WebSocket error', error),
                onClose: () => {
                    if (stopped) return;
                    SENSOR_LAYOUT.forEach(resetSensorValues);
                    setNote('Unable to load live electricity data. Reconnecting...', true);
                }
            });
            wsClient.start();

            const handlePageLifecycle = () => stop();
            window.addEventListener('pagehide', handlePageLifecycle, { once: true });
            window.addEventListener('beforeunload', handlePageLifecycle, { once: true });
            removePageLifecycle = () => {
                window.removeEventListener('pagehide', handlePageLifecycle);
                window.removeEventListener('beforeunload', handlePageLifecycle);
            };
        })().finally(() => {
            startPromise = null;
        });

        return startPromise;
    }

    return {
        start,
        stop
    };
}

onReady(() => {
    createElectricityPopupDiagramPage().start();
});
