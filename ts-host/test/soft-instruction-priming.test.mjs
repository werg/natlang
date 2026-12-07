import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NativeToolAgent } from '../dist/native/agent.js';
import { hexDigest } from '../dist/native/hash.js';
import { interpreter, lambda } from './support/natlang.mjs';

const identity = {
  architecture: 'fixture-native',
  checkpoint_sha256: 'a'.repeat(64),
  tokenizer_fingerprint: 'b'.repeat(64),
  embedding_weight_sha256: 'c'.repeat(64),
  consumption_modes: ['in-context-text', 'exact'],
};

test('NativeToolAgent softInstructionShare primes plain-text function instructions via native.init-body', async () => {
  const instructionText = 'Compute the ticket route and return the destination string.';
  const placeholderId = `nzs1_${'a'.repeat(52)}`;
  const primedId = `nzs1_${'b'.repeat(52)}`;

  const runCase = async (options) => {
    const primes = [];
    const requests = [];
    const store = {
      async pin() {},
      async getNativeState(id) {
        return { id, metadata: { schema: 'neuralese.native-state/1', text: instructionText, ...identity } };
      },
    };
    const driver = async (request) => {
      requests.push(request);
      return { calls: [['return_result', { status: 'success', value: 'billing' }]] };
    };
    driver.neuralese = true;
    const agent = new NativeToolAgent(driver, {
      maxTurns: 3,
      ...options,
      neuralese: {
        store,
        nativeStateConsumer: identity,
        port: {
          dialect: 'native-state/fixture-native',
          async write(text) {
            return {
              id: placeholderId,
              dialect: 'native-state/fixture-native',
              length: 8,
              width: 16,
              dtype: 'f32',
              native_state: { schema: 'neuralese.native-state/1', text, ...identity },
            };
          },
        },
        async prime(call, from, value, type) {
          primes.push({ call, from, value, type });
          return {
            id: primedId,
            length: 8,
            native_state: { schema: 'neuralese.native-state/1', text: value, ...identity },
            producer: {
              native_source_capture: {
                policy: {
                  architecture: identity.architecture,
                  checkpoint_sha256: identity.checkpoint_sha256,
                  tokenizer_fingerprint: identity.tokenizer_fingerprint,
                  embedding_weight_sha256: identity.embedding_weight_sha256,
                },
                segments: [{ kind: 'tokens', token_ids: [1, 2, 100, 10, 11, 101], producing: [false, false, false, true, true, false] }],
                payload_start: 3,
                payload_stop: 5,
              },
            },
          };
        },
      },
    });
    const runtime = interpreter({ agent: (session) => agent.run(session) });
    const result = await runtime.run(lambda({ type: '() => string', instructions: instructionText }));
    return { result, primes, requests, events: runtime.trace.events };
  };

  // 1. share = 1.0 -> primes instructions into a native state with block_write source_capture
  const on = await runCase({ softInstructionShare: 1.0 });
  assert.equal(on.result.value, 'billing');
  assert.equal(on.primes.length, 1);
  assert.equal(on.primes[0].from, placeholderId);
  assert.equal(on.primes[0].value, instructionText);
  assert.equal(on.primes[0].type, 'Neuralese<Instructions>');
  assert.ok(JSON.stringify(on.primes[0].call.messages).includes(placeholderId));

  const userParts = on.requests[0].messages[1].content;
  const nativeParts = Array.isArray(userParts) ? userParts.filter((p) => p.type === 'native_state') : [];
  assert.deepEqual(nativeParts.map((p) => p.id), [primedId]);
  assert.ok(nativeParts[0].source_occurrence, 'primed soft instruction must carry explicit source_occurrence');

  const blockWrites = on.events.filter((e) => e.kind === 'block_write' && e.source_kind === 'soft-instruction');
  assert.equal(blockWrites.length, 1);
  assert.equal(blockWrites[0].block, primedId);
  assert.equal(blockWrites[0].text_body_sha256, hexDigest(instructionText));
  assert.ok(blockWrites[0].source_capture, 'block_write must carry source_capture for passthrough RL gradients');

  const softEvents = on.events.filter((e) => e.kind === 'soft_instruction' && e.status === 'primed');
  assert.equal(softEvents.length, 1);

  // 2. share = 0.0 (default) -> zero priming, plain text instructions untouched
  const off = await runCase({ softInstructionShare: 0.0 });
  assert.equal(off.result.value, 'billing');
  assert.equal(off.primes.length, 0);
  assert.equal(off.events.filter((e) => e.kind === 'soft_instruction').length, 0);
});
