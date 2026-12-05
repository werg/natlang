import test from 'node:test';
import assert from 'node:assert/strict';
import { Folder, SourceEvaluator, improveProgram } from '../dist/index.js';
import { UsageGateway } from '../dist/evaluation/index.js';
import { scriptedModel } from './support/natlang.mjs';
import { stagedImprover, improverWithStep, finishing } from './support/improver.mjs';
const contract = { entry: 'main.ts', exportName: 'solve', programId: 'repair-fixture', signature: 'solve(value: number): number' };
const cases = ['train', 'validation', 'test'].flatMap(split => [1, 2].map(value => ({id: `${split}-${value}`, group: `${split}-${value}`, split, args: [value], expected: value + 1})));
const baseline = () => Folder.fromFiles({ 'main.ts': 'export function solve(value: number): number { return value; }' });
const budget = { maxRollouts: 30, maxModelCalls: 20, maxProposals: 5 };

test('the native optimizer cannot resample by changing the pinned evaluation seed',async()=>{
 const seeds=[];
 const executeCase=Object.assign(async(_folder,row,seed)=>{seeds.push(seed);return {value:row.expected,modelCalls:0};},{identity:'pinned-seed',evaluationLevel:1});
 const improverSource=await improverWithStep('let reason="";try{await evaluator.evaluate(folder.snapshot(),{split:"train",seed:10});}catch(error){reason=String(error);}const source=folder.snapshot();const report=await evaluator.evaluate(source,{split:"validation",seed:9});return {...state,iteration:1,done:true,quality:report.quality,population:[{source:source.digest,quality:report.quality,parent:""}],stopReason:reason};');
 const result=await improveProgram({folder:baseline(),contract,cases,seed:9,executeCase,improverSource,policy:{maxExperiments:1,maxPopulation:2,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:()=>{throw Error('no model: the step is crisp');},executor:()=>{throw Error('unexpected inference');},executorId:'pinned',budget});
 assert.match(result.state.stopReason,/seed is pinned.*9/);assert.equal(result.validation.quality,1);assert.deepEqual(seeds,[9,9]);
});

test('invalid joint checkpoints roll back before durable publication and on resume',async()=>{
  const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const {OperationJournal}=await import('../dist/index.js');
  for(const failure of ['identity','quality','iteration','compile']){
    const directory=mkdtempSync(join(tmpdir(),'natlang-invalid-checkpoint-'));
    const code='await folder.file("main.ts").writeText("export function solve(value: number): number {'+(failure==='compile'?'while(true){}':'return value+1;')+'}"); const current=folder.snapshot(); return {iteration:'+(failure==='iteration'?2:1)+',done:true,incumbent:'+(failure==='identity'?'state.incumbent':'current.digest')+',quality:'+(failure==='quality'||failure==='compile'?0:1)+',population:[],history:[],stopReason:"claimed success"};';
    const improverSource=await improverWithStep(code);
    const options={folder:baseline(),contract,cases,improverSource,policy:{maxExperiments:3,maxPopulation:2,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:()=>{throw Error('no model: the step is crisp');},executor:()=>{throw Error('no inference');},executorId:'exact',budget,directory};
    const result=await improveProgram(options);
    assert.equal(result.disposition,'incomplete-search');assert.equal(result.folder.digest,options.folder.snapshot().digest);assert.equal(result.state.iteration,0);
    assert.equal(new OperationJournal(directory).checkpoint(),undefined);
    const resumed=await improveProgram(options);assert.equal(resumed.state.iteration,0);assert.equal(resumed.folder.digest,result.folder.digest);
  }
});

test('evaluation executes source bytes in fresh workers and seals validation and confirmation evidence', async () => {
  const gateway = new UsageGateway(budget);
  const evaluator = new SourceEvaluator(contract, cases, () => {throw Error('no inference needed');}, gateway, {executorId: 'exact'});
  const source = baseline();
  assert.equal((await evaluator.evaluate(source.snapshot(), {split:'train'})).quality, 0);
  source.writeText('main.ts', 'export function solve(value: number): number { return value + 1; }');
  const snapshot = source.snapshot();
  assert.equal((await evaluator.evaluate(snapshot, {split:'train'})).quality, 1);
  const validation = await evaluator.evaluate(snapshot, {split:'validation'});
  assert.equal(validation.quality, 1); assert.equal(validation.outcomes, undefined);
  assert.throws(() => evaluator.page(validation.evidence), /unavailable/);
  assert.throws(() => evaluator.evaluate(snapshot, {split:'test'}), /locked/);
  assert.equal((await evaluator.confirm(snapshot, {source:snapshot.digest, experiment:'frozen-final'})).quality, 1);
  await assert.rejects(() => evaluator.confirm(snapshot, {source:snapshot.digest, experiment:'retry'}), /only once/);
  assert.equal(gateway.ledger.rollouts, 8);
  source.writeText('main.ts', 'export function solve(value: number): number { while(true) {} }');
  assert.equal((await evaluator.check(source.snapshot())).valid, false);
});

test('installed authored reducer performs an actual propose-check-evaluate-accept-select loop', async () => {
  const source = baseline(), traces = [];
  const model = scriptedModel(stagedImprover({edit:
    'await folder.file("main.ts").writeText("export function solve(value: number): number { return value + 1; }"); return {summary:"fix increment",preserves:["number contract"]};'}));
  const improverSource = await improverWithStep('const base = folder.snapshot(); const before = await evaluator.evaluate(base,{split:"train"}); const parent = base.branch(); const candidate = await parent.propose(editSource,{goal:policy.goal,mode:policy.mode,hypothesis:{kind:"instruction",statement:"increment",files:[],predictedChange:"quality rises"},diagnosis:{observations:[],pattern:"p"},brief:"exact increment repair",sourceFiles:[],allowedFiles:policy.allowedFiles}); const checked = await evaluator.check(candidate.folder); if (!checked.valid) throw Error(checked.diagnostics.join("\\n")); const measured = await evaluator.evaluate(candidate.folder,{split:"validation"}); await parent.accept(candidate); const selected = (parent.snapshot()).digest; await folder.select(folder.at(selected)); return {iteration:state.iteration+1,done:true,incumbent:selected,quality:measured.quality,population:[{source:selected,quality:measured.quality,parent:base.digest}],history:[{source:selected,parent:base.digest,accepted:true,selected:true,reason:"improved"}],stopReason:"completed"}');
  const result = await improveProgram({folder:source,contract,cases,improverSource,policy:{maxExperiments:2,maxPopulation:3,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']}, improver:async(request,signal)=>{const turn=await model.driver(request,signal);for(const [name,args]of turn.calls??[])if(name==='eval')args.finish=true;return turn;}, executor:()=>{throw Error('no model');},executorId:'exact',budget,trace:trace=>traces.push(trace)});
  assert.equal(result.state.quality, 1,result.error); assert.equal(result.state.incumbent, result.folder.digest);
  assert.match(await result.folder.readText('main.ts'), /value \+ 1/);
  assert.equal(await source.readText('main.ts'), 'export function solve(value: number): number { return value; }');
  assert.ok(traces.some(trace=>trace.name==='editSource'));
});

test('confirmation survives evaluator restart and cannot change the frozen experiment',async()=>{
  const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const {OperationJournal}=await import('../dist/index.js');
  const journal=new OperationJournal(mkdtempSync(join(tmpdir(),'natlang-confirmation-')));
  const source=baseline().snapshot(),gateway=new UsageGateway(budget);
  const make=()=>new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},gateway,{executorId:'exact',journal});
  const freeze={source:source.digest,experiment:'one-final-cohort'};
  const first=await make().confirm(source,freeze);assert.equal(gateway.ledger.rollouts,2);
  assert.deepEqual(await make().confirm(source,freeze),first);assert.equal(gateway.ledger.rollouts,2);
  await assert.rejects(()=>make().confirm(source,{...freeze,experiment:'significance-retry'}),/different candidate or experiment/);
  const changed=source.branch();changed.writeText('main.ts','export function solve(value: number): number { return value+1; }');
  await assert.rejects(()=>make().confirm(changed.snapshot(),{source:changed.snapshot().digest,experiment:freeze.experiment}),/different candidate or experiment/);
});

test('paired confirmation reports the predeclared effect without retrying significance',async()=>{
 const source=baseline().snapshot(),selected=source.branch();selected.writeText('main.ts','export function solve(value: number): number { return value+1; }');
 const evaluator=new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},new UsageGateway(budget),{executorId:'exact'});
 const report=await evaluator.confirmPair(source,selected.snapshot(),'frozen-paired');
 assert.equal(report.effect,1);assert.equal(report.wins,2);assert.equal(report.losses,0);
 assert.equal(report.pValue,0.25);assert.equal(report.supported,false);
 await assert.rejects(()=>evaluator.confirmPair(source,selected.snapshot(),'retry'),/repeated/);
});

test('a signature in a comment cannot conceal an edited external function contract',async()=>{
 const source=Folder.fromFiles({'main.ts':'// solve(value: number): number\nexport function solve(value: string): number {return 0;}'});
 const evaluator=new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},new UsageGateway(budget),{executorId:'exact'});
 const checked=await evaluator.check(source.snapshot());assert.equal(checked.valid,false);assert.ok(checked.diagnostics.includes('pinned external signature changed'));
});

