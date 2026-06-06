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

    await api.getDaily('2026-06-06');
    await api.getHourlyGeneration('2026-06-06');
    await api.getDailyGeneration({ year: 2026, month: 6 });

    assert.deepEqual(paths, [
        '/daily?date=2026-06-06',
        '/hourly-generation?date=2026-06-06',
        '/daily-generation?year=2026&month=6'
    ]);
});
