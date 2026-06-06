import assert from 'node:assert/strict';
import test from 'node:test';

import {
    CHART_COLORS,
    CHART_EMPTY_STATE,
    CHART_TYPOGRAPHY,
    createCartesianChartOptions
} from '../../../public/js/charts/chart-theme.js';

test('chart theme creates consistent Cartesian defaults', () => {
    const options = createCartesianChartOptions({
        isLargePresentation: true,
        showLegend: true,
        yTitle: 'Energy (kWh)'
    });

    assert.equal(options.maintainAspectRatio, false);
    assert.equal(options.scales.y.title.text, 'Energy (kWh)');
    assert.equal(options.scales.y.grid.color, CHART_COLORS.grid);
    assert.equal(options.plugins.legend.display, true);
    assert.equal(options.scales.x.ticks.font.size, CHART_TYPOGRAPHY.largeAxisFontSize);
    assert.equal(CHART_EMPTY_STATE.message, 'No data available');
});