test('selected frozen improver source is executed and pinned in resume identity',async()=>{
 const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const improverSource=await improverWithStep('// Selected experimental improver revision.\n const snapshot=folder.snapshot(); const quality=await evaluator.evaluate(snapshot,{split:"validation"}); const identity=(snapshot).digest; return {iteration:1,done:true,incumbent:identity,quality:quality.quality,population:[],history:[],stopReason:"no justified change"};');
 const options={folder:baseline(),contract,cases,policy:{maxExperiments:1,maxPopulation:2,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:()=>{throw Error('no model: the step is crisp');},executor:()=>{throw Error('no inference');},executorId:'exact',budget,directory:mkdtempSync(join(tmpdir(),'natlang-meta-source-')),improverSource};
 const result=await improveProgram(options);assert.match(result.authored.files['improveStep/lifecycle.ts'],/Selected experimental/);assert.equal(result.state.stopReason,'no justified change');
 const next=improverSource.branch();next.writeText('improveStep/lifecycle.ts',(await next.readText('improveStep/lifecycle.ts'))+'// Different revision.\n');
 await assert.rejects(()=>improveProgram({...options,improverSource:next.snapshot()}),/same frozen source/);
});

test('portfolio pins complete member sources and preserves its declared result contract',async()=>{
 const {composePortfolio}=await import('../dist/index.js');
 const source=Folder.fromFiles({'main.ts':'export function solve(value: number): number {return value+1;}'}).snapshot();
 const portfolio=composePortfolio([{name:'increment',source,contract}],{parameters:'value: number',arguments:['value'],returns:'number'});
 const {members}=JSON.parse(await portfolio.readText('portfolio.json'));assert.equal(members[0].source,source.digest);
 const model=scriptedModel(()=> 'return choices[0]');
 const evaluator=new SourceEvaluator({...contract,signature:'solve(value: number): Promise<number>'},cases,model.driver,new UsageGateway({...budget,maxModelCalls:30}),{executorId:'router-exact'});
 assert.equal((await evaluator.check(portfolio)).valid,true);
 assert.equal((await evaluator.evaluate(portfolio,{split:'train'})).quality,1);
 assert.ok(model.openings.every(opening=>!opening.includes('train-') && !opening.includes('validation-')));
});

test('targets cannot recover evaluation authority through imports',async()=>{
 const evaluator=new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},new UsageGateway(budget),{executorId:'exact'});
 const source=Folder.fromFiles({'main.ts':'import {SourceEvaluator} from "@natlang/node"; export function solve(value: number): number {return value;}'});
 assert.ok((await evaluator.check(source.snapshot())).diagnostics.some(message=>message.includes('evaluation authority')));
 source.writeText('main.ts','import vm from "node:vm"; export function solve(value: number): number {return value;}');
 assert.ok((await evaluator.check(source.snapshot())).diagnostics.some(message=>message.includes('outside the declared checked core')));
});

