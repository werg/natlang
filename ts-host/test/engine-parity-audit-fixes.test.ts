import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import {
  createResolvedModelSession,
  neuraleseInfoDeclaresImages,
} from '../dist/model/local-server.js';
import { resolveModelChoice } from '../dist/model/config.js';
import { sessionDriver } from '../dist/model/driver.js';
import { neuraleseServerModelTurn } from '../dist/model/neuralese-server.js';
import { createChunkyDriver } from '../dist/model/chunky-driver.js';
import { supportsImages } from '../dist/native/image.js';

test('neuraleseInfoDeclaresImages distinguishes true, explicit false, and unspecified', () => {
  assert.equal(neuraleseInfoDeclaresImages({ 'native.images': true }), true);
  assert.equal(neuraleseInfoDeclaresImages({ capabilities: ['chat', 'native.images'] }), true);
  assert.equal(neuraleseInfoDeclaresImages({ 'native.images': false, capabilities: ['chat'] }), false);
  assert.equal(neuraleseInfoDeclaresImages({ native: { images: false } }), false);
  assert.equal(neuraleseInfoDeclaresImages({ vision_bridge: { mmproj_loaded: false } }), false);
  assert.equal(neuraleseInfoDeclaresImages({ shared_basis: true }), undefined);
  assert.equal(neuraleseInfoDeclaresImages(null), undefined);
});

test('external native server declaring native.images:false flips session and driver images to false', async () => {
  let lastBody: Record<string, unknown> | null = null;
  let nativeImagesFlag = false;
  const server = createServer(async (req, res) => {
    if (req.url === '/v1/neuralese/info' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        dialects: ['native-state/lfm3'],
        stream: false,
        'native.images': nativeImagesFlag,
        capabilities: nativeImagesFlag ? ['chat', 'native.images'] : ['chat'],
        native_state: { enabled: true },
      }));
      return;
    }
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      lastBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 4, completion_tokens: 1 },
      }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    // 1. External neuraleseServer session with native.images: false -> images flips to false on prepare().
    const choice = resolveModelChoice({ endpoint, model: 'native-lfm3', neuraleseServer: true });
    const session = createResolvedModelSession(choice, {});
    const driver = sessionDriver(session);
    assert.equal(session.images, true, 'before probe, external defaults to true');
    await session.prepare();
    assert.equal(session.images, false, 'after probing native.images:false, session.images must be false');
    assert.equal(driver.images, false, 'sessionDriver live getter must reflect false');
    assert.equal(supportsImages(driver), false);
    await session.close();

    // 2. Direct neuraleseServerModelTurn probes /v1/neuralese/info and updates live images getter + sends x_natlang_require_raw_state_splice.
    const nativeTurn = neuraleseServerModelTurn({
      endpoint,
      model: 'native-lfm3',
      requireRawStateSplice: true,
    });
    await nativeTurn({ messages: [{ role: 'user', content: 'hi' }], tools: [], seed: null, max_tokens: 8 });
    assert.equal(nativeTurn.images, false, 'neuraleseServerModelTurn.images flips false after probing native.images:false');
    assert.equal(lastBody?.x_natlang_require_raw_state_splice, true);

    // 3. Same endpoint with native.images: true keeps images: true.
    nativeImagesFlag = true;
    const visionSession = createResolvedModelSession(choice, {});
    await visionSession.prepare();
    assert.equal(visionSession.images, true);
    await visionSession.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('createResolvedModelSession routes protocol:chunky through ChunkyModelDriver and validates open_reply/reasoning refusal', async () => {
  const seenUrls: string[] = [];
  let rejectOpenReply = false;
  let rejectReasoning = false;
  const server = createServer(async (req, res) => {
    seenUrls.push(`${req.method} ${req.url}`);
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    if (req.url === '/v1/chunky/sessions' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ session_id: 'sess_parity_1' }));
      return;
    }
    if (req.url === '/v1/chunky/sessions/sess_parity_1/generate' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ text: 'chunky-answer', tool_calls: [], chunks_generated: 1, stop_reason: 'stop' }));
      return;
    }
    if (req.url === '/v1/natlang/score' && req.method === 'POST') {
      const options = Array.isArray(body.options) ? body.options : [];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        log_probs: options.map((_: unknown, i: number) => -0.5 - i),
        ...(rejectOpenReply ? { open_reply: false } : body.open_reply ? { open_reply: true } : {}),
        ...(rejectReasoning ? { reasoning: false } : typeof body.reasoning === 'string' ? { reasoning: true } : {}),
      }));
      return;
    }
    if (req.url === '/v1/chunky/sessions/sess_parity_1' && req.method === 'DELETE') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    const choice = resolveModelChoice({ endpoint, protocol: 'chunky', model: 'chunky-test' });
    const session = createResolvedModelSession(choice, {});
    assert.equal(session.images, false, 'chunky session must not advertise inline images');
    const turn = await session.turn({
      invocation_id: 'inv_chunky_1',
      messages: [{ role: 'user', content: 'hello chunky' }],
      tools: [],
      seed: null,
      max_tokens: 16,
    });
    assert.equal(turn.text, 'chunky-answer');
    assert.ok(seenUrls.some(u => u.includes('/v1/chunky/sessions/sess_parity_1/generate')));
    const scored = await session.decide({
      invocation_id: 'inv_chunky_1',
      messages: [{ role: 'user', content: 'choose' }],
      options: ['"a"', '"b"'],
      open_reply: true,
    });
    assert.equal(scored.log_probs.length, 2);
    await session.close();
    assert.ok(seenUrls.includes('DELETE /v1/chunky/sessions/sess_parity_1'));

    // Direct chunky driver fails closed when server explicitly returns open_reply:false or reasoning:false.
    const direct = createChunkyDriver({ endpoint });
    rejectOpenReply = true;
    await assert.rejects(
      () => direct.decide!({ messages: [{ role: 'user', content: 'q' }], options: ['a', 'b'], open_reply: true }),
      /decision-open-unsupported/,
    );
    rejectOpenReply = false;
    rejectReasoning = true;
    await assert.rejects(
      () => direct.decide!({ messages: [{ role: 'user', content: 'q' }], options: ['a', 'b'], reasoning: 'think' }),
      /decision-reasoning-unsupported/,
    );
    await direct.close();
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
