import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
const dist = process.env.NATLANG_TS_HOST_TEST_DIST;
const load = name => dist ? import(pathToFileURL(join(dist, name)).href) : import(new URL(`../dist/${name}`, import.meta.url));
const [{ definitionProject }, { nativeJobRunner, expectedProvenance, defaultToolSurfaceHash, collectBatch },
  { MemoryNeuraleseStore, encodeNativeState }, { sampleOption }] = await Promise.all([
  load('teacher/program.js'), load('teacher/collector.js'), load('native/neuralese-store.js'), load('runtime/seeded-decision.js')]);
import { nativeStateFixture } from './fixtures/native-state.mjs';

test('interrupted collector replays a sampled guided decision without another request or budget charge', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'native-decision-resume-'));
  const remote = new MemoryNeuraleseStore();
  const block = await remote.putNativeState(nativeStateFixture());
  const aborted = new AbortController();
  const calls = [], gets = [], results = [];
  let executions = 0;
  const server = createServer(async (request, response) => {
    if (request.url === '/v1/neuralese/info') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({dialects:['native-state/fixture'], stream:false, capabilities:['chat','training-guidance'],
        native_state:{enabled:true,...block.metadata,consumption_modes:['exact-native-state']}})); return;
    }
    if (request.url.startsWith('/v1/neuralese/native-states/')) {
      const id = request.url.split('/').at(-1); gets.push(id);
      const value = await remote.getNativeState(id);
      if (!value) { response.writeHead(404); response.end(); return; }
      response.setHeader('content-type', 'application/octet-stream'); response.end(encodeNativeState(value)); return;
    }
    if (request.url === '/v1/neuralese/decide') {
      let body = ''; for await (const chunk of request) body += chunk;
      const item = JSON.parse(body); calls.push(item);
      const context = item.x_natlang_privileged_context;
      const actor = {architecture:block.metadata.architecture, checkpoint_sha256:block.metadata.checkpoint_sha256,
        tokenizer_fingerprint:block.metadata.tokenizer_fingerprint, embedding_weight_sha256:block.metadata.embedding_weight_sha256};
      response.setHeader('content-type','application/json');
      response.end(JSON.stringify({log_probs:[-1,-2], native_decision_capture:{schema:'natlang.native-decision-capture/1',
        policy:actor, prompt:[{kind:'native_state',id:block.id}], continuations:[[5],[6]],
        native_state_imports:[{id:block.id}], privileged:context}})); return;
    }
    response.writeHead(404); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const project = definitionProject('decision', {returns:'string',instructions:'Choose.'});
    const record = {version:'natlang.program/2',id:'decision-replay',kind:'lambda_source',source:'test',split:'train',
      source_ids:['decision-replay'],source_groups:['decision-replay'],license:'test',
      semantics:{root:project.root,files:project.files,inputs:{},expected:'yes',operation:'exact'}};
    const config = {jobs:join(directory,'jobs'),output:join(directory,'out.jsonl'),workers:1,
      modelId:'native-replay-fixture',endpoint:`http://127.0.0.1:${server.address().port}`,rootSeed:42,
      systemPrompt:'Test.',contextTokens:8192,toolSurfaceSha256:await defaultToolSurfaceHash(),
      neuraleseServer:true,temperature:1,maxModelRequests:1,transportRetries:0,requestRetries:0,retryDelayMs:0,
      request:{x_natlang_rl_capture:true}, execution:{identity:'decision-replay/1',run:async (_record,driver) => {
        executions++;
        const request = {invocation_id:'decision-call',invocation_role:'child',messages:[{role:'user',content:'Choose.'}],
          options:['"yes"','"no"'],x_natlang_privileged_context:{schema:'natlang.guidance-request/1',mode:'import',
            state:{id:block.id},custody:{case_id:'train-world',split:'train'}}};
        const first = await driver.decide(request);
        results.push(structuredClone(first));
        if (executions === 1) { aborted.abort(new Error('interrupt after saved decision')); throw aborted.signal.reason; }
        await driver.decide({...request,invocation_id:'second-call'});
        return {outcome:{accepted:true},trace:[]};
      }}};
    const item = {index:0,record};
    const first = await collectBatch([item],config,nativeJobRunner(config),aborted.signal);
    assert.deepEqual(first.missing,[0]);
    const before = gets.length;
    const second = await collectBatch([item],config,nativeJobRunner(config));
    assert.equal(second.completed,1);
    assert.equal(calls.length,2,'the saved decision is never sent or sampled again');
    assert.deepEqual(results[1].native_decision_capture,results[0].native_decision_capture);
    assert.equal(results[1].chosen,results[0].chosen);
    assert.equal(results[1].native_decision_capture.privileged.state.id,block.id);
    assert.equal(results[1].native_decision_capture.policy.checkpoint_sha256,block.metadata.checkpoint_sha256);
    assert.ok(gets.slice(before).includes(block.id),'resume rehydrates the exact captured guidance');
    const row = JSON.parse((await readFile(config.output,'utf8')).trim());
    assert.equal(row.trajectory.length,2);
    assert.deepEqual(row.trajectory[0].model_response.rl_sampling,results[0].native_decision_capture);
    assert.equal(row.request_telemetry.starts.length,2,'the replay consumes no new request budget');
  } finally { await new Promise(resolve => server.close(resolve)); await rm(directory,{recursive:true,force:true}); }
});

