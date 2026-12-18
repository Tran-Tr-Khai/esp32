import { formatKwh } from './report-transformers.js';

const t = (value) => globalThis.AppI18n?.t?.(value) || value;

function translateLocation(value) {
    const source = String(value || '');
    const normalized = source.trim().toLowerCase();
    const knownLocations = {
        'electric station 1': 'Electric Station 1',
        'electric station 2': 'Electric Station 2',
        evn: 'EVN',
        solar: 'Solar',
        other: 'Other',
        'workshop 1': 'Workshop 1',
        'workshop 2': 'Workshop 2',
        'workshop 3': 'Workshop 3',
        'workshop 4': 'Workshop 4',
        circulation: 'Circulation',
        boiler: 'Boiler',
        'dirty water': 'Dirty Water',
        domitory: 'Domitory'
    };
    return t(knownLocations[normalized] || source);
}

function createElement(tagName, className, text = '') {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== '') element.textContent = text;
    return element;
}

export function createDonutLegendElement(items, colorMap, totalValue) {
    const root = createElement('div', 'popup-electric-report__donut-legend');
    const list = createElement('div', 'popup-electric-report__donut-legend-items');
    const total = Number(totalValue || 0);

    (items || [])
        .filter((item) => item?.location && Number(item.monthly_kwh || 0) > 0)
        .forEach((item) => {
            const value = Number(item.monthly_kwh || 0);
            const row = createElement('div', 'popup-electric-report__donut-legend-item');
            row.style.setProperty('--legend-color', colorMap[item.location] || '#64748b');

            const main = createElement('div', 'popup-electric-report__donut-legend-main');
            const swatch = createElement('span', 'popup-electric-report__donut-legend-swatch');
            const name = createElement(
                'span',
                'popup-electric-report__donut-legend-name',
                translateLocation(item.location)
            );
            main.append(swatch, name);

            const percent = createElement(
                'strong',
                'popup-electric-report__donut-legend-percent',
                `${total > 0 ? ((value / total) * 100).toFixed(1) : '0.0'}%`
            );
            row.append(main, percent);
            list.appendChild(row);
        });

    root.appendChild(list);
    return root;
}

export function createElectricityReportCardElement({
    location,
    color,
    rank,
    monthValue,
    todayValue
}) {
    const card = createElement('article', 'popup-electric-report__card');
    card.dataset.location = String(location || '');

    const header = createElement('div', 'popup-electric-report__card-header');
    const title = createElement(
        'h3',
        'popup-electric-report__card-title',
        translateLocation(location)
    );
    title.style.color = color;
    header.appendChild(title);
    if (rank) {
        header.appendChild(createElement('span', 'popup-electric-report__card-pill', rank));
    }

    const createMetric = (label, value, { secondary = false } = {}) => {
        const metric = createElement(
            'div',
            `popup-electric-report__metric${secondary ? ' metric-row--secondary' : ''}`
        );
        metric.appendChild(createElement('label', 'app-secondary-text', label));
        const valueElement = createElement(
            'strong',
            'app-kpi-value app-kpi-value--compact'
        );
        if (!secondary) valueElement.style.color = color;
        const formattedValue = formatKwh(value);
        const unitMatch = formattedValue.match(/^(.*?)\s+(kWh)$/);
        if (unitMatch) {
            valueElement.append(
                createElement(
                    'span',
                    `popup-electric-report__metric-number${secondary ? ' metric-value--secondary' : ''}`,
                    unitMatch[1]
                ),
                createElement('span', 'metric-unit', unitMatch[2])
            );
        } else {
            valueElement.textContent = formattedValue;
        }
        metric.appendChild(valueElement);
        return metric;
    };

    card.append(
        header,
        createMetric(t('Today'), todayValue),
        createMetric(t('Month'), monthValue, { secondary: true })
    );
    return card;
}
