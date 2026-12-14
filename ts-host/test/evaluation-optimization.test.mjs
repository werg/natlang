import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEvaluationSuite, evaluate, preflightEvaluation, validateCases, validateMetrics } from '../dist/evaluation/index.js';
import { optimize, resumeOptimization, revalidateAdaptation } from '../dist/optimization/index.js';
import { candidateArtifact } from '../dist/evaluation/runner.js';
import { BudgetExhausted, UsageGateway } from '../dist/evaluation/usage.js';
const limits = overrides => ({ maxRollouts: 4, maxProposals: 3, maxModelCalls: 4, ...overrides });
import { scriptedModel } from './support/natlang.mjs';

const componentStep = `const plan=await search.plan(state.iteration); let finished;
if(plan.stopReason){finished=await search.finish({accepted:false,stopReason:plan.stopReason});}
else {await folder.file("components.json").writeText(JSON.stringify(plan.parent));
let candidate=plan.compose?await search.merge():null;
if(!candidate){const proposal=await folder.propose(rewriteComponents,{keys:plan.keys,components:plan.components,feedback:plan.feedback}); candidate=proposal.value; if(JSON.stringify(candidate)!==await proposal.folder.readText("components.json"))throw Error("proposal source mismatch");}
const checked=await search.check(candidate);
if(!checked.valid){finished=await search.finish({accepted:false,error:checked.feedback});}
else if(plan.duplicateIds.includes(checked.id)){finished=await search.finish({accepted:false});}
else {const before=await search.evaluate(checked.id,"mini",true); const after=await search.evaluate(checked.id,"mini");
const accepted=after.gatesPassed&&after.quality>before.quality;
if(accepted){const training=await search.evaluate(checked.id,"train");const validation=await search.evaluate(checked.id,"validation");finished=await search.finish({candidate:checked.id,accepted,train:training.evidence,validation:validation.evidence});}
else finished=await search.finish({candidate:checked.id,accepted});}}
await folder.file("components.json").writeText(JSON.stringify(finished.candidate));return finished.state;`;
function componentModel(rewrite) {
 return scriptedModel(opening => opening.includes('Perform one component-search experiment') ? componentStep : rewrite(opening));
}
function rewriteComponents(text) {
  return componentModel(() => `const candidate=JSON.parse(await folder.file("components.json").readText()); const key=request.keys[0]; candidate[key].template.segments=[${JSON.stringify(text())}]; await folder.file("components.json").writeText(JSON.stringify(candidate)); return "edited";`).driver;
}

function fixtureSuite({ disposeFailure = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'natlang-adapt-suite-'));
  const evaluationURL = new URL('../dist/evaluation/index.js', import.meta.url).href;
  writeFileSync(join(root, 'package.json'), '{"type":"module"}');
  writeFileSync(join(root, 'classify.nl'), '---\nargs: { value: string }\nreturns: string\n---\nReturn value.\n');
  writeFileSync(join(root, 'main.ts'), 'import classify from "./classify.nl";\nlet calls = 0;\nexport async function run(value: string): Promise<string> { calls++; if (calls !== 1) throw new Error("state leaked"); return classify(value); }\n');
  writeFileSync(join(root, 'suite.mjs'), `import { defineEvaluationSuite } from ${JSON.stringify(evaluationURL)};
export default defineEvaluationSuite({ id: 'test', program: { root: '.', id: 'fixture', entry: 'main.ts' },
 components: 'lambda-only', executorIdentity: { id: 'scripted', configuration: {} },
 cases: [{ id: 'train', group: 'train-family', split: 'train', input: 'urgent help', expected: 'urgent' },
 { id: 'valid', group: 'valid-family', split: 'validation', input: 'ordinary task', expected: 'ordinary' },
 { id: 'test', group: 'test-family', split: 'test', input: 'held-out text', expected: 'held-out' }],
 budget: { maxRollouts: 30, maxProposals: 2, maxModelCalls: 80 },
 fixture: { async create(testCase, context) { const app = await context.loadFreshProgram(); return {
 execute: () => context.runtime.run(() => app.run(testCase.input)),
 dispose: () => { ${disposeFailure ? 'throw new Error("dispose failed");' : ''} }
 }; } },
 score(testCase, observation) { return { quality: observation.result === testCase.expected ? 1 : 0, gates: { typed: typeof observation.result === 'string' }, feedback: observation.result === testCase.expected ? 'Correct' : 'Only the first word is needed' }; }
});`);
  return { root, path: join(root, 'suite.mjs') };
}

test('InstructionEditor uses resolved sites and preserves inline interpolation bindings',async()=>{
 const {Folder,InstructionEditor,SourceEvaluator}=await import('../dist/index.js');
 const {UsageGateway}=await import('../dist/evaluation/usage.js');
 const fixture=fixtureSuite();
 writeFileSync(join(fixture.root,'main.ts'),'import {nl} from "@natlang/node"; export async function run(value:string):Promise<string>{return nl<string>`Return the first word of ${value}.`();}');
 const prepared=await loadEvaluationSuite(fixture.path),editor=new InstructionEditor(prepared);
 const before=Folder.fromFiles(Object.fromEntries(Object.entries(prepared.program.sources).filter(([path])=>!path.startsWith('@')))).snapshot();
 const site=editor.sites().find(site=>site.path==='main.ts');assert.ok(site);
 const segments=site.value.template.segments.map((text,index)=>index===0?'Extract the leading token of ':text);
 const after=editor.edit(before,[{site:site.site,segments}]);
 assert.match(await after.readText('main.ts'),/\$\{value\}/);
 assert.match(await after.readText('main.ts'),/Extract the leading token/);
 assert.match(await before.readText('main.ts'),/Return the first word/);
 assert.throws(()=>editor.edit(before,[{site:site.site,segments:['removed binding']}]),/segment|slot|template/);
 const evaluator=new SourceEvaluator({entry:'main.ts',exportName:'run',programId:'instruction-editor'},[],()=>{throw Error('no inference');},new UsageGateway({maxModelCalls:0,maxRollouts:0,maxProposals:0}),{executorId:'exact',sourcePolicy:{baseline:Object.fromEntries(before.filePaths().map(path=>[path,new TextDecoder().decode(before.readBytesSync(path))])),mode:'instruction',allowedFiles:['main.ts']}});
 assert.equal((await evaluator.check(after)).valid,true);
});

