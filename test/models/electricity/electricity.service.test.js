import assert from 'node:assert/strict';
import test from 'node:test';

import {
    buildMonthConsumptionContract,
    buildTodayConsumptionContract,
    getCompanyElectricityConsumptionToday,
    resolveCompanyElectricityStations
} from '../../../models/electricity/electricity.service.js';

test('resolves company electricity stations from available locations', () => {
    const stations = resolveCompanyElectricityStations([
        'Workshop 1',
        'Electric Station 1',
        'electric-station-2'
    ]);

    assert.deepEqual(stations, ['Electric Station 1', 'electric-station-2']);
});

test('throws when a company electricity station is missing', () => {
    assert.throws(
        () => resolveCompanyElectricityStations(['Electric Station 1']),
        /Electric Station 1 or Electric Station 2/
    );
});

test('builds today electricity consumption contract', () => {
    const contract = buildTodayConsumptionContract({
        date: '2026-06-06',
        compareDate: '2026-06-05',
        currentRows: [
            { hour: 0, timeFrame: 'Off-peak', kwh: 1.25 },
            { hour: 0, timeFrame: 'Normal', kwh: 2 },
            { hour: 1, timeFrame: 'Rush Hour', kwh: 3 },
            { hour: 1, timeFrame: 'Rush Hour', kwh: 4 }
        ],
        compareRows: [
            { hour: 0, timeFrame: 'Normal', kwh: 5 },
            { hour: 1, timeFrame: 'Off-peak', kwh: 6 }
        ]
    });

    assert.equal(contract.period.type, 'today');
    assert.equal(contract.unit, 'kWh');
    assert.equal(contract.total, 10.25);
    assert.equal(contract.labels.length, 24);
    assert.deepEqual(contract.source, { scope: 'companyElectricity' });
    assert.equal(contract.series.find((series) => series.key === 'offPeak').values[0], 1.25);
    assert.equal(contract.series.find((series) => series.key === 'normal').values[0], 2);
    assert.equal(contract.series.find((series) => series.key === 'rushHour').values[1], 7);
    assert.equal(contract.series.find((series) => series.key === 'yesterday').values[0], 5);
});

test('builds monthly electricity consumption contract', () => {
    const contract = buildMonthConsumptionContract({
        yearMonth: '2026-06',
        rows: [
            { date: '2026-06-01', timeFrame: 'Off-peak', kwh: 10 },
            { date: '2026-06-01', timeFrame: 'Normal', kwh: 20 },
            { date: '2026-06-02', timeFrame: 'Rush Hour', kwh: 30 },
            { date: '2026-07-01', timeFrame: 'Normal', kwh: 999 }
        ]
    });

    assert.equal(contract.period.type, 'month');
    assert.equal(contract.labels.length, 30);
    assert.equal(contract.total, 60);
    assert.equal(contract.series.find((series) => series.key === 'offPeak').values[0], 10);
    assert.equal(contract.series.find((series) => series.key === 'normal').values[0], 20);
    assert.equal(contract.series.find((series) => series.key === 'rushHour').values[1], 30);
    assert.equal(contract.series.find((series) => series.key === 'average').values[0], 30);
});

test('aggregates today electricity consumption from company stations', async () => {
    const calls = [];
    const contract = await getCompanyElectricityConsumptionToday({
        date: '2026-06-06',
        compareDate: '2026-06-05',
        locationsProvider: async () => ['Electric Station 1', 'Electric Station 2'],
        hourlyBreakdownProvider: async (station, date, compareDate) => {
            calls.push({ station, date, compareDate });
            return {
                current: [
                    {
                        hour: 0,
                        timeFrame: 'Normal',
                        kwh: station.endsWith('1') ? 1 : 2
                    }
                ],
                compare: []
            };
        }
    });

    assert.deepEqual(calls, [
        {
            station: 'Electric Station 1',
            date: '2026-06-06',
            compareDate: '2026-06-05'
        },
        {
            station: 'Electric Station 2',
            date: '2026-06-06',
            compareDate: '2026-06-05'
        }
    ]);
    assert.equal(contract.total, 3);
    assert.equal(contract.series.find((series) => series.key === 'normal').values[0], 3);
});
