import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defaultNatlangConfigDirectory } from '../package/store.js';
import { DEFAULT_LOCAL_MODEL, stockModel, type LocalModelRelease } from '../llama/model-catalog.js';
import { fingerprint } from '../adaptation/identity.js';
import { DECISION_REPLY_SETTINGS, decisionReplySetting } from '../native/decision-frame.js';
import type { ProgramModel } from '../package/manifest.js';
import type { ModelConfig, NatlangRuntimeOptions } from '../runtime/runtime.js';
import { configuredContextTokens, type LocalServerSettings } from '../llama/slots.js';
import { nativeEndpoint, validateNativeSettings, type NativeModelSettings } from './native-managed.js';
import { defaultProviderModel, detectHostedApiKey } from './provider-recommendations.js';

export type BatchingSettings = {
  /** server-continuous (default), explicit-batch or serial. */
  mode?: 'server-continuous' | 'explicit-batch' | 'serial';
  maxConcurrent?: number;
  /** Coalescing window in ms (default 2 for explicit-batch, 0 otherwise). */
  coalesceMs?: number;
  /** Serve turns of running calls before new calls (default true). */
  priority?: boolean;
  /** Optional explicit-batch scoring endpoint: a URL, or true for `{endpoint}/v1/natlang/score`. Explicit-batch mode only. */
  scoreEndpoint?: string | boolean;
};

export type ChunkyProfileSettings = {
  /** Named durable Chunky KB ID attached when creating sessions or scoring decisions. */
  kbId?: string;
  /** Optional hierarchical KB family scope. */
  family?: string;
  /** Default `max_chunks` when a turn omits `max_tokens`. */
  defaultMaxChunks?: number;
  /** Default `jacobi` toggle (default true). */
  jacobi?: boolean;
  /** Default `jacobi_lock_prob` (default 0.92). */
  jacobiLockProb?: number;
  /** Default `self_correct` toggle. */
  selfCorrect?: boolean;
  /** Request `encoded_megachunk` tensors back on turns so child invocations hand off ~9 KB latents directly. */
  returnTensors?: boolean;
};

export type ModelProfile = {
  /** Match the prompt rendering declared by the trained weights; unadapted models use full. */
  promptRendering?: import('../native/system-prompts.js').PromptRendering;
  /** The reply a decision readout scores (decision-frame.ts): `value` for a model natlang trained to answer with the bare
   * value, `result-object` for an instruction model that was not, `auto` to read each readout without reasoning in the
   * form the model puts more probability on. A managed stock model's default is `result-object`, anything else's `auto`
   * (`NATLANG_DECISION_REPLY` overrides it). */
  decisionReply?: import('../native/decision-frame.js').DecisionReplySetting;
  /** Optional separately configured profile for finite decisions. */
  decisionModel?: string;
  /** Native discriminative decision endpoint on an externally managed server. */
  decisionProtocol?: 'systemone';
  /** Serving wire protocol for an external endpoint (`'chunky'` uses `/v1/chunky/sessions/*` and `/v1/natlang/score`). */
  protocol?: 'openai' | 'chunky';
  /** Native Chunky serving settings (or `true` to select the Chunky stateful session protocol on `endpoint`). */
  chunky?: boolean | ChunkyProfileSettings;
  endpoint?: string; chatCompletionsUrl?: string; provider?: string; model?: string; apiKeyEnv?: string;
  /** The endpoint is a native Neuralese reference server: tuned weights, native state and soft instruction/skill
   * states run through its exact native path (docs/TUNING.md). */
  neuraleseServer?: boolean;
  /** A natlang-owned native reference server for a pinned native checkpoint (model/native-managed.ts): started on the
   * first turn, or reused when one already serves that checkpoint. Written by `natlang setup --native SOURCE`. */
  native?: NativeModelSettings;
  /** Next explicitly configured profile for a live invocation handoff (`natlang run|call|ask`). */
  escalate?: string;
  headers?: Record<string, string>; request?: Record<string, unknown>;
  piOptions?: Record<string, unknown>; piPayload?: Record<string, unknown>;
  piMode?: 'native' | 'simple'; modelOptions?: Record<string, unknown>;
  /**
   * Managed server settings. `contextTokens` is per slot. `parallel` is the slot count; unset, it is sized from memory
   * (llama/slots.ts), using `memoryBudgetMiB` (default half of available memory) and `kvBytesPerToken`.
   */
  local?: LocalServerSettings & {
    /** A GGUF to serve instead of the pinned default, its chat template and model ID (`natlang setup --native SOURCE
     * --gguf TYPE` writes these); NATLANG_MODEL_PATH and NATLANG_TEMPLATE still override them. */
    modelPath?: string; template?: string; modelId?: string;
    /** A stock model of model-catalog.ts by ID (e.g. lfm3-1.7b-q4_k_m) instead of the default; downloaded and verified. */
    stock?: string;
    /** llama-server executable for this profile (e.g. a CUDA build); NATLANG_LLAMA_SERVER still overrides it. */
    server?: string };
  /** Model requests in flight at once from this process (turns and decision scoring together). A managed local server
   * defaults to its slot count, other backends to unlimited. `batching.maxConcurrent` takes precedence. */
  concurrency?: number;
  /** How this backend turns concurrent requests into batches (model/scheduler.ts). */
  batching?: BatchingSettings;
  runtime?: Omit<ModelConfig, 'driver'> & { seed?: NatlangRuntimeOptions['seed'] };
};

