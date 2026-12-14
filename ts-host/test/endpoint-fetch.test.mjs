import test from 'node:test';
import assert from 'node:assert/strict';
import { endpointFetch, normalizeEndpointBase } from '../dist/model/endpoint-fetch.js';

test('auxiliary endpoint credentials stay scoped and redirects cannot leak custom headers', async () => {
  const calls = [];
  const fetch = endpointFetch('https://gpu.example.invalid/endpoint/v1', {
    authorization: 'Bearer gateway-key', 'x-natlang-token': 'worker-key',
  }, async (url, init) => { calls.push({url, init}); return new Response('{}'); });
  await fetch('https://gpu.example.invalid/endpoint/v1/neuralese/info', {
    headers: {'content-type': 'application/json'},
  });
  assert.equal(calls[0].init.headers.get('authorization'), 'Bearer gateway-key');
  assert.equal(calls[0].init.headers.get('x-natlang-token'), 'worker-key');
  assert.equal(calls[0].init.headers.get('content-type'), 'application/json');
  assert.equal(calls[0].init.redirect, 'error');
  await assert.rejects(() => fetch('https://other.example.invalid/endpoint/v1/neuralese/info'), /outside/);
  await assert.rejects(() => fetch('https://gpu.example.invalid/endpoint-other/v1/neuralese/info'), /outside/);
  assert.throws(() => endpointFetch('file:///etc/passwd', {}), /invalid auxiliary endpoint URL/);
  assert.equal(normalizeEndpointBase('https://gpu.example.invalid/v1/'), 'https://gpu.example.invalid');
  assert.equal(normalizeEndpointBase('https://gpu.example.invalid/'), 'https://gpu.example.invalid');
  assert.equal(calls.length, 1);
});