test('numeric loop rounding cannot create an unbounded checked-core computation',async()=>{
 const source=Folder.fromFiles({'main.ts':'export function solve(value: number): number {let result=0; for(let n=9007199254740992;n<9007199254740994;n++){result++;} return result;}'});
 const evaluator=new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},new UsageGateway(budget),{executorId:'exact'});
 assert.equal((await evaluator.check(source.snapshot())).valid,true);
 const report=await evaluator.evaluate(source.snapshot(),{split:'train'});
 assert.equal(report.quality,0);assert.ok(report.outcomes.every(row=>row.error.includes('numeric loop counter did not advance')));
});

test('meta-evaluation executes the edited frozen improver and shares its parent allocation',async()=>{
 const {AUTHORED_IMPROVER}=await import('../dist/improvement/authored-source.js');
 const {improverExecution}=await import('../dist/index.js');
 const original=Folder.fromFiles(AUTHORED_IMPROVER);
 const bad=original.snapshot().branch();bad.writeText('improveStep/lifecycle.ts',"export async function step(folder: any, evaluator: any, plans: any, state: any, policy: any): Promise<any> {\n // Frozen baseline-only improver: retain the input source and report its validation.\n const snapshot=folder.snapshot(); const measured=await evaluator.evaluate(snapshot,{split:'validation'}); const source=snapshot.digest; return {iteration:1,done:true,incumbent:source,quality:measured.quality,population:[{source,quality:measured.quality,parent:''}],history:[],stopReason:'baseline-only'};\n}\n");
 assert.match(await bad.readText('improveStep/lifecycle.ts'),/Frozen baseline-only/);
 const driver=scriptedModel(stagedImprover({edit:'await folder.file("main.ts").writeText("export function solve(value: number): number {return value+1;}"); return {summary:"increment",preserves:["numeric contract"]};'}));
 const metaCases=[{id:'meta-train',group:'meta-train',split:'train',args:[],expected:null}];
 const executeCase=improverExecution([{id:'meta-train',files:{'main.ts':'export function solve(value: number): number {return value;}'},contract,cases,
  policy:{maxExperiments:1,maxPopulation:2,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']}}],{improver:finishing(driver),executor:()=>{throw Error('no inference');},improverId:'scripted-editor',executorId:'exact'});
 const gateway=new UsageGateway({maxRollouts:100,maxModelCalls:200,maxProposals:12});
 assert.throws(()=>new SourceEvaluator({entry:'improveStep/diagnose.nl',exportName:'default',programId:'meta-improver'},metaCases,driver.driver,gateway,{executorId:'meta',executeCase}),/evaluation level/);
 const evaluator=new SourceEvaluator({entry:'improveStep/diagnose.nl',exportName:'default',programId:'meta-improver'},metaCases,driver.driver,gateway,{executorId:'meta',executeCase,evaluationLevel:2});
 assert.equal((await evaluator.evaluate(bad.snapshot(),{split:'train'})).quality,0);
 const report=await evaluator.evaluate(original.snapshot(),{split:'train'});
 assert.equal(report.quality,1,JSON.stringify(evaluator.page(report.evidence)).slice(0,3000));assert.ok(report.modelCalls>0);
 assert.ok(evaluator.page(report.evidence)[0].value.diagnostics.history.length>0);
 assert.equal(evaluator.page(report.evidence)[0].value.diagnostics.done,true);
 const feedback=evaluator.page(report.evidence)[0].value;
 assert.deepEqual(feedback,JSON.parse(JSON.stringify(feedback)),'nested meta feedback must be portable iteration state');
 assert.ok(gateway.ledger.rollouts>2);assert.ok(gateway.ledger.usage.modelCalls>0);assert.equal(gateway.ledger.proposals,1);
});


test('checked loops keep a finite domain when bounds or collections change through aliases', async () => {
 for (const body of [
   'const limits={n:2}; const alias=limits; for(let i=0;i<limits.n;i++){alias.n++;}',
   'const keys=new Set([0]); const alias=keys; for(const key of keys){alias.delete(key); alias.add(key+1);}',
   'const keys=new Map([[0,0]]); const alias=keys; for(const [key] of keys){alias.delete(key); alias.set(key+1,0);}'
 ]) {
   const source=Folder.fromFiles({'main.ts':`export function solve(value: number): number {${body} return value+1;}`});
   const evaluator=new SourceEvaluator(contract,cases,()=>{throw Error('no inference');},new UsageGateway(budget),{executorId:'exact'});
   assert.equal((await evaluator.check(source.snapshot())).valid,true);
   const report=await evaluator.evaluate(source.snapshot(),{split:'train'});
   assert.equal(report.quality,1,JSON.stringify(report.outcomes));
 }
});

test('measured target request counts survive repeated immutable evaluations',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs:\n  value: number\nreturns: number\n---\nReturn value incremented by one.\n'}).snapshot();
 const model=scriptedModel(()=> 'return value+1;');
 const gateway=new UsageGateway({...budget,maxRollouts:10});
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'measured-target'},cases,model.driver,gateway,{executorId:'scripted'});
 const first=await evaluator.evaluate(folder,{split:'validation'});assert.equal(first.modelCalls,4);assert.equal(first.quality,1);
 const second=await evaluator.evaluate(folder,{split:'validation'});assert.deepEqual(second,first);assert.equal(gateway.ledger.usage.modelCalls,4);
 const independent=await evaluator.evaluate(folder,{split:'validation',seed:1});assert.equal(independent.modelCalls,4);assert.equal(gateway.ledger.usage.modelCalls,8);
});

test('source evaluation preserves a score-only decision role across its fresh worker and cache identity',async()=>{
 const folder=Folder.fromFiles({'classify.nl':'---\nreadout: decision\nargs: {value: string}\nreturns: \'"ordinary" | "urgent"\'\n---\nClassify the input.\n'}).snapshot();
 const row={id:'decision',group:'decision',split:'train',args:['normal work'],expected:'ordinary'};
 const gateway=new UsageGateway({...budget,maxModelCalls:1});
 let scores=0;
 const decisionModel={id:'cpu-classifier',contextTokens:4096,decide:async request=>{scores++;assert.deepEqual(request.options,['"ordinary"','"urgent"']);return {log_probs:[-0.1,-3],prompt_tokens:7,work:{requests:3,completion_tokens:2}};}};
 const driver=()=>{throw Error('the executor must not generate for the separate decision model');};
 const contract={entry:'classify.nl',exportName:'default',programId:'separate-source-decision'};
 const evaluator=new SourceEvaluator(contract,[row],driver,gateway,{executorId:'generic',decisionModel});
 const report=await evaluator.evaluate(folder,{split:'train'});
 assert.equal(report.quality,1,JSON.stringify(report.outcomes));assert.equal(report.modelCalls,1);assert.equal(scores,1);
 assert.equal(gateway.ledger.roles.decision.modelCalls,1);assert.equal(gateway.ledger.roles.decision.inputTokens,7);assert.equal(gateway.ledger.roles.decision.outputTokens,2);assert.equal(gateway.ledger.roles.executor,undefined);
 assert.equal(report.scoringRequests,3);assert.equal(report.outcomes[0].scoringRequests,3);
 assert.deepEqual(await evaluator.evaluate(folder,{split:'train'}),report);assert.equal(scores,1);
 const other=new SourceEvaluator(contract,[row],driver,new UsageGateway(budget),{executorId:'generic',decisionModel:{...decisionModel,id:'cpu-classifier-v2'}});
 assert.notEqual(other.suiteVersion,evaluator.suiteVersion);
});

test('source evaluation journals reject anonymous scorers while reusing declared frozen identity',async()=>{
 const {mkdtempSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const {OperationJournal}=await import('../dist/index.js');
 const journal=new OperationJournal(mkdtempSync(join(tmpdir(),'natlang-decision-identity-')));
 const folder=Folder.fromFiles({'classify.nl':'---\nreadout: instant\nargs: {value: string}\nreturns: \'"ordinary" | "urgent"\'\n---\nClassify the input.\n'}).snapshot();
 const row={id:'decision',group:'decision',split:'train',args:['normal work'],expected:'ordinary'};
 const contract={entry:'classify.nl',exportName:'default',programId:'frozen-decision-journal'};
 const driver=()=>{throw Error('no executor dispatch');};
 let scores=0;
 const decisionModel={id:'cpu-classifier-v1',decide:async()=>{scores++;return {log_probs:[-0.1,-3],prompt_tokens:7};}};
 const make=model=>new SourceEvaluator(contract,[row],driver,new UsageGateway(budget),{executorId:'generic',decisionModel:model,journal});
 const first=await make(decisionModel).evaluate(folder,{split:'train'});
 assert.equal(first.quality,1);assert.equal(scores,1);
 const resumed=await make({...decisionModel,decide:async()=>{throw Error('same frozen identity should reuse saved evidence');}}).evaluate(folder,{split:'train'});
 assert.deepEqual(resumed,first);assert.equal(scores,1);
 for(const decide of [async()=>({log_probs:[-0.1,-3]}),async()=>({log_probs:[-3,-0.1]})])
   assert.throws(()=>make({decide}),/decision-model-identity-required/);
});

test('independent fixture errors expose diagnostics without claiming target model failure',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs: {}\nreturns: number\n---\nReturn 1.\n'}).snapshot();
 const row={id:'bad-fixture',group:'fixture',split:'train',args:[],expected:1,services:{data:'const ROWS=[{status:"late"}]; export function page():{status:"late"}[]{return ROWS;}'}};
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'fixture-error'},[row],()=>{throw Error('target must not run');},new UsageGateway(budget),{executorId:'none'});
 const report=await evaluator.evaluate(folder,{split:'train'});assert.equal(report.modelCalls,0);assert.equal(report.outcomes[0].failureKind,'fixture');assert.match(report.outcomes[0].error,/not assignable/);
});