test('suite split leakage and malformed independent metrics are rejected', () => {
  assert.throws(() => validateCases([{ id: 'a', group: 'same', split: 'train' }, { id: 'b', group: 'same', split: 'test' }]), /leakage/);
  assert.throws(() => validateCases([{ id: 'a', group: 'a', split: 'train' }, { id: 'a', group: 'b', split: 'train' }]), /duplicate/);
  assert.throws(() => validateMetrics({ quality: NaN }), /quality/);
  assert.throws(() => validateMetrics({ quality: 1, gates: { safe: 'yes' } }), /boolean/);
  assert.throws(() => validateMetrics({ quality: 1, metrics: { latency: Infinity } }), /finite/);
});

test('fixture assets resolve from the authored program root through preflight and emitted worker execution', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'fixture.json'), JSON.stringify({ train: 'urgent help', valid: 'ordinary task', test: 'held-out text' }));
  const emitted = join(fixture.root, '.natlang', 'relocated-suite');
  mkdirSync(emitted, { recursive: true });
  const relocatedSuite = join(emitted, 'suite.mjs');
  writeFileSync(relocatedSuite, `import { readFileSync } from 'node:fs'; import { join } from 'node:path';\n` +
    readFileSync(fixture.path, 'utf8')
      .replace("program: { root: '.'", `program: { root: ${JSON.stringify(fixture.root)}`)
      .replace('const app = await context.loadFreshProgram();',
        'if(context.programRoot.includes(".natlang"))throw new Error("fixture root is an emitted directory"); const inputs=JSON.parse(readFileSync(join(context.programRoot,"fixture.json"),"utf8")); const app = await context.loadFreshProgram();')
      .replace('app.run(testCase.input)', 'app.run(inputs[testCase.id])'));
  const prepared = await loadEvaluationSuite(relocatedSuite);
  assert.equal(prepared.programRoot, fixture.root);
  assert.deepEqual(await preflightEvaluation(prepared), { cases: 3, suiteHash: prepared.suiteHash });
  const batch = await evaluate(prepared, { split: 'validation', driver: scriptedModel(() => 'return value.split(" ")[0]').driver });
  assert.equal(batch.quality, 1);
});

test('evaluation discovers application source without neighboring conventional tests, including tsconfig globs', async () => {
  const fixture = fixtureSuite();
  mkdirSync(join(fixture.root, '__tests__'));
  mkdirSync(join(fixture.root, 'classify'));
  const missing = 'import { missing } from "@uninstalled/test-host"; export const value = missing;';
  for (const name of ['contract.test.ts', 'contract.spec.ts', '__tests__/contract.ts', 'classify/contract.test.ts'])
    writeFileSync(join(fixture.root, name), missing);
  const suitePath = join(fixture.root, 'suite.ts');
  writeFileSync(suitePath, `import { defineEvaluationSuite } from ${JSON.stringify(fileURLToPath(new URL('../dist/evaluation/index.js', import.meta.url)))};
export default defineEvaluationSuite<string, string>({
  id: 'without-host-tests', program: { root: '.', id: 'fixture', entry: 'main.ts' }, components: 'lambda-only',
  executorIdentity: { id: 'scripted', configuration: {} }, budget: { maxRollouts: 3, maxProposals: 0, maxModelCalls: 10 },
  cases: [{ id: 'one', group: 'one', split: 'train', input: 'ordinary task', expected: 'ordinary' }],
  fixture: { async create(testCase, context) { const app = await context.loadFreshProgram() as {run(value: string): Promise<string>};
    return { execute: () => context.runtime.run(() => app.run(testCase.input)) }; } },
  score(testCase, observation) { return { quality: (observation as {result?: unknown}).result === testCase.expected ? 1 : 0 }; }
});`);
  const first = await loadEvaluationSuite(suitePath);
  assert.ok(Object.keys(first.program.sources).every(path => !path.includes('.test.') && !path.includes('.spec.') && !path.includes('__tests__')));
  writeFileSync(join(fixture.root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', strict: true, skipLibCheck: true },
    include: ['**/*.ts'],
  }));
  const configured = await loadEvaluationSuite(suitePath);
  const batch = await evaluate(configured, { split: 'train', driver: scriptedModel(() => 'return value.split(" ")[0]').driver });
  assert.equal(batch.quality, 1);
  // Exclusion is discovery only: an actual dependency on the same test file remains a checked application import.
  writeFileSync(join(fixture.root, 'main.ts'), 'import "./contract.test.js";\n' + readFileSync(join(fixture.root, 'main.ts'), 'utf8'));
  await assert.rejects(loadEvaluationSuite(suitePath), /Cannot find module '@uninstalled\/test-host'/);
  writeFileSync(join(fixture.root, 'contract.test.ts'), 'import { nl } from "@natlang/node"; export async function helper(value: string): Promise<string> { return nl<string>`Return the first word of value.`(value); }');
  writeFileSync(join(fixture.root, 'main.ts'), 'import classify from "./classify.nl"; import { helper } from "./contract.test.js"; export async function run(value: string): Promise<string> { return classify(await helper(value)); }');
  const imported = await loadEvaluationSuite(suitePath);
  assert.ok(imported.program.sources['contract.test.ts'], 'an explicit application import is bound into source provenance');
  const result = await evaluate(imported, { split: 'train', driver: scriptedModel(() => 'return value.split(" ")[0]').driver });
  assert.equal(result.quality, 1, 'the imported inline nl was lowered and executed');
  assert.equal(result.results[0].traces.length, 2);
});

test('evaluation imports application state afresh, scores real runtime execution, and observes coverage/unknown tokens', async () => {
  const fixture = fixtureSuite();
  const suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return value.split(" ")[0]');
  const first = await evaluate(suite, { split: 'validation', driver: model.driver });
  const second = await evaluate(suite, { split: 'validation', driver: model.driver, replicate: 1 });
  assert.equal(first.quality, 1); assert.equal(second.quality, 1);
  assert.equal(first.results[0].traces.length, 1);
  assert.ok(suite.components.every(key => first.results[0].coverage.includes(key)));
  assert.ok(first.results[0].coverage.includes('fixture::program.guidance'));
  assert.equal(first.results[0].usage.modelCalls, 2);
  assert.equal(first.results[0].usage.inputTokens, null);
  assert.notEqual(first.results[0].id, second.results[0].id);
  assert.ok(model.openings.every(opening => !opening.includes('Only the first word is needed')), 'scoring feedback is not in executor source');
});

