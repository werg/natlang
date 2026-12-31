import { activeNativeAdapters } from '../native/model-recording.js';
import { perRequestLora } from './lora-scales.js';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_LOCAL_MODEL, type LocalModelRelease } from '../llama/model-catalog.js';
import { openAICompatibleModelTurn, serverContextWindow, type OpenAICompatibleOptions } from './openai-compatible.js';
import { fetchModel, openAIEndpointRoot } from './chat-completion.js';
import { neuraleseServerModelTurn } from './neuralese-server.js';
import { ensureNativeServer, stopNativeServer } from './native-managed.js';
import { schedulerForSettings } from './scheduler.js';
import type { Scheduler } from './scheduler.js';
import type { SlotPlan } from '../llama/slots.js';
import type { WarmPrefix } from '../package/warm.js';
import { autoFramedScores } from '../native/decision-frame.js';
import { scoreAll } from './decision-scoring.js';
import { systemOneDecisionScorer } from './system-one.js';
import type { DecisionRequest, DecisionScores, ModelTurn, ModelTurnRequest, SessionTurnOptions } from '../protocol/model.js';
import type { LlamaRuntimeDiscovery, LlamaServerInspection } from '../llama/runtime.js';
import * as models from '../llama/models.js';
import { createLlamaServer, resolveMmprojPath, templateKwargs, supportsNativeStates as supportsStates,
  type LlamaAttachment, type LlamaLauncher, type PositionMemoryServerOptions } from '../llama/server.js';
import { nodeLlamaHost } from '../llama/node.js';
import { profileEnvironment, resolveModelChoice, storedApiKey, type ModelProfile, type ResolvedModelChoice } from './config.js';
import { createChunkyDriver, type ChunkyModelDriver } from './chunky-driver.js';
export { profileEnvironment } from './config.js';

export { DEFAULT_LOCAL_MODEL, STOCK_MODELS, stockModel, type LocalModelRelease } from '../llama/model-catalog.js';
export { runtimeLabel, warmTag } from '../llama/models.js';

/**
 * The Node binding of the managed llama.cpp machinery (llama/): the model session the CLI and `@natlang/node` use, and the
 * environment-based entry points over a Node host (`nodeLlamaHost`). Hosts with their own supervisor use `@natlang/node/llama`.
 */
export type { ModelProfile } from './config.js';
export type ManagedModelStatus = { source: 'external' | 'managed-local' | 'pi-provider'; endpoint: string | null;
  model: string; executable: string | null; modelPath: string | null; running: boolean;
  /** A managed server's stock model and llama.cpp build (undefined for other backends and configured GGUFs). */
  release?: LocalModelRelease; runtimeBuild?: number | null;
  /** The llama.cpp build and commit, git-describe style (`b12067ga6401bb`): fork builds all report build 1. */
  runtime?: string | null;
  /** The prompt openings this session warmed (prefilled and saved, or restored) on a managed server. */
  warm?: WarmPrefix[];
  /** The session uses a server another process keeps loaded (model/shared-server.ts). */
  shared?: boolean };