test('bounded target timeouts are diagnosable cached outcomes, not lost evidence',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs: {}\nreturns: number\n---\nReturn 1.\n'}).snapshot();
 const row={id:'timeout',group:'timeout',split:'train',args:[],expected:1};
 const gateway=new UsageGateway(budget);
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'timeout-evidence'},[row],()=>new Promise(()=>{}),gateway,{executorId:'never-finishes',timeoutMs:50});
 const first=await evaluator.evaluate(folder,{split:'train'});assert.equal(first.gatesPassed,false);assert.equal(first.outcomes[0].failureKind,'timeout');assert.match(first.outcomes[0].error,/timed out/);assert.deepEqual(evaluator.page(first.evidence),first.outcomes);
 const rollouts=gateway.ledger.rollouts;assert.deepEqual(await evaluator.evaluate(folder,{split:'train'}),first);assert.equal(gateway.ledger.rollouts,rollouts);
});

test('an unawaited failed iterateOn is drained by its eval worker instead of escaping as a worker error', async () => {
 const folder=Folder.fromFiles({'solve.nl':'---\nargs: {}\nreturns: number\n---\nReturn the computed number.'}).snapshot();
 const row={id:'unawaited-iteration',group:'unawaited-iteration',split:'train',args:[],expected:9};
 const badEval='function tryWithK(k: number): string[][] | null { const finalState = iterateOn((s: {found:boolean}) => s, {found:false}).until(s => s.found); if (finalState.found) return []; return null; } const result = tryWithK(2); return 7;';
 let calls=0;
 const driver=async()=>++calls===1 ? {calls:[['eval',{code:badEval}]]} : {calls:[['return_result',{status:'success',value:7}]]};
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'unawaited-iteration'},[row],driver,
   new UsageGateway({maxRollouts:2,maxModelCalls:4,maxProposals:0}),{executorId:'scripted'});
 const report=await evaluator.evaluate(folder,{split:'train'});
 assert.equal(report.quality,0,JSON.stringify(report.outcomes));
 assert.equal(report.outcomes[0].passed,false);
 assert.equal(report.outcomes[0].failureKind,undefined);
 assert.equal(report.outcomes[0].modelCalls,2);
 assert.equal(report.outcomes[0].value,7);
});

