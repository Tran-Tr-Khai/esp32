import assert from 'node:assert/strict';
import test from 'node:test';

import { createPoller } from '../../../public/js/core/poller.js';

test('poller starts once and stops its interval', async () => {
    let runs = 0;
    let scheduledTask;
    let clearedId;
    const poller = createPoller(
        async () => {
            runs += 1;
        },
        {
            intervalMs: 1000,
            setIntervalImpl: (task) => {
                scheduledTask = task;
                return 42;
            },
            clearIntervalImpl: (id) => {
                clearedId = id;
            }
        }
    );

    poller.start();
    poller.start();
    await Promise.resolve();
    await scheduledTask();
    poller.stop();

    assert.equal(runs, 2);
    assert.equal(clearedId, 42);
    assert.equal(poller.isActive(), false);
});

test('poller prevents overlapping task execution', async () => {
    let release;
    let runs = 0;
    const poller = createPoller(
        () => {
            runs += 1;
            return new Promise((resolve) => {
                release = resolve;
            });
        },
        {
            intervalMs: 1000,
            runImmediately: false
        }
    );

    const firstRun = poller.run();
    await poller.run();
    assert.equal(runs, 1);
    release();
    await firstRun;
});
