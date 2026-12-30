import test from 'node:test';
import assert from 'node:assert/strict';
import module from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Map TypeScript ESM `.js` relative specifiers to `.ts` sources so Node 24 executes directly against `src/` without `npm run build`.
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && specifier.endsWith('.js') && context.parentURL) {
      const tsUrl = new URL(specifier.slice(0, -3) + '.ts', context.parentURL);
      if (existsSync(fileURLToPath(tsUrl))) {
        return { url: tsUrl.href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { chatCompletionModelTurn } = await import('../src/model/chat-completion.ts');
const { wllamaChatTransport } = await import('../src/browser/local-model.ts');

test('chatCompletionModelTurn forwards x_natlang_position_memory_scope alongside x_natlang_position_memory', async () => {
  const captured: Record<string, unknown>[] = [];
  const transport = async (body: Record<string, unknown>) => {
    captured.push(body);
    return {
      id: 'cmpl-1',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    };
  };

  const turn = chatCompletionModelTurn(transport, { adapters: true });

  await turn({
    messages: [{ role: 'user', content: 'hello' }],
    tools: [],
    seed: 1,
    natlang: { position_memory: true, position_memory_scope: 'pkg:alpha' },
  } as never);
  assert.equal(captured[0]!.x_natlang_position_memory, true);
  assert.equal(captured[0]!.x_natlang_position_memory_scope, 'pkg:alpha');

  await turn({
    messages: [{ role: 'user', content: 'hello 2' }],
    tools: [],
    seed: 2,
    positionMemory: true,
    positionMemoryScope: ['pkg:alpha', 'pkg:beta'],
  } as never);
  assert.equal(captured[1]!.x_natlang_position_memory, true);
  assert.deepEqual(captured[1]!.x_natlang_position_memory_scope, ['pkg:alpha', 'pkg:beta']);
});

test('wllamaChatTransport forwards x_natlang_position_memory_scope alongside x_natlang_position_memory', async () => {
  const received: Record<string, unknown>[] = [];
  const fakeEngine = {
    async createChatCompletion(req: Record<string, unknown>) {
      received.push(req);
      return {
        id: 'w-1',
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      };
    },
  };

  const transport = wllamaChatTransport(fakeEngine as never);
  await transport({
    messages: [{ role: 'user', content: 'hi' }],
    x_natlang_position_memory: true,
    x_natlang_position_memory_scope: 'pkg:alpha',
  });
  assert.equal(received[0]!.x_natlang_position_memory, true);
  assert.equal(received[0]!.x_natlang_position_memory_scope, 'pkg:alpha');

  await transport({
    messages: [{ role: 'user', content: 'hi 2' }],
    x_natlang_position_memory: true,
    x_natlang_position_memory_scope: ['pkg:alpha', 'pkg:beta'],
  });
  assert.deepEqual(received[1]!.x_natlang_position_memory_scope, ['pkg:alpha', 'pkg:beta']);
});

test('chatCompletionModelTurn omits x_natlang_position_memory fields when positionMemory is false (external hosted APIs)', async () => {
  const captured: Record<string, unknown>[] = [];
  const transport = async (body: Record<string, unknown>) => {
    captured.push(body);
    return {
      id: 'cmpl-ext',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    };
  };

  const turn = chatCompletionModelTurn(transport, { positionMemory: false });
  await turn({
    messages: [{ role: 'user', content: 'hello external' }],
    tools: [],
    seed: 1,
    positionMemory: true,
    positionMemoryScope: ['domain:data-analytics', 'pkg:sql-sqlite-analytics'],
  } as never);
  assert.equal('x_natlang_position_memory' in captured[0]!, false);
  assert.equal('x_natlang_position_memory_scope' in captured[0]!, false);
});

test('httpChatTransport resolves Gemini /v1beta/openai endpoints to /v1beta/openai/chat/completions', async () => {
  const { httpChatTransport, registerLocalEndpoint } = await import('../src/model/chat-completion.ts');
  const seenUrls: string[] = [];
  const unregister = registerLocalEndpoint('https://generativelanguage.googleapis.com', async (url) => {
    seenUrls.push(url);
    return new Response(JSON.stringify({
      id: 'gem-1',
      object: 'chat.completion',
      choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  try {
    const transport = httpChatTransport({
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: 'gemini-3.5-flash',
      stream: false,
    });
    await transport({ messages: [{ role: 'user', content: 'ping' }] });
    assert.equal(seenUrls[0], 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  } finally {
    unregister();
  }
});