test('one response can compute exactly and finish; action traces stay training-only',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs:\n  value: number\nreturns: number\n---\nReturn value incremented by one.\n'}).snapshot();
 const driver=async()=>({calls:[['eval',{code:'return value+1;'}],['return_result',{status:'success'}]]});
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'one-response'},cases,driver,new UsageGateway(budget),{executorId:'one-response'});
 const training=await evaluator.evaluate(folder,{split:'train'});assert.equal(training.quality,1);assert.equal(training.modelCalls,2);
 assert.equal(training.outcomes[0].modelTrace[0].calls[0].name,'eval');assert.equal(training.outcomes[0].modelTrace[0].calls[1].name,'return_result');
 const validation=await evaluator.evaluate(folder,{split:'validation'});assert.equal(validation.quality,1);assert.equal(validation.modelCalls,2);assert.equal(validation.outcomes,undefined);assert.throws(()=>evaluator.page(validation.evidence),/unavailable/);
});

test('support outcomes retain content-free skill disclosure and helper-use events', async()=>{
 const folder=Folder.fromFiles({
  'solve.nl':'---\nargs:\n  value: number\nreturns: number\n---\nUse the exact-bookkeeping skill to increment value.\n',
  'solve/skills/exact-bookkeeping/SKILL.md':'---\nname: exact-bookkeeping\ndescription: Exact bookkeeping.\n---\nUse the helper for exact arithmetic.\n',
  'solve/skills/exact-bookkeeping/helpers/calc.ts':'export function sum(left:number,right:number):number{return left+right;}\n'
 }).snapshot();
 let turn=0;
 const driver=async()=>++turn===1?{calls:[['read_code',{name:'skills.exact-bookkeeping'}]]}:
  ++turn===3?{calls:[['read_code',{name:'skills.exact-bookkeeping.helpers.calc'}]]}:
  {calls:[['eval',{code:'return skills["exact-bookkeeping"].helpers.calc.sum(value,1);',finish:true}]]};
 const row={id:'skill-use',group:'skill-use',split:'train',args:[4],expected:5};
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'skill-evidence'},[row],driver,new UsageGateway(budget),{executorId:'skill-evidence'});
 const report=await evaluator.evaluate(folder,{split:'train'});
 assert.equal(report.quality,1);
 const outcome=report.outcomes[0];
 assert.deepEqual(outcome.skillUseTrace.map(event=>event.phase),['offered','body_read','helper_invoked']);
 assert.equal(outcome.modelTrace.at(-1).skillUse.at(-1).phase,'helper_invoked');
 assert.ok(outcome.skillUseTrace.every(event=>event.skill_revision && !('content' in event) && !('arguments' in event) && !('result' in event)));
 turn=0;
 const sealed=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'sealed-skill-evidence'},[{...row,split:'test'}],driver,new UsageGateway(budget),{executorId:'skill-evidence'});
 const held=(await sealed.confirmQuality(folder,folder,'sealed-skill-events')).selected;
 assert.equal(held.quality,1);
 assert.deepEqual(held.outcomes[0].skillUseTrace.map(event=>event.phase),['offered','body_read','helper_invoked']);
 assert.equal(held.outcomes[0].modelTrace,undefined);
 assert.equal(held.outcomes[0].args,undefined);
 assert.throws(()=>sealed.page(held.evidence),/unavailable/);
});

