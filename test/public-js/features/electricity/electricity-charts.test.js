import assert from 'node:assert/strict';
import test from 'node:test';

import { buildElectricityChartConfig } from '../../../../public/js/features/electricity/electricity-charts.js';

const series = [
    { key: 'offPeak', label: 'Off-peak', type: 'bar', values: [1, 2] },
    { key: 'normal', label: 'Normal', type: 'bar', values: [3, 4] },
    { key: 'rushHour', label: 'Rush Hour', type: 'bar', values: [5, 6] },
    { key: 'average', label: 'Average', type: 'line', values: [7, 7] }
];

test('electricity today chart config builds stacked mixed Chart.js datasets', () => {
    const config = buildElectricityChartConfig({
        labels: ['00:00', '01:00'],
        periodType: 'today',
        series,
        isLargePresentation: false
    });

    assert.equal(config.type, 'bar');
    assert.equal(config.data.datasets[0].type, 'bar');
    assert.equal(config.data.datasets[0].stack, 'consumption');
    assert.equal(config.data.datasets[3].type, 'line');
    assert.equal(config.options.scales.x.stacked, true);
    assert.equal(config.options.scales.y.stacked, true);
    assert.equal(config.plugins.length, 0);
});

test('electricity month chart config enables total labels', () => {
    const config = buildElectricityChartConfig({
        labels: ['1', '2'],
        periodType: 'month',
        series,
        isLargePresentation: true
    });

    assert.equal(config.plugins[0].id, 'electricityBarTotalLabels');
    assert.equal(config.options.plugins.electricityBarTotalLabels.fontSize, 11);
    assert.equal(config.options.plugins.electricityBarTotalLabels.paddingX, 4);
    assert.equal(config.options.plugins.legend.position, 'bottom');
});
