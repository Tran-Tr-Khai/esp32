import assert from 'node:assert/strict';
import test from 'node:test';

import { createChartRegistry } from '../../../public/js/charts/chart-registry.js';

test('chart registry destroys an existing chart before replacement', () => {
    let destroyed = 0;
    const registry = createChartRegistry();
    registry.register('monthly', { destroy: () => (destroyed += 1) });
    const replacement = { destroy: () => (destroyed += 1) };

    registry.register('monthly', replacement);

    assert.equal(destroyed, 1);
    assert.equal(registry.get('monthly'), replacement);
    assert.equal(registry.size(), 1);
});

test('chart registry resizes and destroys all charts', () => {
    let resized = 0;
    let destroyed = 0;
    const registry = createChartRegistry();
    registry.register('one', {
        destroy: () => (destroyed += 1),
        resize: () => (resized += 1)
    });
    registry.register('two', {
        destroy: () => (destroyed += 1),
        resize: () => (resized += 1)
    });

    registry.resizeAll();
    registry.destroyAll();

    assert.equal(resized, 2);
    assert.equal(destroyed, 2);
    assert.equal(registry.size(), 0);
});
