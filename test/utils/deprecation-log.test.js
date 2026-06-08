import assert from 'node:assert/strict';
import test from 'node:test';

import {
    createDeprecatedApiMiddleware,
    logDeprecatedApi,
    resetDeprecationLogForTest
} from '../../utils/deprecation-log.js';

test('logs a deprecated API route once per legacy/canonical pair', () => {
    resetDeprecationLogForTest();
    const warnings = [];
    const logger = {
        warn: (message) => warnings.push(message)
    };

    assert.equal(
        logDeprecatedApi({
            legacyPath: '/legacy',
            canonicalPath: '/canonical',
            logger
        }),
        true
    );
    assert.equal(
        logDeprecatedApi({
            legacyPath: '/legacy',
            canonicalPath: '/canonical',
            logger
        }),
        false
    );

    assert.deepEqual(warnings, ['[deprecated-api] /legacy -> use /canonical']);
});

test('deprecated API middleware logs then continues the request', () => {
    resetDeprecationLogForTest();
    const warnings = [];
    const logger = {
        warn: (message) => warnings.push(message)
    };
    const middleware = createDeprecatedApiMiddleware({
        legacyPath: '/legacy/*',
        canonicalPath: '/canonical/*',
        logger
    });

    let nextCalled = false;
    middleware({}, {}, () => {
        nextCalled = true;
    });

    assert.equal(nextCalled, true);
    assert.deepEqual(warnings, ['[deprecated-api] /legacy/* -> use /canonical/*']);
});