test('a driver that scores decision readouts answers them for the evaluation worker, metered as model calls', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: instant\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const suite = await loadEvaluationSuite(fixture.path);
  const scored = [];
  const driver = Object.assign(() => { throw new Error('a scored decision must not run the tool loop'); }, {
    decide: async request => { scored.push(request.options); return { log_probs: request.options.map(option => option === '"ordinary"' ? -0.1 : -3) }; },
  });
  const batch = await evaluate(suite, { split: 'validation', driver });
  assert.equal(batch.quality, 1);
  assert.deepEqual(scored, [['"ordinary"', '"urgent"']]);
  assert.equal(batch.results[0].usage.modelCalls, 1);
  assert.equal(batch.results[0].usage.inputTokens, null);
  const gateway = new UsageGateway(limits({ maxModelCalls: 1 }));
  await gateway.score(driver.decide, { messages: [], options: ['"a"', '"b"'] });
  assert.equal(gateway.ledger.usage.modelCalls, 1);
  await assert.rejects(gateway.score(driver.decide, { messages: [], options: ['"a"', '"b"'] }), error => error instanceof BudgetExhausted && error.dimension === 'modelCalls');
});

test('teacher capture preserves exact executor exchanges and actual identity without changing the suite identity', async () => {
  const prepared = await loadEvaluationSuite(fixtureSuite().path);
  const requests = [], replies = [];
  const scripted = scriptedModel(() => 'return value.split(" ")[0]');
  const driver = async request => {
    requests.push(structuredClone(request));
    const reply = await scripted.driver(request);
    replies.push(structuredClone(reply));
    return reply;
  };
  const executorIdentity = { id: 'teacher', configuration: { model: 'scripted-teacher' } };
  const batch = await evaluate(prepared, { split: 'validation', capture: true, executorIdentity, driver });
  assert.equal(batch.quality, 1);
  const result = batch.results[0];
  assert.equal(prepared.suite.executorIdentity.id, 'scripted');
  assert.deepEqual(result.modelTurns.map(turn => turn.request), requests);
  assert.deepEqual(result.modelTurns.map(turn => turn.reply), replies);
  assert.deepEqual(result.modelTurns.map(turn => turn.turn), [1, 2]);
  assert.ok(result.modelTurns.every(turn => turn.invocation_id === result.traces[0].callId && turn.parent_call_id === null));
  const ordinary = await evaluate(prepared, { split: 'validation', driver });
  assert.equal(ordinary.results[0].modelTurns, undefined);
  assert.notEqual(result.id, ordinary.results[0].id);
  await assert.rejects(evaluate(prepared, { executorIdentity, candidate: {}, driver }), /override cannot be combined/);
});

test('teacher capture refuses scored decisions instead of silently omitting training targets', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: instant\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const prepared = await loadEvaluationSuite(fixture.path);
  const driver = Object.assign(() => { throw new Error('unexpected generated turn'); }, {
    decide: async request => ({ log_probs: request.options.map(() => -1) }),
  });
  await assert.rejects(evaluate(prepared, { capture: true, driver }), /teacher capture needs generated executor turns/);
});

test('teacher capture binds nested invocations and excludes the independent judge', async () => {
  const fixture = fixtureSuite();
  mkdirSync(join(fixture.root, 'classify'));
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nargs: { value: string }\nreturns: string\n---\nCall child with value and return its result.\n');
  writeFileSync(join(fixture.root, 'classify/child.nl'), '---\nargs: { value: string }\nreturns: string\n---\nReturn the first word of value.\n');
  writeFileSync(fixture.path, readFileSync(fixture.path, 'utf8').replace(
    'execute: () => context.runtime.run(() => app.run(testCase.input)),',
    'execute: async () => { await context.judge({messages: [], tools: [], seed: null, max_tokens: null}); return context.runtime.run(() => app.run(testCase.input)); },'));
  const prepared = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(opening => opening.includes('Call child with value')
    ? 'return await child(value)' : 'return value.split(" ")[0]');
  let judged = 0;
  const batch = await evaluate(prepared, { capture: true, driver: model.driver,
    judge: async () => { judged++; return { text: 'independent judge reply' }; } });
  assert.equal(batch.quality, 1);
  assert.equal(judged, 1);
  const result = batch.results[0];
  assert.equal(result.modelTurns.length, 4);
  for (const trace of result.traces) {
    const turns = result.modelTurns.filter(turn => turn.invocation_id === trace.callId);
    assert.deepEqual(turns.map(turn => turn.turn), [1, 2]);
    assert.ok(turns.every(turn => turn.parent_call_id === trace.parentCallId));
  }
  assert.ok(result.traces.some(trace => trace.parentCallId !== null));
  assert.ok(result.modelTurns.every(turn => turn.reply.text !== 'independent judge reply'));
});

test('the CLI evaluation driver of a model session scores decision readouts in the evaluation', async () => {
  const { sessionDriver } = await import('../dist/model/driver.js');
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: instant\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const suite = await loadEvaluationSuite(fixture.path);
  const scored = [];
  const session = { turn: async () => { throw new Error('a scored decision must not run the tool loop'); },
    decide: async request => { scored.push(request.options); return { log_probs: [-0.1, -3] }; }, contextWindow: async () => 4096 };
  const batch = await evaluate(suite, { split: 'validation', driver: sessionDriver(session) });
  assert.equal(batch.quality, 1);
  assert.deepEqual(scored, [['"ordinary"', '"urgent"']]);
});

test('a driver that declines to score generates a JSON decision, charged for the actual request only', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: instant\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return "ordinary"');
  let turns = 0;
  const driver = Object.assign((...args) => { turns++; return args[0].tools.length ? model.driver(...args) : {text:'"ordinary"',calls:[],prompt_tokens:10,completion_tokens:3}; },
    { decide: async () => { throw new Error('decision-unsupported: this backend cannot score replies'); } });
  const gateway = new UsageGateway(limits({ maxModelCalls: 20 }));
  const batch = await evaluate(suite, { split: 'validation', driver, gateway });
  assert.equal(batch.results[0].status, 'scored');
  assert.ok(turns > 0, 'the call generated its actual choice');
  assert.equal(batch.results[0].usage.modelCalls, turns, 'only the turns were requests');
  assert.equal(gateway.ledger.usage.modelCalls, turns);
});

test('a classifier refusing an unsupported decision before transport incurs no model usage', async () => {
  const {systemOneDecisionScorer} = await import('../dist/model/system-one.js');
  const scorer = systemOneDecisionScorer({endpoint:'http://127.0.0.1:1',model:'classifier'});
  const gateway = new UsageGateway(limits({maxModelCalls:1}));
  await assert.rejects(gateway.score(scorer, {messages:[],options:['a','b'],open_reply:true}, undefined, 'decision'), /systemone-decision-unsupported/);
  assert.equal(gateway.ledger.usage.modelCalls, 0);
  assert.equal(gateway.ledger.unknownRequests, 0);
  assert.equal(gateway.ledger.roles.decision.modelCalls, 0);
});