test('training feedback contains actual public service types without fixture implementation',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs: {}\nreturns: number\n---\nCount late shipments in shipments.page(1).\n'}).snapshot();
 const services={shipments:'type Shipment={status:"late"|"on_time"|"cancelled"}; const PRIVATE_FIXTURE_MARKER=42; export function page(n:number):Shipment[]{return [{status:"late"}];}'};
 const rows=['train','validation'].map(split=>({id:split,group:split,split,args:[],expected:1,services}));
 const driver=async()=>({calls:[['eval',{code:'return shipments.page(1).filter(row=>row.status==="late").length;'}],['return_result',{status:'success'}]]});
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'service-feedback'},rows,driver,new UsageGateway(budget),{executorId:'service-feedback'});
 const training=await evaluator.evaluate(folder,{split:'train'});assert.equal(training.quality,1);
 const declaration=evaluator.page(training.evidence)[0].serviceDeclarations.shipments;
 assert.match(declaration,/status.*"late"/s);assert.match(declaration,/page\(n: number\)/);assert.doesNotMatch(declaration,/PRIVATE_FIXTURE_MARKER|return \[/);
 const validation=await evaluator.evaluate(folder,{split:'validation'});assert.equal(validation.quality,1);assert.equal(validation.outcomes,undefined);assert.throws(()=>evaluator.page(validation.evidence),/unavailable/);
 const {EVALUATOR_DECLARATION}=await import('../dist/improvement/services.js');assert.match(EVALUATOR_DECLARATION,/modelCalls\?:number/);assert.match(EVALUATOR_DECLARATION,/serviceDeclarations\?/);
});

