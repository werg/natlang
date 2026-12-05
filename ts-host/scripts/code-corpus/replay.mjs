import { runIsolated, serveIsolated } from './isolated.mjs';
import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { digest, readJsonl, writeJsonl } from './common.mjs';
import { projectSubfunctions } from './subfunctions.mjs';
import { PROGRAM_VERSION, definitionProject } from '../../dist/teacher/program.js';

async function workspaceSnapshot(workspace) {
  if (!workspace) return null;
  const hashes = {};
  for (const name of ['package.json', 'package-lock.json']) {
    try { hashes[name] = createHash('sha256').update(await readFile(resolve(workspace, name))).digest('hex'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; hashes[name] = null; }
  }
  return { path: resolve(workspace), hashes, node: process.version };
}

// Deliberately small portable subset. Types are inferred across cases, never literal answers.
function infer(values) {
  let arrayType;
  const types = [...new Set(values.map(value => {
    if (value === null) return 'null';
    if (['string', 'boolean'].includes(typeof value)) return typeof value;
    if (typeof value === 'number' && Number.isFinite(value)) return 'number';
    if (Array.isArray(value)) {
      if (arrayType) return arrayType;
      const items = values.filter(Array.isArray).flat();
      if (!items.length) throw new Error('empty-only array requires a declared type adapter');
      return arrayType = `(${infer(items)})[]`;
    }
    throw new Error('portable replay currently supports primitives and arrays only');
  }))];
  return types.join(' | ');
}
export function attachCaptures(records, captures) {
  return records.map(record => ({ ...record, cases: captures.filter(c => c.key === record.id).map(c => ({
    args: c.args, expected: c.expected, outcome: c.outcome, input_after: c.input_after,
    portable: c.portable, reasons: c.reasons,
  })) }));
}
export async function materializeCorpus(rows) {
  const { materializeNativeRows } = await import('../../dist/teacher/native-materializer.js');
  const result = materializeNativeRows(rows);
  result.turns = result.turns.map(turn => {
    const program = turn.task.program_ir;
    return { ...turn, source_groups:program.source_groups, source_program_ids:program.source_ids,
      license:program.license, split:program.split, family:program.family ?? 'code_corpus', source:program.source,
      generation:program.generation, behavioral_evidence:program.behavioral_evidence,
      implementation_sha256:program.implementation_sha256,
      execution_verified:true };
  });
  return result;
}
export function project(record, index = 0, options = {}) {
  if (record.verification?.status === 'rejected') throw new Error('rejected source cannot be projected');
  if (record.function?.recursive) throw new Error('recursive function graph cannot be projected into natlang');
  if (record.kind !== 'function' || !record.instruction?.trim()) throw new Error('requires a documented function');
  const cases = record.cases.filter(c => c.outcome === 'return' && c.portable !== false);
  const observations = new Map();
  for (const c of cases) {
    const key = digest(c.args);
    if (observations.has(key) && !isDeepStrictEqual(observations.get(key), c.expected)) throw new Error('conflicting outputs for identical arguments');
    observations.set(key,c.expected);
  }
  const item = cases[index];
  if (!item) throw new Error('no portable return case');
  const params = record.function.parameters;
  if (params.some(p => !/^[A-Za-z_$][\w$]*$/.test(p.name))) throw new Error('unsupported parameter binding');
  if (cases.some(c => c.args.length !== params.length)) throw new Error('argument arity mismatch');
  if (item.input_after && !isDeepStrictEqual(item.args, item.input_after)) throw new Error('mutating invocation deferred');
  const boundaryType = (values, declared) => {
    try { return infer(values); }
    catch (error) {
      if (/empty-only array/.test(error.message) && typeof declared === 'string'
          && /^(?:number|string|boolean|null)(?:\[\])+$/.test(declared.trim())) return declared.trim();
      throw error;
    }
  };
  const args = Object.fromEntries(params.map((p, i) => [p.name, boundaryType(cases.map(c => c.args[i]), p.type)]));
  const body = record.function.body.trim().replace(/^\{/, '').replace(/\}$/, '');
  if (!body.trim()) throw new Error('missing function body');
  const subfunctions = projectSubfunctions(record, options);
  const id = `code:${digest([record.id, item.args]).slice(0, 24)}`;
  return { code: body, packageImports: subfunctions.packageImports, expected: item.expected, program: {
    version: PROGRAM_VERSION, id, kind: 'lambda_source', source: record.source.name,
    source_ids: [record.id], source_groups: [record.group_id], license: record.source.license,
    family: record.generation?.family ?? record.family ?? 'code_corpus', generation:record.generation,
    implementation_sha256: digest(record.function),
    behavioral_evidence: record.behavioral_evidence ?? {kind:record.observation ? 'source_observed' : record.generation ? 'generated_reference' : 'captured_return',
      note:'Native replay checks fidelity to supplied expected values, not full specification correctness.'},
    split: Number.parseInt(digest(record.group_id).slice(0, 8), 16) % 100 < 5 ? 'test' : 'train',
    source_layout: subfunctions.sourceLayout,
    semantics: { ...definitionProject(subfunctions.sourceLayout.root.replace(/\.nl$/, ''), { args,
      returns: boundaryType(cases.map(c => c.expected), record.function.return_type),
      instructions: record.instruction.replace(/\s+/g, ' ').trim(), codebase: subfunctions.codebase }), inputs: Object.fromEntries(params.map((p, i) => [p.name, item.args[i]])),
      expected: item.expected, operation: 'exact' },
  } };
}

/** Executes trusted code. CLI isolates each invocation in a time-limited child, not a security sandbox. */
export async function replayCase(record, index = 0, options = {}) {
  const { TypeScriptEnvironment } = await import('../../dist/platform/node-environment.js');
  const { NativeToolAgent } = await import('../../dist/native/agent.js');
  const { TOOLS_PROMPT } = await import('../../dist/native/prompt.js');
  const { NodeNativeRuntime } = await import('../../dist/node-runtime.js');
  const { dump } = await import('../../dist/native/values.js');
  const { prepareProgramNode } = await import('../../dist/teacher/program.js');
  const projection = project(record, index, options);
  const { program, expected } = projection;
  let code = projection.code;
  // The captured body is one function invocation, not a persistent eval session: its locals
  // (including nonportable imported package objects) stay in an inner function, and the
  // outer top-level return stages that function's value as the call's result.
  const parameters = record.function.parameters.map(parameter => parameter.name).join(', ');
  // A real invocation preserves `arguments` and parameter bindings. An arrow
  // captured the eval wrapper's arguments and could silently change the result.
  code = `return await (async function (${parameters}) {\n${code}\n})(${parameters});`;
  if (projection.packageImports.length) code=projection.packageImports.join('\n')+'\n'+code;
  const root = await prepareProgramNode(program);
  const trajectory = [];
  const driver = async request => {
    if (trajectory.length >= 2) throw new Error('replay exceeded two model turns');
    const lastAction = runtime.trace.events.filter(e => e.kind === 'action').at(-1);
    // The captured body runs as one eval; a second turn confirms the staged result, or reports the replay failure.
    const calls = trajectory.length ? (lastAction && lastAction.outcome !== 'ok'
      ? [['return_result', { status: 'failed', reason: `Captured implementation failed during replay: ${lastAction.result_text}` }]]
      : [['return_result', { status: 'success' }]]) : [['eval', { code }]];
    const text = '';
    trajectory.push({ phase: 'action', context: structuredClone(request.messages), tools_offered: request.tools,
      assistant: { content: text, reasoning: null, calls: calls.map(([tool, args]) => ({tool, source_tool: tool, arguments: args, call_id: null})) }, raw_response_sha256: null });
    return { calls, text };
  };
  const workspaceBefore = await workspaceSnapshot(options.workspace);
  const hostEvents = [];
  // Generated code that runs away is stopped by its eval's time limit, where it runs.
  const environment = new TypeScriptEnvironment({ mode: 'fresh', workspace: options.workspace, network: options.network,
    timeoutMs: options.evalTimeoutMs ?? 10000, observe: event => hostEvents.push(event) });
  const agent = new NativeToolAgent(driver, { systemPrompt: TOOLS_PROMPT });
  const runtime = new NodeNativeRuntime({ environment, agent: session => agent.run(session), seedPolicy: {mode:'derived', root: 42}, runId: program.id });
  try {
    const result = await runtime.run(root);
    const actual = dump(result.value);
    return { version: 'natlang.teacher_trajectory.native/1', id: program.id,
      task: {kind:'whole_program', program_ir:program, source_program_ids:[record.id]},
      provenance: { source:record.source, code_task_sha256:digest(record), runtime:'typescript-native', tool_schema:'scope-eval-v2', projection:'captured-bound-arguments/function-scope-v3',
        workspace_before: workspaceBefore, workspace_after: await workspaceSnapshot(options.workspace),
        capabilities: environment.scopeCapabilities, verification: 'observed-output-equality' },
      outcome: { status:result.outcome.kind, detail:result.outcome.detail, value:actual,
        effects:{ host_events:hostEvents, complete:false, replayable:false },
        accepted:result.outcome.kind === 'done' && isDeepStrictEqual(actual, expected),
        action_ledger:runtime.trace.events.filter(e => e.kind === 'action') }, trajectory, capture_limits:[] };
  } finally { environment.close(); }
}

// The replayed code is bounded by its eval's time limit (options.evalTimeoutMs, default timeout); the worker's limit
// is a safety net above it (isolated.mjs).
export function replayIsolated(record, index, timeout = 10000, options = {}) {
  return runIsolated(new URL('./replay.mjs', import.meta.url),
    { record, index, options: { ...options, evalTimeoutMs: options.evalTimeoutMs ?? timeout } }, { timeout: timeout * 6, name: 'replay' });
}
if (process.argv.includes('--worker')) await serveIsolated(({ record, index, options }) => replayCase(record, index, options),
  () => Promise.all(['platform/node-environment.js', 'native/agent.js', 'native/prompt.js', 'node-runtime.js', 'native/values.js',
    'teacher/program.js'].map(path => import(`../../dist/${path}`))));
else if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const get = key => args[args.indexOf(key)+1];
  if (!args.includes('--execute') || !args.includes('--input') || !args.includes('--output')) throw new Error('Usage: replay.mjs --execute --input TASKS --output ROWS [--captures JSONL] [--limit N] [--cases N] [--workspace APP_ROOT]. Trusted code only; no security sandbox. Workspace enables imports, installation and network access.');
  let tasks = await readJsonl(get('--input'), {limit:args.includes('--limit') ? Number(get('--limit')) : 100});
  if (args.includes('--captures')) tasks = attachCaptures(tasks, await readJsonl(get('--captures')));
  const rows = [], rejected = [];
  const cap = args.includes('--cases') ? Number(get('--cases')) : 20;
  if (!Number.isInteger(cap) || cap < 1) throw new Error('--cases must be a positive integer');
  for (const task of tasks) {
    const cases=task.cases.filter(c => c.outcome === 'return' && c.portable !== false);
    const seen=new Set();
    if (!cases.length) rejected.push({id:task.id,error:'no portable successful return cases'});
    for (let index=0; index<cases.length && seen.size<cap; index++) {
      const key=digest(cases[index].args); if (seen.has(key)) continue; seen.add(key);
      try {
        const row = await replayIsolated(task,index,10000,{workspace:args.includes('--workspace')?resolve(get('--workspace')):undefined});
        rows.push(row);
        if (!row.outcome.accepted) rejected.push({id:task.id,index,error:row.outcome.detail || 'observed output does not match capture',
          status:row.outcome.status, expected:cases[index].expected, actual:row.outcome.value});
      } catch (error) { rejected.push({id:task.id,index,error:String(error)}); }
    }
  }
  await writeJsonl(get('--output'), rows);
  await writeJsonl(`${get('--output')}.rejected.jsonl`, rejected);
  const result = await materializeCorpus(rows);
  await writeJsonl(`${get('--output')}.turns.jsonl`, result.turns);
  console.log(JSON.stringify({tasks:tasks.length, trajectories:rows.length, accepted:rows.filter(r=>r.outcome.accepted).length, turns:result.turns.length, rejected:rejected.length}));
}
