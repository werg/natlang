import { dirname } from 'node:path';
import { fingerprint } from '../adaptation/identity.js';
import type { ExecutorIdentity } from '../adaptation/types.js';
import {
  formatStageADemonstrations,
  whichScopesCrisp,
  type ExperienceScope,
  type RetrievedExperience,
  type ScopeSelectionContext,
} from '../memory/experience-kb.js';
import type { DecisionRequest, DecisionScores, ModelTurn, ModelTurnRequest } from '../protocol/model.js';
import { wrapDriver } from '../runtime/driver.js';
import type { ModelDriver } from '../runtime/runtime.js';
import {
  verifyCrispCandidate,
  wrapCrispFastPath,
  type CrispFastPathFn,
  type CrispTraceCase,
  type CrispVerificationReport,
} from '../tune/crisp-promote.js';
import {
  calibrateTemperature,
  COMPILED_DECISION_SCHEMA,
  scoreCompiledDecision,
  type CompiledDecisionArtifact,
  type DecisionCalibrationSample,
} from '../tune/decision-compile.js';
import { tuneProgram, type TuneOptions, type TuneReport } from '../tune/pipeline.js';
import { readRelease, releaseFile } from '../adaptation/weights/release.js';
import type { TeachingMethod, TeachingStudent } from './teaching.js';

export type MemoryProbeMethodOptions = {
  baseStudent: ModelDriver;
  baseIdentity: ExecutorIdentity;
  identity?: string;
  scopeContext?: ScopeSelectionContext;
  /** Optional external scoped KB retriever (e.g. ScopedExperienceKB bridge); falls back to session corrections + causal boundary cases. */
  retrieve?: (args: {
    objective: string;
    scopes: readonly ExperienceScope[];
    signal?: AbortSignal;
  }) => Promise<readonly RetrievedExperience[]>;
  maxChars?: number;
};

/**
 * Reversible Stage-A scoped experience memory probe (`experience-kb.ts` bridge).
 *
 * Designed as a cheap diagnostic probe before fitting weights:
 * - If injecting retrieved verified lessons solves a failing component, the capability is reachable
 *   and should next be absorbed/compressed down the cost ladder (instructions, soft prompt, LoRA, crisp).
 * - If even clear in-context contrastive lessons fail, escalate to structural refactoring instead of weight fitting.
 */
export function createMemoryProbeMethod(options: MemoryProbeMethodOptions): TeachingMethod {
  const maxChars = options.maxChars ?? 4000;
  return {
    identity: options.identity ?? 'natlang.method.memory-probe/v1',
    interventionKind: 'memory-probe',
    async fit(data): Promise<TeachingStudent> {
      const scopes = whichScopesCrisp(options.scopeContext ?? {});
      const retrieved: RetrievedExperience[] = options.retrieve
        ? [...(await options.retrieve({ objective: data.objective, scopes, signal: data.signal }))]
        : [];

      // Synthesize Stage-A verified lessons from verified corrections and causal boundary unit cases.
      for (let i = 0; i < data.corrections.length; i++) {
        const c = data.corrections[i]!;
        retrieved.push({
          recordId: `corr:${c.caseId}:${c.turn}`,
          scope: scopes[scopes.length - 1] ?? 'natlang:global',
          kind: 'repair',
          text: `Case ${c.caseId} turn ${c.turn}: verified teacher reply = ${JSON.stringify(c.reply.text || c.reply.calls || '')}`,
          taskIds: [c.caseId],
          similarity: 1.0,
          weight: 1.0,
        });
      }
      if (data.causal) {
        for (const bc of data.causal.boundaryUnitCases.slice(0, 8)) {
          retrieved.push({
            recordId: `boundary:${bc.caseId}:${bc.component}`,
            scope: `fn:${bc.component}`,
            kind: 'repair',
            text: `Component ${bc.component} on ${JSON.stringify(bc.inputs)}: prefer ${JSON.stringify(bc.teacherOutput)}`,
            taskIds: [bc.caseId],
            similarity: 1.0,
            weight: bc.brokeTask ? 1.0 : 0.7,
          });
        }
      }

      const addendum = formatStageADemonstrations(retrieved, maxChars);
      const digest = fingerprint({ method: 'memory-probe', addendum, count: retrieved.length });
      const driver = wrapDriver(options.baseStudent, {
        turn: async (request: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
          if (!addendum) return options.baseStudent(request, signal);
          const nextReq: ModelTurnRequest = {
            ...request,
            messages: [
              { role: 'system', content: addendum },
              ...request.messages,
            ],
          };
          return options.baseStudent(nextReq, signal);
        },
      });
      return {
        driver,
        identity: {
          id: `${options.baseIdentity.id}+memory-probe:${digest.slice(0, 12)}`,
          configuration: { ...options.baseIdentity.configuration, memoryProbeDigest: digest, memoryItems: retrieved.length },
        },
        meta: {
          probeItems: retrieved.length,
          probeChars: addendum.length,
          scopes,
          diagnosticRule: 'if-solved-absorb-down-ladder-else-refactor-structure',
        },
      };
    },
  };
}