test('evaluation rejects different anonymous decision scorers before reserving or dispatching work', async () => {
  const fixture = fixtureSuite();
  const prepared = await loadEvaluationSuite(fixture.path);
  let requests = 0;
  const driver = async () => { requests++; throw new Error('no executor dispatch'); };
  const scorers = [async () => { requests++; return { log_probs: [-0.1, -3] }; },
    async () => { requests++; return { log_probs: [-3, -0.1] }; }];
  for (const decide of scorers) {
    const gateway = new UsageGateway(prepared.suite.budget);
    await assert.rejects(evaluate(prepared, { driver, decisionModel: { decide }, gateway }), /decision-model-identity-required/);
    assert.equal(gateway.ledger.rollouts, 0);
    assert.equal(gateway.ledger.usage.modelCalls, 0);
  }
  assert.equal(requests, 0);
});

test('evaluation retains a score-only decision model, its identity and separate usage', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: decision\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const prepared = await loadEvaluationSuite(fixture.path);
  const seen = [];
  const decisionModel = { id: 'cpu-classifier', contextTokens: 4096,
    decide: async request => { seen.push(request); return { log_probs: [-0.1, -3], prompt_tokens: 17, work: { requests: 1, completion_tokens: 0 } }; } };
  const driver = () => { throw new Error('a separate decision must not call the executor'); };
  const gateway = new UsageGateway(limits({ maxModelCalls: 1 }));
  const batch = await evaluate(prepared, { driver, decisionModel, gateway });
  assert.equal(batch.quality, 1);
  assert.equal(seen.length, 1, 'a score-only classifier needs no generation/reasoning turn');
  assert.equal(gateway.ledger.roles.decision.modelCalls, 1);
  assert.equal(gateway.ledger.roles.decision.inputTokens, 17);
  assert.equal(gateway.ledger.roles.decision.outputTokens, 0);
  assert.equal(batch.results[0].usage.scoringRequests, 1);
  assert.equal(gateway.ledger.roles.decision.scoringRequests, 1);
  assert.equal(gateway.ledger.roles.executor, undefined);
  assert.equal(batch.results[0].usage.modelCalls, 1);
  const changed = await evaluate(prepared, { driver, decisionModel: { ...decisionModel, id: 'cpu-classifier-v2' } });
  assert.notEqual(changed.results[0].id, batch.results[0].id, 'decision identity contributes to result provenance');
  const before = seen.length;
  await assert.rejects(evaluate(prepared, { driver, decisionModel, capture: true }), /teacher capture needs generated executor turns/);
  assert.equal(seen.length, before, 'mixed-model capture fails before the decision request');
});

test('evaluation routes decision reasoning and scoring together with the decision models settings', async () => {
  const fixture = fixtureSuite();
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nreadout: decision\nargs: { value: string }\nreturns: \'"ordinary" | "urgent"\'\n---\nAnswer urgent when value asks for help, otherwise ordinary.\n');
  const prepared = await loadEvaluationSuite(fixture.path);
  const generated = [], scored = [];
  const decisionDriver = Object.assign(async request => { generated.push(request); return {
    text: '"ordinary"', reasoning: 'The input is ordinary.', prompt_tokens: 11, completion_tokens: 3 }; },
    { decide: async request => { scored.push(request); return { log_probs: [-0.1, -3], prompt_tokens: 13, work: { requests: 2, completion_tokens: 1 } }; } });
  const gateway = new UsageGateway(limits({ maxModelCalls: 2 }));
  const batch = await evaluate(prepared, { gateway, driver: () => { throw new Error('wrong executor'); },
    decisionModel: { id: 'decision-reasoner', driver: decisionDriver, temperature: 0.25, decisionSamples: 1, contextTokens: 4096 } });
  assert.equal(batch.quality, 1);
  assert.equal(generated.length, 1);
  assert.equal(generated[0].temperature, 0.25);
  assert.equal(scored.length, 1);
  assert.equal(scored[0].reasoning, 'The input is ordinary.');
  assert.equal(gateway.ledger.roles.decision.modelCalls, 2);
  assert.equal(gateway.ledger.roles.decision.inputTokens, 24);
  assert.equal(gateway.ledger.roles.decision.outputTokens, 4);
  assert.equal(batch.results[0].usage.scoringRequests, 2);
  assert.equal(batch.results[0].usage.outputTokens, 4);
  assert.equal(gateway.ledger.roles.executor, undefined);
});

test('fixture disposal and model transport failures remain infrastructure failures', async () => {
  const bad = await loadEvaluationSuite(fixtureSuite({ disposeFailure: true }).path);
  await assert.rejects(() => evaluate(bad, { driver: scriptedModel(() => 'return value').driver }), /dispose failed/);
  const good = await loadEvaluationSuite(fixtureSuite().path);
  await assert.rejects(() => evaluate(good, { driver: () => { throw new Error('provider outage'); } }), error => {
    assert.match(error.message, /provider outage/);
    assert.equal(error.name, 'EvaluationInfrastructureError');
    assert.equal(error.caseId, 'valid');
    assert.equal(error.ledger.usage.modelCalls, 1);
    assert.equal(error.ledger.unknownRequests, 1);
    assert.equal(error.ledger.usage.inputTokens, null);
    return true;
  });
});

test('preflight creates and disposes every fixture; semantic failures reach independent scoring', async () => {
  const prepared = await loadEvaluationSuite(fixtureSuite().path);
  assert.deepEqual(await preflightEvaluation(prepared), { cases: 3, suiteHash: prepared.suiteHash });
  const batch = await evaluate(prepared, { driver: () => ({ calls: [['return_result', { status: 'blocked', reason: 'Missing input' }]] }) });
  assert.equal(batch.results[0].status, 'scored');
  assert.equal(batch.results[0].outcome.kind, 'threw');
  assert.equal(batch.results[0].outcome.error.outcome, 'quiesced');
  assert.match(batch.results[0].outcome.error.message, /Missing input/);
  assert.equal(batch.quality, 0);
  assert.equal(batch.results[0].observation.result, undefined);
});

test('full observations and judge calls cross the worker boundary without live handles', async () => {
  const fixture = fixtureSuite();
  let source = readFileSync(fixture.path, 'utf8');
  source = source.replace('execute: () => context.runtime.run(() => app.run(testCase.input)),',
    `execute: async () => { context.observations.put('effect', { payload: 'x'.repeat(10000) });
      await context.judge({ messages: [], tools: [], seed: 1, max_tokens: 2 });
      return () => 'live function'; }, observe: () => ({ result: 'ordinary' }),`);
  writeFileSync(fixture.path, source);
  const prepared = await loadEvaluationSuite(fixture.path);
  const gateway = new (await import('../dist/evaluation/usage.js')).UsageGateway(prepared.suite.budget);
  const batch = await evaluate(prepared, { gateway, driver: () => { throw new Error('unexpected executor'); },
    judge: () => ({ text: 'accepted', prompt_tokens: 3, completion_tokens: 1 }) });
  assert.equal(batch.quality, 1);
  assert.equal(batch.results[0].observations.effect.payload.length, 10000);
  assert.equal(batch.results[0].outcome.value, undefined);
  assert.equal(gateway.ledger.roles.judge.modelCalls, 1);
  assert.equal(gateway.ledger.roles.executor, undefined);
});

