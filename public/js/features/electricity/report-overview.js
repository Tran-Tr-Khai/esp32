import { renderEmptyState } from '../../core/empty-state.js';
import { formatKwh } from './report-transformers.js';
import {
    createDonutLegendElement,
    createElectricityReportCardElement
} from './report-components.js';
import { createKwhDonutConfig, donutCenterTextPlugin } from './report-charts.js';

function isSourceLocation(location) {
    const value = String(location || '')
        .trim()
        .toLowerCase();
    return value.includes('evn') || value.includes('solar');
}

function showEmptyChart(chartFactory, chartKey, container, message) {
    chartFactory.destroy(chartKey);
    if (!container) return;

    renderEmptyState(container, message, { variant: 'chart', className: 'no-data' });
}

export function renderElectricityReportCards(container, items) {
    if (!container) return;

    container.replaceChildren(
        ...(items || []).map((item) => {
            const card = createElectricityReportCardElement({
                location: item.location,
                color: item.color,
                rank: item.rank,
                monthValue: item.monthly_kwh,
                todayValue: item.today_kwh
            });

            if (item.drilldown) {
                card.dataset.drilldown = 'true';
                card.setAttribute('role', 'button');
                card.tabIndex = 0;
            }

            return card;
        })
    );
}

export function renderElectricityCostDistribution({
    chartFactory,
    chartKey,
    container,
    items,
    colorMap,
    totalKwh,
    centerValue,
    reportLayout = false,
    emptyMessage = 'No consumption data available'
}) {
    if (!container) return;

    const chartItems = (items || [])
        .filter(
            (item) =>
                item?.location &&
                !isSourceLocation(item.location) &&
                Number(item.monthly_kwh || 0) > 0
        )
        .map((item) => ({
            location: item.location,
            monthly_kwh: Number(item.monthly_kwh || 0)
        }))
        .sort((left, right) => right.monthly_kwh - left.monthly_kwh);

    if (!chartItems.length) {
        showEmptyChart(chartFactory, chartKey, container, emptyMessage);
        return;
    }

    const total = Number.isFinite(Number(totalKwh))
        ? Number(totalKwh)
        : chartItems.reduce((sum, item) => sum + item.monthly_kwh, 0);
    const labels = chartItems.map((item) => item.location);
    const chartColorMap = Object.fromEntries(
        labels.map((label) => [label, colorMap?.[label] || '#95a5a6'])
    );
    const canvas = document.createElement('canvas');
    const content = [canvas, createDonutLegendElement(chartItems, chartColorMap, total)];
    if (reportLayout) {
        const plot = document.createElement('div');
        plot.className = 'popup-electric-report__donut-plot';
        plot.appendChild(canvas);
        content[0] = plot;
    }

    chartFactory.destroy(chartKey);
    container.classList.add('popup-electric-report__chart--donut');
    container.classList.toggle('popup-electric-report__chart--donut--report', reportLayout);
    container.replaceChildren(...content);

    const config = createKwhDonutConfig(chartItems, chartColorMap, total);
    config.plugins = [donutCenterTextPlugin];
    config.options.plugins.donutCenterText = {
        display: true,
        value: centerValue || formatKwh(total)
    };

    chartFactory.create(chartKey, canvas, config);
}

export function renderElectricityCostDistributionEmpty({
    chartFactory,
    chartKey,
    container,
    message
}) {
    showEmptyChart(chartFactory, chartKey, container, message);
}