export type NativeTuneMethodOptions = {
  identity?: string;
  interventionKind?: 'soft-prompt' | 'adapter';
  tuneOptions: TuneOptions;
  /** Optional override runner for tests or custom native trainer hooks (defaults to `tune` from `tune/pipeline.ts`). */
  runTune?: (opts: TuneOptions) => Promise<TuneReport>;
};

/**
 * Bridges `ts-host/src/tune/pipeline.ts` (hierarchical LoRA / soft-prompt / incremental native tuning)
 * directly into `teach()` and `adapt()` as a first-class fitting method with release-digest identity binding.
 */
export function createNativeTuneMethod(options: NativeTuneMethodOptions): TeachingMethod {
  const kind = options.interventionKind ?? 'adapter';
  return {
    identity: options.identity ?? `natlang.method.native-tune.${kind}/v1`,
    interventionKind: kind,
    async fit(): Promise<TeachingStudent> {
      const report = await (options.runTune ?? tuneProgram)({ ...options.tuneOptions, activate: false });
      if (!report.release || report.activated || report.reason || !report.validation) {
        throw new Error(`Native tune did not produce a release (${report.reason ?? 'unknown reason'}).`);
      }
      const manifest = readRelease(options.tuneOptions.root, report.release);
      const directory = dirname(releaseFile(options.tuneOptions.root, report.release));
      const served = await options.tuneOptions.serve({
        manifest,
        directory,
      });
      return {
        driver: served.driver,
        weights: { manifest, available: served.loaded, nativeState: !!served.nativeState, executor: options.tuneOptions.student.base },
        identity: {
          id: `${options.tuneOptions.student.name}+tune:${report.release.slice(0, 16)}`,
          configuration: {
            backend: report.backend,
            release: report.release,
            build: report.build ?? 'full',
            loadedAdapters: [...served.loaded].sort(),
          },
        },
        close: () => served.close(),
        meta: {
          release: report.release,
          activated: report.activated,
          build: report.build ?? 'full',
          totalMs: report.totalMs,
          timings: report.timings,
        },
      };
    },
  };
}

export type DecisionCompileMethodOptions = {
  baseStudent: ModelDriver;
  baseIdentity: ExecutorIdentity;
  siteId: string;
  labels: readonly string[];
  calibrationSamples: readonly DecisionCalibrationSample[];
  fastThreshold?: number;
  riskThresholds?: Readonly<Record<string, number>>;
  /** Optional fallback driver (e.g. teacher or CoT student) when a compiled decision does not settle locally. */
  fallbackDriver?: ModelDriver;
  identity?: string;
};

/**
 * Bridges `ts-host/src/tune/decision-compile.ts` into the Solve-Absorb-Compress ladder.
 * Calibrates temperature on dev samples and settles confident finite decisions in a single pass,
 * falling back seamlessly when confidence falls below `fastThreshold` or hits a `riskThresholds` floor.
 */