test('worker timeout aborts coordinator requests and retains unknown incurred usage', { timeout: 15000 }, async t => {
  const prepared = await loadEvaluationSuite(fixtureSuite().path);
  const gateway = new (await import('../dist/evaluation/usage.js')).UsageGateway(prepared.suite.budget);
  // Hold the worker timeout until the real request dispatch has crossed the
  // worker boundary. Then advance only the timeout timer deterministically.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let dispatch;
  const dispatched = new Promise(resolve => { dispatch = resolve; });
  const evaluation = evaluate(prepared, { gateway, driver: () => { dispatch(); return new Promise(() => {}); }, timeoutMs: 5000 });
  await dispatched;
  t.mock.timers.tick(5000);
  await assert.rejects(evaluation, /timed out/);
  assert.equal(gateway.ledger.unknownRequests, 1);
  assert.equal(gateway.snapshot().reserved.modelCalls, 0);
});

test('GEPA and reflection search evaluate real runtime, retain baseline, persist and resume without new model calls', async () => {
  for (const strategy of ['gepa', 'reflection']) {
    const fixture = fixtureSuite(); const suite = await loadEvaluationSuite(fixture.path);
    const model = scriptedModel(opening => opening.includes('first word') ? 'return value.split(" ")[0]' : 'return value');
    const key = suite.components[0];
    const reflection = rewriteComponents(() => 'Return the first word of value.');
    const options = { executor: model.driver, reflection, strategy, seed: 11, out: join(fixture.root, 'run') };
    const result = await optimize(suite, options);
    assert.equal(result.report.baseline.quality, 0);
    assert.equal(result.report.selectedValidation.quality, 1);
    assert.equal(result.report.lockedTest.quality, 1);
    assert.equal(result.artifact.provenance.strategy, strategy);
    const before = model.openings.length;
    const resumed = await resumeOptimization(suite, result.directory, options);
    assert.equal(resumed.artifact.digest, result.artifact.digest);
    assert.equal(model.openings.length, before);
    assert.equal(JSON.parse(readFileSync(join(result.directory, 'checkpoint.json'), 'utf8')).incumbent, result.state.incumbent);
    await assert.rejects(() => resumeOptimization(suite, result.directory, { ...options, seed: 12 }), /fingerprint mismatch/);
    await assert.rejects(() => resumeOptimization(suite, result.directory, { ...options, decisionModel: {id:'different-decision-model',decide:async()=>({log_probs:[0]})} }), /fingerprint mismatch/);
    for (const decisionModel of [{ decide: async () => ({ log_probs: [-0.1, -3] }) },
      { decide: async () => ({ log_probs: [-3, -0.1] }) }]) {
      await assert.rejects(() => resumeOptimization(suite, result.directory, { ...options, decisionModel }), /decision-model-identity-required/);
    }
    assert.equal(model.openings.length, before, 'anonymous resumed scorers cannot reuse or replace saved evaluations');
    const { fingerprint } = await import('../dist/adaptation/identity.js');
    const { SYSTEM_PROMPT } = await import('../dist/native/prompt.js');
    const checkpointPath = join(result.directory, 'checkpoint.json'), checkpointText = readFileSync(checkpointPath, 'utf8');
    const manifest = JSON.parse(readFileSync(join(result.directory, 'manifest.json'), 'utf8'));
    const oldSettings = { ...manifest.settings, opening: fingerprint({ decisionInputs: 'complete-values/v2', prompt: SYSTEM_PROMPT, tools: 'native-default', contextTokens: 16384 }) };
    const { saveCheckpoint } = await import('../dist/optimization/checkpoint.js');
    const { RunStore } = await import('../dist/optimization/run-store.js');
    const { checkpointDigest: _digest, ...oldState } = JSON.parse(checkpointText);
    const store = new RunStore(result.directory);
    try { saveCheckpoint(store, { ...oldState, optionsHash: fingerprint(oldSettings) }); }
    finally { store.close(); }
    try { await assert.rejects(() => resumeOptimization(suite, result.directory, options), /fingerprint mismatch/); }
    finally { writeFileSync(checkpointPath, checkpointText); }
    assert.equal(model.openings.length, before, 'a checkpoint missing the strict refinement-input revision cannot reuse evidence');
  }
});

test('the component edit is checked exactly and sent back once with the problem text', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(opening => /first word/.test(opening) ? 'return value.split(" ")[0]' : 'return value');
  let edits = 0;
  const rewrite = (broken) => componentModel(opening => {
    edits++;
    const retry = opening.includes('problem: "');
    const segments = edits === 1 && broken ? '["Return the first word of value.", "an extra segment"]' : '["Return the first word of value."]';
    const guard = retry ? 'if(!/segments/.test(String(request.problem)))throw Error("the retry must carry the problem text: "+request.problem);'
      : 'if(request.problem!==undefined)throw Error("a first attempt carries no problem");';
    return guard + 'const candidate=JSON.parse(await folder.file("components.json").readText()); const key=request.keys[0]; candidate[key].template.segments=' + segments + '; await folder.file("components.json").writeText(JSON.stringify(candidate)); return "edited";';
  }).driver;
  const events = [];
  const result = await optimize(suite, { executor: model.driver, reflection: rewrite(true), seed: 3, out: join(fixture.root, 'retry'), finalTest: false,
    progress: event => events.push(event) });
  assert.ok(edits >= 2, 'the first proposal was edited twice: the attempt and its correction');
  assert.equal(events.filter(event => event.type === 'accepted').length, 1);
  assert.equal(events.some(event => event.type === 'invalid-proposal'), false, 'the corrected candidate reached the engine valid');
  assert.equal(result.report.selectedValidation.quality, 1);
});

test('a component edit that still breaks a constraint after its correction is an invalid proposal, not a failure of the search', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(opening => /first word/.test(opening) ? 'return value.split(" ")[0]' : 'return value');
  const reflection = componentModel(() => 'const candidate=JSON.parse(await folder.file("components.json").readText()); const key=request.keys[0]; candidate[key].template.segments=["first","second"]; await folder.file("components.json").writeText(JSON.stringify(candidate)); return "edited";').driver;
  const events = [];
  const result = await optimize(suite, { executor: model.driver, reflection, seed: 3, out: join(fixture.root, 'unfixed'), finalTest: false,
    progress: event => events.push(event) });
  assert.ok(events.some(event => event.type === 'invalid-proposal' && /segments/.test(event.error ?? '')), JSON.stringify(events.map(event => event.type)));
  assert.equal(result.report.selectedValidation.quality, 0, 'no invalid candidate was installed');
});

