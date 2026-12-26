/**
 * A natlang runtime from the machine's model configuration (docs/NATIVE_MODELS.md), the one implementation behind
 * `natlang run|call|ask` and TypeScript hosts:
 *
 *   const natlang = await natlangRuntime({ programRoot: import.meta.dirname });
 *   const lane = await natlang.runtime.run(() => route(ticket));
 *   await natlang.close();
 *
 * It selects the profile (config.json; `profile`, NATLANG_PROFILE or the default), runs a tuned program on the exact
 * checkpoint its active release was tuned on and serves that release, starts and stops natlang-owned model servers,
 * wires a profile's `escalate` chain into live invocation handoffs, and reports each on `log` in one line.
 */
import type { LocalModelRelease } from './llama/model-catalog.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { ProgramDescriptor } from './adaptation/types.js';
import { currentRelease } from './adaptation/weights/release.js';
import { bindAdaptation } from './adaptation/compatibility.js';
import type { AdaptationArtifact } from './adaptation/types.js';
import type { DecisionRequest, ModelTurnOptions, ModelTurnRequest } from './protocol/model.js';
import { buildProject } from './compiler/node-project.js';
import { executorIdentityForChoice, loadModelConfiguration, namedModelEnvironment, resolveModelChoice, storedApiKey, type LoadedModelConfiguration,
  type ModelProfile, type ModelSelectionOverrides, type ResolvedModelChoice } from './model/config.js';
import type { LlamaRuntimeDiscovery, LlamaServerInspection } from './model/llama-runtime.js';
import { createResolvedModelSession, type ManagedModelSession } from './model/local-server.js';
import { defaultNativePython, ensureNativeServer, findNativeCheckpoint, newerNativeCheckpoint, pinNativeCheckpoint,
  type NativeModelSettings } from './model/native-managed.js';
import { defaultNatlangConfigDirectory } from './package/store.js';
import type { InvocationTrace, ModelConfig, ModelDriver, NatlangRuntime, NatlangRuntimeOptions, TraceSink } from './runtime/runtime.js';
import { createNatlangRuntime } from './platform/node.js';
import { decisionModelConfig } from './runtime/runtime.js';
import { llamaServesRelease, tunedServing, type TunedServing } from './tuned-serving.js';
import type { CallStore } from './calls/store.js';
import { machineStoreRoot, openMachineStore } from './platform/machine-store.js';
import { recordEscalation } from './calls/feedback.js';
import { supportsGuidance } from './native/neuralese.js';
import { sessionDriver } from './model/driver.js';
import { parseDurableSupportStoreEnv, resolveHttpJitConfigFromEnv } from './runtime/jit.js';
import { loadProjectCompiledArtifacts } from './runtime/compiled-artifacts.js';
import { resolveDecisionHeadFromEnv, type ResolvedDecisionHead } from './runtime/decision-head.js';
import { endpointFetch, normalizeEndpointBase } from './model/endpoint-fetch.js';
import { loadPromptStates } from './model/prompt-states.js';
import { loadProgramWeights, programWeightsPath } from './adaptation/weights/program-weights.js';
import { ChunkyMegachunkBridge, createChunkyMegachunkBridgeFromEnv } from './model/chunky-megachunk-bridge.js';
import { createChunkyDriver, type ChunkyModelDriver } from './model/chunky-driver.js';
import { TierEngine, type TierEngineOptions } from './calls/tiers.js';
import { prepareFusion } from './fusion/prepare.js';
import { parseFusionSettings, type FusionSettings } from './fusion/settings.js';

export type NatlangRuntimeConfiguration = {
  /** Model selection: a profile name, or a Pi provider / model override (as `--profile`, `--provider`, `--model`). */
  profile?: string; provider?: string; model?: string;
  /** Optional turn-count override applied to the resolved student model config. */
  maxTurns?: number;
  /** A separately configured decision profile; false selects only the executor's own scorer. */
  decisionModel?: string | false;
  /** Optional live Mode-P T3 compile-site endpoint (`--compile-site-url` or `NATLANG_COMPILE_SITE_URL`); auto-discovered on compile-capable model servers (`NATLANG_COMPILE_SITE=0` opts out). */
  compileSiteUrl?: string;
  compileSiteScopes?: readonly string[];
  compileSiteExcludeTasks?: readonly string[];
  /** Optional calibrated System-1 Decision Head path/dir/URL (`--decision-head` or `NATLANG_DECISION_HEAD_PATH`); auto-discovered on servers advertising `/v1/natlang/decision-head` (`NATLANG_DECISION_HEAD=0` opts out). */
  decisionHead?: string;
  /** The program's own model (natlang.json `model`), used when nothing above or in the environment selects one. */
  programModel?: import('./package/manifest.js').ProgramModel;
  /** A tuned program's root: its active release is served, on the checkpoint it was tuned on. */
  programRoot?: string;
  /** The program's descriptor, when the caller has built it; otherwise it is built when a release or adaptation needs it. */
  program?: ProgramDescriptor;
  /** false runs the selected model untuned (`--no-weights`). */
  weights?: boolean;
  /** false skips auto-loading project-local `.natlang/compiled/` artifacts and `.natlang/kb/store.json` (`--no-compiled`). */
  compiled?: boolean;
  /** Call-graph fusion (default on when `programRoot` has fusible edges; `false` or `NATLANG_NO_FUSION=1` opts out). */
  fusion?: boolean | FusionSettings;
  /** Tiered execution engine (`calls/tiers.ts`); auto-wired when `NATLANG_FAST_SERVER` is set (`false` opts out). */
  tiers?: TierEngine | TierEngineOptions | false;
  /** A profile to continue a handoff, or false; default: the profile's `escalate`. */
  escalate?: string | false;
  /** An adaptation artifact to bind to the program and executor. */
  adaptation?: AdaptationArtifact;
  /** Installs a managed llama.cpp runtime when none is compatible (the CLI asks first); default: none is installed. */
  ensureRuntime?: (discovery: LlamaRuntimeDiscovery) => Promise<LlamaServerInspection | null>;
  /** Downloads a missing stock model when it returns true (the CLI asks first); default: a missing model is an error. */
  ensureModel?: (release: LocalModelRelease) => Promise<boolean>;
  environment?: NodeJS.ProcessEnv;
  /** A root program call the model fails and the escalation teacher runs adds its input to the program's
   * examples.json when the runtime closes (recordEscalation); default true, NATLANG_ESCALATION_EXAMPLES=off. */
  escalationExamples?: boolean;
  /** One-line notices (tuned binding, newer checkpoints, escalations, server starts). Default: stderr. */
  log?: NodeJS.WritableStream;
  /** Optional driver wrapper applied before creating the student runtime (e.g. trajectory/RL turn capture). */
  wrapDriver?: (driver: ModelDriver) => ModelDriver;
  /** Further runtime options (services, trace, programRoot, refinements, ...). */
  runtime?: Omit<NatlangRuntimeOptions, 'model' | 'models' | 'decisionModel' | 'tiers' | 'weights' | 'neuralese' | 'seed' | 'executorIdentity'
    | 'program' | 'adaptation'>;
};