for (const {missingOnReplay,namedChild} of [{missingOnReplay:false,namedChild:false},{missingOnReplay:true,namedChild:false},{missingOnReplay:false,namedChild:true}]) test(`interrupted collector hydrates exact saved native writes before replay (missing=${missingOnReplay}, named=${namedChild})`, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'native-replay-custody-'));
  const remote = new MemoryNeuraleseStore();
  const block = await remote.putNativeState(nativeStateFixture());
  const rawInput = nativeStateFixture(); rawInput.metadata.text = 'raw producer capture';
  const rawBlock = await remote.putNativeState(rawInput);
  const sampling = { schema: 'natlang.native-rl-sampling/1', fixture: 'exact-retained-receipt',
    prompt: [{ kind: 'native_state', id: rawBlock.id, source_state_id: rawBlock.id }],
    writes: [{ state_id: block.id, raw_state_id: rawBlock.id }] };
  const rootCode = (namedChild ? 'const seed: Neuralese<string> = await check_assumption();\n' : 'const seed: Neuralese<string> = await nl<Neuralese<string>>`Write a note.`();\n') +
    'const reader: Neuralese<(prior: Neuralese<string>) => Promise<string>> = nl.with<string>({})`Read the note and answer ok.`;\n' +
    'return await reader(seed);';
  const requests = [], gets = [];
  const interruptedRun = new AbortController();
  let interrupted = false;
  const server = createServer(async (request, response) => {
    if (request.url === '/v1/neuralese/info') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ dialects: ['native-state/fixture'], stream: false, capabilities: ['chat'],
        native_state: { enabled: true, ...block.metadata, consumption_modes: ['exact-native-state'] } })); return;
    }
    if (request.url.startsWith('/v1/neuralese/native-states/')) {
      const id = request.url.split('/').at(-1); gets.push(id);
      const value = await remote.getNativeState(id);
      if (!value || missingOnReplay && interrupted) { response.writeHead(404); response.end(); return; }
      response.setHeader('content-type', 'application/octet-stream'); response.end(encodeNativeState(value)); return;
    }
    let body = ''; for await (const chunk of request) body += chunk;
    const parsed = JSON.parse(body); requests.push(parsed);
    const n = requests.length;
    if (n === 3) {
      interrupted = true; interruptedRun.abort(new Error('fixture interrupted after saved native producer'));
      request.socket.destroy(); return;
    }
    const call = n === 1 ? ['eval', { code: rootCode, finish: true }] : n === 2 ? ['eval', {
      code: [{ type: 'text', text: 'return ' }, { type: 'native_state', id: block.id }, { type: 'text', text: ';' }], finish: true,
    }] : ['return_result', { status: 'success', value: 'ok' }];
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '', tool_calls: [{
      id: `action-${n}`, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) },
    }] } }], ...(n === 2 ? { native_state: { blocks: [{ id: block.id }] }, x_natlang_rl_capture: sampling } : {}),
      usage: { prompt_tokens: 16, completion_tokens: 8 } }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const project = definitionProject('valueflow', { returns: 'string', instructions: 'Pass a note to the reader.' });
    if (namedChild) project.files['valueflow/check_assumption.nl']='---\nargs: {}\nreturns: Neuralese<string>\n---\nWrite a note.\n';
    const record = { version: 'natlang.program/2', id: 'retained-native-value-flow', kind: 'lambda_source', source: 'test',
      split: 'train', source_ids: ['retained-native-value-flow'], source_groups: ['test:retained-native-flow'], license: 'test',
      semantics: { root: project.root, files: project.files, inputs: {}, expected: 'ok', operation: 'exact' } };
    const config = { jobs: join(directory, 'jobs'), output: join(directory, 'out.jsonl'), workers: 1,
      modelId: 'native-replay-fixture', endpoint: `http://127.0.0.1:${server.address().port}`, rootSeed: 42,
      systemPrompt: 'Test.', contextTokens: 8192, toolSurfaceSha256: await defaultToolSurfaceHash(),
      maxTurns: 8, collectionRole: 'student', neuraleseServer: true,
      transportRetries: 0, requestRetries: 0, retryDelayMs: 0 };
    await mkdir(config.jobs, { recursive: true });
    const first = await collectBatch([{ index: 0, record }], config, nativeJobRunner(config), interruptedRun.signal);
    assert.equal(interrupted, true, 'fixture really interrupted after the producer response was saved');
    assert.deepEqual(first.missing, [0], 'aborted first collector leaves its saved prefix unfinished');
    const partialName=(await readdir(config.jobs)).find(name=>name.endsWith('.partial.json'));
    const partial=JSON.parse(await readFile(join(config.jobs,partialName),'utf8'));
    const producer=partial.turns.find(turn=>turn.response?.raw_response?.x_natlang_rl_capture);
    assert.ok(producer, 'the interrupted journal retains the actual child sampler receipt');
    assert.notEqual(producer.invocation_id,partial.turns[0].invocation_id);
    assert.deepEqual(producer.response.raw_response.x_natlang_rl_capture,sampling);
    const snapshot=partial.evidence_snapshots.at(-1);
    const evidence=(await readFile(join(config.jobs,snapshot.path),'utf8')).trim().split('\n').map(JSON.parse);
    assert.ok(evidence.some(item=>item.payload.kind==='provider_exchange' &&
      item.payload.invocation_id===producer.invocation_id && item.payload.response?.raw_response?.x_natlang_rl_capture),
      'the child provider exchange is durably recorded before interruption');
    const beforeReplay = gets.length;
    const result = await collectBatch([{ index: 0, record }], config, nativeJobRunner(config));
    assert.equal(result.completed, missingOnReplay ? 0 : 1, JSON.stringify({ result, gets, beforeReplay, requests: requests.length }));
    assert.equal(requests.length, missingOnReplay ? 3 : 4, 'saved root/producer replies are never resampled');
    assert.ok(gets.slice(beforeReplay).includes(block.id), 'fresh collector archives the saved producer again');
    if (!missingOnReplay) {
      assert.ok(gets.filter(id => id === rawBlock.id).length >= 2, 'raw sampling capture roots survive replay too');
      const row = JSON.parse((await readFile(config.output, 'utf8')).trim());
      assert.equal(row.outcome.accepted, true, JSON.stringify(row.outcome));
      const write = row.outcome.execution_graph.find(node => node.kind === 'block_write' && node.block === block.id);
      const read = row.outcome.execution_graph.find(node => node.kind === 'block_read' && node.block === block.id && node.call_id !== write?.call_id);
      assert.ok(write && read?.inputs.some(input => input.node === write.node), 'replayed native producer still owns the exact consumer graph edge');
      assert.deepEqual(row.trajectory[1].model_response.rl_sampling, sampling);
      assert.equal(row.trajectory.length, 3);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});