test('orderly interruption after a committed decision resumes the same scripted incumbent and PRNG state', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path), key = suite.components[0];
  const makeModel = () => scriptedModel(opening => opening.includes('first word') ? 'return value.split(" ")[0]' : 'return value');
  const reflection = rewriteComponents(() => 'Return the first word of value.');
  const whole = await optimize(suite, { executor: makeModel().driver, reflection, seed: 44, out: join(fixture.root, 'whole') });
  const abort = new AbortController();
  const interrupted = await optimize(suite, { executor: makeModel().driver, reflection, seed: 44, out: join(fixture.root, 'interrupted'), signal: abort.signal,
    progress: event => { if (event.type === 'accepted') abort.abort(new Error('test interrupt at boundary')); } });
  assert.equal(interrupted.state.stopReason, 'cancelled');
  assert.equal(interrupted.state.selected, false);
  const resumed = await resumeOptimization(suite, interrupted.directory, { executor: makeModel().driver, reflection, seed: 44 });
  assert.deepEqual(resumed.artifact.components, whole.artifact.components);
  assert.deepEqual(resumed.state.selector, whole.state.selector);
  assert.equal(resumed.state.rng, whole.state.rng);
  assert.equal(resumed.state.incumbent, whole.state.incumbent);
  assert.equal(resumed.state.ledger.usage.modelCalls, whole.state.ledger.usage.modelCalls);
});

test('revalidation evaluates a source-drifted artifact against paired baseline and records fresh provenance', async () => {
  const fixture = fixtureSuite();
  const previous = await loadEvaluationSuite(fixture.path);
  const component = previous.program.components.find(item => item.key === previous.components[0]);
  const value = { kind: 'lambda.instructions', template: { segments: ['Return the first word of value.'], slotIds: [] } };
  const old = candidateArtifact(previous, { [component.key]: value }, 'previous-run');
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nargs: { value: string }\nreturns: string\n---\nReturn the full input unchanged.\n');
  const current = await loadEvaluationSuite(fixture.path);
  assert.notEqual(previous.program.buildHash, current.program.buildHash);
  assert.equal(component.contractHash, current.program.components.find(item => item.key === component.key).contractHash);
  const model = scriptedModel(opening => /first word|first space/.test(opening) ? 'return value.split(" ")[0]' : 'return value');
  const promoted = await revalidateAdaptation(old, current, model.driver);
  assert.equal(promoted.provenance.promotion, 'revalidated');
  assert.equal(promoted.provenance.evidence.previous, old.digest);
  assert.equal(promoted.provenance.evidence.quality, 1);
  assert.notEqual(promoted.provenance.evidence.baseline, promoted.provenance.evidence.validation);
  assert.ok(promoted.provenance.evidence.ledger.usage.modelCalls >= 4, 'baseline and candidate requests share one recorded ledger');
  assert.ok(promoted.provenance.evidence.ledger.roles.executor.modelCalls >= 4);
  assert.equal(promoted.provenance.suiteHash, current.suiteHash);
  assert.notEqual(promoted.digest, old.digest);
});

test('revalidation rejects a paired candidate that fails a required regression gate', async () => {
  const fixture = fixtureSuite();
  const previous = await loadEvaluationSuite(fixture.path);
  const component = previous.program.components.find(item => item.key === previous.components[0]);
  const value = { kind: 'lambda.instructions', template: { segments: ['Return the first word of value.'], slotIds: [] } };
  const old = candidateArtifact(previous, { [component.key]: value }, 'previous-run');
  const drifted = fixtureSuite();
  writeFileSync(join(drifted.root, 'classify.nl'), '---\nargs: { value: string }\nreturns: string\n---\nReturn the full input unchanged.\n');
  let source = readFileSync(drifted.path, 'utf8');
  source = source.replace("expected: 'ordinary'", "expected: 'ordinary task'")
    .replace("gates: { typed: typeof observation.result === 'string' }", "gates: { correct: observation.result === testCase.expected }")
    .replace("budget: { maxRollouts", "requiredGates: ['correct'],\n budget: { maxRollouts");
  assert.match(source, /requiredGates: \['correct'\]/);
  writeFileSync(drifted.path, source);
  const current = await loadEvaluationSuite(drifted.path);
  const model = scriptedModel(opening => opening.includes('first word') ? 'return value.split(" ")[0]' : 'return value');
  const baseline = await evaluate(current, { split: 'validation', driver: model.driver });
  const candidate = await evaluate(current, { split: 'validation', candidate: { [component.key]: value }, driver: model.driver });
  assert.equal(baseline.gatesPassed, true);
  assert.equal(candidate.gatesPassed, false);
  await assert.rejects(() => revalidateAdaptation(old, current, model.driver), /revalidation failed required regression gates/);
});

test('bounded search history retains a complete hash-indexed event log', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path), key = suite.components[0];
  const model = scriptedModel(opening => /first word|first space/.test(opening) ? 'return value.split(" ")[0]' : 'return value');
  let proposals = 0;
  const reflection = rewriteComponents(() => ++proposals === 1 ? 'Return the first word of value.' : 'Return text before the first space.');
  const result = await optimize(suite, { executor: model.driver, reflection, seed: 19, out: join(fixture.root, 'bounded'),
    maxHistory: 1, finalTest: false });
  assert.ok(result.state.history.length <= 1);
  assert.ok(result.state.historyTruncated > 0);
  const hashes = JSON.parse(readFileSync(join(result.directory, 'events.json'), 'utf8'));
  assert.ok(hashes.length > result.state.history.length);
  for (const hash of hashes) assert.ok(readFileSync(join(result.directory, 'blobs', `${hash}.json`), 'utf8').length > 0);
});