type Common = { promptRendering?: ModelProfile['promptRendering']; decisionReply?: ModelProfile['decisionReply']; decisionProtocol?: ModelProfile['decisionProtocol']; headers?: Record<string, string>; runtime?: ModelProfile['runtime']; concurrency?: number; batching?: BatchingSettings };
export type ResolvedModelChoice =
  | (Common & { kind: 'managed-local'; model: string; request?: Record<string, unknown>; local?: ModelProfile['local'];
    /** The stock model served (undefined for a configured local.modelPath). */
    release?: LocalModelRelease })
  | (Common & { kind: 'external'; endpoint: string; chatCompletionsUrl?: string; model: string; apiKeyEnv: string; request?: Record<string, unknown>;
    neuraleseServer?: true; managedNative?: NativeModelSettings;
    protocol?: 'chunky'; chunky?: ChunkyProfileSettings })
  | (Common & { kind: 'pi-provider'; provider: string; model: string; apiKeyEnv?: string;
    piOptions?: Record<string, unknown>; piPayload?: Record<string, unknown>;
    piMode: 'native' | 'simple'; modelOptions?: Record<string, unknown> });

export type ModelSelectionOverrides = { provider?: string; model?: string };
export type LoadedModelConfiguration = { name: string; configPath: string; profile: ModelProfile; choice: ResolvedModelChoice;
  /** Named checkpoint pointers for `natlang setup --native NAME` (config `nativeSources`). */
  nativeSources: Record<string, string> };

const plainObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
function mergeRequest(defaults: Record<string, unknown>, request: Record<string, unknown> | undefined): Record<string, unknown> {
  const merged = { ...defaults };
  for (const [key, value] of Object.entries(request ?? {}))
    merged[key] = plainObject(value) && plainObject(merged[key]) ? { ...merged[key], ...value } : value;
  return merged;
}

/** Model selectors choose the initial executor only; explicitly named roles keep their own model and framing. */
export function namedModelEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const selected = { ...environment };
  for (const key of ['NATLANG_PROFILE', 'NATLANG_PROVIDER', 'NATLANG_PROTOCOL', 'NATLANG_MODEL_PROTOCOL', 'NATLANG_SERVER', 'NATLANG_NEURALESE_SERVER', 'NATLANG_MODEL', 'NATLANG_CONCURRENCY',
    'NATLANG_MODEL_PATH', 'NATLANG_TEMPLATE', 'NATLANG_MODEL_CONTEXT_TOKENS', 'NATLANG_DECISION_REPLY']) delete selected[key];
  return selected;
}

function parseEnvBoolean(raw: string | undefined): boolean | undefined {
  if (raw === undefined) return undefined;
  const norm = raw.trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(norm)) return true;
  if (['0', 'false', 'no', 'off'].includes(norm)) return false;
  return undefined;
}

const executablePath = (value: string): string => /[/\\]/.test(value) ? resolve(value) : value;