export function createDecisionCompileMethod(options: DecisionCompileMethodOptions): TeachingMethod {
  const fastThreshold = options.fastThreshold ?? 0.85;
  return {
    identity: options.identity ?? `natlang.method.decision-compile:${options.siteId}/v1`,
    interventionKind: 'decision-compile',
    async fit(): Promise<TeachingStudent> {
      if (!options.baseStudent.decide) {
        throw new Error('Decision compilation requires a student driver that supports scored decisions (.decide).');
      }
      const cal = calibrateTemperature(options.calibrationSamples);
      const artifact: CompiledDecisionArtifact = {
        schema: COMPILED_DECISION_SCHEMA,
        siteId: options.siteId,
        labels: [...options.labels],
        temperature: cal.temperature,
        fastThreshold,
        ...(options.riskThresholds ? { riskThresholds: options.riskThresholds } : {}),
        devMetrics: {
          nllBefore: cal.nllBefore,
          nllAfter: cal.nllAfter,
          eceBefore: cal.eceBefore,
          eceAfter: cal.eceAfter,
          sampleCount: options.calibrationSamples.length,
        },
      };
      const digest = fingerprint(artifact);
      const metrics = { fastPathSettled: 0, fallbackTriggered: 0 };
      const fallbackDecide = options.fallbackDriver?.decide?.bind(options.fallbackDriver);

      const driver = wrapDriver(options.baseStudent, {
        decide: (inner) => async (request: DecisionRequest, signal?: AbortSignal): Promise<DecisionScores> => {
          const raw = await inner(request, signal);
          if (raw.log_probs.length === artifact.labels.length) {
            const settlement = scoreCompiledDecision(artifact, raw.log_probs);
            if (settlement.settled) {
              metrics.fastPathSettled++;
              return {
                ...raw,
                log_probs: raw.log_probs.map((s) => s / artifact.temperature),
              };
            }
            metrics.fallbackTriggered++;
            if (fallbackDecide) {
              return fallbackDecide(request, signal);
            }
          }
          return raw;
        },
      });
      return {
        driver,
        identity: {
          id: `${options.baseIdentity.id}+decision-compile:${digest.slice(0, 12)}`,
          configuration: {
            ...options.baseIdentity.configuration,
            compiledDecisionDigest: digest,
            temperature: Number(cal.temperature.toFixed(4)),
            fastThreshold,
          },
        },
        meta: {
          artifact,
          metrics,
        },
      };
    },
  };
}

export type CrispPromoteMethodOptions<A extends unknown[] = [string], R = string> = {
  baseStudent: ModelDriver;
  baseIdentity: ExecutorIdentity;
  /** Candidate guarded crisp fast-path `{ hit: true, value } | { hit: false }`. */
  crispFn: CrispFastPathFn<A, R>;
  /** Disjoint dev + confirmation trace partitions for strict 0-FP promotion verification. */
  partitions: {
    dev: readonly CrispTraceCase<A, R>[];
    confirmation: readonly CrispTraceCase<A, R>[];
  };
  /** Extract crisp function arguments from an incoming ModelTurnRequest so crisp hits bypass the model cleanly. */
  extractArgs: (request: ModelTurnRequest) => A | null;
  /** Serialize a crisp hit value back into a ModelTurn reply (defaults to JSON.stringify). */
  formatReply?: (value: R) => ModelTurn;
  minCoverage?: number;
  ensures?: (value: R, args: A) => boolean | Promise<boolean>;
  identity?: string;
};

/**
 * Bridges `ts-host/src/tune/crisp-promote.ts` into the Solve-Absorb-Compress ladder.
 * Enforces the strict 0-FP rule across disjoint dev and confirmation partitions before wrapping
 * the local student so crisp hits execute deterministically at zero model cost while misses fall back cleanly.
 */
