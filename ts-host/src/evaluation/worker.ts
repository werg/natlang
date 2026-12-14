import { createNatlangRuntime } from '../platform/node.js';
import { currentFrame, runInFrame } from '../runtime/context.js';
import { episodeCallStoreRoot } from '../runtime/episode-call-store.js';
import { Worker } from 'node:worker_threads';
import type { AdaptationArtifact, ExecutorIdentity, ProgramDescriptor } from '../adaptation/types.js';
import { decisionModelConfig, type ModelDriver, type ModelConfig, type NatlangRuntimeOptions } from '../runtime/runtime.js';
import type { DecisionRequest, DecisionScores, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import type { DriverCall } from '../runtime/driver.js';
import type { EvaluationCase, EvaluationResult, FixtureEntryBinding } from './types.js';
import { UsageGateway, type ModelRole } from './usage.js';
import { decisionDeclined, decisionUsage } from '../native/decision.js';
export type WorkerInput = { captureBoundaries?: boolean; weights?: import('./types.js').EvaluationWeights; moduleURL: string; compiledEntry: string; testCase: EvaluationCase; program: ProgramDescriptor;
  artifact: AdaptationArtifact | null; seed: number; replicate: number; id: string; preflight?: boolean;
  programRoot?: string;
  capture?: 'generated-only' | boolean; executorIdentity?: ExecutorIdentity;
  fixtureEntry?: FixtureEntryBinding;
  calls?: false;
  /** Set by `runWorker`: the executor driver scores decision readouts, so the worker's driver does too (model/driver.ts `remoteDriver`). */
  decisions?: boolean;
  /** Set by `runWorker`: the executor driver continues cut-off replies, so the worker's driver does too. */
  continuesReplies?: boolean;
  /** Serializable settings of the separate decision backend; its driver stays in the coordinator. */
  decisionModel?: Omit<ModelConfig, 'driver'> & { scoresReplies: boolean; continuesReplies: boolean; images: boolean } };
export function runWorker(input: WorkerInput, driver: ModelDriver, gateway: UsageGateway,
  signal?: AbortSignal, timeoutMs = 120000, judge?: ModelDriver, decisionModel?: NatlangRuntimeOptions['decisionModel'],
  trainingTurn?: import('./types.js').EvaluateOptions['trainingTurn'],
  componentRouting?: import('./types.js').EvaluateOptions['componentRouting'],
  routingHasDecisions?: boolean): Promise<EvaluationResult> {
  const decision = decisionModel === undefined ? undefined : decisionModelConfig(decisionModel, { requireIdentity: true });
  const decisionSettings = decision && (({ driver: _driver, ...settings }) => settings)(decision);
  return new Promise((resolve, reject) => {
    const lifetime = new AbortController();
    const requestSignal = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal;
    const worker = new Worker(new URL('./worker-entry.js', import.meta.url), { workerData: { ...input, episodeCallStore: episodeCallStoreRoot(),
      decisions: typeof driver.decide === 'function' || routingHasDecisions === true,
      continuesReplies: driver.continuesReplies === true,
      ...(decision ? { decisionModel: { ...decisionSettings, scoresReplies: typeof decision.driver.decide === 'function',
        continuesReplies: decision.driver.continuesReplies === true, images: decision.driver.images === true || decision.driver.supportsImages === true } } : {}) } });
    // The serving driver runs in the coordinator. Re-establish the callee's resolved
    // stack in its async context, isolated from other calls and judge/teacher roles.
    const weighted = input.weights ? createNatlangRuntime({ model: {driver}, calls: false, signal:requestSignal }) : null;
    let result: EvaluationResult | undefined, finished = false, transportError: Error | undefined;
    const usage = { modelCalls: 0, inputTokens: 0 as number | null, outputTokens: 0 as number | null, cost: gateway.limits.pricing ? 0 as number | null : null, scoringRequests: 0 as number | null };
    const fail = (error: Error) => { if (finished) return; finished = true; lifetime.abort(error); cleanup(); void worker.terminate(); reject(error); };
    const onAbort = () => { worker.postMessage({ type: 'cancel' }); fail(signal?.reason instanceof Error ? signal.reason : new Error('evaluation cancelled')); };
    const timer = setTimeout(() => fail(new Error('evaluation worker timed out')), timeoutMs);
    const cleanup = () => { weighted?.close(); clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
    signal?.addEventListener('abort', onAbort, { once: true }); if (signal?.aborted) { onAbort(); return; }
    worker.on('message', async message => {
      if (message.type === 'request') {
        const call = message.call as DriverCall;
        const routeMeta = {
          caseId: input.testCase.id,
          component: typeof message.component === 'string' ? message.component : null,
          callId: typeof message.callId === 'string' ? message.callId : null,
          kind: call.kind,
        } as const;
        try {
          const intervention = trainingTurn && input.testCase.split === 'train' && message.role === 'executor' && call.kind === 'turn'
            ? trainingTurn(input.testCase.id, structuredClone(call.request), routeMeta) : undefined;
          if (intervention && 'replay' in intervention) {
            worker.postMessage({ type: 'response', id: message.id, value: intervention.replay });
            return;
          }
          const routed = !intervention && componentRouting && input.testCase.split === 'train' && message.role === 'executor'
            ? componentRouting(routeMeta) : undefined;
          const role: ModelRole = intervention
            ? 'reflection'
            : routed?.role
              ? routed.role
              : message.role === 'judge'
                ? 'judge'
                : message.role === 'decision'
                  ? 'decision'
                  : 'executor';
          const selectedDriver = intervention
            ? intervention.teacher
            : routed
              ? routed.driver
              : role === 'judge'
                ? judge
                : role === 'decision'
                  ? decision?.driver
                  : driver;
          if (!selectedDriver) throw new Error('fixture requested ' + role + ' but no corresponding model is configured');
          const before = gateway.ledger.usage.modelCalls;
          const scorer = call.kind === 'decision' ? selectedDriver.decide : undefined;
          if (call.kind === 'decision' && !scorer) throw new Error('worker requested a decision readout from a driver that cannot score replies');
          const dispatch = (): Promise<ModelTurn | DecisionScores> => scorer ? gateway.score(scorer, call.request as DecisionRequest, requestSignal, role)
            : gateway.request(selectedDriver, call.request as ModelTurnRequest, requestSignal, role);
          const response = weighted && role === 'executor' && message.weights
            ? weighted.run(() => runInFrame({ ...currentFrame()!, weights: message.weights }, dispatch), {traceParent:false})
            : dispatch();
          if (gateway.ledger.usage.modelCalls > before) usage.modelCalls++;
          const value = await response;
          // Logical calls and measured physical scoring work are separate; absent evidence stays unknown.
          const scoredUsage = scorer ? decisionUsage(value as DecisionScores) : undefined;
          const reported = scoredUsage ?? value as ModelTurn;
          if (scoredUsage) usage.scoringRequests = scoredUsage.scoringRequests === undefined || usage.scoringRequests === null ? null :
            usage.scoringRequests + scoredUsage.scoringRequests;
          if (reported.prompt_tokens === undefined) usage.inputTokens = null; else if (usage.inputTokens !== null) usage.inputTokens += reported.prompt_tokens;
          if (reported.completion_tokens === undefined) usage.outputTokens = null; else if (usage.outputTokens !== null) usage.outputTokens += reported.completion_tokens;
          const pricing = gateway.limits.pricing;
          if (!pricing || reported.prompt_tokens === undefined || reported.completion_tokens === undefined) usage.cost = null;
          else if (usage.cost !== null) usage.cost += (reported.prompt_tokens * pricing.inputPerMillion + reported.completion_tokens * pricing.outputPerMillion) / 1_000_000;
          if (!finished) worker.postMessage({ type: 'response', id: message.id, value });
        } catch (error) {
          const failure = error instanceof Error ? error : new Error(String(error));
          // A backend that declines before scoring is a failed decision, not a billed request or transport failure.
          if (decisionDeclined(failure)) usage.modelCalls--; else { transportError = failure; if (call.kind === 'decision') usage.scoringRequests = null; }
          if (!finished) worker.postMessage({ type: 'response', id: message.id, error: failure.message });
        }
      } else if (message.type === 'result') result = message.result;
      else if (message.type === 'error') fail(transportError ?? new Error(message.error));
      else if (message.type === 'disposed') {
        if (transportError) { fail(transportError); return; }
        if (!result) { fail(new Error('worker disposed without evaluation result')); return; }
        if (finished) return; finished = true; cleanup(); void worker.terminate();
        result.usage = usage; resolve(result);
      }
    });
    worker.on('error', fail); worker.on('exit', code => { if (!finished) fail(new Error('evaluation worker exited before disposal: ' + code)); });
  });
}