/** Resolve explicit serving inputs before stock defaults or model identity are computed. */
function effectiveModelProfile(profile: ModelProfile, environment: NodeJS.ProcessEnv): ModelProfile {
  const decisionReply = decisionReplySetting(profile.decisionReply, environment);
  const envProtocol = (environment.NATLANG_PROTOCOL ?? environment.NATLANG_MODEL_PROTOCOL)?.trim().toLowerCase();
  const protocol: ModelProfile['protocol'] = profile.protocol
    ?? (envProtocol === 'chunky' ? 'chunky' : envProtocol === 'openai' ? 'openai' : undefined);
  const isChunky = protocol === 'chunky' || Boolean(profile.chunky);
  const chunkyEndpoint = !profile.endpoint && isChunky ? (environment.NATLANG_CHUNKY_URL?.trim() || undefined) : undefined;
  const envNeuraleseServer = parseEnvBoolean(environment.NATLANG_NEURALESE_SERVER);
  const selected: ModelProfile = {
    ...profile,
    ...(decisionReply !== undefined ? { decisionReply } : {}),
    ...(protocol !== undefined ? { protocol } : {}),
    ...(chunkyEndpoint ? { endpoint: chunkyEndpoint } : {}),
    ...(!isChunky && !profile.provider && (profile.endpoint || environment.NATLANG_SERVER) && envNeuraleseServer !== undefined
      ? { neuraleseServer: envNeuraleseServer }
      : {}),
  };
  if (selected.provider || selected.endpoint || selected.native || isChunky) return selected;
  if (profile.local !== undefined && !plainObject(profile.local)) throw new TypeError('local must be an object');
  const local = { ...profile.local };
  for (const key of ['modelPath', 'template'] as const)
    if (typeof local[key] === 'string' && local[key]) local[key] = resolve(local[key]);
  if (typeof local.server === 'string' && local.server) local.server = executablePath(local.server);
  if (environment.NATLANG_MODEL_PATH) {
    const modelPath = resolve(environment.NATLANG_MODEL_PATH);
    // A template and alias attached to another file do not describe the replacement file.
    if (modelPath !== local.modelPath) { delete local.template; delete local.modelId; }
    delete local.stock;
    local.modelPath = modelPath;
  }
  if (environment.NATLANG_TEMPLATE) local.template = resolve(environment.NATLANG_TEMPLATE);
  if (environment.NATLANG_LLAMA_SERVER) local.server = executablePath(environment.NATLANG_LLAMA_SERVER);
  const contextTokens = configuredContextTokens(local, environment);
  if (contextTokens !== undefined) local.contextTokens = contextTokens;
  return { ...selected, ...(profile.local !== undefined || Object.keys(local).length ? { local } : {}) };
}