export function createCrispPromoteMethod<A extends unknown[] = [string], R = string>(
  options: CrispPromoteMethodOptions<A, R>,
): TeachingMethod {
  return {
    identity: options.identity ?? 'natlang.method.crisp-promote/v1',
    interventionKind: 'crisp-promote',
    async fit(): Promise<TeachingStudent> {
      const report: CrispVerificationReport = await verifyCrispCandidate(
        options.crispFn,
        options.partitions,
        { minCoverage: options.minCoverage, ensures: options.ensures },
      );
      if (!report.promoted) {
        throw new Error(`Crisp fast-path rejected by 0-FP verifier: ${report.reason}`);
      }
      const wrapped = wrapCrispFastPath(
        options.crispFn,
        async (..._args: A): Promise<R> => {
          throw new Error('__crisp_miss_sentinel__');
        },
        { ensures: options.ensures },
      );
      const formatReply =
        options.formatReply ??
        ((value: R): ModelTurn => ({
          text: typeof value === 'string' ? value : JSON.stringify(value),
          calls: [],
        }));
      const digest = fingerprint({ method: 'crisp-promote', report });

      const driver = wrapDriver(options.baseStudent, {
        turn: async (request: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
          const args = options.extractArgs(request);
          if (args !== null) {
            try {
              const val = await wrapped.call(...args);
              return formatReply(val);
            } catch (err) {
              if (!(err instanceof Error) || err.message !== '__crisp_miss_sentinel__') {
                // Fall back to neural student on unexpected error
              }
            }
          }
          return options.baseStudent(request, signal);
        },
      });

      return {
        driver,
        identity: {
          id: `${options.baseIdentity.id}+crisp:${digest.slice(0, 12)}`,
          configuration: {
            ...options.baseIdentity.configuration,
            crispDigest: digest,
            devCoverage: report.dev.coverage,
            confirmationCoverage: report.confirmation.coverage,
          },
        },
        meta: {
          verification: report,
          runtimeMetrics: wrapped.metrics,
        },
      };
    },
  };
}

export type StructuralRefactorMethodOptions = {
  identity?: string;
  /** Executes a structural program refactor (splitting functions, tightening types, offloading exact logic to TS) and returns a live student driver for the refactored program. */
  refactor: TeachingMethod['fit'];
};

/**
 * First-class structural refactoring rung on the adaptation ladder.
 * Allows program/type/decomposition changes to be evaluated, screened, and compared on the exact
 * same Pareto frontier ledger as memory probes, instruction edits, adapters, and crisp fast-paths.
 */
export function createStructuralRefactorMethod(options: StructuralRefactorMethodOptions): TeachingMethod {
  return {
    identity: options.identity ?? 'natlang.method.structural-refactor/v1',
    interventionKind: 'structural',
    fit: options.refactor,
  };
}

/**
 * Convenience builder that wires any subset of the unified Solve-Absorb-Compress silos into a
 * `methods` map ready for `teach()` or `adapt()`.
 */
export function createBuiltInTeachingMethods(config: {
  memoryProbe?: MemoryProbeMethodOptions;
  nativeTune?: NativeTuneMethodOptions;
  decisionCompile?: DecisionCompileMethodOptions;
  crispPromote?: CrispPromoteMethodOptions<any, any>;
  structuralRefactor?: StructuralRefactorMethodOptions;
}): Record<string, TeachingMethod> {
  const out: Record<string, TeachingMethod> = {};
  if (config.memoryProbe) out['memory-probe'] = createMemoryProbeMethod(config.memoryProbe);
  if (config.structuralRefactor) out['structural-refactor'] = createStructuralRefactorMethod(config.structuralRefactor);
  if (config.nativeTune) out['native-tune'] = createNativeTuneMethod(config.nativeTune);
  if (config.decisionCompile) out['decision-compile'] = createDecisionCompileMethod(config.decisionCompile);
  if (config.crispPromote) out['crisp-promote'] = createCrispPromoteMethod(config.crispPromote);
  return out;
}
