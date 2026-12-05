// The default context budget follows the context window the model server reports.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { openAICompatibleModelTurn } from '../dist/index.js';
import { defaultContextBudget } from '../dist/native/agent.js';

async function serve(routes) {
  const server = createServer((request, response) => {
    const body = routes[request.url];
    response.writeHead(body ? 200 : 404, { 'content-type': 'application/json' });
    response.end(body ? JSON.stringify(body) : '{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { endpoint: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

test('a vLLM server reports max_model_len; the budget leaves an eighth for the reply', async () => {
  const server = await serve({ '/v1/models': { data: [{ id: 'other', max_model_len: 8192 }, { id: 'm', max_model_len: 65536 }] } });
  try {
    const driver = openAICompatibleModelTurn({ endpoint: `${server.endpoint}/v1`, model: 'm' });
    assert.equal(await driver.contextWindow(), 65536);
    assert.equal(await defaultContextBudget(driver), 57344);
  } finally { await server.close(); }
});

test('a llama.cpp server reports n_ctx under /props', async () => {
  const server = await serve({ '/v1/models': { data: [{ id: 'gguf' }] }, '/props': { default_generation_settings: { n_ctx: 8192 } } });
  try {
    const driver = openAICompatibleModelTurn({ endpoint: server.endpoint, model: 'gguf' });
    assert.equal(await driver.contextWindow(), 8192);
    assert.equal(await defaultContextBudget(driver), 8192 - 2048);
  } finally { await server.close(); }
});

test('without a reported window the budget is 16384', async () => {
  const server = await serve({});
  try {
    assert.equal(await defaultContextBudget(openAICompatibleModelTurn({ endpoint: server.endpoint, model: 'x' })), 16384);
    assert.equal(await defaultContextBudget(async () => ({})), 16384);
  } finally { await server.close(); }
});

test('small reported windows keep real prompt capacity instead of borrowing the unknown-window default', async () => {
  for (const [window, budget] of [[1024, 512], [2048, 1024], [4096, 2048], [8192, 6144], [65536, 57344]]) {
    const server = await serve({ '/v1/models': { data: [{ id: 'small', max_model_len: window }] } });
    try {
      assert.equal(await defaultContextBudget(openAICompatibleModelTurn({ endpoint: server.endpoint, model: 'small' })), budget);
    } finally { await server.close(); }
  }
  for (const window of [undefined, 0, -1, Infinity, NaN, 2048.5, '2048'])
    assert.equal(await defaultContextBudget({ contextWindow: async () => window }), 16384);
});

test('Pi catalog and explicit model overrides report their actual window without dispatching model work', async () => {
  const { createPiModelBackend } = await import('../dist/model/pi-provider.js');
  let dispatches = 0;
  const models = {
    getProvider: () => ({}),
    getModel: () => ({ id: 'small', provider: 'fixture', api: 'openai-completions', contextWindow: 2048 }),
    stream: () => { dispatches++; throw Error('metadata lookup must not infer'); },
  };
  const make = modelOptions => createPiModelBackend('fixture', 'small', {}, undefined, undefined, undefined,
    modelOptions, 'native', undefined, models);
  const catalog = make(undefined), override = make({ contextWindow: 8192 }), invalid = make({ contextWindow: 0 });
  try {
    assert.equal(await catalog.contextWindow(), 2048);
    assert.equal(await defaultContextBudget(catalog), 1024);
    assert.equal(await override.contextWindow(), 8192);
    assert.equal(await defaultContextBudget(override), 6144);
    assert.equal(await invalid.contextWindow(), undefined);
    assert.equal(dispatches, 0);
  } finally { catalog.close(); override.close(); invalid.close(); }
});