/** A pure resolution unless an environment is supplied explicitly. */
export function resolveModelChoice(profile: ModelProfile, environment: NodeJS.ProcessEnv = {}): ResolvedModelChoice {
  profile = effectiveModelProfile(profile, environment);
  if (profile.promptRendering !== undefined && !['full', 'program-header'].includes(profile.promptRendering))
    throw new Error('promptRendering must be full or program-header');
  if (profile.decisionReply !== undefined && !DECISION_REPLY_SETTINGS.includes(profile.decisionReply))
    throw new Error(`decisionReply must be ${DECISION_REPLY_SETTINGS.join(', ')}`);
  if (profile.runtime && (typeof profile.runtime !== 'object' || Array.isArray(profile.runtime)))
    throw new TypeError('profile.runtime must be an object');
  if (profile.runtime?.decisionOpening !== undefined && !['compact', 'legacy'].includes(profile.runtime.decisionOpening))
    throw new Error('runtime.decisionOpening must be compact or legacy');
  if (profile.runtime?.decisionGeneration !== undefined && !['json', 'tool-loop'].includes(profile.runtime.decisionGeneration))
    throw new Error('runtime.decisionGeneration must be json or tool-loop');
  if (profile.runtime?.structuredGrammar !== undefined && typeof profile.runtime.structuredGrammar !== 'boolean')
    throw new Error('runtime.structuredGrammar must be a boolean');
  if (profile.decisionModel !== undefined && (typeof profile.decisionModel !== 'string' || !profile.decisionModel.trim()))
    throw new Error('decisionModel must name an existing model profile');
  if (profile.decisionProtocol !== undefined && profile.decisionProtocol !== 'systemone')
    throw new Error('decisionProtocol must be systemone when specified');
  if (profile.protocol !== undefined && !['openai', 'chunky'].includes(profile.protocol))
    throw new Error('protocol must be openai or chunky when specified');
  if (profile.chunky !== undefined && typeof profile.chunky !== 'boolean' && !plainObject(profile.chunky))
    throw new TypeError('chunky must be a boolean or an object');
  if (profile.protocol === 'openai' && profile.chunky)
    throw new Error('protocol openai cannot be combined with chunky settings');
  const isChunky = profile.protocol === 'chunky' || Boolean(profile.chunky);
  let chunkySettings: ChunkyProfileSettings | undefined;
  if (isChunky) {
    if (!profile.endpoint)
      throw new Error('a chunky profile requires an endpoint (or NATLANG_CHUNKY_URL)');
    if (profile.provider || profile.native || profile.neuraleseServer || profile.local || profile.decisionProtocol === 'systemone' || profile.chatCompletionsUrl)
      throw new Error('a chunky profile cannot also set provider, native, neuraleseServer, local, chatCompletionsUrl or decisionProtocol systemone');
    if (plainObject(profile.chunky)) {
      const cfg = profile.chunky as ChunkyProfileSettings;
      if (cfg.kbId !== undefined && (typeof cfg.kbId !== 'string' || !cfg.kbId.trim()))
        throw new Error('chunky.kbId must be a nonempty string');
      if (cfg.family !== undefined && (typeof cfg.family !== 'string' || !cfg.family.trim()))
        throw new Error('chunky.family must be a nonempty string');
      if (cfg.defaultMaxChunks !== undefined && (!Number.isSafeInteger(cfg.defaultMaxChunks) || cfg.defaultMaxChunks < 1))
        throw new Error('chunky.defaultMaxChunks must be an integer >= 1');
      if (cfg.jacobi !== undefined && typeof cfg.jacobi !== 'boolean')
        throw new Error('chunky.jacobi must be a boolean');
      if (cfg.jacobiLockProb !== undefined && (typeof cfg.jacobiLockProb !== 'number' || !Number.isFinite(cfg.jacobiLockProb) || cfg.jacobiLockProb < 0 || cfg.jacobiLockProb > 1))
        throw new Error('chunky.jacobiLockProb must be a number in [0, 1]');
      if (cfg.selfCorrect !== undefined && typeof cfg.selfCorrect !== 'boolean')
        throw new Error('chunky.selfCorrect must be a boolean');
      if (cfg.returnTensors !== undefined && typeof cfg.returnTensors !== 'boolean')
        throw new Error('chunky.returnTensors must be a boolean');
      chunkySettings = {
        ...(cfg.kbId ? { kbId: cfg.kbId.trim() } : {}),
        ...(cfg.family ? { family: cfg.family.trim() } : {}),
        ...(cfg.defaultMaxChunks !== undefined ? { defaultMaxChunks: cfg.defaultMaxChunks } : {}),
        ...(cfg.jacobi !== undefined ? { jacobi: cfg.jacobi } : {}),
        ...(cfg.jacobiLockProb !== undefined ? { jacobiLockProb: cfg.jacobiLockProb } : {}),
        ...(cfg.selfCorrect !== undefined ? { selfCorrect: cfg.selfCorrect } : {}),
        ...(cfg.returnTensors !== undefined ? { returnTensors: cfg.returnTensors } : {}),
      };
    }
  }
  if (profile.decisionProtocol === 'systemone') {
    if (!profile.endpoint || !profile.model || profile.provider || profile.native || profile.neuraleseServer || profile.local)
      throw new Error('decisionProtocol systemone requires an external endpoint and explicit decision model ID');
    if (profile.decisionReply !== undefined && profile.decisionReply !== 'value')
      throw new Error('decisionProtocol systemone scores complete values; decisionReply must be value');
    if (profile.runtime?.decisionSamples !== undefined && profile.runtime.decisionSamples !== 0)
      throw new Error('decisionProtocol systemone only scores choices; runtime.decisionSamples must be 0');
    if (profile.runtime?.compiledDecision)
      throw new Error('decisionProtocol systemone cannot use a language-model decision head or calibration');
    if (profile.batching?.scoreEndpoint || profile.chatCompletionsUrl || profile.request)
      throw new Error('decisionProtocol systemone uses its own endpoint contract; omit chatCompletionsUrl, request and batching.scoreEndpoint');
  }
  if (profile.runtime && 'review' in profile.runtime)
    throw new Error('profile.runtime.review is no longer supported: careful review was removed; delete the setting');
  if (profile.provider && profile.endpoint) throw new Error('model profile cannot set both provider and endpoint');
  if (profile.escalate !== undefined && (typeof profile.escalate !== 'string' || !profile.escalate))
    throw new Error('escalate must name another model profile');
  if (profile.native) {
    if (profile.provider || profile.endpoint || profile.chatCompletionsUrl || profile.local)
      throw new Error('a native profile cannot also set provider, endpoint, chatCompletionsUrl or local');
    validateNativeSettings(profile.native);
  }
  if (profile.chatCompletionsUrl !== undefined && !profile.endpoint)
    throw new Error('chatCompletionsUrl requires an external endpoint metadata root');
  if (profile.chatCompletionsUrl !== undefined) {
    let target: URL;
    try { target = new URL(profile.chatCompletionsUrl); }
    catch { throw new Error('chatCompletionsUrl must be an absolute HTTP(S) URL'); }
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password || target.hash || target.search)
      throw new Error('chatCompletionsUrl must be an absolute HTTP(S) URL without credentials or query parameters');
  }
  const resolvedProviderModel = profile.provider ? (profile.model ?? defaultProviderModel(profile.provider)) : undefined;
  if (profile.provider && !resolvedProviderModel)
    throw new Error(`Pi provider profile ${JSON.stringify(profile.provider)} needs a model ID (pass --model <id> or set model in config.json)`);
  if (profile.provider && profile.request && Object.keys(profile.request).length)
    throw new Error('Pi provider profiles do not support raw request fields; use an endpoint profile for guided wire controls');
  for (const key of ['apiKey', 'signal', 'fetch', 'onPayload', 'onResponse', 'transformHeaders'])
    if (profile.piOptions && Object.hasOwn(profile.piOptions, key))
      throw new Error(`piOptions.${key} cannot be set in a model profile; use an environment variable or the programmatic Pi backend`);
  if (!profile.provider && (profile.piOptions || profile.piPayload || profile.modelOptions || profile.piMode))
    throw new Error('piMode, piOptions, piPayload and modelOptions require a Pi provider profile');
  if (profile.piMode && !['native', 'simple'].includes(profile.piMode))
    throw new Error('piMode must be native or simple');
  if (profile.local && (profile.provider || profile.endpoint || profile.chatCompletionsUrl))
    throw new Error('local server options require a managed-local profile');
  if (profile.local) {
    for (const [key, minimum] of [['gpuLayers', 0], ['parallel', 1], ['cacheRamMiB', 0],
      ['memoryBudgetMiB', 1], ['kvBytesPerToken', 1]] as const) {
      const value = profile.local[key];
      if (value !== undefined && (!Number.isSafeInteger(value) || value < minimum))
        throw new Error(`local.${key} must be an integer >= ${minimum}`);
    }
    for (const key of ['modelPath', 'template', 'modelId', 'server', 'stock'] as const)
      if (profile.local[key] !== undefined && (typeof profile.local[key] !== 'string' || !profile.local[key]))
        throw new Error(`local.${key} must be a nonempty string`);
    if (profile.local.modelId && !profile.local.modelPath)
      throw new Error('local.modelId describes local.modelPath; set it too');
    if (profile.local.stock !== undefined) {
      if (profile.local.modelPath) throw new Error('local.stock and local.modelPath are alternatives; set one');
      stockModel(profile.local.stock);
    }
    if (profile.local.args && (!Array.isArray(profile.local.args) ||
      profile.local.args.some(value => typeof value !== 'string')))
      throw new Error('local.args must be an array of strings');
    const ownedFlags = new Set(['-m', '--model', '--model-url', '--host', '--port', '--chat-template-file', '--chat-template-kwargs',
      '-c', '--ctx-size', '-ngl', '--n-gpu-layers', '--parallel', '-np', '--cache-ram']);
    for (const arg of profile.local.args ?? []) if (ownedFlags.has(arg.split('=')[0]!))
      throw new Error(`local.args cannot override managed flag ${arg}; use the dedicated local setting where available`);
  }
  if (profile.concurrency !== undefined && (!Number.isSafeInteger(profile.concurrency) || profile.concurrency < 1))
    throw new Error('concurrency must be an integer >= 1');
  const batching = profile.batching;
  if (batching !== undefined) {
    if (!batching || typeof batching !== 'object' || Array.isArray(batching)) throw new TypeError('batching must be an object');
    if (batching.mode !== undefined && !['server-continuous', 'explicit-batch', 'serial'].includes(batching.mode))
      throw new Error('batching.mode must be server-continuous, explicit-batch or serial');
    if (batching.maxConcurrent !== undefined && (!Number.isSafeInteger(batching.maxConcurrent) || batching.maxConcurrent < 1))
      throw new Error('batching.maxConcurrent must be an integer >= 1');
    if (batching.coalesceMs !== undefined && !(Number.isFinite(batching.coalesceMs) && batching.coalesceMs >= 0))
      throw new Error('batching.coalesceMs must be a number >= 0');
    if (batching.scoreEndpoint && batching.mode !== 'explicit-batch')
      throw new Error('batching.scoreEndpoint requires batching.mode explicit-batch');
  }
  const common = { promptRendering: profile.promptRendering ?? 'full', headers: profile.headers, runtime: profile.runtime,
    decisionReply: profile.decisionReply ?? (profile.decisionProtocol === 'systemone' ? 'value' : 'auto'),
    ...(profile.decisionProtocol ? { decisionProtocol: profile.decisionProtocol } : {}),
    ...(profile.concurrency === undefined ? {} : { concurrency: profile.concurrency }),
    ...(batching === undefined ? {} : { batching }) };
  if (profile.provider) return { ...common, kind: 'pi-provider', provider: profile.provider, model: resolvedProviderModel!,
    apiKeyEnv: profile.apiKeyEnv, piOptions: profile.piOptions, piPayload: profile.piPayload,
    piMode: profile.piMode ?? 'native', modelOptions: profile.modelOptions };
  if (profile.native) return { ...common, kind: 'external', endpoint: nativeEndpoint(profile.native), model: profile.model ?? 'native',
    apiKeyEnv: profile.apiKeyEnv ?? 'NATLANG_API_KEY', request: profile.request, neuraleseServer: true, managedNative: profile.native };
  if (profile.endpoint) return { ...common, kind: 'external', endpoint: profile.endpoint,
    ...(profile.chatCompletionsUrl ? { chatCompletionsUrl: profile.chatCompletionsUrl } : {}),
    model: profile.model ?? (isChunky ? 'chunky' : DEFAULT_LOCAL_MODEL.id), apiKeyEnv: profile.apiKeyEnv ?? 'NATLANG_API_KEY',
    request: profile.request, ...(profile.neuraleseServer ? { neuraleseServer: true as const } : {}),
    ...(isChunky ? { protocol: 'chunky' as const, ...(chunkySettings && Object.keys(chunkySettings).length ? { chunky: chunkySettings } : {}) } : {}) };
  if (profile.model) throw new Error('a configured model ID needs an endpoint; omit both to use the managed local default');
  // A stock model's own serving settings (greedy decoding, template arguments) apply when the profile runs it; the
  // profile's request overrides them, field by field inside object fields such as chat_template_kwargs.
  const release = profile.local?.modelPath ? undefined : profile.local?.stock ? stockModel(profile.local.stock) : DEFAULT_LOCAL_MODEL;
  const defaults = release?.request as Record<string, unknown> | undefined;
  // A stock model was not trained on the bare-value reply the readout scores; it answers in an object (decision-frame.ts).
  return { ...common, ...(profile.decisionReply === undefined ? { decisionReply: release ? 'result-object' as const : 'auto' as const } : {}),
    kind: 'managed-local', model: profile.local?.modelId ?? release?.id ?? 'local-gguf',
    request: defaults ? mergeRequest(structuredClone(defaults), profile.request) : profile.request, local: profile.local, ...(release ? { release } : {}) };
}