test('authored training evidence omits volatile skill telemetry while host evidence keeps it',async()=>{
 const folder=baseline().snapshot();
 const rawEvents=[{kind:'skill_use',phase:'offered',skill_name:'calculator',skill_revision:'rev-a',elapsed_ms:937,seq:42,version:'reduction-trace/1',observed_at:'2026-10-04T06:35:24.820Z',invocation_id:'case-run/1',interpretation:'listed_in_invocation_opening_not_awareness'}];
 const rawModelTrace=[{calls:[{name:'read_code'}],observation:'helper declaration',skillUse:[...rawEvents]}];
 const executeCase=Object.assign(async()=>({value:2,modelCalls:1,skillUseTrace:rawEvents,modelTrace:rawModelTrace}),{identity:'volatile-skill-telemetry',evaluationLevel:1});
 const evaluator=new SourceEvaluator(contract,[{id:'train-telemetry',group:'train-telemetry',split:'train',args:[1],expected:2}],async()=>({calls:[]}),new UsageGateway(budget),{executorId:'telemetry',executeCase});
 const report=await evaluator.evaluate(folder,{split:'train'});
 for(const outcome of [...report.outcomes,...evaluator.page(report.evidence)]){
   assert.deepEqual(outcome.skillUseTrace,[{kind:'skill_use',phase:'offered',skill_name:'calculator',skill_revision:'rev-a',interpretation:'listed_in_invocation_opening_not_awareness'}]);
   assert.deepEqual(outcome.modelTrace[0].skillUse,outcome.skillUseTrace);
   assert.equal(outcome.modelTrace[0].observation,'helper declaration');
 }
 assert.equal(rawEvents[0].observed_at,'2026-10-04T06:35:24.820Z');
 assert.equal(rawEvents[0].invocation_id,'case-run/1');
 assert.equal(rawEvents[0].elapsed_ms,937);
 assert.equal(rawEvents[0].seq,42);
});

