import { appendSample, mergeHistory, multiTrendGeometry, trendGeometry } from './tenter-trends.js';
import { createWebSocketClient } from '../../../core/websocket-client.js';

const t = (source) => window.AppI18n?.t?.(source) || source;

// Add machine-specific image URLs here as approved photos become available.
const MACHINE_IMAGES = Object.freeze({});
const MACHINE_LAYOUT_IMAGE = '/img/photos/tenter_layout.svg';
const EMPTY_TENTER_ID = 'Tenter';
const EMPTY_TENTER_STATE = Object.freeze({
    status: 'disconnected',
    timestamp: null,
    reading_values: Object.freeze({})
});

const PROCESS_METRICS = Object.freeze([
    {
        key: 'speed',
        label: 'Speed',
        unit: '',
        paths: [
            ['speed_and_width', 'Tốc độ'],
            ['speed_and_width', 'speed']
        ],
        setpointPaths: [
            ['speed_and_width', 'speed_SP'],
            ['speed_and_width', 'speed_setpoint'],
            ['speed_and_width', 'speed_SV']
        ]
    },
    {
        key: 'counterA',
        label: 'Counter A',
        unit: 'm',
        paths: [['speed_and_width', 'Counter A']]
    },
    {
        key: 'counterB',
        label: 'Counter B',
        unit: 'm',
        paths: [['speed_and_width', 'Counter B']]
    },
    {
        key: 'counterTotal',
        label: 'Counter Total',
        unit: 'm',
        paths: [['speed_and_width', 'Counter Total']]
    }
]);

const WIDTH_PROFILE_METRICS = Object.freeze([
    {
        key: 'widthInlet',
        label: 'Inlet',
        color: '#d91c1c',
        dash: 'none',
        lineStyle: 'solid',
        isWidth: true,
        paths: [['speed_and_width', 'Bộ đo khổ rộng đầu vào']]
    },
    {
        key: 'widthMiddle1',
        label: 'Middle #1',
        color: '#f4c20d',
        dash: 'none',
        lineStyle: 'solid',
        isWidth: true,
        paths: [['speed_and_width', 'Bộ đo khổ rộng giữa #1']]
    },
    {
        key: 'widthMiddle2',
        label: 'Middle #2',
        color: '#1261a0',
        dash: 'none',
        lineStyle: 'solid',
        isWidth: true,
        paths: [['speed_and_width', 'Bộ đo khổ rộng giữa #2']]
    },
    {
        key: 'widthStenter',
        label: 'Stenter',
        color: '#1f2937',
        dash: 'none',
        lineStyle: 'solid',
        isWidth: true,
        paths: [['speed_and_width', 'Bộ đo khổ rộng máy định hình']]
    },
    {
        key: 'widthOutlet',
        label: 'Outlet',
        color: '#16a34a',
        dash: 'none',
        lineStyle: 'solid',
        isWidth: true,
        paths: [
            ['speed_and_width', 'Bộ đo khổ rộng đầu ra'],
            ['speed_and_width', 'width'],
            ['speed_and_width', 'Width']
        ]
    }
]);

const selector = document.getElementById('tenter-machine-selector');
const processHmi = document.getElementById('tenter-process-hmi');

const state = {
    machines: {},
    selectedMachineId: EMPTY_TENTER_ID,
    history: new Map()
};

let reconnectDelayMs = 1000;
let transportConnected = false;
let snapshotVersion = 0;
let serverOffset = 0;
let snapshotPromise = null;
let lastSnapshotRequestedAt = 0;
const SNAPSHOT_DEDUPE_WINDOW_MS = 5000;

function readingNow() {
    return Date.now() + serverOffset;
}

function hasFreshReading(machine) {
    const age = readingNow() - Date.parse(machine?.timestamp);
    return (
        transportConnected &&
        machine?.status === 'connected' &&
        Number.isFinite(age) &&
        age >= -60000 &&
        age < 180000
    );
}

