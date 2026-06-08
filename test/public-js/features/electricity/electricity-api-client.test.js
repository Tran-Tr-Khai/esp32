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

    await api.getToday('2026-06-06');
    await api.getMonth('2026-06');

    assert.deepEqual(paths, ['/today?date=2026-06-06', '/month?yearMonth=2026-06']);
});

test('electricity api client uses the canonical aggregate consumption base URL', async () => {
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

    await api.getToday('2026-06-06');

    assert.deepEqual(urls, ['/api/electricity/consumption/today?date=2026-06-06']);
});
