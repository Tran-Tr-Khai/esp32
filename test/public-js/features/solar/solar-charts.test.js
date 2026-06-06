import assert from 'node:assert/strict';
import test from 'node:test';

import { buildSolarChartConfig } from '../../../../public/js/features/solar/solar-charts.js';

test('solar chart config preserves line chart behavior', () => {
    const config = buildSolarChartConfig({
        type: 'line',
        labels: ['00:00'],
        generation: [12.5],
        isLargePresentation: false
    });

    assert.equal(config.type, 'line');
    assert.equal(config.data.datasets[0].fill, true);
    assert.equal(config.data.datasets[0].pointRadius, 0);
    assert.equal(config.plugins.length, 0);
    assert.equal(config.options.scales.y.title.text, 'Generation (kWh)');
});

test('solar chart config enables monthly bar value labels', () => {
    const config = buildSolarChartConfig({
        type: 'bar',
        labels: ['1'],
        generation: [7800],
        isLargePresentation: true
    });

    assert.equal(config.type, 'bar');
    assert.equal(config.data.datasets[0].borderRadius, 2);
    assert.equal(config.data.datasets[0].maxBarThickness, 46);
    assert.equal(config.plugins[0].id, 'solarBarValueLabels');
    assert.equal(config.options.plugins.solarBarValueLabels.fontSize, 12);
});
