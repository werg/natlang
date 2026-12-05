/** A top-level, finite meta-evaluation adapter. It executes a frozen improver with one lower evaluation level. */
import {Folder} from '../native/scoped-fs.js';
import {fingerprint} from '../adaptation/identity.js';
import {decisionModelConfig,type DecisionModel,type ModelDriver} from '../runtime/runtime.js';
import {improveProgram,type ImprovementPolicy} from './program.js';
import {sourceFiles,type SourceCaseExecution} from './host.js';
import type {ImprovementCase,ProgramContract} from './types.js';
export type ImproverCase = {id:string;files:Record<string,string>;contract:ProgramContract;cases:ImprovementCase[];policy:ImprovementPolicy};
export function improverExecution(cases:readonly ImproverCase[],models:{improver:ModelDriver;executor:ModelDriver;improverId:string;executorId:string},options:{signal?:AbortSignal;executorTimeoutMs?:number;decisionModel?:DecisionModel}={}):SourceCaseExecution {
  const frozen=structuredClone(cases);
  const decision=options.decisionModel===undefined?undefined:decisionModelConfig(options.decisionModel, { requireIdentity: true });
  const decisionSettings=decision&&(({driver:_driver,...settings})=>settings)(decision);
  const execute:SourceCaseExecution=Object.assign(async(source:import('../native/scoped-fs.js').FolderSnapshot,row:ImprovementCase,seed:number,gateway:import('../evaluation/usage.js').UsageGateway)=>{
    const target=frozen.find(target=>target.id===row.id);if(!target)throw new Error('foreign meta-evaluation case');
    const beforeCalls=gateway.ledger.usage.modelCalls;
    const result=await improveProgram({folder:Folder.fromFiles(target.files),contract:target.contract,cases:target.cases,policy:target.policy,
      improver:models.improver,executor:models.executor,executorId:models.executorId,decisionModel:decision,improverSource:source,evaluationLevel:1,
      gateway,budget:gateway.limits,signal:options.signal,executorTimeoutMs:options.executorTimeoutMs,seed});
    const checked=await result.evaluator.check(result.folder);
    const completed=result.validation!==null && result.state.done;
    // Inner validation chooses a candidate; a separate locked inner suite grades the frozen improver.
    const heldout=completed ? await result.evaluator.confirm(result.folder,{source:result.folder.digest,experiment:fingerprint({improver:source.digest,target:target.id,seed})}) : undefined;
    const quality=completed && checked.valid && heldout?.gatesPassed && heldout.quality===1 ? 1 : 0;
    return {modelCalls:gateway.ledger.usage.modelCalls-beforeCalls,
      value:{source:result.folder.digest,files:sourceFiles(result.folder),quality,disposition:result.disposition,
        diagnostics:{done:result.state.done,stopReason:result.state.stopReason,...(result.error!==undefined?{error:result.error}:{}),history:result.state.history,...((result.state as unknown as {lastExperiment?:unknown}).lastExperiment!==undefined?{training:(result.state as unknown as {lastExperiment?:unknown}).lastExperiment}:{})}},
      score:{quality,gates:{contract:checked.valid,completed}}};
  },{evaluationLevel:2 as const,identity:fingerprint({cases:frozen,improver:models.improverId,executor:models.executorId,decisionModel:decisionSettings??null,level:2,diagnosticsVersion:3,executorTimeoutMs:options.executorTimeoutMs??120000})});
  return execute;
}
