import assert from 'node:assert/strict';
import test from 'node:test';

import { createChartJsFactory } from '../../../public/js/charts/chart-factory.js';

test('chart factory resolves a target and registers the chart', () => {
    const target = { id: 'monthly-chart' };
    const config = { type: 'bar' };
    class FakeChart {
        constructor(element, chartConfig) {
            this.element = element;
            this.config = chartConfig;
        }
    }

    const factory = createChartJsFactory({
        ChartConstructor: FakeChart,
        documentRef: {
            getElementById: (id) => (id === target.id ? target : null),
            querySelector: () => null
        }
    });
    const chart = factory.create('monthly', target.id, config);

    assert.equal(chart.element, target);
    assert.equal(chart.config, config);
    assert.equal(factory.get('monthly'), chart);
});

test('chart factory rejects missing targets', () => {
    const factory = createChartJsFactory({
        ChartConstructor: class {},
        documentRef: {
            getElementById: () => null,
            querySelector: () => null
        }
    });

    assert.throws(() => factory.create('missing', 'unknown', {}), /target was not found/);
});

test('chart factory destroys a registered chart before creating its replacement', () => {
    const events = [];
    class FakeChart {
        constructor() {
            events.push('create');
        }

        destroy() {
            events.push('destroy');
        }
    }
    const factory = createChartJsFactory({
        ChartConstructor: FakeChart,
        documentRef: {
            getElementById: () => ({}),
            querySelector: () => null
        }
    });

    factory.create('monthly', 'target', {});
    events.length = 0;
    factory.create('monthly', 'target', {});

    assert.deepEqual(events, ['destroy', 'create']);
});