test('a failed computation prevents finishing an older staged result in the same response',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs:\n  value: number\nreturns: number\n---\nReturn value incremented by one.\n'}).snapshot();
 const turns=new Map();
 const driver=async request=>{
  const id=request.invocation_id,turn=(turns.get(id)??0)+1;turns.set(id,turn);
  if(turn===1)return {calls:[['eval',{code:'return value;'}]]};
  if(turn===2)return {calls:[['eval',{code:'throw new Error("computation failed");'}],['return_result',{status:'success'}]]};
  return {calls:[['eval',{code:'return value+1;'}],['return_result',{status:'success'}]]};
 };
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'batch-repair'},cases,driver,new UsageGateway(budget),{executorId:'batch-repair'});
 const training=await evaluator.evaluate(folder,{split:'train'});
 assert.equal(training.quality,1);assert.equal(training.modelCalls,6);
});

 test('native lifecycle combines diagnosis and editing with ordinary capabilities',async()=>{
 const model=scriptedModel(stagedImprover({edit:'await folder.file("main.ts").writeText("export function solve(value: number): number {return value+1;}");return {summary:"increment",preserves:["number contract"]};'}));
 const result=await improveProgram({folder:baseline(),contract,cases,policy:{maxExperiments:3,maxPopulation:3,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:async(request,signal)=>{const turn=await model.driver(request,signal);for(const [name,args]of turn.calls??[])if(name==='eval')args.finish=true;return turn;},executor:()=>{throw Error('no inference');},executorId:'exact',budget:{...budget,maxModelCalls:60}});
 assert.equal(result.disposition,'improved',result.error);assert.equal(result.state.iteration,1);assert.equal(result.state.history[0].accepted,true);assert.equal(result.state.history[0].selected,true);assert.equal(result.validation.quality,1);assert.equal(result.ledger.roles.reflection.modelCalls,3);
 });

test('declared allocation permits more than 24 requests across finite native experiments',async()=>{
 const {modelTurnsSoFar}=await import('../dist/native/agent.js');
 const {STAGES,DIAGNOSE,HYPOTHESIZE}=await import('./support/improver.mjs');
 // Each stage inspects for two turns before it finishes, so one experiment is nine requests and three are twenty-seven.
 const answers={[STAGES.diagnose]:DIAGNOSE,[STAGES.hypothesize]:HYPOTHESIZE};
 let edits=0;
 const driver=async({messages})=>{
  const opening=String(messages[1].content);
  const stage=[STAGES.diagnose,STAGES.hypothesize,STAGES.edit].find(phrase=>opening.includes(phrase));
  const turn=modelTurnsSoFar(messages);
  if(turn<2)return {calls:[['eval',{code:'1+1',finish:false}]],completion_tokens:1,prompt_tokens:1};
  const code=stage===STAGES.edit?'await folder.file("main.ts").writeText("export function solve(value: number): number {return value+'+(edits++ +2)+';}");return {summary:"delta",preserves:["number contract"]};':answers[stage];
  return {calls:[['eval',{code,finish:true}]],completion_tokens:1,prompt_tokens:1};
 };
 const result=await improveProgram({folder:baseline(),contract,cases,policy:{maxExperiments:3,maxPopulation:3,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:driver,executor:()=>{throw Error('no inference');},executorId:'exact',budget:{...budget,maxModelCalls:60}});
 assert.equal(result.state.iteration,3,result.error);assert.equal(result.state.done,true);assert.equal(result.state.stopReason,'Declared experiments completed.');
 assert.equal(result.ledger.roles.reflection.modelCalls,27);assert.ok(result.ledger.roles.reflection.modelCalls>24);
});

test('the next experiment sees the rejected source and training trace without validation answers',async()=>{
 let edits=0;
 const model=scriptedModel(stagedImprover({
  diagnose:'if(request.lastExperiment){const previous=JSON.parse(JSON.stringify(request.lastExperiment));if(!previous.sourceFiles[0].text.includes("value+2")||previous.training[0].passed!==false)throw Error("rejected evidence lost");if("expected" in previous.validation)throw Error("validation answer leaked");if(!request.brief.includes("Previous candidate main.ts"))throw Error("card lost the candidate");}return {observations:[],pattern:"scripted diagnosis"};',
  edit:()=>{edits++;return 'await folder.file("main.ts").writeText("export function solve(value:number):number{return value+'+(edits===1?2:1)+';}");return {summary:"test delta",preserves:["number contract"]};';}}));
 const result=await improveProgram({folder:baseline(),contract,cases,policy:{maxExperiments:3,maxPopulation:3,strategy:'adaptive',mode:'structural',goal:'increment',allowedFiles:['main.ts']},improver:async(request,signal)=>{const turn=await model.driver(request,signal);for(const [name,args]of turn.calls??[])if(name==='eval')args.finish=true;return turn;},executor:()=>{throw Error('no inference');},executorId:'exact',budget:{...budget,maxModelCalls:60}});
 assert.equal(result.disposition,'improved',result.error);assert.equal(edits,2);assert.deepEqual(result.state.history.map(row=>row.accepted),[false,true]);assert.deepEqual(result.state.history.map(row=>row.disposition),['rejected','accepted']);assert.equal(result.ledger.roles.reflection.modelCalls,6);assert.equal(result.state.lastExperiment.validation.quality,1);
});

test('cost search continues after a gain and the editor stops when no opportunity remains',async()=>{
 let edits=0;
 const model=scriptedModel(stagedImprover({edit:()=>{edits++;return 'const calls=Number(/model requests (\\d+)/.exec(request.brief)[1]);if(calls>1)await folder.file("main.ts").writeText("export function solve(value:number):number{return value+1;} //"+(calls===5?"cost3":"cost1"));return {summary:"lower measured cost",preserves:["number contract"]};';}}));
 const executeCase=Object.assign(async(folder,row)=>{const text=await folder.readText('main.ts');return {value:row.expected,modelCalls:text.includes('cost1')?1:text.includes('cost3')?3:5};},{identity:'deterministic-cost-fixture',evaluationLevel:1});
 const result=await improveProgram({folder:Folder.fromFiles({'main.ts':'export function solve(value:number):number{return value+1;}'}),contract,cases:cases.filter(row=>row.id.endsWith('1')),policy:{maxExperiments:4,maxPopulation:4,strategy:'adaptive',mode:'structural',objective:'model-calls',goal:'reduce requests',allowedFiles:['main.ts']},executeCase,improver:async(request,signal)=>{const turn=await model.driver(request,signal);for(const [name,args]of turn.calls??[])if(name==='eval')args.finish=true;return turn;},executor:()=>{throw Error('no inference');},executorId:'exact-cost',budget:{...budget,maxModelCalls:60}});
 assert.equal(result.disposition,'transformed',result.error);assert.equal(edits,2);assert.deepEqual(result.state.history.map(row=>row.accepted),[true,true,false]);assert.equal(result.state.history[2].disposition,'no-opportunity');assert.equal(result.validation.modelCalls,1);assert.equal(result.state.stopReason,'No further evidenced change.');
});

test('training traces pair each action with its own outcome, including atomic terminal actions',async()=>{
 const folder=Folder.fromFiles({'solve.nl':'---\nargs: {value: number}\nreturns: number\n---\nReturn value incremented by one.'}).snapshot(),turns=new Map();
 const driver=async request=>{const turn=(turns.get(request.invocation_id)??0)+1;turns.set(request.invocation_id,turn);return {calls:[['eval',{code:turn===1?'throw Error("OBSERVED_ACTION_FAILURE");':'return value+1;',finish:turn!==1}]]};};
 const evaluator=new SourceEvaluator({entry:'solve.nl',exportName:'default',programId:'causal-trace'},[cases[0]],driver,new UsageGateway(budget),{executorId:'causal-trace'});
 const report=await evaluator.evaluate(folder,{split:'train'});assert.equal(report.quality,1);
 const trace=report.outcomes[0].modelTrace;assert.equal(trace.length,2);assert.match(trace[0].observation,/OBSERVED_ACTION_FAILURE/);assert.doesNotMatch(trace[1].observation,/OBSERVED_ACTION_FAILURE/);assert.match(trace[1].observation,/eval.*completed.*2/s);assert.equal(trace[1].calls[0].arguments.finish,true);
});
