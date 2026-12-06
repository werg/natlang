#!/usr/bin/env node
/** Actual typed NatLang AppWorld executor. Only the private model relay and the
 * public world pipe are capabilities; the actor never receives the gold world. */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const options = Object.fromEntries([
  'harness', 'output', 'runtime-module', 'base-url', 'score-url', 'model-id', 'model-identity',
  'context-tokens', 'max-steps', 'max-model-calls', 'max-model-tokens', 'max-output-tokens',
  'max-score-options', 'max-response-bytes', 'timeout', 'request-timeout', 'temperature',
  'program-file', 'instruction-file', 'protocol-instruction', 'python-runtime',
].map(name => [name, { type: 'string' }]));
options['validate-only'] = { type: 'boolean', default: false };
const { values: args } = parseArgs({ options, strict: true });
if (args.harness !== 'natlang-executor' || !args.output || !args['runtime-module'])
  throw Error('NatLang actor requires its harness, output and frozen runtime module');
const sha = value => createHash('sha256').update(value).digest('hex');
const writeReceipt = (value) => writeFile(args.output, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });
const host = await import(pathToFileURL(args['runtime-module']).href);
const requireRuntime = createRequire(pathToFileURL(args['runtime-module']));
const { parse: parseYaml } = requireRuntime('yaml');
const TASK_TYPE = '{ task_id: string; instruction: string; apps: string[] }';
const RESULT_TYPE = '{ summary: string }';
const APPWORLD_DECLARATION = `/** Call one documented public API. The result is an ok/result or error envelope. */
export function call_api(app: string, api: string, arguments: Record<string, unknown>): Promise<{ ok: boolean; result?: any; error?: string; detail?: any; type?: string }>;`;

function parseProgram(raw) {
  if (raw.length > 262144) throw Error('program artifact exceeds 256 KiB');
  const value = JSON.parse(raw);
  if (!value || Array.isArray(value) || Object.keys(value).sort().join() !== 'entry,files,harness,schema' ||
      value.schema !== 'natlang.appworld-program/1' || value.harness !== 'natlang' || value.entry !== 'workflow.nl')
    throw Error('invalid NatLang program artifact identity');
  if (!value.files || Array.isArray(value.files) || typeof value.files !== 'object' ||
      !Object.hasOwn(value.files, value.entry) || !Object.keys(value.files).length || Object.keys(value.files).length > 32)
    throw Error('invalid program file inventory');
  for (const [path, source] of Object.entries(value.files))
    if (!path || path.startsWith('/') || path.includes('\\') || path.split('/').some(part => ['', '.', '..'].includes(part)) ||
        !/\.(nl|ts)$/.test(path) || typeof source !== 'string' || !source.trim())
      throw Error('invalid virtual program source');
  const frontmatter = value.files[value.entry].match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!frontmatter) throw Error('workflow.nl requires typed frontmatter');
  const header = parseYaml(frontmatter[1]);
  const canonical = type => host.formatType(host.parseType(type));
  if (!header || !header.args || Object.keys(header.args).join() !== 'task' ||
      typeof header.args.task !== 'string' || typeof header.returns !== 'string' ||
      canonical(header.args.task) !== canonical(TASK_TYPE) || canonical(header.returns) !== canonical(RESULT_TYPE) ||
      header.readout !== undefined)
    throw Error('workflow.nl must take task: ' + TASK_TYPE + ' and return ' + RESULT_TYPE);
  return value;
}

function compileProgram(value) {
  const build = host.compileVirtualProject({ files: value.files }, host,
    { constrained: true, target: 'node', emit: false });
  if (!build.ok) throw Error(build.diagnostics.filter(row => row.severity === 'error')
    .map(row => row.message).join('\n').slice(0, 4000));
  return host.loadVirtualNatlang(value.files, value.entry);
}

if (args['validate-only']) {
  const raw = await readFile(args['program-file']);
  const receipt = { schema: 'natlang.appworld-program-validation/1', stage: 'compile',
    artifact_sha256: sha(raw), status: 'invalid', diagnostics: [],
    validator: { source_sha256: sha(await readFile(import.meta.filename)), node: process.version,
      runtime_module_sha256: sha(await readFile(args['runtime-module'])) } };
  try { compileProgram(parseProgram(raw)); receipt.status = 'valid'; }
  catch (error) { receipt.diagnostics.push((error.name + ': ' + error.message).slice(0, 4000)); }
  await writeReceipt(receipt);
  process.exitCode = receipt.status === 'valid' ? 0 : 1;
} else {
  await execute();
}

