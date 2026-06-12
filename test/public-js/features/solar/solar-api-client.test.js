import assert from 'node:assert/strict';
import test from 'node:test';

import { createSolarApiClient } from '../../../../public/js/features/solar/solar-api-client.js';

test('solar api client builds generation endpoints', async () => {
    const paths = [];
    const api = createSolarApiClient({
        get: async (path) => {
            paths.push(path);
            return {};
        }
    });

    await api.getGenerationToday('2026-06-06');
    await api.getGenerationMonth('2026-06');

    assert.deepEqual(paths, [
        '/generation/today?date=2026-06-06',
        '/generation/month?yearMonth=2026-06'
    ]);
});

test('solar api client uses the canonical generation base URL', async () => {
    const urls = [];
    const api = createSolarApiClient({
        fetchImpl: async (url) => {
            urls.push(url);
            return new Response(JSON.stringify({}), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            });
        }
    });

    await api.getGenerationToday('2026-06-06');

    assert.deepEqual(urls, ['/solar/api/generation/today?date=2026-06-06']);
});