test('locked test gate failure keeps the frozen selection and prevents artifact promotion', async () => {
  const fixture = fixtureSuite();
  let source = readFileSync(fixture.path, 'utf8');
  source = source.replace("components: 'lambda-only',", "components: 'lambda-only', requiredGates: ['release'],")
    .replace("gates: { typed: typeof observation.result === 'string' }", "gates: { release: testCase.split !== 'test' }");
  writeFileSync(fixture.path, source);
  const suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return value.split(" ")[0]');
  const directory = join(fixture.root, 'heldout-failure');
  const options = { executor: model.driver, reflection: () => { throw new Error('no proposal allowed'); }, out: directory,
    budget: { ...suite.suite.budget, maxProposals: 0 } };
  await assert.rejects(() => optimize(suite, options), /frozen finalist failed locked test gates/);
  const report = JSON.parse(readFileSync(join(directory, 'report.json'), 'utf8'));
  assert.equal(report.selectedValidation.gatesPassed, true);
  assert.equal(report.lockedTest.gatesPassed, false);
  assert.equal(report.promotion, 'incumbent');
  assert.equal((await import('node:fs')).existsSync(join(directory, 'selected.json')), false);
  const checkpoint = JSON.parse(readFileSync(join(directory, 'checkpoint.json'), 'utf8'));
  assert.equal(checkpoint.selected, true, 'the validation finalist remains frozen');
  const requests = model.openings.length;
  await assert.rejects(() => resumeOptimization(suite, directory, options), /frozen finalist failed locked test gates/);
  assert.equal(model.openings.length, requests, 'test results are reused without selecting another candidate');
});

test('an exhausted holdout allowance returns an incumbent artifact without finalized promotion', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return value.split(" ")[0]');
  const result = await optimize(suite, { executor: model.driver, reflection: () => { throw new Error('unused'); },
    out: join(fixture.root, 'incomplete-holdout'), budget: { maxRollouts: 10, maxProposals: 0, maxModelCalls: 5 } });
  assert.equal(result.report.holdoutComplete, false);
  assert.equal(result.artifact.provenance.promotion, 'incumbent');
  assert.equal(result.report.lockedTest, null);
  assert.equal((await import('node:fs')).existsSync(join(result.directory, 'selected.json')), false);
  assert.equal((await import('node:fs')).existsSync(join(result.directory, 'incumbent.json')), true);
  assert.ok(result.state.history.some(event => event.type === 'holdout-incomplete'));
  assert.equal(result.state.ledger.usage.modelCalls, 5);
});

test('revalidation of changed guidance requires validation coverage of authored helpers', async () => {
  const fixture = fixtureSuite();
  (await import('node:fs')).mkdirSync(join(fixture.root, 'classify'));
  writeFileSync(join(fixture.root, 'classify/unused.nl'), '---\nargs: {}\nreturns: string\n---\nReturn "unused".\n');
  writeFileSync(fixture.path, readFileSync(fixture.path, 'utf8').replace("components: 'lambda-only'", "components: 'guidance-only'"));
  const previous = await loadEvaluationSuite(fixture.path);
  const key = previous.components[0];
  const artifact = candidateArtifact(previous, { [key]: { kind: 'program.guidance', text: 'Keep the application objective.' } });
  writeFileSync(join(fixture.root, 'classify.nl'), '---\nargs: { value: string }\nreturns: string\n---\nReturn value unchanged.\n');
  const current = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return value.split(" ")[0]');
  await assert.rejects(() => revalidateAdaptation(artifact, current, model.driver), /whole-program guidance coverage/);
});

test('default optimizer edits typed native component source rather than string-encoded proposals', async()=>{
  const fixture=fixtureSuite(),suite=await loadEvaluationSuite(fixture.path);
  const executor=scriptedModel(opening=>opening.includes('first word')?'return value.split(" ")[0]':'return value');
  const reflection=componentModel(()=> 'const candidate=JSON.parse(await folder.file("components.json").readText()); const key=request.keys[0]; candidate[key].template.segments=["Return the first word of value."]; await folder.file("components.json").writeText(JSON.stringify(candidate)); return "edited";');
  const result=await optimize(suite,{executor:executor.driver,reflection:reflection.driver,out:join(fixture.root,'native-default'),budget:{...suite.suite.budget,maxModelCalls:100}});
  assert.equal(result.report.selectedValidation.quality,1);
  assert.ok(reflection.openings.some(opening=>opening.includes('typed edit')));
  assert.ok(JSON.parse(readFileSync(join(result.directory,'manifest.json'),'utf8')).settings.authored);
});

test('source evaluator reuses native fixtures and executes the edited program, not overlays',async()=>{
 const {SourceEvaluator,Folder,suiteExecution}=await import('../dist/index.js');
 const {UsageGateway}=await import('../dist/evaluation/usage.js');
 const fixture=fixtureSuite(),prepared=await loadEvaluationSuite(fixture.path);
 const files=Object.fromEntries(Object.entries(prepared.program.sources).filter(([path])=>!path.startsWith('@')));
 const folder=Folder.fromFiles(files),driver=scriptedModel(opening=>opening.includes('first word')?'return value.split(" ")[0]':'return value').driver;
 const executeCase=suiteExecution(prepared,join(fixture.root,'source-evaluations'),driver);
 const evaluator=new SourceEvaluator({entry:'main.ts',exportName:'run',programId:'fixture'},prepared.cases.map(row=>({...row,args:[row.input]})),driver,new UsageGateway(prepared.suite.budget),{executorId:'scripted',executeCase});
 assert.equal((await evaluator.evaluate(folder.snapshot(),{split:'train'})).quality,0);
 folder.writeText('classify.nl','---\nargs: { value: string }\nreturns: string\n---\nReturn the first word of value.\n');
 const report=await evaluator.evaluate(folder.snapshot(),{split:'validation'});assert.equal(report.quality,1);assert.equal(report.gatesPassed,true);
});

test('source suite execution preserves its separate decision model and measured request count',async()=>{
 const {SourceEvaluator,Folder,suiteExecution}=await import('../dist/index.js');
 const fixture=fixtureSuite();
 writeFileSync(join(fixture.root,'classify.nl'),'---\nreadout: decision\nargs: {value: string}\nreturns: \'"ordinary" | "urgent"\'\n---\nClassify the input.\n');
 const prepared=await loadEvaluationSuite(fixture.path);
 const folder=Folder.fromFiles(Object.fromEntries(Object.entries(prepared.program.sources).filter(([path])=>!path.startsWith('@'))));
 const driver=()=>{throw Error('wrong executor');};
 const decisionModel={id:'fixture-classifier',decide:async()=>({log_probs:[-0.1,-3],prompt_tokens:5,work:{requests:2,completion_tokens:1}})};
 const executeCase=suiteExecution(prepared,join(fixture.root,'decision-source-evaluations'),driver,{decisionModel});
 const changed=suiteExecution(prepared,join(fixture.root,'decision-source-evaluations'),driver,{decisionModel:{...decisionModel,id:'fixture-classifier-v2'}});
 assert.notEqual(changed.identity,executeCase.identity);
 const gateway=new UsageGateway({...prepared.suite.budget,maxModelCalls:1});
 const evaluator=new SourceEvaluator({entry:'main.ts',exportName:'run',programId:'fixture'},prepared.cases.map(row=>({...row,args:[row.input]})),driver,gateway,{executorId:'generic',executeCase});
 const report=await evaluator.evaluate(folder.snapshot(),{split:'validation'});
 assert.equal(report.quality,1);assert.equal(report.modelCalls,1);assert.equal(report.scoringRequests,2);
 assert.equal(gateway.ledger.roles.decision.modelCalls,1);assert.equal(gateway.ledger.roles.executor,undefined);
});