export type ManagedModelSession = { prepare(): Promise<ManagedModelStatus>;
  /** A native reference server's artifact store, for uploading tuned artifacts and states; undefined otherwise. */
  nativeArtifacts?(): import('./neuralese-server.js').HttpNeuraleseStore | undefined;
  /** Requests carry native content parts (native-state imports); wrappers must keep this marker. */
  readonly neuralese?: boolean;
  /** The backend is one of natlang's servers (the native server or the managed llama.cpp fork): it applies guided
   * generation (the `guidance` request field). */
  readonly guidance?: boolean;
  /** The backend continues a reply cut off at its length limit (`ModelTurnRequest.continue`): the managed llama.cpp server. */
  readonly continuesReplies?: boolean;
  /** The backend accepts inline OpenAI-compatible `image_url` content parts for `Image` values. */
  readonly images?: boolean;
  neuraleseRuntime?(): Promise<import('../native/neuralese.js').NeuraleseRuntimeOptions | undefined>;
  vllmStacks?(names: Iterable<string>): void;
  /** One turn; `options` carry the driver's turn options (`onDelta`) and, for a Pi provider backend, `onProgress`. */
  turn(request: ModelTurnRequest, signal?: AbortSignal, options?: SessionTurnOptions): Promise<ModelTurn>;
  /** Score finite replies (decision readout); fails with `decision-unsupported` where the backend cannot. */
  decide(request: DecisionRequest, signal?: AbortSignal): Promise<DecisionScores>;
  /** False when the backend can never score replies (a Pi provider): its runtime driver then carries no `decide`. */
  readonly scoresReplies?: boolean;
  /** Default decision-opening preference for this backend (`legacy` for custom/trained local GGUFs). */
  readonly decisionOpening?: 'compact' | 'legacy';
  /** The model's context window as its server reports it (undefined when it does not say). */
  contextWindow(): Promise<number | undefined>;
  /** Managed llama.cpp only: start the server and warm the prompt opening this request would send (llama/warm.ts),
   * without generating. `natlang setup` uses it so the first runs start warm. */
  warm?(request: ModelTurnRequest): Promise<WarmPrefix[]>;
  status(): ManagedModelStatus; close(): Promise<void>;
  /** The session's model scheduler (undefined for Pi provider backends): queue, batch records and occupancy. */
  scheduler: Scheduler | undefined;
  /** The slot sizing of a managed local server once it has started (null otherwise). */
  slotPlan(): SlotPlan | null };
export type ManagedModelRuntimeOptions = { ensureRuntime?:
  (discovery: LlamaRuntimeDiscovery) => Promise<LlamaServerInspection | null>;
  /** Consent to download a missing stock model (true: download it); without it a missing model is an error. */
  ensureModel?: (release: LocalModelRelease) => Promise<boolean>;
  /** Tuned weight adapters (GGUF LoRA exports of the active release) to load at server start, keyed by artifact ID.
   * Each request then applies only its own call's stack through per-request `lora` scales. */
  loraAdapters?: () => readonly { readonly id: string; readonly path: string }[];
  /** Native state span files (tuned soft states) the managed server loads with `--native-state` (the llama.cpp fork). */
  nativeStates?: () => readonly { readonly id: string; readonly path: string }[];
  /** Shared-Basis LoRA basis files the managed server loads with `--shared-basis` (implies `--lora-per-sequence`). */
  sharedBasisFiles?: readonly string[] | (() => readonly string[]);
  /** Position-Memory bundle directory or `.gguf` file the managed server loads with `--position-memory-dir`. */
  positionMemoryPath?: string;
  /** Position-Memory bundle and optional retrieval overrides (`--position-memory-*`). */
  positionMemory?: PositionMemoryServerOptions;
  /** Optional scope label override for Position-Memory (`--position-memory-scope`). */
  positionMemoryScope?: string;
  /** Optional top-k retrieval override for Position-Memory (`--position-memory-top-k`). */
  positionMemoryTopK?: number;
  /** Optional retrieval threshold override for Position-Memory (`--position-memory-threshold`). */
  positionMemoryThreshold?: number;
  /** Multimodal vision projector GGUF the managed server loads with `--mmproj`. */
  mmprojPath?: string;
  /** Visual-presence-gated LoRA GGUF the managed server loads with `--visual-lora` (implies `--lora-init-without-apply`). */
  visualLoraPath?: string;
  /** Optional custom launcher for the managed llama-server (host-supervised launch). */
  launch?: LlamaLauncher;
  /** Optional pre-started llama-server attachment (no process spawned). */
  attach?: LlamaAttachment;
  /** Native reference server: request exact sampling receipts (`x_natlang_rl_capture`) on every turn, for RL rollouts. */
  rlCapture?: boolean;
  /** With rlCapture: also record the sampler's top-k log-probs at each sampled position (`x_natlang_rl_top_k`,
   * score-centered RL). */
  rlTopK?: number;
  /** Optional `ChunkyMegachunkBridge` shared when the resolved profile uses `protocol: 'chunky'`. */
  chunkyBridge?: import('./chunky-megachunk-bridge.js').ChunkyMegachunkBridge };


