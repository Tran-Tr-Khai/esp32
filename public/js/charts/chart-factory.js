import { getElement } from '../core/dom-utils.js';
import { createChartRegistry } from './chart-registry.js';

export function createChartJsFactory({
    ChartConstructor = globalThis.Chart,
    registry = createChartRegistry(),
    documentRef = globalThis.document
} = {}) {
    if (typeof ChartConstructor !== 'function') {
        throw new TypeError('A Chart.js constructor is required');
    }

    function create(key, target, config) {
        const element = getElement(target, documentRef);
        if (!element) {
            throw new Error(`Chart target was not found: ${target}`);
        }

        registry.destroy(key);
        const chart = new ChartConstructor(element, config);
        return registry.register(key, chart);
    }

    return {
        create,
        destroy: registry.destroy,
        destroyAll: registry.destroyAll,
        get: registry.get,
        registry,
        resizeAll: registry.resizeAll
    };
}