/**
 * A program's declared model (natlang.json `model`) as a profile: a machine profile it names (when that exists), else
 * the stock model, endpoint or provider it declares, with its request and slot settings.
 */
export function programModelProfile(model: ProgramModel, profiles: Record<string, ModelProfile> = {}): { name: string; profile: ModelProfile } {
  const { profile: named, stock, provider, model: id, endpoint, request, contextTokens, parallel, escalate } = model;
  if (named && profiles[named]) return { name: named, profile: profiles[named]! };
  const local = contextTokens !== undefined || parallel !== undefined || stock ? { ...(stock ? { stock } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {}), ...(parallel !== undefined ? { parallel } : {}) } : undefined;
  const profile: ModelProfile = provider ? { provider, model: id } : endpoint ? { endpoint, ...(id ? { model: id } : {}), ...(request ? { request } : {}) } :
    { ...(local ? { local } : {}), ...(request ? { request } : {}) };
  if (provider && local) throw new Error('model.contextTokens and model.parallel apply to a local model, not a provider');
  return { name: 'program', profile: { ...profile, ...(escalate && profiles[escalate] ? { escalate } : {}) } };
}

export function loadModelConfiguration(name?: string, overrides: ModelSelectionOverrides = {},
  environment: NodeJS.ProcessEnv = process.env, program?: ProgramModel): LoadedModelConfiguration {
  const configPath = join(defaultNatlangConfigDirectory(environment), 'config.json');
  let config: { defaultProfile?: string; profiles?: Record<string, ModelProfile>; nativeSources?: Record<string, string> } = {};
  if (existsSync(configPath)) config = JSON.parse(readFileSync(configPath, 'utf8')) as typeof config;
  // The program's model applies unless this command or its environment selects one.
  const declared = program && !name && !overrides.provider && !overrides.model && !environment.NATLANG_PROFILE && !environment.NATLANG_PROVIDER
    && !environment.NATLANG_SERVER && !environment.NATLANG_MODEL ? programModelProfile(program, config.profiles) : undefined;
  const selected = declared?.name ?? name ?? environment.NATLANG_PROFILE ?? config.defaultProfile ?? 'default';
  const hasConfiguredProfile = Boolean(declared || (config.profiles && Object.hasOwn(config.profiles, selected)));
  const configured = declared?.profile ?? config.profiles?.[selected] ?? {};
  const provider = overrides.provider ?? environment.NATLANG_PROVIDER;
  const endpoint = environment.NATLANG_SERVER;
  const envProtocol = (environment.NATLANG_PROTOCOL ?? environment.NATLANG_MODEL_PROTOCOL)?.trim().toLowerCase();
  const wantsChunkyProfile = !provider && (
    envProtocol === 'chunky'
    || (selected === 'chunky' && !hasConfiguredProfile && Boolean(endpoint || environment.NATLANG_CHUNKY_URL?.trim()))
  );
  const forceLocal = Boolean(environment.NATLANG_LOCAL && !['0', 'false', 'off'].includes(environment.NATLANG_LOCAL.trim().toLowerCase()));
  const hasExplicitSelector = Boolean(
    hasConfiguredProfile || Object.keys(configured).length > 0 || name || program || wantsChunkyProfile ||
    provider || endpoint || overrides.model || environment.NATLANG_PROFILE || environment.NATLANG_MODEL ||
    environment.NATLANG_MODEL_PATH || environment.NATLANG_TEMPLATE || environment.NATLANG_MODEL_CONTEXT_TOKENS || forceLocal,
  );
  const autoDetected = hasExplicitSelector ? undefined : detectHostedApiKey(environment);
  const autoProfile: ModelProfile = !autoDetected ? {} : autoDetected.baseUrl
    ? { endpoint: autoDetected.baseUrl, model: autoDetected.model, ...(autoDetected.apiKeyEnv ? { apiKeyEnv: autoDetected.apiKeyEnv } : {}) }
    : { provider: autoDetected.provider, model: autoDetected.model, ...(autoDetected.apiKeyEnv ? { apiKeyEnv: autoDetected.apiKeyEnv } : {}) };
  const profile: ModelProfile = effectiveModelProfile({ ...configured, ...autoProfile,
    ...(wantsChunkyProfile ? {
      protocol: 'chunky' as const,
      ...(endpoint || environment.NATLANG_CHUNKY_URL?.trim()
        ? { endpoint: endpoint ?? environment.NATLANG_CHUNKY_URL?.trim() ?? configured.endpoint }
        : {}),
      provider: undefined,
      native: undefined,
      local: undefined,
    } : {}),
    ...(provider ? {
      provider,
      ...(configured.provider !== provider ? { model: undefined } : {}),
      endpoint: undefined,
      chatCompletionsUrl: undefined,
      protocol: undefined,
      chunky: undefined,
      local: undefined,
      request: undefined,
      native: undefined,
    } : {}),
    ...(endpoint && !provider ? { endpoint, provider: undefined, piOptions: undefined, native: undefined,
      chatCompletionsUrl: undefined, piPayload: undefined, piMode: undefined, modelOptions: undefined, local: undefined,
      ...(parseEnvBoolean(environment.NATLANG_NEURALESE_SERVER) !== undefined
        ? { neuraleseServer: parseEnvBoolean(environment.NATLANG_NEURALESE_SERVER) }
        : {}) } : {}),
    ...(overrides.model ?? environment.NATLANG_MODEL ? { model: overrides.model ?? environment.NATLANG_MODEL } : {}),
    ...(environment.NATLANG_CONCURRENCY ? { concurrency: Number(environment.NATLANG_CONCURRENCY) } : {}) }, environment);
  return { name: selected, configPath, profile, choice: resolveModelChoice(profile), nativeSources: config.nativeSources ?? {} };
}

