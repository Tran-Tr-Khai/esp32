export function createChartRegistry() {
    const charts = new Map();

    function destroy(key) {
        const chart = charts.get(key);
        if (!chart) {
            return false;
        }

        chart.destroy?.();
        charts.delete(key);
        return true;
    }

    function destroyAll() {
        [...charts.keys()].forEach(destroy);
    }

    function get(key) {
        return charts.get(key) || null;
    }

    function register(key, chart) {
        if (!key) {
            throw new TypeError('Chart registry key is required');
        }
        if (!chart) {
            throw new TypeError('Chart instance is required');
        }

        destroy(key);
        charts.set(key, chart);
        return chart;
    }

    function resizeAll() {
        charts.forEach((chart) => chart.resize?.());
    }

    return {
        destroy,
        destroyAll,
        get,
        has: (key) => charts.has(key),
        register,
        resizeAll,
        size: () => charts.size
    };
}
