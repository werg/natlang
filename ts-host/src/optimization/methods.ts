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
import { wrapDecisionScorer, wrapDriver } from '../runtime/driver.js';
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
import {
  wrapDriverWithPackageMoERouting,
  type PackageAdapterEntry,
  type PackageMoERoute,
  type SoftPromptConfig,
} from '../calls/moe-routing.js';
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
  /** Optional site resolver for per-function (`fn:<siteId>`) Stage-A lesson filtering in multi-file apps. */
  resolveSiteId?: (request: ModelTurnRequest) => string | null;
  /** Optional Stage-C handoff hook to absorb verified Stage-A lessons into ScopedExperienceKB. */
  absorbToKB?: (entries: readonly RetrievedExperience[]) => Promise<void>;
  maxChars?: number;
};

/** Inject a Stage-A system addendum cleanly without breaking single-system chat templates or `cache_messages`. */
export function injectSystemAddendum<T extends { messages: unknown[]; cache_messages?: number }>(
  request: T,
  addendum: string,
): T {
  if (!addendum) return request;
  const msgs = request.messages ?? [];
  const first = msgs[0] as Record<string, unknown> | undefined;
  if (first && first.role === 'system' && typeof first.content === 'string') {
    return {
      ...request,
      messages: [{ ...first, content: `${addendum}\n\n${first.content}` }, ...msgs.slice(1)],
    };
  }
  const next: T = {
    ...request,
    messages: [{ role: 'system', content: addendum }, ...msgs],
  };
  if (typeof request.cache_messages === 'number') {
    next.cache_messages = request.cache_messages + 1;
  }
  return next;
}