async function execute() {
  const numbers = {};
  for (const name of ['context-tokens', 'max-steps', 'max-model-calls', 'max-model-tokens',
    'max-output-tokens', 'max-score-options', 'max-response-bytes', 'timeout', 'request-timeout']) {
    numbers[name] = Number(args[name]);
    if (!Number.isFinite(numbers[name]) || numbers[name] <= 0 ||
        (!['timeout', 'request-timeout'].includes(name) && !Number.isSafeInteger(numbers[name])))
      throw Error('positive explicit budget required: ' + name);
  }
  for (const name of ['base-url', 'score-url']) {
    const url = new URL(args[name]);
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
        url.username || url.password || url.search || url.hash)
      throw Error('guarded credential-free loopback model endpoints are required');
  }
  if (!args['model-id'] || !args['protocol-instruction']) throw Error('model and protocol instructions required');
  if (args['program-file'] && args['instruction-file']) throw Error('choose program or instruction specialization');
  const started = performance.now(), calls = [], traces = [], generations = [], decisions = [];
  let buffer = Buffer.alloc(0), chain = Promise.resolve(), broken = null;
  const input = process.stdin[Symbol.asyncIterator]();
  const read = async () => {
    for (;;) {
      const newline = buffer.indexOf(10);
      if (newline >= 0) {
        if (newline + 1 > numbers['max-response-bytes']) throw Error('oversized world response');
        const line = buffer.subarray(0, newline + 1); buffer = buffer.subarray(newline + 1);
        const result = JSON.parse(line);
        if (!result || typeof result !== 'object' || Array.isArray(result)) throw Error('invalid world response');
        return result;
      }
      if (buffer.length > numbers['max-response-bytes']) throw Error('oversized world response');
      const chunk = await input.next();
      if (chunk.done) throw Error('world disconnected');
      buffer = Buffer.concat([buffer, chunk.value]);
    }
  };
  const header = await read();
  if (Object.keys(header).sort().join() !== 'apps,instruction,max_line_bytes,max_requests,schema,task_id' ||
      header.schema !== 'natlang.appworld-api/1' || typeof header.task_id !== 'string' ||
      typeof header.instruction !== 'string' || !Array.isArray(header.apps) ||
      header.apps.some(app => typeof app !== 'string') ||
      ![header.max_requests, header.max_line_bytes].every(n => Number.isSafeInteger(n) && n > 0))
    throw Error('invalid public world greeting');
  const task = { task_id: header.task_id, instruction: header.instruction, apps: [...header.apps] };
  const exchange = message => {
    const next = chain.then(async () => {
      if (broken) throw broken;
      const frame = JSON.stringify(message, (_key, value) => {
        if (typeof value === 'number' && !Number.isFinite(value)) throw Error('nonfinite API argument');
        return value;
      }) + '\n';
      if (Buffer.byteLength(frame) > header.max_line_bytes) throw Error('world request exceeds frame limit');
      await new Promise((resolve, reject) => process.stdout.write(frame, error => error ? reject(error) : resolve()));
      try { return await read(); } catch (error) { broken = error; throw error; }
    });
    chain = next.catch(() => {});
    return next;
  };
  const call_api = async (app, api, parameters) => {
    if (typeof app !== 'string' || typeof api !== 'string' || !parameters ||
        Array.isArray(parameters) || typeof parameters !== 'object') throw Error('invalid API call arguments');
    if (calls.length >= header.max_requests) throw Error('public API attempt budget exhausted');
    const row = { tool: 'call_api', app, api, arguments: structuredClone(parameters), status: 'dispatched' };
    calls.push(row);
    const began = performance.now();
    try {
      const value = await exchange({ op: 'call', app, api, arguments: parameters });
      if (typeof value.ok !== 'boolean') throw Error('invalid API response envelope');
      Object.assign(row, { status: 'completed', response: structuredClone(value) });
      return value;
    } catch (error) { Object.assign(row, { status: 'failed', error_type: error.name }); throw error; }
    finally { row.wall_time_s = (performance.now() - began) / 1000; }
  };
  const record = { schema: 'natlang.appworld-prediction/1', id: task.task_id, harness: args.harness,
    status: 'error', prediction: null, configuration: { ...args, budget_authority: 'parent-native-proxy' },
    model_identity: { model_id: args['model-id'], identity: args['model-identity'] ?? null },
    implementation: { runner_sha256: sha(await readFile(import.meta.filename)), node: process.version,
      runtime_module_sha256: sha(await readFile(args['runtime-module'])) },
    tool_calls: calls, trace: traces, public_task_sha256: sha(JSON.stringify(task, Object.keys(task).sort())) };
  delete record.configuration['protocol-instruction'];
  let runtime;
  try {
    let instructions = args['protocol-instruction'];
    if (args['instruction-file']) {
      const raw = await readFile(args['instruction-file']), text = raw.toString('utf8');
      if (text.trim().length < 20 || text.trim().length > 12000) throw Error('invalid instruction length');
      instructions += '\nReusable workflow instructions:\n' + text;
      record.instruction_sha256 = sha(raw);
    }
    const source = `---\nargs:\n  task: "${TASK_TYPE}"\nreturns: "${RESULT_TYPE}"\n---\n` +
      instructions + '\nUse await appworld.call_api(app, api, arguments) for every world interaction.\n';
    let workflow;
    if (args['program-file']) {
      const raw = await readFile(args['program-file']);
      workflow = compileProgram(parseProgram(raw));
      record.program_sha256 = sha(raw);
      record.mode = 'authored-program';
    } else {
      workflow = host.defineNatlang(source, { name: 'workflow' });
      record.program_sha256 = sha(source);
      record.mode = args['instruction-file'] ? 'instruction-specialization' : 'matched-stateful';
    }
    const backend = host.openAICompatibleModelTurn({
      endpoint: args['base-url'], model: args['model-id'], apiKey: 'benchmark-local', stream: false,
      request: { temperature: Number(args.temperature ?? 0), top_p: 1, max_tokens: numbers['max-output-tokens'] },
      scoreEndpoint: args['score-url'], scoreAll: true, scoreCoalesceMs: 0,
    });
    const generation = Object.assign(async (request, signal, options) => {
      const row = { status: 'dispatched' }; generations.push(row);
      try {
        const result = await backend(request, signal, options);
        Object.assign(row, { status: 'completed', prompt_tokens: result.prompt_tokens ?? null,
          completion_tokens: result.completion_tokens ?? null, truncated: result.truncated === true });
        return result;
      } catch (error) { row.status = 'failed'; throw error; }
    }, { contextWindow: async () => numbers['context-tokens'] });
    let scoredOptions = 0;
    const scorer = async (request, signal) => {
      if (scoredOptions + request.options.length > numbers['max-score-options']) throw Error('decision option budget exhausted');
      scoredOptions += request.options.length;
      const row = { status: 'dispatched', option_count: request.options.length,
        messages: structuredClone(request.messages), options: [...request.options] };
      decisions.push(row);
      try {
        const result = await backend.decide(request, signal);
        Object.assign(row, { status: 'completed', prompt_tokens: result.prompt_tokens ?? null,
          option_tokens: result.tokens ?? null, log_probs: result.log_probs });
        return result;
      } catch (error) { row.status = 'failed'; throw error; }
    };
    const platform = { ...host.nodePlatform(), packageLoader: () => { throw Error('actor package imports are unavailable'); } };
    runtime = host.createNatlangRuntime({ platform,
      model: { driver: generation, id: args['model-identity'] ?? args['model-id'],
        contextTokens: numbers['context-tokens'], maxTurns: numbers['max-steps'],
        turnTokens: numbers['max-output-tokens'], decisionReadout: 'declared' },
      decisionModel: { decide: scorer, id: (args['model-identity'] ?? args['model-id']) + '/real-scoring',
        contextTokens: numbers['context-tokens'] },
      services: { appworld: { call_api } }, serviceDeclarations: { appworld: APPWORLD_DECLARATION },
      network: false, codeEdits: 'deny', calls: false, specialization: 'off',
      limits: { maxModelRequests: numbers['max-model-calls'], timeoutMs: numbers.timeout * 1000 },
      trace: trace => traces.push(trace),
    });
    const result = await runtime.run(() => workflow(task), {
      signal: AbortSignal.timeout(numbers.timeout * 1000), name: task.task_id, specialization: 'off',
    });
    if (!result || Object.keys(result).join() !== 'summary' || typeof result.summary !== 'string')
      throw Error('workflow must return exactly {summary: string}');
    record.prediction = result;
    record.status = 'success';
  } catch (error) {
    record.error = { type: error.name, message: String(error.message).slice(0, 2000) };
  } finally {
    try { if (runtime) await runtime.close(); }
    catch (error) { record.status = 'error'; record.runtime_error = { type: error.name }; }
    try {
      record.world_result = await exchange({ op: 'finish' });
      if (record.world_result.status !== 'saved') throw Error('world did not save its final state');
    } catch (error) {
      record.status = 'error'; record.world_error = { type: error.name, message: String(error.message).slice(0, 2000) };
    }
    record.usage = { generation_calls: generations, decision_calls: decisions,
      note: 'Parent native receipts are authoritative for physical requests and tokens; max-model-tokens declares that shared generated-token cap.' };
    record.wall_time_s = (performance.now() - started) / 1000;
    await writeReceipt(record);
    process.stdin.destroy();
    if (record.status !== 'success') process.exitCode = 1;
  }
}