export type ConfiguredNatlangRuntime = {
  runtime: NatlangRuntime;
  /** The model driver of the selected profile (for hosts that also call the model directly). */
  driver: ModelDriver;
  selection: LoadedModelConfiguration;
  executorIdentity: ReturnType<typeof executorIdentityForChoice>;
  program?: ProgramDescriptor;
  adaptation: ReturnType<typeof bindAdaptation> | null;
  tuned: TunedServing;
  /** Start the model server now rather than on the first call. */
  prepare(): Promise<void>;
  /** The model backend: source, endpoint, a managed server's stock release and llama.cpp build. */
  modelStatus(): import('./model/local-server.js').ManagedModelStatus;
  /** Close the runtime and every model session and server it started. */
  close(): Promise<void>;
};

type ConfigFile = { profiles?: Record<string, ModelProfile> } & Record<string, unknown>;
const readConfigFile = (environment: NodeJS.ProcessEnv): ConfigFile => {
  const path = join(defaultNatlangConfigDirectory(environment), 'config.json');
  return (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}) as ConfigFile;
};

/** The configured profile, with a notice when its native checkpoint source has a newer checkpoint. */
export function selectModel(options: Pick<NatlangRuntimeConfiguration, 'profile' | 'provider' | 'model' | 'programModel' | 'environment' | 'log'> = {}):
  LoadedModelConfiguration {
  const environment = options.environment ?? process.env, log = options.log ?? process.stderr;
  const overrides: ModelSelectionOverrides = { provider: options.provider, model: options.model };
  const loaded = loadModelConfiguration(options.profile, overrides, environment, options.programModel);
  const native = loaded.choice.kind === 'external' ? loaded.choice.managedNative : undefined;
  const newer = native && newerNativeCheckpoint(native, loaded.nativeSources);
  if (newer) log.write(`natlang: ${native!.source} has a newer checkpoint${newer.step !== undefined ? ` (step ${newer.step}` +
    `${native!.step !== undefined ? `; profile ${loaded.name} pins ${native!.step}` : ''})` : ''}; run natlang setup --native ${native!.source}` +
    `${loaded.name === native!.source ? '' : ` --profile ${loaded.name}`} to use it\n`);
  return loaded;
}

/**
 * A tuned program runs on the exact checkpoint its active release was tuned on (the release's `base`): the adapters and
 * soft states are only valid there. A native profile on another checkpoint, or the default profile, is rebound to that
 * base, pinned and served natively with the launch settings of the selected (or first configured) native profile. An
 * explicitly selected non-native backend is kept and runs untuned with the usual notice.
 */
export async function bindTunedModel(selected: LoadedModelConfiguration, programRoot: string | undefined,
  options: { explicit?: boolean; environment?: NodeJS.ProcessEnv; log?: NodeJS.WritableStream } = {}): Promise<LoadedModelConfiguration> {
  const environment = options.environment ?? process.env, log = options.log ?? process.stderr;
  const release = programRoot ? currentRelease(programRoot) : undefined;
  if (!release) return selected;
  const sha256 = release.manifest.base.checkpoint_sha256, choice = selected.choice;
  const native = choice.kind === 'external' ? choice.managedNative : undefined;
  if (native?.sha256 === sha256) return selected;
  // A llama.cpp profile whose base GGUF the release's adapters were exported for serves it as tuned, much faster.
  if (await llamaServesRelease(release.manifest, choice, environment)) return selected;
  const explicit = options.explicit || environment.NATLANG_SERVER || environment.NATLANG_PROVIDER || environment.NATLANG_PROFILE || environment.NATLANG_MODEL_PATH;
  // An unmanaged native server checks its own identity in weight binding; an explicit other backend is the user's call.
  if (!native && (explicit || (choice.kind === 'external' && choice.neuraleseServer))) return selected;
  const program = basename(programRoot!);
  const found = findNativeCheckpoint(sha256, { programRoot, sources: selected.nativeSources }, environment);
  if (!found) {
    log.write(`natlang: ${program} was tuned on checkpoint ${sha256.slice(0, 12)}, which is not available here; ` +
      `natlang setup --native CHECKPOINT pins it. Running ${selected.name} untuned.\n`);
    return selected;
  }
  const launch = native ?? Object.values(readConfigFile(environment).profiles ?? {}).find(profile => profile.native)?.native;
  const { checkpoint: _c, sha256: _s, sourceSha256: _o, source: _r, step: _t, port: _p, actorView: _v, ...settings } = launch ?? {} as NativeModelSettings;
  const interpreter = { ...defaultNativePython(environment), ...(settings.python ? { python: settings.python, pythonPath: settings.pythonPath } : {}) };
  const pin = await pinNativeCheckpoint(found.pinned ? { path: found.pinned, sha256, ...(found.step !== undefined ? { step: found.step } : {}) } : found.pointer!,
    interpreter, environment, log);
  const step = pin.step ?? found.step;
  const profile: ModelProfile = { ...(native ? selected.profile : {}), native: { ...defaultNativePython(environment), ...settings,
    checkpoint: pin.checkpoint, sha256, sourceSha256: sha256, ...(step !== undefined ? { step } : {}), ...(pin.actorView ? { actorView: pin.actorView } : {}) },
    ...(selected.profile.escalate ? { escalate: selected.profile.escalate } : {}),
    ...(selected.profile.decisionModel ? { decisionModel: selected.profile.decisionModel } : {}) };
  const current = native?.step !== undefined && step !== undefined && native.step > step
    ? `; ${selected.name} is at step ${native.step}: natlang tune ${programRoot} retunes on it` : '';
  log.write(`natlang: ${program} runs its tuned release ${release.manifest.digest.slice(0, 12)} on the checkpoint it was tuned on ` +
    `(${sha256.slice(0, 12)}${step !== undefined ? `, step ${step}` : ''}) instead of ${selected.name}; --no-weights runs ${selected.name} untuned${current}\n`);
  return { ...selected, name: `${program}-tuned`, profile, choice: resolveModelChoice(profile) };
}