// --- Pluggable search policies of the component-search engine (src/optimization/policies.ts) ---
const policyModel = (answers = {}) => {
  const baseDriver = rewriteComponents(() => 'Return the first word of value.');
  const seen = [];
  const driver = async (request, signal) => {
    const opening = String(request.messages[1]?.content);
    for (const [phrase, code] of Object.entries(answers)) if (opening.includes(phrase)) {
      seen.push(phrase);
      return scriptedModel(() => code).driver(request, signal);
    }
    return baseDriver(request, signal);
  };
  return { driver, seen };
};
const PARENT = 'Choose which population member the next experiment starts from';
const MOVE = 'Choose the kind of the next experiment';
const COMPONENTS = 'Choose the component keys the next edit rewrites';
const executorFor = () => scriptedModel(opening => opening.includes('first word') ? 'return value.split(" ")[0]' : 'return value').driver;

test('natural-language search policies choose within their crisp bounds and the engine records who chose', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const model = policyModel({ [PARENT]: 'return members[0].id', [MOVE]: 'return "edit"', [COMPONENTS]: 'return [facts.eligible[0].key]' });
  const result = await optimize(suite, { executor: executorFor(), reflection: model.driver, seed: 11, out: join(fixture.root, 'nl'),
    policies: { chooseParent: 'nl', chooseMove: 'nl', chooseComponents: 'nl' }, budget: { ...suite.suite.budget, maxModelCalls: 100 } });
  assert.equal(result.report.selectedValidation.quality, 1);
  assert.ok(model.seen.includes(PARENT) && model.seen.includes(COMPONENTS) && model.seen.includes(MOVE));
  const decided = result.state.history.find(event => event.type === 'accepted');
  assert.deepEqual(decided.chose, { chooseParent: 'nl', chooseComponents: 'nl', chooseMove: 'nl' });
  assert.equal(result.state.plan, undefined, 'a finished experiment leaves no plan');
});

test('a natural-language choice outside the crisp bound is refused with the bound', async () => {
  for (const [answers, message] of [[{ [COMPONENTS]: 'return ["nonexistent"]' }, /eligible/], [{ [PARENT]: 'return "not-a-member"' }, /population member/],
    [{ [MOVE]: 'return "compose"' }, /population has one member/]]) {
    const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
    const policies = { chooseParent: 'nl', chooseMove: 'nl', chooseComponents: 'nl' };
    await assert.rejects(() => optimize(suite, { executor: executorFor(), reflection: policyModel({ [PARENT]: 'return members[0].id', [MOVE]: 'return "edit"',
      [COMPONENTS]: 'return [facts.eligible[0].key]', ...answers }).driver, seed: 11, out: join(fixture.root, 'bad'), policies, budget: { ...suite.suite.budget, maxModelCalls: 100 } }), message);
  }
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  await assert.rejects(() => optimize(suite, { executor: executorFor(), reflection: policyModel().driver, out: join(fixture.root, 'unknown'), policies: { chooseThings: 'nl' } }), /search policies are/);
});

test('shadow mode serves the crisp choice: the search is the crisp search', async () => {
  const run = async policies => {
    const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
    const model = policyModel({ [PARENT]: 'return members[0].id', [MOVE]: 'return "edit"', [COMPONENTS]: 'return [facts.eligible[0].key]' });
    return optimize(suite, { executor: executorFor(), reflection: model.driver, seed: 29, out: join(fixture.root, 'run'), ...(policies ? { policies } : {}), budget: { ...suite.suite.budget, maxModelCalls: 100 } });
  };
  const plain = await run(), shadow = await run({ chooseParent: 'shadow', chooseMove: 'shadow', chooseComponents: 'shadow' });
  assert.deepEqual(shadow.artifact.components, plain.artifact.components);
  assert.equal(shadow.state.rng, plain.state.rng, 'the crisp draws were made exactly as without shadowing');
  assert.equal(shadow.state.incumbent, plain.state.incumbent);
});

test('the plan of an experiment is journaled before the edit and a resumed run reuses it', async () => {
  const makeReflection = abort => {
    const base = rewriteComponents(() => 'Return the first word of value.');
    return (request, signal) => {
      if (abort && String(request.messages[1]?.content).includes('Improve the selected instruction components') && !abort.signal.aborted) abort.abort(new Error('interrupt mid-experiment'));
      return base(request, signal);
    };
  };
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const whole = await optimize(suite, { executor: executorFor(), reflection: makeReflection(), seed: 44, out: join(fixture.root, 'whole') });
  const abort = new AbortController();
  const interrupted = await optimize(suite, { executor: executorFor(), reflection: makeReflection(abort), seed: 44, out: join(fixture.root, 'interrupted'), signal: abort.signal });
  assert.equal(interrupted.state.stopReason, 'cancelled');
  const journaled = JSON.parse(readFileSync(join(interrupted.directory, 'checkpoint.json'), 'utf8')).plan;
  assert.equal(journaled.iteration, 0);
  assert.ok(journaled.parent && journaled.keys.length && journaled.mini.length, 'the plan names the parent, the components and the minibatch');
  const resumed = await resumeOptimization(suite, interrupted.directory, { executor: executorFor(), reflection: makeReflection(), seed: 44 });
  assert.deepEqual(resumed.artifact.components, whole.artifact.components);
  assert.equal(resumed.state.rng, whole.state.rng, 'the draws were made once');
  assert.equal(resumed.state.ledger.proposals, whole.state.ledger.proposals, 'the proposal was charged once');
  assert.deepEqual(resumed.state.selector, whole.state.selector);
});

test('rejected proposals report the measured comparison separately from selected validation', async () => {
  const fixture = fixtureSuite(), suite = await loadEvaluationSuite(fixture.path);
  const model = scriptedModel(() => 'return value');
  const result = await optimize(suite, { executor: model.driver,
    reflection: rewriteComponents(() => 'Return all of value.'), finalTest: false,
    budget: { ...suite.suite.budget, maxProposals: 1 }, out: join(fixture.root, 'comparison') });
  const event = result.state.history.find(item => item.type === 'rejected');
  assert.deepEqual(event.measurements.map(row => [row.split, row.cases, row.quality]), [['mini', 1, 0], ['mini', 1, 0]]);
  const text = readFileSync(join(result.directory, 'report.md'), 'utf8');
  assert.match(text, /original instructions remained selected/);
  assert.match(text, /rejected. Measured on initial comparison\./);
});