/**
 * Materialize an already resolved choice without changing what it identifies. Late local overrides must be resolved
 * before stock defaults are merged; they cannot be separated from an explicit request after the fact.
 */
export function profileEnvironment(choice: ResolvedModelChoice, environment: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const changed = (setting: string): never => {
    throw new Error(`model-configuration-changed: ${setting} differs from the resolved model choice; ` +
      'call resolveModelChoice(profile, environment) first, or use createManagedModelSession(profile, environment).');
  };
  if (environment.NATLANG_DECISION_REPLY && environment.NATLANG_DECISION_REPLY !== (choice.decisionReply ?? 'auto'))
    changed('NATLANG_DECISION_REPLY');
  if (choice.kind !== 'managed-local') return environment;
  const profile = effectiveModelProfile({ local: choice.local, decisionReply: choice.decisionReply }, {});
  const effective = effectiveModelProfile(profile, environment);
  const fields = { NATLANG_MODEL_PATH: 'modelPath', NATLANG_TEMPLATE: 'template', NATLANG_LLAMA_SERVER: 'server',
    NATLANG_MODEL_CONTEXT_TOKENS: 'contextTokens' } as const;
  for (const [key, field] of Object.entries(fields))
    if (profile.local?.[field] !== effective.local?.[field]) changed(key);
  const materialized = { ...environment };
  for (const [key, field] of Object.entries(fields)) {
    const value = profile.local?.[field];
    if (value !== undefined) materialized[key] = String(value);
  }
  return materialized;
}

