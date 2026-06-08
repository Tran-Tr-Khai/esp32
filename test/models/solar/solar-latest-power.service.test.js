import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildLatestPowerResponse,
    getSolarLatestPower
} from '../../../models/solar/solar-latest-power.service.js';

test('builds a latest solar power response from watt values', () => {
    const response = buildLatestPowerResponse({
        total_power_w: 12340,
        solar_power_w: 8560,
        time_label: '10:30'
    });

    assert.deepEqual(response, {
        success: true,
        data: {
            total: 12.3,
            solar: 8.6,
            evn: 3.7,
            time_label: '10:30'
        }
    });
});

test('builds an empty latest solar power response', () => {
    assert.deepEqual(buildLatestPowerResponse(null), {
        success: false,
        data: null
    });
});

test('loads latest solar power through its provider', async () => {
    const calls = [];
    const response = await getSolarLatestPower({
        latestPowerProvider: async () => {
            calls.push('latest');
            return {
                total_power_w: 2000,
                solar_power_w: 500,
                record_datetime: '2026-06-08T09:15:00.000Z'
            };
        }
    });

    assert.deepEqual(calls, ['latest']);
    assert.equal(response.success, true);
    assert.equal(response.data.total, 2);
    assert.equal(response.data.solar, 0.5);
});
