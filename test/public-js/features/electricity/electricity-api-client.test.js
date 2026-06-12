import assert from 'node:assert/strict';
import test from 'node:test';

import { createElectricityApiClient } from '../../../../public/js/features/electricity/electricity-api-client.js';

test('electricity api client builds aggregate consumption endpoints', async () => {
    const paths = [];
    const api = createElectricityApiClient({
        get: async (path) => {
            paths.push(path);
            return {};
        }
    });

    await api.getConsumptionToday('2026-06-06');
    await api.getConsumptionMonth('2026-06');

    assert.deepEqual(paths, [
        '/consumption/today?date=2026-06-06',
        '/consumption/month?yearMonth=2026-06'
    ]);
});

test('electricity api client uses the canonical base URL', async () => {
    const urls = [];
    const api = createElectricityApiClient({
        fetchImpl: async (url) => {
            urls.push(url);
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            });
        }
    });

    await api.getPmLocations();
    await api.getKpiCostSummary({ location: 'Workshop 2', date: '2026-06-06' });

    assert.deepEqual(urls, [
        '/electricity/api/pm_locations',
        '/electricity/api/kpi/cost_summary?location=Workshop+2&date=2026-06-06'
    ]);
});