/** Explicit compatibility identity without authentication material. Profiles are caller-declared metadata. */
export function executorIdentityForChoice(choice: ResolvedModelChoice): import('../adaptation/types.js').ExecutorIdentity {
  const credential = /(?:api.?key|authorization|password|credential|secret|access.?token|refresh.?token)/i;
  const sanitize = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(sanitize);
    if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).filter(([key, value]) =>
      value !== undefined && key.toLowerCase() !== 'headers' && !credential.test(key)).map(([key, value]) => {
        if (typeof value === 'string' && /(?:endpoint|baseurl|url)$/i.test(key)) {
          try { const url = new URL(value); return [key, url.origin + url.pathname]; } catch { /* Non-URL configuration remains explicit metadata. */ }
        }
        return [key, sanitize(value)];
      }));
    return input;
  };
  const configuration = sanitize(choice) as Record<string, unknown>;
  delete configuration.concurrency; delete configuration.batching;
  // A managed native server is identified by the checkpoint it serves, not by how it is launched.
  if (choice.kind === 'external' && choice.managedNative) configuration.managedNative = { sha256: choice.managedNative.sha256 };   // how many requests run at once does not change what the model does
  const behaviorHeaders = Object.fromEntries(Object.entries(choice.headers ?? {}).filter(([key]) => !credential.test(key)));
  if (Object.keys(behaviorHeaders).length) configuration.headersHash = fingerprint(behaviorHeaders, 'natlang.model-headers/v1');
  if (choice.kind === 'external') {
    const url = new URL(choice.endpoint); configuration.endpoint = url.origin + url.pathname;
  }
  if (choice.kind === 'external' && choice.protocol === 'chunky') {
    return { id: 'chunky:' + choice.model, configuration };
  }
  return { id: choice.kind + ':' + ('provider' in choice ? choice.provider + ':' : '') + choice.model, configuration };
}

/**
 * An API key for an endpoint profile's `apiKeyEnv` saved by the dashboard (the Pi credential store, entry `env:NAME`),
 * used when the environment variable is unset. Provider profiles keep their keys under the provider's own entry.
 */
export function storedApiKey(name: string, environment: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = environment[name];
  if (value) return value;
  try {
    const credential = JSON.parse(readFileSync(join(defaultNatlangConfigDirectory(environment), 'credentials',
      `${encodeURIComponent(`env:${name}`)}.json`), 'utf8')) as { type?: string; key?: string };
    return credential.type === 'api_key' && credential.key ? credential.key : undefined;
  } catch { return undefined; }
}
