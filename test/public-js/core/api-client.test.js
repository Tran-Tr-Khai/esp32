import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError, createApiClient } from '../../../public/js/core/api-client.js';

test('api client parses successful JSON responses', async () => {
    const client = createApiClient({
        baseUrl: '/api',
        fetchImpl: async (url, options) => {
            assert.equal(url, '/api/status');
            assert.equal(options.method, 'GET');
            return new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            });
        }
    });

    assert.deepEqual(await client.get('/status'), { ok: true });
});

test('api client throws structured errors', async () => {
    const client = createApiClient({
        fetchImpl: async () =>
            new Response(JSON.stringify({ error: 'Denied' }), {
                status: 403,
                headers: { 'content-type': 'application/json' }
            })
    });

    await assert.rejects(client.get('/private'), (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 403);
        assert.equal(error.message, 'Denied');
        return true;
    });
});