/** The runtime's `model` (and seed, native-state reader) for a resolved choice and its driver. */
export async function runtimeModel(choice: ResolvedModelChoice, driver: ModelDriver): Promise<Pick<NatlangRuntimeOptions, 'model' | 'seed' | 'neuralese'>> {
  const { seed, ...settings } = choice.runtime ?? {};
  const neuralese = await driver.neuraleseRuntime?.();
  // Guided generation is on wherever the backend applies it, unless the profile's runtime settings say otherwise.
  const guidance = settings.guidance ?? (supportsGuidance(driver) || undefined);
  // Custom local GGUFs and native checkpoints stay on their trained tool-shaped decision opening unless explicitly opted in.
  const customOrNative = (choice.kind === 'managed-local' && !choice.release) ||
    (choice.kind === 'external' && (choice.neuraleseServer || choice.managedNative));
  const decisionOpening = settings.decisionOpening ?? (customOrNative ? 'legacy' as const : undefined);
  return { ...(neuralese ? { neuralese } : {}), model: { ...settings, ...(guidance !== undefined ? { guidance } : {}),
    ...(decisionOpening !== undefined ? { decisionOpening } : {}),
    promptRendering: choice.promptRendering ?? 'full', ...(choice.decisionProtocol === 'systemone' ? { decisionSamples: 0 } : {}), driver }, ...(seed ? { seed } : {}) };
}

type DecisionConfiguration = Pick<NatlangRuntimeConfiguration, 'decisionModel' | 'environment' | 'log' | 'ensureRuntime' | 'ensureModel' | 'decisionHead'>;

function decisionProfileName(selected: LoadedModelConfiguration, configuration: DecisionConfiguration): string | undefined {
  if (configuration.decisionModel === false) return undefined;
  const name = configuration.decisionModel ?? (configuration.environment ?? process.env).NATLANG_DECISION_MODEL ?? selected.profile.decisionModel;
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw new Error('decisionModel must name an existing model profile');
  return name?.trim();
}

/** Resolve and own only the independent decision profile, with its own settings and decision-head lifecycle. */
export async function configuredDecisionModel(selected: LoadedModelConfiguration, configuration: DecisionConfiguration = {}): Promise<{
  model: ModelConfig; prepare(): Promise<void>; close(): Promise<void>;
} | undefined> {
  const name = decisionProfileName(selected, configuration);
  if (!name) return undefined;
  const config = existsSync(selected.configPath) ? JSON.parse(readFileSync(selected.configPath, 'utf8')) as ConfigFile : {};
  if (!config.profiles || !Object.hasOwn(config.profiles, name))
    throw new Error(`decision-model-required: decisionModel profile ${JSON.stringify(name)} is not explicitly configured`);
  const environment: NodeJS.ProcessEnv = { ...namedModelEnvironment(configuration.environment ?? process.env), NATLANG_COMPILE_SITE: '0' };
  // Process-level selection chooses the executor. A named CPU or remote decision profile retains its own model.
  const resolved = await natlangRuntime({ ...configuration, profile: name, decisionModel: false, weights: false,
    escalate: false, environment, runtime: { calls: false } });
  const selectedModel = resolved.runtime.options.model;
  if (!selectedModel) { await resolved.close(); throw new Error('decision-model-required: the decision profile has no model'); }
  try {
    const model = decisionModelConfig(selectedModel);
    return { model: { ...model, id: (typeof selectedModel === 'function' ? undefined : selectedModel.id) ?? resolved.executorIdentity.id,
      identity: resolved.executorIdentity }, prepare: resolved.prepare, close: resolved.close };
  } catch (error) { await resolved.close(); throw error; }
}

/** Load only explicitly named profiles, following their bounded, cycle-free handoff chain. */
async function escalation(name: string | undefined, selected: LoadedModelConfiguration, student: NatlangRuntimeOptions['model'],
  configuration: NatlangRuntimeConfiguration, log: NodeJS.WritableStream) {
  if (!name || !student) return undefined;
  const config = existsSync(selected.configPath) ? JSON.parse(readFileSync(selected.configPath, 'utf8')) as
    { profiles?: Record<string, unknown> } : {};
  const seen = new Set([selected.name]);
  const actors = new Set([executorIdentityForChoice(selected.choice).id]);
  const models: NonNullable<NatlangRuntimeOptions['models']> = {};
  const names: string[] = [], closers: (() => Promise<void>)[] = [];
  const environment = configuration.environment ?? process.env;
  // Process-level selection overrides choose the initial actor only. They must not rewrite an explicitly named fallback.
  const fallbackEnvironment = namedModelEnvironment(environment);
  try {
    while (name && name !== 'none') {
      if (seen.has(name)) throw new Error(`escalation profile cycle at ${JSON.stringify(name)}`);
      if (seen.size > 16) throw new Error('escalation profile chain exceeds 16 fallbacks');
      if (!config.profiles || !Object.hasOwn(config.profiles, name) || !config.profiles[name] ||
          typeof config.profiles[name] !== 'object' || Array.isArray(config.profiles[name]))
        throw new Error(`escalation profile ${JSON.stringify(name)} is not explicitly configured`);
      seen.add(name);
      const profile = loadModelConfiguration(name, {}, fallbackEnvironment);
      const actor = executorIdentityForChoice(profile.choice).id;
      if (actors.has(actor)) throw new Error(`escalation profile ${JSON.stringify(name)} repeats actor ${JSON.stringify(actor)}`);
      actors.add(actor);
      let fallbackDriver: ModelDriver;
      if (profile.choice.kind === 'external' && profile.choice.protocol === 'chunky') {
        const chunkyApiKey = storedApiKey(profile.choice.apiKeyEnv, fallbackEnvironment);
        const cDriver = createChunkyDriver({
          endpoint: profile.choice.endpoint,
          ...(chunkyApiKey ? { apiKey: chunkyApiKey } : {}),
          ...(profile.choice.headers ? { headers: profile.choice.headers } : {}),
          ...(profile.choice.chunky?.kbId ? { kbId: profile.choice.chunky.kbId } : {}),
          ...(profile.choice.chunky?.family ? { family: profile.choice.chunky.family } : {}),
          ...(profile.choice.chunky?.defaultMaxChunks !== undefined ? { defaultMaxChunks: profile.choice.chunky.defaultMaxChunks } : {}),
          ...(profile.choice.chunky?.jacobi !== undefined ? { jacobi: profile.choice.chunky.jacobi } : {}),
          ...(profile.choice.chunky?.jacobiLockProb !== undefined ? { jacobiLockProb: profile.choice.chunky.jacobiLockProb } : {}),
          ...(profile.choice.chunky?.selfCorrect !== undefined ? { selfCorrect: profile.choice.chunky.selfCorrect } : {}),
          ...(profile.choice.chunky?.returnTensors !== undefined ? { returnTensors: profile.choice.chunky.returnTensors } : {}),
          modelId: profile.choice.model,
        });
        closers.push(() => cDriver.close());
        fallbackDriver = cDriver;
      } else {
        const session = createResolvedModelSession(profile.choice, fallbackEnvironment, log,
          { ...(configuration.ensureRuntime ? { ensureRuntime: configuration.ensureRuntime } : {}),
            ...(configuration.ensureModel ? { ensureModel: configuration.ensureModel } : {}) });
        closers.push(() => session.close());
        fallbackDriver = sessionDriver(session);
      }
      const loaded = (await runtimeModel(profile.choice, fallbackDriver)).model!;
      models[name] = typeof loaded === 'function' ? { driver: loaded, id: actor } : { ...loaded, id: actor };
      names.push(name);
      name = profile.profile.escalate;
    }
  } catch (error) {
    for (const close of closers) await close().catch(() => undefined);
    throw error;
  }
  const roots: string[] = [];
  const notice: TraceSink = (trace: InvocationTrace) => {
    const handoffs = trace.events.filter(event => event.kind === 'model_escalation');
    if (!handoffs.length) return;
    if (trace.parentCallId === null && trace.outcome === 'done') roots.push(trace.callId);
    for (const handoff of handoffs) log.write(`natlang: ${trace.name} handed off from ${String(handoff.from)} to ${String(handoff.to)}\n`);
  };
  return { options: { models, escalation: { models: names } }, notice, roots,
    close: async () => { for (const close of closers) await close(); } };
}