function metricValues(readings) {
    const metrics = [...PROCESS_METRICS, ...WIDTH_PROFILE_METRICS];
    return Object.fromEntries(
        metrics.map((metric) => [metric.key, getMetricValue(readings, metric)])
    );
}

function loadSnapshot() {
    if (snapshotPromise) return snapshotPromise;
    if (Date.now() - lastSnapshotRequestedAt < SNAPSHOT_DEDUPE_WINDOW_MS) {
        return Promise.resolve();
    }

    lastSnapshotRequestedAt = Date.now();
    const version = ++snapshotVersion;
    snapshotPromise = (async () => {
        try {
            const response = await fetch('/tenter-realtime/api/snapshot', {
                cache: 'no-store',
                signal: AbortSignal.timeout(10000)
            });
            if (!response.ok) throw new Error(`Snapshot failed: ${response.status}`);
            const payload = await response.json();
            if (version !== snapshotVersion) return;
            serverOffset = Date.parse(payload.current_time) - Date.now();
            Object.entries(payload.history || {}).forEach(([id, samples]) => {
                state.history.set(
                    id,
                    mergeHistory(
                        state.history.get(id) || [],
                        samples.map((sample) => ({
                            time: Date.parse(sample.timestamp),
                            values: metricValues(sample.reading_values)
                        })),
                        readingNow()
                    )
                );
            });
            const machines = { ...state.machines };
            Object.entries(payload.tenter_states || {}).forEach(([id, machine]) => {
                if (
                    !machines[id] ||
                    Date.parse(machine.timestamp) > Date.parse(machines[id].timestamp)
                ) {
                    machines[id] = machine;
                }
            });
            renderMachines(machines);
        } catch (error) {
            if (version !== snapshotVersion) return;
            lastSnapshotRequestedAt = 0;
            console.error('[Tenter] History unavailable', error);
        } finally {
            if (version === snapshotVersion) snapshotPromise = null;
        }
    })();
    return snapshotPromise;
}

function createElement(tagName, className, textContent = '') {
    const element = document.createElement(tagName);
    element.className = className;
    element.textContent = textContent;
    return element;
}

function createSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', tagName);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
    return element;
}

function getStatusClass(machine) {
    if (!hasFreshReading(machine)) return 'is-disconnected';
    const status = String(machine?.status || '').toLowerCase();
    const classes = {
        connected: 'is-connected',
        running: 'is-running',
        stopped: 'is-stopped',
        warning: 'is-warning',
        fault: 'is-fault'
    };
    return classes[status] || 'is-disconnected';
}

function getStatusLabel(machine) {
    if (!hasFreshReading(machine)) return t('Disconnected');
    const status = String(machine?.status || '').toLowerCase();
    if (status === 'connected') return t('Connected');
    if (status === 'running') return t('Running');
    if (status === 'stopped') return t('Stopped');
    if (status === 'warning') return t('Warning');
    if (status === 'fault') return t('Fault');
    return t('Disconnected');
}

function getNestedValue(values, paths) {
    for (const path of paths || []) {
        let current = values;

        for (const key of path) {
            if (!current || typeof current !== 'object' || !(key in current)) {
                current = undefined;
                break;
            }
            current = current[key];
        }

        if (typeof current === 'number' && Number.isFinite(current)) return current;
    }

    return null;
}

function getMetricValue(readings, metric) {
    for (const path of metric.paths || []) {
        const value = getNestedValue(readings, [path]);
        if (value === null || (metric.isWidth && value === 0)) continue;
        return value;
    }
    return null;
}

function getNestedObject(values, paths) {
    for (const path of paths || []) {
        let current = values;

        for (const key of path) {
            if (!current || typeof current !== 'object' || !(key in current)) {
                current = undefined;
                break;
            }
            current = current[key];
        }

        if (current && typeof current === 'object' && !Array.isArray(current)) return current;
    }

    return null;
}

