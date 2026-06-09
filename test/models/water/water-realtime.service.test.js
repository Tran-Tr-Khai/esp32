import assert from 'node:assert/strict';
import test from 'node:test';

import { createWaterRealtimeService } from '../../../models/water/water-realtime.service.js';

function createService(overrides = {}) {
    return createWaterRealtimeService({
        configProvider: async () => ({ flow1: {} }),
        dataProvider: async () => ({ flow1: { value: 10 } }),
        statusProvider: async () => ({ flow1: { is_online: true } }),
        logger: { log() {}, error() {} },
        ...overrides
    });
}

test('starts water realtime polling once and stops its timer', () => {
    const intervals = [];
    const cleared = [];
    const service = createService({
        setIntervalProvider: (callback, intervalMs) => {
            intervals.push({ callback, intervalMs });
            return 'interval-1';
        },
        clearIntervalProvider: (handle) => cleared.push(handle)
    });

    assert.equal(service.start(), true);
    assert.equal(service.start(), false);
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].intervalMs, 2000);

    service.stop();
    assert.deepEqual(cleared, ['interval-1']);
    assert.equal(service.isStarted(), false);
});

test('polls flowmeter data and broadcasts the established websocket contract', async () => {
    const messages = [];
    const client = {
        OPEN: 1,
        readyState: 1,
        send: (message) => messages.push(JSON.parse(message))
    };
    const service = createService({
        nowProvider: () => '2026-06-08T01:02:03.000Z'
    });

    service.addClient(client);
    await service.poll();

    assert.deepEqual(service.getSnapshot(), {
        current_time: '2026-06-08T01:02:03.000Z',
        flowmeter_states: { flow1: { value: 10 } }
    });
    assert.deepEqual(messages, [
        {
            type: 'flowmeter_states',
            payload: {
                current_time: '2026-06-08T01:02:03.000Z',
                flowmeter_states: { flow1: { value: 10 } },
                device_statuses: { flow1: { is_online: true } }
            }
        }
    ]);
});

test('sends water snapshot without statuses when the status provider fails', async () => {
    const messages = [];
    const client = {
        send: (message) => messages.push(JSON.parse(message))
    };
    const service = createService({
        statusProvider: async () => {
            throw new Error('status unavailable');
        }
    });

    await service.sendSnapshot(client);

    assert.deepEqual(messages[0], {
        type: 'flowmeter_update',
        payload: {
            current_time: null,
            flowmeter_states: {}
        }
    });
});

test('poll broadcasts flowmeter data without statuses when the status provider fails', async () => {
    const messages = [];
    const errors = [];
    const client = {
        OPEN: 1,
        readyState: 1,
        send: (message) => messages.push(JSON.parse(message))
    };
    const service = createService({
        nowProvider: () => '2026-06-08T01:02:03.000Z',
        statusProvider: async () => {
            throw new Error('status unavailable');
        },
        logger: { log() {}, error: (...args) => errors.push(args) }
    });

    service.addClient(client);
    await service.poll();
    await service.poll();

    assert.deepEqual(messages[0], {
        type: 'flowmeter_states',
        payload: {
            current_time: '2026-06-08T01:02:03.000Z',
            flowmeter_states: { flow1: { value: 10 } }
        }
    });
    assert.equal(messages.length, 2);
    assert.equal(errors.length, 1);
});

test('syncs flowmeter configuration into its snapshot', async () => {
    const service = createService();

    await service.syncConfig();

    assert.deepEqual(service.getConfigSnapshot(), {
        flowmeter_config: { flow1: {} }
    });
});