const traceSinks = (...sinks: (TraceSink | undefined)[]): Pick<NatlangRuntimeOptions, 'trace'> => {
  const present = sinks.filter((sink): sink is TraceSink => !!sink);
  return present.length === 1 ? { trace: present[0]! } : present.length ? { trace: trace => { for (const sink of present) sink(trace); } } : {};
};

/** A natlang runtime configured as `natlang run` configures it; see the module comment. */
export async function natlangRuntime(configuration: NatlangRuntimeConfiguration = {}): Promise<ConfiguredNatlangRuntime> {
  const environment = configuration.environment ?? process.env, log = configuration.log ?? process.stderr;
  const root = configuration.programRoot ? resolve(configuration.programRoot) : undefined;
  const weights = configuration.weights !== false;
  const explicit = !!(configuration.profile || configuration.provider);
  const selection = await bindTunedModel(selectModel({ ...configuration, environment, log }), weights ? root : undefined,
    { explicit, environment, log });
  const { choice } = selection;
  const separateDecision = !!decisionProfileName(selection, configuration);
  const decisionHeadApplies = !separateDecision && choice.decisionProtocol !== 'systemone';
  if (choice.decisionProtocol === 'systemone' && (configuration.decisionHead || environment.NATLANG_DECISION_HEAD_PATH || environment.NATLANG_DECISION_HEAD_URL))
    throw new Error('decisionProtocol systemone cannot use a language-model decision head or calibration');
  const executorIdentity = executorIdentityForChoice(choice);
  const release = weights && root ? currentRelease(root) : undefined;
  let program = configuration.program;
  if (!program && root && (release || configuration.adaptation)) {
    const inventory = buildProject({ project: root, programId: configuration.adaptation?.program.id ?? release?.manifest.program.id,
      emit: false, write: false });
    if (!inventory.ok) throw new Error(inventory.diagnostics.map(item => item.message).join('\n'));
    program = inventory.manifest.adaptation;
  }
  // Tuned artifacts are uploaded to a native server before the first turn, so it must be serving by then.
  if (release && choice.kind === 'external' && choice.managedNative) await ensureNativeServer(choice.managedNative, environment, log);
  const tuned = release ? await tunedServing(root!, program, choice, environment) : {};
  if (tuned.notice) log.write(tuned.notice + '\n');
  const isChunkyChoice = choice.kind === 'external' && choice.protocol === 'chunky';
  const modelEndpoint = choice.kind === 'external' ? choice.endpoint : undefined;
  const modelEndpointBase = modelEndpoint ? normalizeEndpointBase(modelEndpoint) : undefined;
  const modelApiKey = choice.kind === 'external' ? storedApiKey(choice.apiKeyEnv, environment) : undefined;
  const modelHeaders: Record<string, string> = choice.kind === 'external' ? {
    ...choice.headers,
    ...(modelApiKey ? { authorization: 'Bearer ' + modelApiKey } : {}),
  } : {};
  const compileSiteOptedOut = ['0', 'off', 'false'].includes(environment.NATLANG_COMPILE_SITE?.trim().toLowerCase() ?? '');
  const decisionEndpoint = configuration.decisionHead?.trim() || environment.NATLANG_DECISION_HEAD_URL?.trim() || (isChunkyChoice ? undefined : modelEndpoint);
  const compilerEndpoint = compileSiteOptedOut ? undefined : (configuration.compileSiteUrl?.trim() || environment.NATLANG_COMPILE_SITE_URL?.trim() || (isChunkyChoice ? undefined : modelEndpoint));
  const compilerEndpointBase = compilerEndpoint && /^https?:\/\//i.test(compilerEndpoint) ? normalizeEndpointBase(compilerEndpoint) : undefined;
  const compilerSharesModel = Boolean(compilerEndpointBase && modelEndpointBase && compilerEndpointBase === modelEndpointBase);
  const compilerHeaders = compilerSharesModel ? modelHeaders : {
    ...(environment.NATLANG_COMPILE_SITE_API_KEY ? { authorization: 'Bearer ' + environment.NATLANG_COMPILE_SITE_API_KEY } : {}),
    ...(environment.NATLANG_COMPILE_SITE_TOKEN ? { 'x-natlang-token': environment.NATLANG_COMPILE_SITE_TOKEN } : {}),
  };
  const compilerFetch = compilerEndpointBase ? endpointFetch(compilerEndpointBase, compilerHeaders) : undefined;
  // Do not forward the model's credentials to a separately configured decision origin.
  const decisionEndpointBase = decisionEndpoint && /^https?:\/\//i.test(decisionEndpoint) ? normalizeEndpointBase(decisionEndpoint) : undefined;
  const decisionSharesModel = Boolean(modelEndpointBase && decisionEndpoint && (
    decisionEndpointBase === modelEndpointBase
    || decisionEndpoint.replace(/\/+$/, '') === `${modelEndpointBase}/v1/natlang/decision-head`
  ));
  const decisionFetch = decisionSharesModel && modelEndpointBase
    ? endpointFetch(modelEndpointBase, modelHeaders) : undefined;
  let localDecisionHeadGguf: { id: string; path: string } | undefined;
  const loadLocalDecisionHead = (pathOrDir: string): unknown => {
    const abs = resolve(pathOrDir);
    const isDir = existsSync(abs) && statSync(abs).isDirectory();
    const cfgPath = isDir ? join(abs, 'decision_head.json') : abs;
    if (!existsSync(cfgPath)) throw new Error(`decision_head.json not found at ${cfgPath}`);
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf8')) as Record<string, unknown>;
    const ggufPath = join(dirname(cfgPath), 'decision_lora.gguf');
    const adapterId = typeof parsed.adapter === 'string' && parsed.adapter.trim() ? parsed.adapter.trim() : undefined;
    if (adapterId && existsSync(ggufPath)) localDecisionHeadGguf = { id: adapterId, path: ggufPath };
    return parsed;
  };
  const explicitDecisionSource = configuration.decisionHead?.trim() || environment.NATLANG_DECISION_HEAD_URL?.trim() || environment.NATLANG_DECISION_HEAD_PATH?.trim();
  let resolvedDecisionHead: ResolvedDecisionHead | undefined;
  if (decisionHeadApplies && explicitDecisionSource && !/^https?:\/\//i.test(explicitDecisionSource)) {
    resolvedDecisionHead = await resolveDecisionHeadFromEnv(environment, {
      source: explicitDecisionSource,
      loadLocalFile: loadLocalDecisionHead,
    });
  }
  const mergedLoraAdapters = (() => {
    const baseFn = tuned.loraAdapters;
    const extra = localDecisionHeadGguf;
    if (!baseFn && !extra) return undefined;
    return () => {
      const items = baseFn ? [...baseFn()] : [];
      if (extra && !items.some(item => item.id === extra.id)) items.push(extra);
      return items;
    };
  })();
  const explicitChunkyBridge = configuration.runtime?.chunkyBridge;
  const envChunkyBridge = explicitChunkyBridge
    ? undefined
    : createChunkyMegachunkBridgeFromEnv(
        environment,
        isChunkyChoice
          ? {
              endpoint: choice.endpoint,
              ...(modelApiKey ? { apiKey: modelApiKey } : {}),
              ...(choice.headers ? { headers: choice.headers } : {}),
              ...(choice.chunky?.kbId ? { kbId: choice.chunky.kbId } : {}),
              ...(choice.chunky?.family ? { family: choice.chunky.family } : {}),
              ...(choice.chunky?.returnTensors !== undefined ? { returnTensors: choice.chunky.returnTensors } : {}),
            }
          : {},
      );
  const sharedChunkyBridge = explicitChunkyBridge instanceof ChunkyMegachunkBridge
    ? explicitChunkyBridge
    : envChunkyBridge;

  let session: ManagedModelSession | undefined;
  let chunkyDriver: ChunkyModelDriver | undefined;
  const closers: (() => Promise<void>)[] = [];
  if (envChunkyBridge) {
    closers.push(() => envChunkyBridge.close());
    log.write(`natlang: chunky subagent-to-megachunk bridge enabled (${envChunkyBridge.client.endpoint})\n`);
  }
  if (isChunkyChoice) {
    const chunkyKbId = choice.chunky?.kbId ?? (environment.NATLANG_CHUNKY_KB_ID?.trim() || undefined);
    const chunkyFamily = choice.chunky?.family ?? (environment.NATLANG_CHUNKY_FAMILY?.trim() || undefined);
    chunkyDriver = createChunkyDriver({
      endpoint: choice.endpoint,
      ...(modelApiKey ? { apiKey: modelApiKey } : {}),
      ...(choice.headers ? { headers: choice.headers } : {}),
      ...(sharedChunkyBridge ? { bridge: sharedChunkyBridge } : {}),
      ...(chunkyKbId ? { kbId: chunkyKbId } : {}),
      ...(chunkyFamily ? { family: chunkyFamily } : {}),
      ...(choice.chunky?.defaultMaxChunks !== undefined ? { defaultMaxChunks: choice.chunky.defaultMaxChunks } : {}),
      ...(choice.chunky?.jacobi !== undefined ? { jacobi: choice.chunky.jacobi } : {}),
      ...(choice.chunky?.jacobiLockProb !== undefined ? { jacobiLockProb: choice.chunky.jacobiLockProb } : {}),
      ...(choice.chunky?.selfCorrect !== undefined ? { selfCorrect: choice.chunky.selfCorrect } : {}),
      ...(choice.chunky?.returnTensors !== undefined ? { returnTensors: choice.chunky.returnTensors } : {}),
      modelId: choice.model,
    });
    closers.push(() => chunkyDriver!.close());
    log.write(`natlang: chunky native driver enabled (${choice.endpoint}, model=${choice.model})\n`);
  } else {
    session = createResolvedModelSession(choice, environment, log, { ...(configuration.ensureRuntime ? { ensureRuntime: configuration.ensureRuntime } : {}),
      ...(configuration.ensureModel ? { ensureModel: configuration.ensureModel } : {}),
      ...(mergedLoraAdapters ? { loraAdapters: mergedLoraAdapters } : {}), ...(tuned.nativeStates ? { nativeStates: tuned.nativeStates } : {}),
    });
    closers.push(() => session!.close());
  }
  try {
    const expectedRelease = environment.NATLANG_EXPECTED_RELEASE_SHA256;
    if (expectedRelease) {
      if (!/^[a-f0-9]{64}$/.test(expectedRelease) || !modelEndpointBase)
        throw new Error('an expected deployment release requires a valid manifest hash and explicit endpoint');
      const checkRelease = async (endpointBase: string, fetchImpl: typeof fetch) => {
        const response = await fetchImpl(endpointBase + '/v1/natlang/deployment-info');
        if (!response.ok) throw new Error(`NatLang deployment release identity check failed (HTTP ${response.status})`);
        let payload: { manifest_sha256?: string } | undefined;
        try { payload = await response.json() as { manifest_sha256?: string }; } catch { payload = undefined; }
        if (payload?.manifest_sha256 !== expectedRelease)
          throw new Error('NatLang deployment release identity mismatch');
      };
      await checkRelease(modelEndpointBase, endpointFetch(modelEndpointBase, modelHeaders));
      if (compilerEndpointBase && compilerFetch && !compilerSharesModel) await checkRelease(compilerEndpointBase, compilerFetch);
    }
    const rawDriver: ModelDriver = chunkyDriver ?? sessionDriver(session!);
    const isRawChunkyNative = Boolean((rawDriver as { chunkyNative?: boolean }).chunkyNative === true);
    const driver = configuration.wrapDriver ? configuration.wrapDriver(rawDriver) : rawDriver;
    if (isRawChunkyNative && (driver as { chunkyNative?: boolean }).chunkyNative !== true) {
      Object.assign(driver, { chunkyNative: true as const });
    }
    const student = await runtimeModel(choice, driver);
    const publishedOnly = environment.NATLANG_PREPUBLISHED_WEIGHTS === '1';
    const promptStates = environment.NATLANG_NEURALESE_PROMPT_STATES;
    if (promptStates && promptStates !== 'off') {
      if (!student.neuralese) throw new Error('learned prompt states require a native Neuralese profile');
      student.neuralese = { ...student.neuralese,
        systemPrompts: await loadPromptStates(promptStates, student.neuralese.store, { publishedOnly }) };
    }
    const programWeights = weights ? programWeightsPath(environment) : undefined;
    if (programWeights) {
      if (release) throw new Error('choose the active program release or NATLANG_PROGRAM_WEIGHTS, not both');
      const reader = student.neuralese?.nativeStateConsumer;
      if (!student.neuralese || !reader) throw new Error('program weights require a native model identity');
      const binding = await loadProgramWeights(programWeights, { store: student.neuralese.store,
        executor: { architecture: reader.architecture, checkpoint_sha256: reader.checkpoint_sha256,
          embedding_weight_sha256: reader.embedding_weight_sha256, tokenizer_fingerprint: reader.tokenizer_fingerprint },
        nativeState: true, strict: true, publishedOnly });
      tuned.weights = [binding];
    }
    const decision = await configuredDecisionModel(selection, configuration);
    if (decision) closers.push(decision.close);
    const escalateTo = configuration.escalate === false ? undefined : configuration.escalate ?? selection.profile.escalate;
    const escalating = await escalation(escalateTo === 'none' ? undefined : escalateTo, selection, student.model, configuration, log);
    if (escalating) closers.push(escalating.close);
    const adaptation = configuration.adaptation && program ? bindAdaptation(configuration.adaptation, program, executorIdentity) : null;
    // An explicit environment chooses the call store too (NATLANG_CALL_STORE), not this process's.
    const calls = configuration.runtime?.calls !== undefined || !configuration.environment ? undefined : machineStoreRoot(environment);
    if (decisionHeadApplies && !resolvedDecisionHead) {
      resolvedDecisionHead = await resolveDecisionHeadFromEnv(environment, {
        ...(configuration.decisionHead ? { source: configuration.decisionHead } : {}),
        ...(!isChunkyChoice && modelEndpoint ? { fallbackEndpoint: modelEndpoint } : {}),
        ...(decisionFetch ? { fetchImpl: decisionFetch } : {}),
        loadLocalFile: loadLocalDecisionHead,
      });
    }
    if (resolvedDecisionHead && student.model && typeof student.model !== 'function') {
      const policy = resolvedDecisionHead.policy;
      student.model = {
        ...student.model,
        ...(student.model.compiledDecision === undefined ? { compiledDecision: policy } : {}),
        ...(student.model.decisionReadout === undefined ? { decisionReadout: 'finite-returns' as const } : {}),
      };
      log.write(`natlang: System-1 decision head enabled (${resolvedDecisionHead.source}, mode=${policy.mode ?? 'continuation'}` +
        `${policy.adapter ? `, adapter=${policy.adapter}` : ''}` +
        `${policy.marginThreshold !== undefined ? `, margin=${policy.marginThreshold.toFixed(3)}` : ''})\n`);
    }
    const resolvedJit = configuration.runtime?.compiler?.jit ? undefined : await resolveHttpJitConfigFromEnv(environment, {
      ...(configuration.compileSiteUrl ? { endpoint: configuration.compileSiteUrl } : {}),
      ...(!isChunkyChoice && modelEndpoint ? { fallbackEndpoint: modelEndpoint } : {}),
      ...(configuration.compileSiteScopes ? { scopes: configuration.compileSiteScopes } : {}),
      ...(configuration.compileSiteExcludeTasks ? { excludeTasks: configuration.compileSiteExcludeTasks } : {}),
      ...(compilerFetch ? { fetchImpl: compilerFetch } : {}),
    });
    if (resolvedJit) {
      const reader = student.neuralese?.nativeStateConsumer;
      if (environment.NATLANG_EXPECTED_RELEASE_SHA256 && (!reader || resolvedJit.policySha !== reader.checkpoint_sha256))
        throw new Error('compiler policy differs from the native inference checkpoint');
      if (root && resolvedJit.supportStore === undefined && resolvedJit.supportPersist !== false) {
        const supportEnv = parseDurableSupportStoreEnv(environment);
        if (supportEnv.persist && !supportEnv.storePath) {
          resolvedJit.supportStore = join(root, '.natlang', 'jit-support.jsonl');
        }
      }
      const jitUrl = configuration.compileSiteUrl ?? environment.NATLANG_COMPILE_SITE_URL ?? modelEndpoint ?? '';
      log.write(`natlang: live JIT site compilation enabled (${jitUrl}, compiler=${resolvedJit.compilerSha.slice(0, 12)})\n`);
    }
    let compiler = resolvedJit ? { ...configuration.runtime?.compiler, jit: resolvedJit } : configuration.runtime?.compiler;
    const compiledEnabled = configuration.compiled !== false
      && !['0', 'off', 'false'].includes(environment.NATLANG_COMPILED?.trim().toLowerCase() ?? '');
    if (root && compiledEnabled) {
      const loaded = loadProjectCompiledArtifacts(root);
      for (const warning of loaded.warnings) log.write(`natlang: ${warning}\n`);
      const hasAny = loaded.counts.decisions > 0 || loaded.counts.crispFastPaths > 0 || loaded.counts.kbEntries > 0;
      if (hasAny) {
        const mergedDecisions = loaded.compiledDecisions.size
          ? new Map([...loaded.compiledDecisions, ...(compiler?.compiledDecisions ?? [])])
          : compiler?.compiledDecisions;
        const mergedCrisp = loaded.crispFastPaths.size
          ? new Map([...loaded.crispFastPaths, ...(compiler?.crispFastPaths ?? [])])
          : compiler?.crispFastPaths;
        const experienceKb = compiler?.experienceKb ?? loaded.experienceKb;
        compiler = {
          ...compiler,
          ...(mergedDecisions?.size ? { compiledDecisions: mergedDecisions } : {}),
          ...(mergedCrisp?.size ? { crispFastPaths: mergedCrisp } : {}),
          ...(experienceKb ? { experienceKb } : {}),
        };
        const parts = [
          ...(loaded.counts.decisions ? [`${loaded.counts.decisions} decision${loaded.counts.decisions === 1 ? '' : 's'}`] : []),
          ...(loaded.counts.crispFastPaths ? [`${loaded.counts.crispFastPaths} crisp fast path${loaded.counts.crispFastPaths === 1 ? '' : 's'}`] : []),
          ...(loaded.counts.kbEntries ? [`${loaded.counts.kbEntries} KB lesson${loaded.counts.kbEntries === 1 ? '' : 's'}`] : []),
        ];
        log.write(`natlang: loaded project artifacts (${parts.join(', ')}); --no-compiled runs bare\n`);
      }
    }
    // Tiered execution (`calls/tiers.ts`): explicit `tiers` config or automatic `NATLANG_FAST_SERVER` fast tier.
    const tiersOptedOut = configuration.tiers === false
      || ['0', 'off', 'false'].includes(environment.NATLANG_TIERS?.trim().toLowerCase() ?? '');
    let tiersEngine: TierEngine | undefined;
    let tieredModels: Record<string, ModelDriver | ModelConfig> | undefined;
    if (!tiersOptedOut) {
      if (configuration.tiers instanceof TierEngine) {
        tiersEngine = configuration.tiers;
      } else if (configuration.tiers && typeof configuration.tiers === 'object') {
        tiersEngine = new TierEngine(configuration.tiers);
      } else {
        const fastServerRaw = environment.NATLANG_FAST_SERVER?.trim();
        const fastDisabled = !fastServerRaw || ['0', 'off', 'false'].includes(fastServerRaw.toLowerCase());
        if (!fastDisabled && fastServerRaw) {
          const fastModel = environment.NATLANG_FAST_MODEL?.trim() || choice.model;
          const fastEnv = namedModelEnvironment(environment);
          const fastChoice = resolveModelChoice({
            endpoint: fastServerRaw,
            model: fastModel,
            ...(environment.NATLANG_FAST_API_KEY_ENV ? { apiKeyEnv: environment.NATLANG_FAST_API_KEY_ENV } : {}),
          }, fastEnv);
          const fastSession = createResolvedModelSession(fastChoice, fastEnv, log, {
            ...(configuration.ensureRuntime ? { ensureRuntime: configuration.ensureRuntime } : {}),
            ...(configuration.ensureModel ? { ensureModel: configuration.ensureModel } : {}),
          });
          closers.push(() => fastSession.close());
          const fastLoaded = (await runtimeModel(fastChoice, sessionDriver(fastSession))).model!;
          const fastActor = executorIdentityForChoice(fastChoice).id;
          tieredModels = {
            fast: typeof fastLoaded === 'function'
              ? { driver: fastLoaded, id: fastActor }
              : { ...fastLoaded, id: fastActor },
          };
          const hasMutatingHostSurface =
            Object.keys(configuration.runtime?.services ?? {}).length > 0
            || (configuration.runtime?.hostTools?.some((tool) => !tool.readOnly) ?? false);
          const fastShadowEnv = environment.NATLANG_FAST_SHADOW?.trim().toLowerCase();
          const fastShadowSafe = fastShadowEnv
            ? !['0', 'off', 'false'].includes(fastShadowEnv)
            : !hasMutatingHostSurface;
          const fastStartRaw = environment.NATLANG_FAST_START?.trim().toLowerCase();
          const fastStart: 'active' | 'shadow' = fastStartRaw === 'shadow' ? 'shadow' : 'active';
          const fastShadowRateRaw = environment.NATLANG_FAST_SHADOW_RATE?.trim();
          const fastShadowRate =
            fastShadowRateRaw !== undefined && fastShadowRateRaw !== '' && Number.isFinite(Number(fastShadowRateRaw))
              ? Number(fastShadowRateRaw)
              : undefined;
          tiersEngine = new TierEngine({
            functions: {
              '*': {
                tier1: { model: 'fast', start: fastStart, ...(fastShadowSafe ? { shadow: true } : {}) },
                specialized: { ...(fastShadowSafe ? { shadow: true } : {}) },
                tier0: {},
                ...(fastShadowRate !== undefined ? { shadowRate: fastShadowRate } : {}),
              },
            },
          });
          log.write(`natlang: tiered execution enabled (fast=${fastModel} @ ${fastServerRaw}, start=${fastStart}, shadow=${fastShadowSafe ? 'on' : 'off'})\n`);
        }
      }
    }
    const mergedModels = (escalating?.options.models || tieredModels)
      ? { ...(escalating?.options.models ?? {}), ...(tieredModels ?? {}) }
      : undefined;
    const mergedEscalation = escalating?.options.escalation ? { escalation: escalating.options.escalation } : {};
    const runtimeOverrides = configuration.runtime as Partial<NatlangRuntimeOptions> | undefined;
    const mergedStudentModel = (() => {
      const baseModel = student.model;
      const overrideModel = runtimeOverrides?.model;
      const maxTurnsOverride = configuration.maxTurns;
      if (!overrideModel && maxTurnsOverride === undefined) return baseModel;
      if (typeof overrideModel === 'function') {
        return maxTurnsOverride !== undefined ? { driver: overrideModel, maxTurns: maxTurnsOverride } : overrideModel;
      }
      const baseObj: ModelConfig = typeof baseModel === 'function'
        ? { driver: baseModel }
        : { ...(baseModel as ModelConfig) };
      return {
        ...baseObj,
        ...(overrideModel && typeof overrideModel === 'object' ? overrideModel : {}),
        ...(maxTurnsOverride !== undefined ? { maxTurns: maxTurnsOverride } : {}),
      };
    })();
    const effectiveStudent = {
      ...student,
      ...(mergedStudentModel ? { model: mergedStudentModel } : {}),
      ...(runtimeOverrides?.seed !== undefined ? { seed: runtimeOverrides.seed } : {}),
      ...(runtimeOverrides?.neuralese !== undefined ? { neuralese: runtimeOverrides.neuralese } : {}),
    };
    const runtime = createNatlangRuntime({ ...(calls !== undefined ? { calls: calls === null ? false as const : openMachineStore(calls, environment) } : {}),
      ...configuration.runtime, ...(compiler ? { compiler } : {}), ...(envChunkyBridge ? { chunkyBridge: envChunkyBridge } : {}), ...effectiveStudent, ...(decision ? { decisionModel: decision.model } : {}), ...(program ? { program } : {}), adaptation, executorIdentity,
      ...(root ? { programRoot: configuration.runtime?.programRoot ?? root } : {}),
      ...traceSinks(configuration.runtime?.trace, escalating?.notice),
      ...(mergedModels ? { models: mergedModels } : {}), ...mergedEscalation,
      ...(tiersEngine ? { tiers: tiersEngine } : {}),
      ...(tuned.weights ? { weights: tuned.weights } : {}) });
    // Default-on call-graph fusion (opt-out via `fusion: false`, `NATLANG_NO_FUSION=1`, or `natlang.json` `fusion.mode: "off"`).
    const rawFusionEnv = environment.NATLANG_FUSION?.trim().toLowerCase();
    if (
      rawFusionEnv !== undefined
      && rawFusionEnv !== ''
      && !['0', '1', 'true', 'false', 'yes', 'no', 'on', 'off', 'shadow'].includes(rawFusionEnv)
    ) {
      throw new TypeError(`NATLANG_FUSION must be "on", "off", "shadow", "1", or "0" (received ${JSON.stringify(environment.NATLANG_FUSION)})`);
    }
    const noFusionEnv = ['1', 'true', 'yes', 'on'].includes(environment.NATLANG_NO_FUSION?.trim().toLowerCase() ?? '')
      || ['0', 'off', 'false'].includes(rawFusionEnv ?? '');
    const fusionEnabled = configuration.fusion !== false && !noFusionEnv && !configuration.runtime?.fusion;
    if (root && fusionEnabled && existsSync(root)) {
      let fusionSetting: FusionSettings;
      let explicitManifestFusion = false;
      if (configuration.fusion && typeof configuration.fusion === 'object') {
        fusionSetting = parseFusionSettings(configuration.fusion);
        explicitManifestFusion = true;
      } else {
        let rawFusion: unknown;
        const manifestPath = join(root, 'natlang.json');
        if (existsSync(manifestPath)) {
          let parsedManifest: { fusion?: unknown };
          try {
            parsedManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { fusion?: unknown };
          } catch (err) {
            throw new SyntaxError(`Invalid JSON in ${manifestPath}: ${err instanceof Error ? err.message : String(err)}`);
          }
          rawFusion = parsedManifest.fusion;
        }
        if (rawFusion !== undefined) {
          fusionSetting = parseFusionSettings(rawFusion);
          explicitManifestFusion = true;
        } else {
          fusionSetting = parseFusionSettings(rawFusionEnv === 'shadow' ? { mode: 'shadow' } : {});
        }
      }
      if (fusionSetting.mode !== 'off') {
        if (fusionSetting.certificate) {
          const certPath = resolve(root, fusionSetting.certificate);
          if (!existsSync(certPath)) {
            throw new Error(`Configured fusion certificate not found: ${certPath}`);
          }
          try {
            JSON.parse(readFileSync(certPath, 'utf8'));
          } catch (err) {
            throw new SyntaxError(`Invalid JSON in fusion certificate ${certPath}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        try {
          const preparedFusion = await prepareFusion(runtime, root, fusionSetting);
          if (preparedFusion && (preparedFusion.edges.length > 0 || explicitManifestFusion)) {
            (runtime.options as { fusion?: typeof preparedFusion }).fusion = preparedFusion;
            if (preparedFusion.edges.length > 0) {
              log.write(`natlang: call-graph fusion enabled (${preparedFusion.edges.length} edge${preparedFusion.edges.length === 1 ? '' : 's'}, mode=${preparedFusion.mode})\n`);
            }
          }
        } catch (err) {
          if (explicitManifestFusion) throw err;
          // Auto-default fusion never fails startup for directories without a fusible call graph.
          log.write(`natlang: skipped default call-graph fusion (${err instanceof Error ? err.message : String(err)})\n`);
        }
      }
    }
    let closed = false;
    return { runtime, driver, selection, executorIdentity, ...(program ? { program } : {}), adaptation, tuned,
      prepare: async () => {
        if (chunkyDriver) {
          await chunkyDriver.client.health();
        } else {
          await session!.prepare();
        }
        await decision?.prepare();
      },
      modelStatus: () => (
        session
          ? session.status()
          : {
              source: 'external' as const,
              endpoint: choice.kind === 'external' ? choice.endpoint : null,
              model: choice.model,
              executable: null,
              modelPath: null,
              running: true,
            }
      ),
      close: async () => {
        if (closed) return;
        closed = true;
        const store = runtime.callStore();
        if (escalating?.roots.length && configuration.escalationExamples !== false && environment.NATLANG_ESCALATION_EXAMPLES !== 'off'
          && store && 'call' in store && 'value' in store)
          for (const call of escalating.roots) {
            const line = recordEscalation(store as unknown as CallStore, call, root);
            if (line) log.write(`natlang: ${line}\n`);
          }
        runtime.close();
        for (const close of closers) await close();
      } };
  } catch (error) {
    for (const close of closers) await close().catch(() => undefined);
    throw error;
  }
}