/** Infer active NatLang function/site ID from a ModelTurnRequest or DecisionRequest for per-site `fn:<siteId>` filtering. */
export function inferSiteIdFromRequest(request: { messages?: unknown[] } | ModelTurnRequest | DecisionRequest): string | null {
  const meta = request as unknown as Record<string, unknown>;
  for (const key of ['site_id', 'siteId', 'component', 'functionName']) {
    if (typeof meta[key] === 'string' && meta[key]!.trim()) return meta[key]!.trim();
  }
  for (const rawMsg of request.messages ?? []) {
    const msg = rawMsg as Record<string, unknown>;
    if (typeof msg?.content !== 'string') continue;
    const match =
      /(?:^|\n)\s*(?:\/\/\s*)?(?:site|component|function)\s*[:=]\s*([A-Za-z0-9_.:/-]+)/i.exec(msg.content) ??
      /(?:^|\n)\s*declare\s+function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/.exec(msg.content);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

/**
 * Filter retrieved Stage-A experiences by call site so `fn:<other>` lessons never bloat unrelated
 * functions in a multi-file application. Non-`fn:` scopes (`natlang:global`, `group:*`, `repo:*`)
 * pass through to every site; `fn:<site>` entries pass only when `activeSiteId` matches `<site>`.
 */
export function filterExperiencesForSite(
  items: readonly RetrievedExperience[],
  activeSiteId: string | null,
): RetrievedExperience[] {
  return items.filter((entry) => {
    if (!entry.scope.startsWith('fn:')) return true;
    if (!activeSiteId) return false;
    const target = entry.scope.slice(3);
    return target === activeSiteId || target.endsWith(`:${activeSiteId}`) || activeSiteId.endsWith(`:${target}`);
  });
}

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

      const resolveSite = options.resolveSiteId ?? inferSiteIdFromRequest;
      const digest = fingerprint({ method: 'memory-probe', count: retrieved.length, items: retrieved.map((r) => [r.recordId, r.scope, r.text]) });
      const prepareDecisionReq = (request: DecisionRequest): DecisionRequest => {
        if (!retrieved.length) return request;
        const activeSiteId = resolveSite(request as unknown as ModelTurnRequest);
        const scopedItems = filterExperiencesForSite(retrieved, activeSiteId);
        const addendum = formatStageADemonstrations(scopedItems, maxChars);
        return addendum ? injectSystemAddendum(request, addendum) : request;
      };
      const driver = wrapDriver(options.baseStudent, {
        turn: async (request: ModelTurnRequest, signal?: AbortSignal): Promise<ModelTurn> => {
          if (!retrieved.length) return options.baseStudent(request, signal);
          const activeSiteId = resolveSite(request);
          const scopedItems = filterExperiencesForSite(retrieved, activeSiteId);
          const addendum = formatStageADemonstrations(scopedItems, maxChars);
          if (!addendum) return options.baseStudent(request, signal);
          return options.baseStudent(injectSystemAddendum(request, addendum), signal);
        },
        decide: (inner) =>
          wrapDecisionScorer(inner, {
            score: (request, next, signal) => next(prepareDecisionReq(request), signal),
            scoreMany: (items, next, signal) => next(items.map(prepareDecisionReq), signal),
          }),
      });
      if (options.absorbToKB && retrieved.length) {
        await options.absorbToKB(retrieved);
      }
      const totalChars = formatStageADemonstrations(retrieved, maxChars).length;
      return {
        driver,
        identity: {
          id: `${options.baseIdentity.id}+memory-probe:${digest.slice(0, 12)}`,
          configuration: { ...options.baseIdentity.configuration, memoryProbeDigest: digest, memoryItems: retrieved.length, perSiteFiltered: true },
        },
        meta: {
          probeItems: retrieved.length,
          probeChars: totalChars,
          scopes,
          perSiteFiltered: true,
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

      const settleScore = async (
        request: DecisionRequest,
        raw: DecisionScores,
        signal?: AbortSignal,
      ): Promise<DecisionScores> => {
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
      };

      const driver = wrapDriver(options.baseStudent, {
        decide: (inner) =>
          wrapDecisionScorer(inner, {
            score: async (request, next, signal) => settleScore(request, await next(request, signal), signal),
            scoreMany: async (items, next, signal) => {
              const rawResults = await next(items, signal);
              return Promise.all(
                rawResults.map(async (res, idx) => {
                  if (res.status !== 'fulfilled') return res;
                  try {
                    return {
                      status: 'fulfilled' as const,
                      value: await settleScore(items[idx]!, res.value, signal),
                    };
                  } catch (reason) {
                    return { status: 'rejected' as const, reason };
                  }
                }),
              );
            },
          }),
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

export type WeightFitAdapterOutcome = {
  /** Package ID bound to the fitted adapter (defaults to `'default'`). */
  packageId?: string;
  /** Fitted adapter handle(s) attached per request via `request.adapters`. */
  adapters: readonly PackageAdapterEntry[];
  /** Optional trained soft prompts reachable cleanly via API/package config (no env vars). */
  softPrompts?: SoftPromptConfig;
  /** Optional site IDs routed to this package's adapter. */
  sites?: readonly string[];
  /** Optional release digest identifying this weight fit. */
  releaseDigest?: string;
  /** Optional evaluation weights handle (when backed by a native `natlang.adapters/v1` release). */
  weights?: TeachingStudent['weights'];
  /** Optional custom driver replacing `baseStudent` (otherwise `baseStudent` is wrapped with per-call MoE routing). */
  driver?: ModelDriver;
  close?: () => Promise<void>;
  meta?: Readonly<Record<string, unknown>>;
};

export type WeightFitMethodOptions = {
  identity?: string;
  interventionKind?: 'adapter' | 'soft-prompt';
  baseStudent: ModelDriver;
  baseIdentity: ExecutorIdentity;
  /** Full native tuning options (`ts-host/src/tune/pipeline.ts`), used when no custom `fitAdapter` is supplied. */
  tuneOptions?: TuneOptions;
  /** Optional override runner for `tuneOptions` (defaults to `tuneProgram`). */
  runTune?: (opts: TuneOptions) => Promise<TuneReport>;
  /** Custom or sleep-compiler weight-fitting callback producing per-package adapters and/or soft prompts. */
  fitAdapter?: (data: Parameters<TeachingMethod['fit']>[0]) => Promise<WeightFitAdapterOutcome>;
  /** Optional default package routes merged alongside the fitted adapter. */
  existingRoutes?: readonly PackageMoERoute[];
};

/**
 * First-class weight-fitting method for `teach()`, `adapt()`, and `supervise`.
 *
 * Bridges EITHER:
 *  - `tuneOptions` (`ts-host/src/tune/pipeline.ts` full native LoRA / soft-prompt build), OR
 *  - `fitAdapter` (fast per-package LoRA / meta-bank / soft-prompt fit attached via per-call MoE routing).
 */
export function createWeightFitMethod(options: WeightFitMethodOptions): TeachingMethod {
  const kind = options.interventionKind ?? 'adapter';
  if (options.tuneOptions && !options.fitAdapter) {
    return createNativeTuneMethod({
      identity: options.identity ?? `natlang.method.weight-fit.${kind}/v1`,
      interventionKind: kind,
      tuneOptions: options.tuneOptions,
      runTune: options.runTune,
    });
  }
  return {
    identity: options.identity ?? `natlang.method.weight-fit.${kind}/v1`,
    interventionKind: kind,
    async fit(data): Promise<TeachingStudent> {
      if (!options.fitAdapter) {
        throw new Error(
          'Weight fitting requires either `tuneOptions` (native LoRA/soft-prompt build) or a `fitAdapter` callback.',
        );
      }
      const outcome = await options.fitAdapter(data);
      const packageId = outcome.packageId?.trim() || 'default';
      if (!outcome.adapters.length && !outcome.softPrompts && !outcome.driver) {
        throw new Error('Weight fit produced neither adapters, soft prompts, nor a fitted driver.');
      }
      const route: PackageMoERoute = {
        packageId,
        adapters: outcome.adapters,
        ...(outcome.softPrompts ? { softPrompts: outcome.softPrompts } : {}),
        ...(outcome.sites?.length ? { sites: outcome.sites } : {}),
      };
      const driver =
        outcome.driver ??
        wrapDriverWithPackageMoERouting(options.baseStudent, {
          routes: [...(options.existingRoutes ?? []), route],
          defaultPackageId: packageId,
          ...(outcome.softPrompts ? { softPrompts: outcome.softPrompts } : {}),
        });
      const digest =
        outcome.releaseDigest?.trim() ||
        fingerprint({
          method: 'weight-fit',
          packageId,
          adapters: outcome.adapters,
          softPrompts: outcome.softPrompts ?? null,
          corrections: data.corrections.length,
        });
      return {
        driver,
        ...(outcome.weights ? { weights: outcome.weights } : {}),
        identity: {
          id: `${options.baseIdentity.id}+weights:${digest.slice(0, 16)}`,
          configuration: {
            ...options.baseIdentity.configuration,
            weightFitDigest: digest,
            packageId,
            adapters: outcome.adapters.map((a) => ({ id: a.id, scale: a.scale ?? 1.0 })),
            ...(outcome.softPrompts ? { hasSoftPrompts: true } : {}),
          },
        },
        ...(outcome.close ? { close: outcome.close } : {}),
        meta: {
          packageId,
          releaseDigest: digest,
          adapters: outcome.adapters,
          ...(outcome.meta ?? {}),
        },
      };
    },
  };
}

/**
 * Convenience builder that wires any subset of the unified Solve-Absorb-Compress silos into a
 * `methods` map ready for `teach()` or `adapt()`.
 */
export function createBuiltInTeachingMethods(config: {
  memoryProbe?: MemoryProbeMethodOptions;
  nativeTune?: NativeTuneMethodOptions;
  weightFit?: WeightFitMethodOptions;
  decisionCompile?: DecisionCompileMethodOptions;
  crispPromote?: CrispPromoteMethodOptions<any, any>;
  structuralRefactor?: StructuralRefactorMethodOptions;
}): Record<string, TeachingMethod> {
  const out: Record<string, TeachingMethod> = {};
  if (config.memoryProbe) out['memory-probe'] = createMemoryProbeMethod(config.memoryProbe);
  if (config.structuralRefactor) out['structural-refactor'] = createStructuralRefactorMethod(config.structuralRefactor);
  if (config.nativeTune) {
    out['native-tune'] = createNativeTuneMethod(config.nativeTune);
    if (!config.weightFit) out['weight-fit'] = out['native-tune'];
  }
  if (config.weightFit) {
    out['weight-fit'] = createWeightFitMethod(config.weightFit);
    if (!out['native-tune']) out['native-tune'] = out['weight-fit'];
  }
  if (config.decisionCompile) out['decision-compile'] = createDecisionCompileMethod(config.decisionCompile);
  if (config.crispPromote) out['crisp-promote'] = createCrispPromoteMethod(config.crispPromote);
  return out;
}