function formatReading(value) {
    if (value === null) return '--';
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function sortedMachineIds() {
    return Object.keys(state.machines).sort((first, second) =>
        first.localeCompare(second, undefined, { numeric: true })
    );
}

function visibleMachineIds() {
    const machineIds = sortedMachineIds();
    return machineIds.length ? machineIds : [EMPTY_TENTER_ID];
}

function getMachineState(machineId) {
    return state.machines[machineId] ||
        (machineId === EMPTY_TENTER_ID ? EMPTY_TENTER_STATE : undefined);
}

function getChamberObjects(readings) {
    return {
        actual: getNestedObject(readings, [['chamber_temp_PV'], ['chamber_tempe_PV']]) || {},
        setpoint: getNestedObject(readings, [['chamber_temp_SV'], ['chamber_tempe_SV']]) || {}
    };
}

function getChamberZones(readings) {
    const { actual, setpoint } = getChamberObjects(readings);
    const keys = new Set([...Object.keys(actual), ...Object.keys(setpoint)]);

    return [...keys]
        .filter((key) => {
            const actualValue = actual[key];
            const setpointValue = setpoint[key];
            return Number.isFinite(actualValue) || Number.isFinite(setpointValue);
        })
        .sort((first, second) => first.localeCompare(second, undefined, { numeric: true }))
        .map((key) => ({
            name: key.replaceAll('_', ' '),
            actual: Number.isFinite(actual[key]) ? actual[key] : null,
            setpoint: Number.isFinite(setpoint[key]) ? setpoint[key] : null
        }));
}

function selectMachine(machineId) {
    state.selectedMachineId = machineId;
    renderRealtimeUpdate();
}

function capturePageScrollPosition() {
    const scrollRoot = document.scrollingElement;
    return {
        left: window.scrollX,
        top: window.scrollY,
        rootLeft: scrollRoot?.scrollLeft || 0,
        rootTop: scrollRoot?.scrollTop || 0
    };
}

function restorePageScrollPosition(position) {
    const scrollRoot = document.scrollingElement;
    if (scrollRoot) {
        scrollRoot.scrollLeft = position.rootLeft;
        scrollRoot.scrollTop = position.rootTop;
    }
    window.scrollTo({ left: position.left, top: position.top, behavior: 'auto' });
}

function renderRealtimeUpdate() {
    const scrollPosition = capturePageScrollPosition();
    renderMachineSelector();
    renderSelectedMachine();

    // Replacing the HMI content makes the browser re-anchor the document. Restore
    // the user's reading position after both layout passes have completed.
    window.requestAnimationFrame(() => {
        restorePageScrollPosition(scrollPosition);
        window.requestAnimationFrame(() => restorePageScrollPosition(scrollPosition));
    });
}

function formatMachineLabel(machineId) {
    const normalized = String(machineId || '').trim();
    if (normalized === EMPTY_TENTER_ID) return t('Tenter');
    const match = normalized.match(/^tenter[-_\s]*(\d+)$/i);
    return match ? `Tenter ${match[1]}` : normalized;
}

function createMachineButton(machineId) {
    const machine = getMachineState(machineId);
    const label = formatMachineLabel(machineId);
    const button = createElement(
        'button',
        `tenter-machine-button ${getStatusClass(machine)}${
            state.selectedMachineId === machineId ? ' is-selected' : ''
        }`,
        label
    );

    button.type = 'button';
    button.setAttribute('aria-label', `${label}: ${getStatusLabel(machine)}`);
    button.title = `${label}: ${getStatusLabel(machine)}`;
    button.setAttribute('aria-pressed', String(state.selectedMachineId === machineId));
    button.addEventListener('click', () => selectMachine(machineId));
    return button;
}

function renderMachineSelector() {
    const focusedMachine = selector.contains(document.activeElement)
        ? document.activeElement.textContent
        : null;
    const machineIds = visibleMachineIds();
    selector.replaceChildren();

    machineIds.forEach((machineId) => selector.append(createMachineButton(machineId)));
    if (focusedMachine) {
        [...selector.children].find((button) => button.textContent === focusedMachine)?.focus();
    }
}

function createProcessIndicator(metric, readings) {
    const card = createElement('article', 'tenter-process-indicator');
    const label = createElement('span', 'tenter-indicator-label', metric.label);
    const values = createElement('div', 'tenter-indicator-values');
    const actual = getNestedValue(readings, metric.paths);
    const setpoint = getNestedValue(readings, metric.setpointPaths);
    if (setpoint === null) card.classList.add('is-single-value');
    const actualLabel = createElement('span', 'tenter-indicator-actual');
    const setpointLabel = createElement('span', 'tenter-indicator-setpoint');

    actualLabel.append(document.createTextNode(formatReading(actual)));
    actualLabel.append(createElement('span', 'tenter-indicator-unit', metric.unit));
    setpointLabel.append(document.createTextNode(`${t('Set')} `));
    const setpointValue = createElement('strong', '', formatReading(setpoint));
    setpointLabel.append(setpointValue);
    values.append(actualLabel);
    if (setpoint !== null) values.append(setpointLabel);
    card.append(label, values, createTrend(metric));
    return card;
}

function createWidthProfileIndicator() {
    const card = createElement(
        'article',
        'tenter-process-indicator tenter-width-profile-indicator'
    );
    card.append(createElement('span', 'tenter-indicator-label', t('Width profile')));
    card.append(createWidthProfileTrend());
    return card;
}

function createWidthProfileTrend() {
    const container = createElement('div', 'tenter-width-profile-chart');
    const plot = createElement('div', 'tenter-width-profile-plot');
    const history = mergeHistory(
        state.history.get(state.selectedMachineId) || [],
        [],
        readingNow()
    );
    const trend = multiTrendGeometry(
        history,
        WIDTH_PROFILE_METRICS.map((metric) => metric.key)
    );
    if (!trend) {
        plot.append(createElement('div', 'tenter-sparkline-empty', t('Collecting readings…')));
        container.append(plot, createWidthProfileLegend());
        return container;
    }

    const svg = createSvgElement('svg', {
        viewBox: '0 0 960 100',
        preserveAspectRatio: 'none',
        role: 'img',
        'aria-label': `${t('Width profile')}: ${trend.count} ${t('readings')}, ${formatReading(trend.min)} - ${formatReading(trend.max)} mm`
    });
    const plottedSeries = trend.series
        .map((series) => ({
            series,
            metric: WIDTH_PROFILE_METRICS.find((item) => item.key === series.key)
        }))
        .filter(({ metric, series }) => metric && series.path && series.lastPoint);
    plottedSeries.forEach(({ series, metric }) => {
        const path = createSvgElement('path', {
            d: series.path,
            class: 'tenter-width-profile-path'
        });
        path.style.setProperty('--tenter-width-profile-color', metric.color);
        path.style.setProperty('--tenter-width-profile-dash', metric.dash);
        svg.append(path);

        const marker = createSvgElement('circle', {
            cx: series.lastPoint.x,
            cy: series.lastPoint.y,
            r: 2,
            class: 'tenter-width-profile-end-marker'
        });
        marker.style.setProperty('--tenter-width-profile-color', metric.color);
        svg.append(marker);
    });

    const caption = createElement('div', 'tenter-sparkline-caption');
    const seconds = Math.round((trend.end - trend.start) / 1000);
    const duration =
        seconds < 60 ? `${seconds} ${t('seconds')}` : `${Math.round(seconds / 60)} ${t('min')}`;
    caption.append(
        createElement('span', '', `${t('Recent')} · ${duration}`),
        createElement('span', '', `${formatReading(trend.min)}–${formatReading(trend.max)} mm`)
    );
    plot.append(svg);
    container.append(plot, createWidthProfileLegend(), caption);
    return container;
}

function createWidthProfileLegend() {
    const legend = createElement('div', 'tenter-width-profile-legend');
    const readings = state.machines[state.selectedMachineId]?.reading_values || {};
    WIDTH_PROFILE_METRICS.forEach((metric) => {
        const item = createElement('span', 'tenter-width-profile-legend-item');
        const sample = createElement('span', 'tenter-width-profile-legend-sample');
        sample.style.setProperty('--tenter-width-profile-color', metric.color);
        sample.style.setProperty('--tenter-width-profile-dash', metric.dash);
        sample.style.setProperty('--tenter-width-profile-line-style', metric.lineStyle);
        item.append(
            sample,
            createElement('span', 'tenter-width-profile-legend-label', metric.label),
            createElement(
                'strong',
                'tenter-width-profile-legend-value',
                formatReading(getMetricValue(readings, metric))
            )
        );
        legend.append(item);
    });
    return legend;
}

function createTrend(metric) {
    const container = createElement('div', 'tenter-sparkline');
    const history = state.history.get(state.selectedMachineId) || [];
    const trend = trendGeometry(mergeHistory(history, [], readingNow()), metric.key);
    if (!trend) {
        container.append(createElement('div', 'tenter-sparkline-empty', t('Collecting readings…')));
        return container;
    }
    const svg = createSvgElement('svg', {
        viewBox: '0 0 240 64',
        preserveAspectRatio: 'none',
        role: 'img',
        'aria-label': `${t(metric.label)}: ${trend.count} ${t('readings')}, ${formatReading(trend.min)} - ${formatReading(trend.max)} ${metric.unit}`
    });
    svg.append(
        createSvgElement('line', { x1: 4, x2: 236, y1: 54, y2: 54, class: 'tenter-sparkline-grid' })
    );
    svg.append(createSvgElement('path', { d: trend.path, class: 'tenter-sparkline-path' }));
    const caption = createElement('div', 'tenter-sparkline-caption');
    const seconds = Math.round((trend.end - trend.start) / 1000);
    const duration =
        seconds < 60 ? `${seconds} ${t('seconds')}` : `${Math.round(seconds / 60)} ${t('min')}`;
    caption.append(
        createElement('span', '', `${t('Recent')} · ${duration}`),
        createElement(
            'span',
            '',
            `${formatReading(trend.min)}–${formatReading(trend.max)} ${metric.unit}`
        )
    );
    container.append(svg, caption);
    return container;
}

function createMachineVisual(machineId) {
    const imageUrl = MACHINE_IMAGES[machineId] || MACHINE_LAYOUT_IMAGE;
    const figure = createElement('figure', 'tenter-machine-figure');
    const image = createElement('img', 'tenter-machine-photo');
    const caption = createElement('figcaption', 'tenter-machine-caption');
    const view3dButton = createElement('button', 'tenter-3d-button tenter-3d-image-button');
    view3dButton.type = 'button';
    view3dButton.setAttribute('aria-haspopup', 'dialog');
    view3dButton.innerHTML = `<span aria-hidden="true">◈</span> ${t('View 3D')}`;
    const showPlaceholder = () => {
        image.hidden = true;
        figure.classList.add('tenter-machine-figure-image-unavailable');
        caption.textContent = t('Tenter layout · Schematic reference');
    };
    if (imageUrl) {
        image.src = imageUrl;
        image.alt = machineId;
        image.addEventListener('error', showPlaceholder, { once: true });
    } else {
        showPlaceholder();
    }
    figure.append(image, caption, view3dButton);
    return figure;
}

function createChamberSymbol() {
    const icon = createSvgElement('svg', { viewBox: '0 0 40 32', 'aria-hidden': 'true' });
    icon.append(
        createSvgElement('path', {
            d: 'M4 26h32M9 22c-7-7 7-9 0-17M20 22c-7-7 7-9 0-17M31 22c-7-7 7-9 0-17',
            fill: 'none',
            stroke: 'currentColor',
            'stroke-width': '2'
        })
    );
    return icon;
}

function createChamberPanel(readings) {
    const panel = createElement('section', 'tenter-chamber-panel');
    const title = createElement('h2', 'tenter-subsection-title', t('Heating chambers'));
    panel.append(title);

    const grid = createElement('div', 'tenter-chamber-grid');
    const zones = getChamberZones(readings);

    if (!zones.length) {
        grid.append(
            createElement('div', 'tenter-state-message', t('No chamber zone data available.'))
        );
        panel.append(grid);
        return panel;
    }

    zones.forEach((zone) => {
        const card = createElement('article', 'tenter-chamber-card');
        card.append(createElement('span', 'tenter-chamber-name', zone.name), createChamberSymbol());

        const values = createElement('div', 'tenter-chamber-values');
        const actual = createElement(
            'span',
            'tenter-chamber-pv',
            `PV ${formatReading(zone.actual)} °C`
        );
        if (Number.isFinite(zone.actual) && Number.isFinite(zone.setpoint)) {
            actual.classList.add(
                zone.actual < zone.setpoint
                    ? 'is-below-setpoint'
                    : zone.actual > zone.setpoint
                      ? 'is-above-setpoint'
                      : 'is-at-setpoint'
            );
        }
        const setpoint = createElement(
            'span',
            'tenter-chamber-sv',
            `SV ${formatReading(zone.setpoint)} °C`
        );
        values.append(actual);
        if (zone.setpoint !== null) values.append(setpoint);
        card.append(values);
        grid.append(card);
    });

    panel.append(grid);
    return panel;
}

function renderSelectedMachine() {
    const machine = getMachineState(state.selectedMachineId);

    if (!machine) {
        processHmi.replaceChildren(
            createElement('div', 'tenter-state-message', t('Select a machine to monitor.'))
        );
        return;
    }

    const overview = createElement('div', 'tenter-process-overview');
    const metrics = createElement('div', 'tenter-metrics');
    const isEmptyFallback = state.selectedMachineId === EMPTY_TENTER_ID;

    PROCESS_METRICS.forEach((metric) => {
        if (
            isEmptyFallback ||
            getNestedValue(machine.reading_values, metric.paths) !== null ||
            getNestedValue(machine.reading_values, metric.setpointPaths) !== null
        ) {
            metrics.append(createProcessIndicator(metric, machine.reading_values));
        }
    });
    if (
        isEmptyFallback ||
        WIDTH_PROFILE_METRICS.some(
            (metric) => getMetricValue(machine.reading_values, metric) !== null
        )
    ) {
        metrics.append(createWidthProfileIndicator());
    }

    const photo = createMachineVisual(state.selectedMachineId);
    if (photo) overview.append(photo);
    overview.append(createChamberPanel(machine.reading_values));
    const primaryPanel = createElement('section', 'tenter-primary-panel');
    primaryPanel.append(metrics, overview);
    processHmi.replaceChildren(primaryPanel);
}

function createProcessDetails(readings = {}) {
    const section = createElement('section', 'tenter-reading-details');
    const processVisibleKeys = new Set([
        'Overfeed (%) – cấp dư vải',
        'Feed-in (%) – cấp vải vào',
        'Pinning (%) – ghim biên vải',
        'Delivery (%) – tốc độ đưa vải ra',
        'Xi lanh làm mát (%)',
        'Tỷ lệ kéo vải ra (%)',
        'Hút/xả khí đầu ra',
        'Cảm biến độ ẩm khí thải'
    ]);
    const groups = [
        ['Process · PV / SV', 'process_PV', 'process_SV', (key) => processVisibleKeys.has(key)],
        [
            'Air extraction · SV',
            'process_SV',
            null,
            (key) => key.startsWith('Tốc độ hút/xả khí #'),
            'SV'
        ]
    ];
    groups.forEach(([title, actualGroup, setpointGroup, include, valueLabel = 'PV']) => {
        const actual = readings[actualGroup] || {};
        const setpoint = readings[setpointGroup] || {};
        const keys = [...new Set([...Object.keys(actual), ...Object.keys(setpoint)])].filter(
            include
        );
        if (!keys.length) return;
        const panel = createElement('div', 'tenter-reading-panel');
        panel.append(createElement('h2', 'tenter-subsection-title', title));
        const table = createElement('table', 'tenter-reading-table');
        const head = document.createElement('thead');
        const row = document.createElement('tr');
        [
            t('Parameter'),
            setpointGroup ? 'PV' : valueLabel,
            ...(setpointGroup ? ['SV'] : [])
        ].forEach((text) => {
            const cell = createElement('th', '', text);
            cell.scope = 'col';
            row.append(cell);
        });
        head.append(row);
        const body = document.createElement('tbody');
        keys.forEach((key) => {
            const row = document.createElement('tr');
            row.append(createElement('td', '', key));
            [actual, ...(setpointGroup ? [setpoint] : [])].forEach((values) => {
                row.append(
                    createElement(
                        'td',
                        '',
                        formatReading(Number.isFinite(values[key]) ? values[key] : null)
                    )
                );
            });
            body.append(row);
        });
        table.append(head, body);
        panel.append(table);
        section.append(panel);
    });
    return section;
}

function renderMachines(machines = {}) {
    const merged = { ...state.machines };
    Object.entries(machines).forEach(([id, machine]) => {
        const previous = merged[id];
        merged[id] =
            previous && Date.parse(previous.timestamp) > Date.parse(machine.timestamp)
                ? { ...previous, status: machine.status }
                : machine;
    });
    machines = merged;
    state.machines = machines;
    for (const machineId of state.history.keys()) {
        if (!(machineId in machines)) state.history.delete(machineId);
    }
    Object.entries(machines).forEach(([machineId, machine]) => {
        const values = metricValues(machine.reading_values);
        state.history.set(
            machineId,
            appendSample(state.history.get(machineId) || [], machine.timestamp, values)
        );
    });

    const machineIds = visibleMachineIds();
    if (!machineIds.includes(state.selectedMachineId)) {
        state.selectedMachineId = machineIds[0];
    }

    renderRealtimeUpdate();
}

window.addEventListener('app-language-change', () => {
    renderRealtimeUpdate();
});

function parseTenterRealtimeMessage(rawMessage) {
    const message = JSON.parse(rawMessage);
    const payload = message?.type === 'tenter_update' ? message.payload || {} : message;
    return payload && typeof payload === 'object' && payload.tenter_states ? payload : null;
}

const realtime = createWebSocketClient({
    path: '/ws/tenter-status',
    reconnectDelayMs: () => reconnectDelayMs,
    pauseWhenHidden: true,
    stopOnPageHide: true,
    parseMessage: parseTenterRealtimeMessage,
    onOpen: () => {
        reconnectDelayMs = 1000;
        transportConnected = true;
        loadSnapshot();
    },
    onMessage: (payload) => {
        if (!payload) return;
        const currentTime = Date.parse(payload.current_time);
        if (Number.isFinite(currentTime)) serverOffset = currentTime - Date.now();
        renderMachines(payload.tenter_states);
    },
    onMessageError: (error) => console.error('[Tenter] Invalid realtime message', error),
    onError: (error) => console.error('[Tenter] Realtime connection error', error),
    onClose: () => {
        transportConnected = false;
        reconnectDelayMs = Math.min(reconnectDelayMs * 2, 10000);
        renderMachineSelector();
    }
});

function markTenterTransportUnavailable() {
    transportConnected = false;
    renderMachineSelector();
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden) markTenterTransportUnavailable();
});
window.addEventListener('pagehide', markTenterTransportUnavailable);
window.addEventListener('pageshow', (event) => {
    if (event.persisted) realtime.start();
});

renderMachines();
loadSnapshot();
realtime.start();
window.setInterval(() => {
    state.history.forEach((history, id) =>
        state.history.set(id, mergeHistory(history, [], readingNow()))
    );
    renderRealtimeUpdate();
}, 15000);
