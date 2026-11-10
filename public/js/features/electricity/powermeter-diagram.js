const SVG_NS = 'http://www.w3.org/2000/svg';

function createSvgElement(documentRef, tagName, attributes = {}) {
    const element = documentRef.createElementNS(SVG_NS, tagName);
    Object.entries(attributes).forEach(([name, value]) => {
        element.setAttribute(name, String(value));
    });
    return element;
}

function appendText(documentRef, parent, text, attributes = {}) {
    const element = createSvgElement(documentRef, 'text', attributes);
    element.textContent = text;
    parent.appendChild(element);
    return element;
}

function getSvg(documentRef) {
    return documentRef?.getElementById('power-diagram-svg') || null;
}

function replaceGroup(svg, groupId, group) {
    svg.querySelector(`#${groupId}`)?.remove();
    svg.appendChild(group);
}

function createDashboardFrame({ documentRef, config, valueRows, valueClass, onClick }) {
    const [top, left] = config.position.map(Number);
    const width = Number(config.width);
    const height = Number(config.height);
    const group = createSvgElement(documentRef, 'g', {
        id: config.groupId,
        class: config.groupClass
    });
    group.style.cursor = 'pointer';

    group.appendChild(
        createSvgElement(documentRef, 'rect', {
            x: left - width / 2,
            y: top - height / 2,
            width,
            height,
            rx: config.rx,
            fill: config.fill,
            stroke: config.stroke,
            'stroke-width': config.strokeWidth,
            class: config.rectClass || ''
        })
    );
    const labelElement = appendText(documentRef, group, config.label, {
        x: left,
        y: top,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        class: config.labelClass,
        fill: config.labelColor
    });
    labelElement.setAttribute('aria-label', config.label);

    const startY = top + height / 2 + 8;
    valueRows.forEach((row, index) => {
        const y = startY + index * 9.3;
        appendText(documentRef, group, row.label, {
            x: left - width / 2 + 2,
            y,
            'text-anchor': 'start',
            'font-size': 7.6,
            fill: '#333',
            class: `${valueClass}-label`
        });
        appendText(documentRef, group, '---', {
            id: row.id,
            x: left + width / 2 - 2,
            y,
            'text-anchor': 'end',
            'font-size': 7.6,
            fill: row.color || config.valueColor,
            'font-weight': 'bold',
            class: `${valueClass}-value`
        });
    });

    group.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick?.(event);
    });
    return group;
}

export function renderEvnButton({ documentRef = globalThis.document, config, onClick }) {
    const svg = getSvg(documentRef);
    if (!svg) return;

    const group = createDashboardFrame({
        documentRef,
        config: {
            ...config,
            groupClass: 'evn-frame-group',
            rectClass: 'evn-frame-rect',
            labelClass: 'evn-frame-label',
            valueClass: 'evn-energy',
            valueColor: '#2e7d32'
        },
        valueRows: [
            { id: 'evn-energy-total', label: 'Total:' },
            { id: 'evn-energy-normal', label: 'Normal:' },
            { id: 'evn-energy-rush', label: 'Rush:' },
            { id: 'evn-energy-off', label: 'Off:' }
        ],
        onClick
    });

    replaceGroup(svg, config.groupId, group);
}

export function renderSolarButton({ documentRef = globalThis.document, config, onClick }) {
    const svg = getSvg(documentRef);
    if (!svg) return;

    const group = createDashboardFrame({
        documentRef,
        config: {
            ...config,
            groupClass: 'solar-frame-group',
            labelClass: 'evn-frame-label',
            valueClass: 'solar-power',
            valueColor: '#2563eb'
        },
        valueRows: [
            { id: 'solar-power-total', label: 'Total:', color: '#64748b' },
            { id: 'solar-power-solar', label: 'Solar:', color: '#f57c00' },
            { id: 'solar-power-evn', label: 'EVN:', color: '#2563eb' }
        ],
        onClick
    });

    replaceGroup(svg, config.groupId, group);
}

export function renderPowerSensors({ documentRef = globalThis.document, sensors, onMeterClick }) {
    const svg = getSvg(documentRef);
    const layer = svg?.querySelector('#sensor-layer');
    if (!layer) return;

    const lines = ['kw', 'v', 'a', 'cos', 'kwh'];
    const centerOffset = (lines.length - 1) / 2;
    const fragment = documentRef.createDocumentFragment();

    Object.entries(sensors || {}).forEach(([key, data]) => {
        const [top, left] = data.position;
        const group = createSvgElement(documentRef, 'g', { id: `group-${key}` });
        group.dataset.posTop = top;
        group.dataset.posLeft = left;

        if (data.serverId) {
            group.style.cursor = 'pointer';
            group.appendChild(
                createSvgElement(documentRef, 'rect', {
                    x: -15,
                    y: -30,
                    width: 45,
                    height: 50,
                    fill: 'transparent'
                })
            );
            group.addEventListener('click', (event) => {
                event.stopPropagation();
                onMeterClick?.({ key, data });
            });
        }

        group.appendChild(
            createSvgElement(documentRef, 'circle', {
                id: `status-${key}`,
                class: 'status-indicator',
                cx: 12,
                cy: -centerOffset * 11.8 - 21,
                r: 3.8,
                fill: '#999',
                'stroke-width': 0.5
            })
        );

        lines.forEach((line, index) => {
            appendText(documentRef, group, '---', {
                id: `val-${key}-${line}`,
                class: 'sensor-text',
                x: 0,
                y: (index - centerOffset) * 11.8,
                'font-size': 8.75
            });
        });

        fragment.appendChild(group);
    });

    layer.replaceChildren(fragment);
    updateSensorPositions(documentRef);
}

export function updateSensorPositions(documentRef = globalThis.document) {
    const layer = getSvg(documentRef)?.querySelector('#sensor-layer');
    if (!layer) return;

    layer.querySelectorAll('g').forEach((group) => {
        group.setAttribute(
            'transform',
            `translate(${Number(group.dataset.posLeft || 0)}, ${Number(group.dataset.posTop || 0)})`
        );
    });
}