/** Where a stock model is downloaded to (the checkout's models/ directory is used first when it holds the file). */
export const stockModelPath = (release: LocalModelRelease, environment: NodeJS.ProcessEnv = process.env): string =>
  models.stockModelPath(nodeLlamaHost(environment), release);

export const localModelPrerequisites = (environment: NodeJS.ProcessEnv = process.env, release: LocalModelRelease = DEFAULT_LOCAL_MODEL) =>
  models.localModelPrerequisites(nodeLlamaHost(environment), release);

/** The slot count a managed local server would start with, and why (`natlang doctor`). */
export const localSlotPlan = (local: ModelProfile['local'], environment: NodeJS.ProcessEnv = process.env,
  modelPath?: string | null, release: LocalModelRelease = DEFAULT_LOCAL_MODEL): SlotPlan =>
  models.localSlotPlan(nodeLlamaHost(environment), local, modelPath, release);

export const managedModelSha256 = (environment: NodeJS.ProcessEnv = process.env, release: LocalModelRelease = DEFAULT_LOCAL_MODEL): Promise<string> =>
  models.managedModelSha256(nodeLlamaHost(environment), release);

/** The download of `release` another live process is writing now (its `.partial-<pid>` file), if any. */
export const stockModelDownload = (release: LocalModelRelease, environment: NodeJS.ProcessEnv = process.env) =>
  models.stockModelDownload(nodeLlamaHost(environment), release);

/** The stock model's verified local file, downloaded first when absent (with progress on `error`). */
export const ensureStockModel = (release: LocalModelRelease, environment: NodeJS.ProcessEnv = process.env,
  error: NodeJS.WritableStream = process.stderr, onProgress?: (received: number, total: number) => void): Promise<string> =>
  models.ensureStockModel(nodeLlamaHost(environment, error), release, onProgress);

/** Whether a llama-server binary imports native state spans exactly (`--native-state`, the llama.cpp fork). */
export const supportsNativeStates = (executable: string, environment: NodeJS.ProcessEnv = process.env): boolean =>
  supportsStates(nodeLlamaHost(environment), executable);

/** Whether a `/v1/neuralese/info` payload advertises active inline image support (`native.images: true`). */
export function neuraleseInfoSupportsImages(info: unknown): boolean {
  if (!info || typeof info !== 'object') return false;
  const record = info as Record<string, unknown>;
  if (record['native.images'] === true) return true;
  const native = record.native as Record<string, unknown> | undefined;
  if (native?.images === true) return true;
  const bridge = record.vision_bridge as Record<string, unknown> | undefined;
  if (bridge?.mmproj_loaded === true) return true;
  return Array.isArray(record.capabilities) && record.capabilities.includes('native.images');
}

/**
 * Inspect whether a `/v1/neuralese/info` payload explicitly declares inline image support (`true` or `false`),
 * or leaves it unspecified (`undefined`, e.g. non-NatLang OpenAI endpoints or minimal mocks).
 */
export function neuraleseInfoDeclaresImages(info: unknown): boolean | undefined {
  if (neuraleseInfoSupportsImages(info)) return true;
  if (!info || typeof info !== 'object') return undefined;
  const record = info as Record<string, unknown>;
  if (record['native.images'] === false) return false;
  const native = record.native as Record<string, unknown> | undefined;
  if (native?.images === false) return false;
  const bridge = record.vision_bridge as Record<string, unknown> | undefined;
  if (bridge?.mmproj_loaded === false) return false;
  return undefined;
}

/** Whether a `/v1/neuralese/info` payload advertises Shared-Basis LoRA / `x_natlang_adapters` support. */
export function neuraleseInfoSupportsSharedBasis(info: unknown): boolean {
  if (!info || typeof info !== 'object') return false;
  const record = info as Record<string, unknown>;
  if (
    record.shared_basis === true ||
    record.sharedBasis === true ||
    record.x_natlang_adapters === true ||
    record['native.shared_basis'] === true
  ) {
    return true;
  }
  if (Array.isArray(record.shared_basis_files) && record.shared_basis_files.length > 0) return true;
  const native = record.native as Record<string, unknown> | undefined;
  if (
    native?.shared_basis === true ||
    native?.sharedBasis === true ||
    native?.x_natlang_adapters === true
  ) {
    return true;
  }
  const caps = Array.isArray(record.capabilities) ? record.capabilities : [];
  return caps.includes('shared_basis') || caps.includes('native.shared_basis') || caps.includes('x_natlang_adapters');
}

