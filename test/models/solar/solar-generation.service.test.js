import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildMonthGenerationContract,
    buildTodayGenerationContract,
    getSolarGenerationMonth,
    getSolarGenerationToday
} from '../../../models/solar/solar-generation.service.js';

test('builds today solar generation contract', () => {
    const contract = buildTodayGenerationContract({
        date: '2026-06-06',
        rows: [
            { hour: 6, generation_kwh: 1.25 },
            { hour: 6, generation_kwh: 2 },
            { hour: 7, generation_kwh: 3.125 }
        ]
    });

    assert.equal(contract.period.type, 'today');
    assert.equal(contract.unit, 'kWh');
    assert.equal(contract.total, 6.375);
    assert.equal(contract.labels.length, 24);
    assert.deepEqual(contract.source, { scope: 'solarGeneration' });
    assert.equal(contract.series[0].type, 'line');
    assert.equal(contract.series[0].values[6], 3.25);
    assert.equal(contract.series[0].values[7], 3.125);
});

test('builds monthly solar generation contract', () => {
    const contract = buildMonthGenerationContract({
        yearMonth: '2026-06',
        rows: [
            { record_date: '2026-06-01', inverter_production_kwh: 10.25 },
            { record_date: new Date('2026-06-02T00:00:00.000Z'), inverter_production_kwh: 20 },
            { record_date: '2026-06-02', inverter_production_kwh: 5.5 }
        ]
    });

    assert.equal(contract.period.type, 'month');
    assert.equal(contract.labels.length, 30);
    assert.equal(contract.total, 35.75);
    assert.equal(contract.series[0].type, 'bar');
    assert.equal(contract.series[0].values[0], 10.25);
    assert.equal(contract.series[0].values[1], 25.5);
});

test('loads today solar generation through its provider', async () => {
    const calls = [];
    const contract = await getSolarGenerationToday({
        date: '2026-06-06',
        hourlyGenerationProvider: async (date) => {
            calls.push(date);
            return [{ hour: 8, generation_kwh: 12 }];
        }
    });

    assert.deepEqual(calls, ['2026-06-06']);
    assert.equal(contract.total, 12);
});

test('loads monthly solar generation through its provider', async () => {
    const calls = [];
    const contract = await getSolarGenerationMonth({
        yearMonth: '2026-06',
        dailyMetricsForMonthProvider: async (year, month) => {
            calls.push({ year, month });
            return [{ record_date: '2026-06-01', inverter_production_kwh: 15 }];
        }
    });

    assert.deepEqual(calls, [{ year: 2026, month: 6 }]);
    assert.equal(contract.total, 15);
});
