import assert from 'node:assert/strict';
import test from 'node:test';

import { loadScript } from '../../../public/js/core/script-loader.js';

test('script loader reuses an in-flight request', async () => {
    let appendCount = 0;
    const listeners = {};
    const script = {
        dataset: {},
        setAttribute: () => {},
        addEventListener: (eventName, callback) => {
            listeners[eventName] = callback;
        }
    };
    const documentRef = {
        createElement: () => script,
        querySelector: () => null,
        head: {
            appendChild: () => {
                appendCount += 1;
                queueMicrotask(listeners.load);
            }
        }
    };

    const first = loadScript('/vendor/chart.js', { documentRef });
    const second = loadScript('/vendor/chart.js', { documentRef });

    assert.equal(first, second);
    assert.equal(await first, script);
    assert.equal(appendCount, 1);
    assert.equal(script.dataset.loaded, 'true');
});