test('collector applies NATLANG_RL_UNREASONED_DECISION_TEMPERATURE only to unreasoned RL decisions and records exact temperature', async () => {
  const prevEnv = process.env.NATLANG_RL_UNREASONED_DECISION_TEMPERATURE;
  const directory = await mkdtemp(join(tmpdir(), 'native-decision-temp-'));
  const remote = new MemoryNeuraleseStore();
  const block = await remote.putNativeState(nativeStateFixture());
  const logProbs = [-0.1, -3.5];
  const server = createServer(async (request, response) => {
    if (request.url === '/v1/neuralese/info') {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ dialects: ['native-state/fixture'], stream: false, capabilities: ['chat'],
        native_state: { enabled: true, ...block.metadata, consumption_modes: ['exact-native-state'] } })); return;
    }
    if (request.url === '/v1/neuralese/decide') {
      let body = ''; for await (const chunk of request) body += chunk;
      const item = JSON.parse(body);
      const actor = { architecture: block.metadata.architecture, checkpoint_sha256: block.metadata.checkpoint_sha256,
        tokenizer_fingerprint: block.metadata.tokenizer_fingerprint, embedding_weight_sha256: block.metadata.embedding_weight_sha256 };
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ log_probs: [...logProbs],
        ...(item.reasoning !== undefined ? { reasoning: true } : {}),
        native_decision_capture: { schema: 'natlang.native-decision-capture/1',
        policy: actor, prompt: [{ kind: 'tokens', token_ids: [1] }], continuations: [[5], [6]],
        ...(item.reasoning !== undefined ? { reasoning: item.reasoning } : {}) } })); return;
    }
    response.writeHead(404); response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const project = definitionProject('decision', { returns: 'string', instructions: 'Choose.' });
    const record = { version: 'natlang.program/2', id: 'decision-temp', kind: 'lambda_source', source: 'test', split: 'train',
      source_ids: ['decision-temp'], source_groups: ['decision-temp'], license: 'test',
      semantics: { root: project.root, files: project.files, inputs: {}, expected: 'yes', operation: 'exact' } };
    const toolSurfaceSha256 = await defaultToolSurfaceHash();

    const runScenario = async (label, envValue, rlCapture) => {
      if (envValue === undefined) delete process.env.NATLANG_RL_UNREASONED_DECISION_TEMPERATURE;
      else process.env.NATLANG_RL_UNREASONED_DECISION_TEMPERATURE = envValue;
      const runDir = join(directory, label);
      const observed = {};
      const config = { jobs: join(runDir, 'jobs'), output: join(runDir, 'out.jsonl'), workers: 1,
        modelId: 'native-decision-temp-fixture', endpoint: `http://127.0.0.1:${server.address().port}`, rootSeed: 42,
        systemPrompt: 'Test.', contextTokens: 8192, toolSurfaceSha256,
        neuraleseServer: true, temperature: 0.8, maxModelRequests: 4, transportRetries: 0, requestRetries: 0, retryDelayMs: 0,
        ...(rlCapture ? { request: { x_natlang_rl_capture: true } } : {}),
        execution: { identity: 'decision-temp/1', run: async (_record, driver) => {
          observed.unreasoned = await driver.decide({
            invocation_id: 'call-unreasoned', invocation_role: 'child',
            messages: [{ role: 'user', content: 'Choose.' }], options: ['"yes"', '"no"'],
          });
          observed.reasoned = await driver.decide({
            invocation_id: 'call-reasoned', invocation_role: 'child',
            messages: [{ role: 'user', content: 'Choose.' }], options: ['"yes"', '"no"'],
            reasoning: 'Let me think carefully.', reasoning_sample: { index: 0, samples: 1, action: true },
          });
          return { outcome: { accepted: true }, trace: [] };
        } } };
      const prov = expectedProvenance(record, config);
      const result = await collectBatch([{ index: 0, record }], config, nativeJobRunner(config));
      assert.equal(result.completed, 1);
      const row = JSON.parse((await readFile(config.output, 'utf8')).trim());
      return { observed, prov, row };
    };

    // (a) Unset env -> both unreasoned and reasoned use base temperature (0.8), provenance unchanged.
    const unset = await runScenario('unset', undefined, true);
    assert.equal('unreasoned_decision_temperature' in unset.prov, false);
    const unsetUnreasoned = unset.observed.unreasoned.native_decision_capture.decision_sample;
    const unsetReasoned = unset.observed.reasoned.native_decision_capture.decision_sample;
    assert.equal(unsetUnreasoned.temperature, 0.8);
    assert.equal(unsetUnreasoned.chosen, sampleOption(unsetUnreasoned.log_probs, 0.8, unsetUnreasoned.seed));
    assert.equal(unsetReasoned.temperature, 0.8);
    assert.equal(unsetReasoned.chosen, sampleOption(unsetReasoned.log_probs, 0.8, unsetReasoned.seed));

    // (b) Set env -> applies ONLY to unreasoned decision (3.0) and records exact temperature in trajectory row;
    //     reasoned decision stays at 0.8 and is NOT perturbed.
    const set = await runScenario('set', '3.0', true);
    assert.equal(set.prov.unreasoned_decision_temperature, 3);
    const setUnreasoned = set.observed.unreasoned.native_decision_capture.decision_sample;
    const setReasoned = set.observed.reasoned.native_decision_capture.decision_sample;
    assert.equal(setUnreasoned.temperature, 3);
    assert.equal(setUnreasoned.chosen, sampleOption(setUnreasoned.log_probs, 3, setUnreasoned.seed));
    assert.equal(setReasoned.temperature, 0.8);
    assert.equal(setReasoned.chosen, sampleOption(setReasoned.log_probs, 0.8, setReasoned.seed));
    assert.equal(set.row.trajectory[0].model_response.rl_sampling.decision_sample.temperature, 3);
    assert.equal(set.row.trajectory[1].model_response.rl_sampling.decision_sample.temperature, 0.8);

    // (c) Non-RL collection (no x_natlang_rl_capture) is 100% unchanged even if env var is set.
    const nonRl = await runScenario('non-rl', '3.0', false);
    assert.equal('unreasoned_decision_temperature' in nonRl.prov, false);
    assert.equal(nonRl.observed.unreasoned.native_decision_capture.decision_sample, undefined);
    assert.equal(nonRl.observed.reasoned.native_decision_capture.decision_sample, undefined);
  } finally {
    if (prevEnv === undefined) delete process.env.NATLANG_RL_UNREASONED_DECISION_TEMPERATURE;
    else process.env.NATLANG_RL_UNREASONED_DECISION_TEMPERATURE = prevEnv;
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