export function createManagedModelSession(profile: ModelProfile,
  environment: NodeJS.ProcessEnv = process.env, error: NodeJS.WritableStream = process.stderr,
  runtimeOptions: ManagedModelRuntimeOptions = {}): ManagedModelSession {
  return createResolvedModelSession(resolveModelChoice(profile, environment), environment, error, runtimeOptions);
}

export function createResolvedModelSession(choice: ResolvedModelChoice,
  environment: NodeJS.ProcessEnv = process.env, error: NodeJS.WritableStream = process.stderr,
  runtimeOptions: ManagedModelRuntimeOptions = {}): ManagedModelSession {
  environment = profileEnvironment(choice, environment);
  const external = choice.kind === 'external' ? choice : null;
  const managed = choice.kind === 'managed-local' ? choice : null;
  type PiBackend = ReturnType<(typeof import('./pi-provider.js'))['createPiModelBackend']>;
  let pi: Promise<PiBackend> | null = null;
  const piBackend = () => {
    if (choice.kind !== 'pi-provider') throw new Error('Pi backend requires a Pi provider choice');
    return pi ??= import('./pi-provider.js').then(module =>
      module.createPiModelBackend(choice.provider, choice.model, environment, choice.apiKeyEnv,
        choice.headers, choice.piOptions, choice.modelOptions, choice.piMode, choice.piPayload));
  };
  let closed = false;
  const release = managed?.release ?? DEFAULT_LOCAL_MODEL;
  // The managed llama.cpp server (llama/server.ts), over the Node host.
  // True latent Neuralese splicing by default for `'span'` states (`NATLANG_NEURALESE_SPAN_IN_CONTEXT=1` opts in to debug text fallback).
  const llamaEnv: NodeJS.ProcessEnv = environment.NATLANG_NEURALESE_SPAN_IN_CONTEXT === undefined
    ? { ...environment, NATLANG_NEURALESE_SPAN_IN_CONTEXT: '0' }
    : environment;
  const configuredMmproj = managed ? Boolean(resolveMmprojPath({ mmprojPath: runtimeOptions.mmprojPath, local: managed.local }, environment)) : false;
  let serverReportsImages = false, imagesProbed = false;
  let externalReportsSharedBasis = false, externalInfoProbed = false;
  let externalDeclaredImages: boolean | undefined;
  const inlineImagesAllowed = () => environment.NATLANG_INLINE_IMAGES !== '0';
  const managedImagesEnabled = () => inlineImagesAllowed() && (configuredMmproj || serverReportsImages);
  const externalImagesEnabled = () => inlineImagesAllowed() && external?.protocol !== 'chunky' && !systemOne && externalDeclaredImages !== false;
  const llama = managed ? createLlamaServer(nodeLlamaHost(llamaEnv, error), { release, local: managed.local, chatTemplateKwargs: templateKwargs(managed),
    ...(runtimeOptions.ensureRuntime ? { ensureRuntime: runtimeOptions.ensureRuntime } : {}),
    ...(runtimeOptions.ensureModel ? { ensureModel: runtimeOptions.ensureModel } : {}),
    ...(runtimeOptions.loraAdapters ? { loraAdapters: runtimeOptions.loraAdapters } : {}),
    ...(runtimeOptions.nativeStates ? { nativeStates: runtimeOptions.nativeStates } : {}),
    ...(runtimeOptions.sharedBasisFiles ? { sharedBasisFiles: runtimeOptions.sharedBasisFiles } : {}),
    ...(runtimeOptions.positionMemoryPath ? { positionMemoryPath: runtimeOptions.positionMemoryPath } : {}),
    ...(runtimeOptions.positionMemory ? { positionMemory: runtimeOptions.positionMemory } : {}),
    ...(runtimeOptions.positionMemoryScope ? { positionMemoryScope: runtimeOptions.positionMemoryScope } : {}),
    ...(runtimeOptions.positionMemoryTopK !== undefined ? { positionMemoryTopK: runtimeOptions.positionMemoryTopK } : {}),
    ...(runtimeOptions.positionMemoryThreshold !== undefined ? { positionMemoryThreshold: runtimeOptions.positionMemoryThreshold } : {}),
    ...(runtimeOptions.mmprojPath !== undefined ? { mmprojPath: runtimeOptions.mmprojPath } : {}),
    ...(runtimeOptions.visualLoraPath !== undefined ? { visualLoraPath: runtimeOptions.visualLoraPath } : {}),
    ...(runtimeOptions.launch ? { launch: runtimeOptions.launch } : {}),
    ...(runtimeOptions.attach ? { attach: runtimeOptions.attach } : {}) }) : null;
  // One scheduler over every request of the session; a server found unable to score is not asked again. A managed
  // server's concurrency is its slot count unless configured, and is set once the server has started.
  const scheduler = choice.kind === 'pi-provider' ? undefined : schedulerForSettings(choice);
  const systemOne = external?.decisionProtocol === 'systemone' ? systemOneDecisionScorer({ endpoint: external.endpoint,
    model: external.model, headers: external.headers, apiKey: storedApiKey(external.apiKeyEnv, environment), concurrency: scheduler }) : undefined;
  const tunedRequest = (adapters?: readonly { readonly id: string; readonly scale?: number }[]) =>
    perRequestLora(llama!.loraIndex, 'the managed model server', adapters);
  const isChunky = external?.protocol === 'chunky';
  let chunkyDriver: ChunkyModelDriver | undefined;
  const getChunkyDriver = (): ChunkyModelDriver => chunkyDriver ??= createChunkyDriver({
    endpoint: external!.endpoint,
    apiKey: storedApiKey(external!.apiKeyEnv, environment),
    headers: external!.headers,
    modelId: external!.model,
    ...(runtimeOptions.chunkyBridge ? { bridge: runtimeOptions.chunkyBridge } : {}),
    ...(external!.chunky ?? {}),
  });
  // A native reference server: one driver whose requests carry the exact native adapter stack and state parts.
  let native: ReturnType<typeof neuraleseServerModelTurn> | undefined;
  const nativeDriver = () => native ??= neuraleseServerModelTurn({ endpoint: external!.endpoint, model: external!.model,
    headers: external!.headers, apiKey: storedApiKey(external!.apiKeyEnv, environment), owner: randomUUID(),
    request: runtimeOptions.rlCapture ? { ...external!.request, x_natlang_rl_capture: true,
      ...(runtimeOptions.rlTopK !== undefined ? { x_natlang_rl_top_k: runtimeOptions.rlTopK } : {}) } : external!.request });
  // Managed and external servers are asked at /v1/natlang/score first (single readouts included). Python native
  // and SGLang servers provide it; HTTP 404/405/501 without explicit score-failure evidence fall back to prompt
  // log-probabilities. Other failures stay errors and do not permanently disable scoring for the session.
  const external_score = choice.kind === 'external' && !isChunky && choice.batching?.scoreEndpoint === undefined;
  const openai = (options: OpenAICompatibleOptions) => {
    const built = openAICompatibleModelTurn({ ...options, concurrency: scheduler,
      scoreEndpoint: choice.kind === 'pi-provider' ? undefined : choice.batching?.scoreEndpoint ?? (choice.kind === 'managed-local' || (external_score ? 'discover' : undefined)),
      ...(choice.kind === 'managed-local' ? { scoreAll: true, continuesReplies: true, images: managedImagesEnabled() } : external_score ? { scoreAll: true, images: externalImagesEnabled() } : { images: externalImagesEnabled() }),
      ...(choice.kind === 'managed-local'
        ? { tunedRequest, loraIndex: () => llama!.loraIndex, sharedBasis: true, nativeStates: () => llama!.nativeStatesLoaded }
        : externalReportsSharedBasis ? { sharedBasis: true } : {}) });
    Object.defineProperty(built, 'images', {
      get: () => (choice.kind === 'managed-local' ? managedImagesEnabled() : externalImagesEnabled()),
      enumerable: true,
      configurable: true,
    });
    return built;
  };
  // One driver per server: its scheduler, request limit and decision coalescer are what turns and readouts that
  // arrive together share, so they are not rebuilt per request.
  const drivers = new Map<string, ReturnType<typeof openai> | ReturnType<typeof nativeDriver>>();
  const driver = (options: OpenAICompatibleOptions) => {
    const key = `${options.endpoint}\n${options.model}`;
    let built = drivers.get(key);
    if (!built) drivers.set(key, built = external?.neuraleseServer ? Object.assign(nativeDriver(),
      { contextWindow: () => serverContextWindow(options) }) : openai(options));
    return built as ReturnType<typeof openai>;
  };
  let unscored: string | null = null, sized = false;

  const start = async (): Promise<OpenAICompatibleOptions> => {
    if (closed) throw new Error('model session is closed');
    if (external?.managedNative) await ensureNativeServer(external.managedNative, environment, error);
    if (external) {
      const apiKey = storedApiKey(external.apiKeyEnv, environment);
      if (!isChunky && !systemOne && !externalInfoProbed && external.endpoint) {
        externalInfoProbed = true;
        try {
          const probeHeaders: Record<string, string> = {
            ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
            ...(external.headers ?? {}),
          };
          const response = await fetchModel(openAIEndpointRoot(external.endpoint) + '/v1/neuralese/info', {
            signal: AbortSignal.timeout(2000),
            ...(Object.keys(probeHeaders).length ? { headers: probeHeaders } : {}),
          });
          if (response.ok) {
            const info = await response.json();
            externalReportsSharedBasis = neuraleseInfoSupportsSharedBasis(info);
            externalDeclaredImages = neuraleseInfoDeclaresImages(info);
          }
        } catch { /* non-NatLang external OpenAI servers do not serve /v1/neuralese/info */ }
      }
      return { endpoint: external.endpoint, chatCompletionsUrl: external.chatCompletionsUrl,
        model: external.model, headers: external.headers,
        request: external.request, apiKey };
    }
    const endpoint = await llama!.start();
    if (!sized) {
      sized = true;
      if (scheduler && managed!.batching?.maxConcurrent === undefined && managed!.concurrency === undefined) scheduler.setMaxConcurrent(llama!.plan()!.slots);
    }
    if (!imagesProbed && !configuredMmproj) {
      imagesProbed = true;
      try {
        const response = await fetchModel(openAIEndpointRoot(endpoint) + '/v1/neuralese/info', {
          signal: AbortSignal.timeout(2000),
          ...(choice.headers ? { headers: choice.headers } : {}),
        });
        if (response.ok) serverReportsImages = neuraleseInfoSupportsImages(await response.json());
      } catch { /* older or non-fork llama-server without /v1/neuralese/info */ }
    }
    // Prefix caching: a slot keeps the previous prompt's KV, so calls that share a prefix skip its prefill.
    return { endpoint, model: choice.model, headers: choice.headers,
      request: { cache_prompt: true, ...managed!.request } };
  };

  let window: Promise<number | undefined> | undefined;
  return {
    async prepare() { if (choice.kind === 'pi-provider') await (await piBackend()).prepare(); else await start(); return this.status(); },
    async turn(request, signal, turnOptions) {
      signal?.throwIfAborted();
      if (systemOne) throw new Error('decision-model-required: this System One profile only scores decisions and cannot generate text or use tools');
      if (choice.kind === 'pi-provider') return (await piBackend()).turn(request, signal, turnOptions);
      if (isChunky) {
        await start(); signal?.throwIfAborted();
        return await getChunkyDriver()(request, signal, turnOptions);
      }
      const options = await start(); signal?.throwIfAborted();
      const admitted = llama ? await llama.admit(request, signal) : undefined;
      // The HTTP driver streams deltas; aggregate progress is a Pi backend's report.
      try { return await (turnOptions?.onDelta ? driver(options)(request, signal, { onDelta: turnOptions.onDelta }) : driver(options)(request, signal)); }
      finally { admitted?.release(); }
    },
    ...(llama ? { async warm(request: ModelTurnRequest) {
      await start();
      (await llama.admit(request)).release();
      return llama.status().warm;
    } } : {}),
    async decide(request, signal) {
      signal?.throwIfAborted();
      if (choice.kind === 'pi-provider') throw new Error('decision-unsupported: Pi provider backends cannot score replies');
      if (unscored) throw new Error(unscored);
      if (systemOne) { await start(); return systemOne(request, signal); }
      if (isChunky) {
        await start(); signal?.throwIfAborted();
        return await autoFramedScores(request, choice.decisionReply ?? 'auto', items => scoreAll(getChunkyDriver().decide!, items, signal));
      }
      const options = await start();
      // The readout asks for a bare JSON value; a model that answers in another form is asked for, and scored on, the
      // form it answers in: the profile's `decisionReply`, by default `auto` (the form the model puts more probability on).
      try { return await autoFramedScores(request, choice.decisionReply ?? 'auto', items => scoreAll(driver(options).decide, items, signal)); }
      catch (error) { if (String((error as Error)?.message).startsWith('decision-unsupported')) unscored = (error as Error).message; throw error; }
    },
    contextWindow() {
      if (choice.kind === 'pi-provider') return window ??= piBackend().then(backend => backend.contextWindow());
      if (systemOne || isChunky) return Promise.resolve(undefined);
      return window ??= start().then(options => driver(options).contextWindow(), () => undefined);
    },
    status() {
      if (choice.kind === 'pi-provider') return { source: 'pi-provider', endpoint: null, model: `${choice.provider}/${choice.model}`,
        executable: null, modelPath: null, running: false };
      if (external) return { source: 'external', endpoint: external.endpoint, model: external.model,
        executable: null, modelPath: null, running: false };
      const server = llama!.status();
      return { source: 'managed-local', endpoint: server.endpoint, model: choice.model, executable: server.executable,
        modelPath: environment.NATLANG_MODEL_PATH ? resolve(environment.NATLANG_MODEL_PATH) : null, running: server.running,
        ...(environment.NATLANG_MODEL_PATH ? {} : { release }), runtimeBuild: server.runtimeBuild, runtime: server.runtime, warm: server.warm,
        ...(server.shared ? { shared: true } : {}) };
    },
    scheduler,
    /** The native reference server's artifact store (uploads of tuned artifacts and states), when this is one. */
    nativeArtifacts() { return external?.neuraleseServer ? nativeDriver().artifacts : undefined; },
    neuralese: !!external?.neuraleseServer,
    guidance: !!external?.neuraleseServer || choice.kind === 'managed-local',
    continuesReplies: choice.kind === 'managed-local',
    get images() {
      if (!inlineImagesAllowed()) return false;
      if (choice.kind === 'managed-local') return configuredMmproj || serverReportsImages;
      return choice.kind === 'external' && externalImagesEnabled();
    },
    // A Pi provider has no scorer. A decision needs a separately configured scoring model.
    scoresReplies: choice.kind !== 'pi-provider',
    // Locally-trained custom GGUFs served via llama-server stay on their trained tool-shaped opening unless opted in.
    ...(choice.kind === 'managed-local' && !choice.release ? { decisionOpening: 'legacy' as const } : {}),
    async neuraleseRuntime() {
      if (!external?.neuraleseServer) return undefined;
      await start(); return nativeDriver().neuraleseRuntime();
    },
    slotPlan() { return llama?.plan() ?? null; },
    async close() {
      closed = true;
      scheduler?.close();
      if (pi) await pi.then(backend => backend.close(), () => undefined);
      if (chunkyDriver) await chunkyDriver.close().catch(() => undefined);
      await llama?.close();
      if (external?.managedNative) await stopNativeServer(external.endpoint);
    },
  };
}
