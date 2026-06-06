import { formatCompactNumber, formatEnergy, formatNumber } from '../core/number-formatters.js';

export function formatChartAxis(value) {
    return formatNumber(value, { maximumFractionDigits: 0 });
}

export function formatChartBadge(value) {
    return formatCompactNumber(value, { maximumFractionDigits: 1 });
}

export function formatEnergyTooltip(value) {
    return `${formatEnergy(value)} kWh`;
}
