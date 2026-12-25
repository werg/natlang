/**
 * One managed llama.cpp server: find or install its runtime, resolve its model and chat template, size its slots, start
 * it (shared by every natlang process that needs the same model, settings, adapters and native states, llama/shared.ts;
 * or one the host supervises itself), keep the warm prompt
 * openings (llama/warm.ts) saved and restored in its slots, and stop it. Mechanism only; what to ask the model, how
 * requests are queued and how replies are scored belong to the caller, which reads `start()`'s endpoint.
 *
 * Who runs the process is the host's choice (llama/host.ts):
 * - by default the package spawns llama-server through `host.processes` and waits for its health check (`spawnLauncher`);
 * - a host with its own supervisor passes `launch`, which receives the exact command, arguments and endpoint and returns
 *   once the server answers (the package still plans slots and warm states around it);
 * - a host that already runs a server passes `attach` and nothing is started.
 */
import { DEFAULT_LOCAL_MODEL, type LocalModelRelease } from './model-catalog.js';
import { basename } from 'node:path';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import type { ModelTurnRequest } from '../protocol/model.js';
import type { WarmPrefix } from '../package/warm.js';
import type { LlamaHost, LlamaProcess } from './host.js';
import { cpuOnlyNotice, describeLlamaRuntime, type LlamaRuntimeDiscovery, type LlamaServerInspection } from './runtime.js';
import { ensureModel, localModelPrerequisites, stockModelDownload, localModelContextTokens, localSlotPlan, managedModelSha256, runtimeLabel, templatePath, warmTag } from './models.js';
import { acquireSharedServer, readSharedServerAt, sharedIdleSeconds, sharedPaths, sharedServerKey, sharedServersDirectory, sharingEnabled, type SupervisedServer } from './shared.js';
import { createHash } from 'node:crypto';
import { configuredContextTokens, type LocalServerSettings, type SlotPlan } from './slots.js';
import { openingOf, pruneWarmStates, warmOpening } from './warm.js';

/** A llama-server invocation the package has decided on. */
export type LlamaLaunch = { command: string; args: readonly string[]; port: number; endpoint: string };
/** A launched server: stop it. Resolves `launch` only once the server answers its health check. */
export type LlamaLaunched = { stop(): Promise<void> };
/** Start a llama-server. `signal` aborts when the server is closed while starting; honor it by stopping what was started. */
export type LlamaLauncher = (launch: LlamaLaunch, signal: AbortSignal) => Promise<LlamaLaunched>;

/** A server the host already runs, to plan around without starting it. It is serving: attach only once its load has completed. */
export type LlamaAttachment = { endpoint: string; slots: number; contextPerSlot: number;
  /** The GGUF it serves and its llama-server build as `runtimeLabel` writes it: a warm state restores only into the same pair. */
  modelSha256: string; runtime: string | null;
  /** It was started with `--slot-save-path` set to `host.directories.warmPrefixes`, so warm openings can be saved and restored. */
  warm?: boolean;
  /** Required with warm:true: a stable identity of its exact chat template, template arguments and cache-affecting
   * server settings. Use warm:false when the host cannot declare these; no identity is guessed from the endpoint. */
  renderingIdentity?: string };

/** Position-Memory bundle and optional retrieval overrides passed to `llama-server` (`--position-memory-*`). */
export type PositionMemoryServerOptions = {
  /** Directory with `position-memory.gguf` (+ optional `kb.bin`) or a `.gguf` file (`--position-memory-dir`). */
  dir: string;
  /** Optional scope label override (`--position-memory-scope`). */
  scope?: string;
  /** Optional top-k retrieval count override (`--position-memory-top-k`). */
  topK?: number;
  /** Optional cosine/verifier retrieval threshold override (`--position-memory-threshold`). */
  threshold?: number;
};

export type LlamaServerOptions = {
  release?: LocalModelRelease;
  local?: LocalServerSettings;
  /** Effective chat-template arguments for generation and scoring. Unset, only a stock model inherits its release's
   * defaults; a configured GGUF inherits none. An explicit null or empty object clears the defaults. */
  chatTemplateKwargs?: Record<string, unknown> | null;
  /** Tuned weight adapters (GGUF LoRA exports) to load at start, keyed by artifact ID; see `LlamaServer.loraIndex`. */
  loraAdapters?: () => readonly { readonly id: string; readonly path: string }[];
  /** Shared-Basis LoRA basis files (GGUF or safetensors) loaded with `--shared-basis` (implies `--lora-per-sequence`). */
  sharedBasisFiles?: readonly string[] | (() => readonly string[]);
  /** Position-Memory artifact bundle directory (`position-memory.gguf` + optional `kb.bin`) or `.gguf` file (`--position-memory-dir`). */
  positionMemoryPath?: string;
  /** Position-Memory bundle and optional retrieval overrides (`--position-memory-dir`, `--position-memory-scope`, `--position-memory-top-k`, `--position-memory-threshold`). */
  positionMemory?: PositionMemoryServerOptions;
  /** Optional scope label override for Position-Memory (`--position-memory-scope`). */
  positionMemoryScope?: string;
  /** Optional top-k retrieval count override for Position-Memory (`--position-memory-top-k`). */
  positionMemoryTopK?: number;
  /** Optional cosine/verifier retrieval threshold override for Position-Memory (`--position-memory-threshold`). */
  positionMemoryThreshold?: number;
  /** Multimodal vision projector GGUF loaded with `--mmproj`. */
  mmprojPath?: string;
  /** Visual-presence-gated LoRA GGUF loaded with `--visual-lora` (scale 0.0 on text-only prompts, 1.0 on image requests; implies `--lora-init-without-apply`). */
  visualLoraPath?: string;
  /** Native state span files (tuned soft states) to load with `--native-state` (the llama.cpp fork). */
  nativeStates?: () => readonly { readonly id: string; readonly path: string }[];
  /** Called when no compatible runtime is found; may install one and return it (a host's consent decides). */
  ensureRuntime?: (discovery: LlamaRuntimeDiscovery) => Promise<LlamaServerInspection | null>;
  /** Called when the stock model file is not downloaded; true lets the server download it (the host may have done so
   * already), false declines. Without it a missing model is an error: a library never downloads gigabytes unasked. */
  ensureModel?: (release: LocalModelRelease) => Promise<boolean>;
  /** Sent with the package's own requests to the server (health, slots, warm states). */
  headers?: Record<string, string>;
  /** Use (or start) the server shared by natlang processes on this machine that need the same model, settings, adapters
   * and native states (llama/shared.ts; default true, NATLANG_SHARED_SERVER=off turns it off). */
  useSharedServer?: boolean;
  launch?: LlamaLauncher;
  attach?: LlamaAttachment;
};

export type LlamaServerStatus = { endpoint: string | null; executable: string | null; running: boolean;
  /** It is a server another process keeps loaded. */
  shared: boolean;
  /** The llama.cpp build number and its `runtimeLabel` (`b<build>g<commit>`). */
  runtimeBuild: number | null; runtime: string | null;
  /** The prompt openings this server warmed (prefilled and saved, or restored). */
  warm: WarmPrefix[] };

export type LlamaServer = {
  /** Start the server if it is not running (once, however many callers) and return its endpoint. Throws when it is closed. */
  start(): Promise<string>;
  /**
   * The gate of one generated turn: start the server, restore or prefill the request's warm opening in its slots, and
   * count the turn as in flight (a warm state needs every slot idle). Call the returned `release` when the turn ends.
   */
  admit(request: ModelTurnRequest, signal?: AbortSignal): Promise<{ endpoint: string; release(): void }>;
  /** The slot sizing once the server has started (null before). */
  plan(): SlotPlan | null;
  /** Adapter artifact ID -> llama-server adapter index, for the adapters loaded at the last start. */
  readonly loraIndex: ReadonlyMap<string, number>;
  /** The native state IDs loaded at the last start. */
  readonly nativeStatesLoaded: ReadonlySet<string>;
  status(): LlamaServerStatus;
  close(): Promise<void>;
};

const serverHelp = new Map<string, string>();
/** Whether a llama-server binary has an option (its `--help`, read once per executable). */
function serverSupports(host: LlamaHost, executable: string, option: string): boolean {
  let help = serverHelp.get(executable);
  if (help === undefined) {
    const result = host.processes.run(executable, ['--help'], { timeoutMs: 20000 });
    serverHelp.set(executable, help = `${result.stdout}${result.stderr}`);
  }
  return help.includes(option);
}
/** Whether a llama-server binary batches different per-request LoRA stacks (`--lora-per-sequence`). */
const supportsPerSequenceLora = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--lora-per-sequence');
/** Whether a llama-server binary imports native state spans exactly (`--native-state`, the llama.cpp fork). */
export const supportsNativeStates = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--native-state');
/** Whether a llama-server binary loads Shared-Basis LoRA basis files (`--shared-basis`, llama.cpp fork `natlang-b12102+`). */
export const supportsSharedBasis = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--shared-basis');
/** Whether a llama-server binary loads Position-Memory bundles (`--position-memory-dir`, llama.cpp fork `natlang-b12102+`). */
export const supportsPositionMemory = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--position-memory-dir');
/** Whether a llama-server binary loads a multimodal vision projector (`--mmproj`). */
export const supportsMmproj = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--mmproj');
/** Whether a llama-server binary loads visual-presence-gated LoRA adapters (`--visual-lora`, llama.cpp fork `9cbf65e47+`). */
export const supportsVisualLora = (host: LlamaHost, executable: string) => serverSupports(host, executable, '--visual-lora');

function parseOptionalPositiveInt(raw: string | undefined, label: string): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw new RangeError(`${label} must be a positive integer`);
  return value;
}

function parseOptionalFiniteNumber(raw: string | undefined, label: string): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be a finite number`);
  return value;
}

/** Resolve Shared-Basis LoRA basis files from explicit options, profile settings, or `NATLANG_LLAMA_SHARED_BASIS`. */
export function resolveSharedBasisFiles(
  options: Pick<LlamaServerOptions, 'sharedBasisFiles' | 'local'> = {},
  environment: NodeJS.ProcessEnv = {},
): string[] {
  const explicit = typeof options.sharedBasisFiles === 'function' ? options.sharedBasisFiles() : options.sharedBasisFiles;
  if (explicit !== undefined) return explicit.map(entry => entry.trim()).filter(Boolean);
  if (options.local?.sharedBasisFiles !== undefined) return options.local.sharedBasisFiles.map(entry => entry.trim()).filter(Boolean);
  const rawEnv = environment.NATLANG_LLAMA_SHARED_BASIS;
  if (!rawEnv || !rawEnv.trim()) return [];
  const separator = process.platform === 'win32' ? /[;,]/ : /[:,]/;
  return rawEnv.split(separator).map(entry => entry.trim()).filter(Boolean);
}

/** Resolve Position-Memory bundle path and retrieval overrides from options, profile settings, or `NATLANG_LLAMA_POSITION_MEMORY*`. */
export function resolvePositionMemoryOptions(
  options: Pick<LlamaServerOptions, 'positionMemory' | 'positionMemoryPath' | 'positionMemoryScope' | 'positionMemoryTopK' | 'positionMemoryThreshold' | 'local'> = {},
  environment: NodeJS.ProcessEnv = {},
): PositionMemoryServerOptions | null {
  const rawDir = options.positionMemory?.dir ?? options.positionMemoryPath ?? options.local?.positionMemoryPath ?? environment.NATLANG_LLAMA_POSITION_MEMORY;
  const dir = typeof rawDir === 'string' ? rawDir.trim() : '';
  if (!dir) return null;
  const rawScope = options.positionMemory?.scope ?? options.positionMemoryScope ?? options.local?.positionMemoryScope ?? environment.NATLANG_LLAMA_POSITION_MEMORY_SCOPE;
  const scope = typeof rawScope === 'string' && rawScope.trim() ? rawScope.trim() : undefined;
  const topK = options.positionMemory?.topK ?? options.positionMemoryTopK ?? options.local?.positionMemoryTopK
    ?? parseOptionalPositiveInt(environment.NATLANG_LLAMA_POSITION_MEMORY_TOP_K, 'NATLANG_LLAMA_POSITION_MEMORY_TOP_K');
  if (topK !== undefined && (!Number.isSafeInteger(topK) || topK < 1))
    throw new RangeError('positionMemoryTopK must be a positive integer');
  const threshold = options.positionMemory?.threshold ?? options.positionMemoryThreshold ?? options.local?.positionMemoryThreshold
    ?? parseOptionalFiniteNumber(environment.NATLANG_LLAMA_POSITION_MEMORY_THRESHOLD, 'NATLANG_LLAMA_POSITION_MEMORY_THRESHOLD');
  if (threshold !== undefined && !Number.isFinite(threshold))
    throw new RangeError('positionMemoryThreshold must be a finite number');
  return {
    dir,
    ...(scope !== undefined ? { scope } : {}),
    ...(topK !== undefined ? { topK } : {}),
    ...(threshold !== undefined ? { threshold } : {}),
  };
}

/** Resolve multimodal projector GGUF path from explicit options, profile settings, or `NATLANG_LLAMA_MMPROJ`. */
export function resolveMmprojPath(
  options: Pick<LlamaServerOptions, 'mmprojPath' | 'local'> = {},
  environment: NodeJS.ProcessEnv = {},
): string | undefined {
  const raw = options.mmprojPath ?? options.local?.mmprojPath ?? environment.NATLANG_LLAMA_MMPROJ;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || undefined;
}

/** Resolve visual-presence-gated LoRA GGUF path from explicit options, profile settings, or `NATLANG_LLAMA_VISUAL_LORA`. */
export function resolveVisualLoraPath(
  options: Pick<LlamaServerOptions, 'visualLoraPath' | 'local'> = {},
  environment: NodeJS.ProcessEnv = {},
): string | undefined {
  const raw = options.visualLoraPath ?? options.local?.visualLoraPath ?? environment.NATLANG_LLAMA_VISUAL_LORA;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || undefined;
}

/** Build the exact llama-server CLI flags for static LoRAs, Shared-Basis LoRAs, multimodal projectors, visual LoRAs, native states, and Position-Memory. */
export function buildLlamaAdapterAndMemoryArgs(input: {
  adapters?: readonly { readonly path: string }[];
  sharedBasisFiles?: readonly string[];
  nativeStates?: readonly { readonly path: string }[];
  positionMemory?: PositionMemoryServerOptions | null;
  mmprojPath?: string;
  visualLoraPath?: string;
  supportsPerSequenceLora?: boolean;
  supportsMmproj?: boolean;
  supportsVisualLora?: boolean;
}): string[] {
  const adapters = input.adapters ?? [];
  const sharedBasisFiles = input.sharedBasisFiles ?? [];
  const nativeStates = input.nativeStates ?? [];
  const positionMemory = input.positionMemory ?? null;
  const mmprojPath = input.mmprojPath?.trim() || undefined;
  const visualLoraPath = input.visualLoraPath?.trim() || undefined;
  const emitMmproj = Boolean(mmprojPath) && input.supportsMmproj !== false;
  const emitVisualLora = Boolean(visualLoraPath) && input.supportsVisualLora !== false;
  const args: string[] = [];
  // Adapters, Shared-Basis bases, and visual-presence-gated LoRAs load off (`--lora-init-without-apply`).
  // `--lora-per-sequence` is always enabled when `sharedBasisFiles` is non-empty (and whenever supported for static/visual LoRAs).
  if (adapters.length || sharedBasisFiles.length || emitVisualLora) {
    args.push('--lora-init-without-apply');
    if (input.supportsPerSequenceLora || sharedBasisFiles.length) args.push('--lora-per-sequence');
  }
  for (const adapter of adapters) args.push('--lora', adapter.path);
  for (const basis of sharedBasisFiles) args.push('--shared-basis', basis);
  if (emitVisualLora) args.push('--visual-lora', visualLoraPath!);
  if (emitMmproj) args.push('--mmproj', mmprojPath!);
  for (const state of nativeStates) args.push('--native-state', state.path);
  if (positionMemory) {
    args.push('--position-memory-dir', positionMemory.dir);
    if (positionMemory.scope !== undefined) args.push('--position-memory-scope', positionMemory.scope);
    if (positionMemory.topK !== undefined) args.push('--position-memory-top-k', String(positionMemory.topK));
    if (positionMemory.threshold !== undefined) args.push('--position-memory-threshold', String(positionMemory.threshold));
  }
  return args;
}

async function stopProcess(child: LlamaProcess): Promise<void> {
  if (child.hasExited()) return;
  child.kill('SIGTERM');
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([child.exited, new Promise<void>(resolveTimeout => { timer = setTimeout(resolveTimeout, 5000); })]);
  if (timer) clearTimeout(timer);
  if (!child.hasExited()) child.kill('SIGKILL');
}

/**
 * Whether no slot of a llama.cpp server is processing (its /slots listing). The server answers between its batches, so a
 * busy server answers late rather than wrongly; a server that cannot answer rejects with why, and the caller reports it.
 */
async function serverIdle(host: LlamaHost, endpoint: string, headers: Record<string, string> | undefined): Promise<boolean> {
  const response = await host.fetch(endpoint + '/slots', headers ? { headers } : {});
  if (!response.ok) throw new Error(`the server's /slots listing answered HTTP ${response.status}`);
  const slots = await response.json() as { is_processing?: boolean }[];
  if (!Array.isArray(slots)) throw new Error('the server\'s /slots listing is not a list');
  return slots.every(slot => !slot.is_processing);
}

/**
 * The default launcher: spawn llama-server through the host and wait for `/health`. The server stops with the process
 * (SIGINT and SIGTERM stop it first, and the signal is raised again only when nothing else handles it, so a host with a
 * handler of its own, such as `natlang dashboard`, closes first), and a server that exits or does not answer within
 * `NATLANG_MODEL_START_TIMEOUT_MS` (default 120 s) fails the start with its error output.
 */
export function spawnLauncher(host: LlamaHost): LlamaLauncher {
  return async (launch, signal) => {
    let recentError = '';
    const child = host.processes.spawn(launch.command, launch.args, {
      onStderr: text => { recentError = (recentError + text).slice(-16000); },
      onError: failure => { recentError = `${recentError}\n${failure.message}`.slice(-16000); } });
    // llama-server finishes the batch in progress on its first signal (a long prefill takes many seconds on a CPU) and
    // exits at once on a second; a different signal, since a pending signal of the same kind can merge with the first.
    const terminate = (signalName: NodeJS.Signals) => {
      child.kill('SIGTERM'); child.kill('SIGINT');
      process.removeListener(signalName, terminate);
      if (!process.listenerCount(signalName)) process.kill(process.pid, signalName);
    };
    const onExit = () => { if (!child.hasExited()) child.kill('SIGTERM'); };
    process.prependOnceListener('SIGINT', terminate); process.prependOnceListener('SIGTERM', terminate);
    process.once('exit', onExit);
    const stop = async () => {
      process.removeListener('SIGINT', terminate); process.removeListener('SIGTERM', terminate); process.removeListener('exit', onExit);
      await stopProcess(child);
    };
    try {
      const deadline = Date.now() + Number(host.environment.NATLANG_MODEL_START_TIMEOUT_MS ?? 120000);
      while (Date.now() < deadline) {
        signal.throwIfAborted();
        if (child.hasExited()) throw new Error(`managed model server exited during startup\n${recentError.trim()}`);
        try { const response = await host.fetch(launch.endpoint + '/health'); if (response.ok) return { stop }; } catch { /* server is still loading */ }
        await new Promise(resolveWait => setTimeout(resolveWait, 250));
      }
      throw new Error(`managed model server did not become ready within the startup timeout\n${recentError.trim()}`);
    } catch (failure) { await stop(); throw failure; }
  };
}

export function createLlamaServer(host: LlamaHost, options: LlamaServerOptions = {}): LlamaServer {
  const { environment, log } = host;
  const release = options.release ?? DEFAULT_LOCAL_MODEL, headers = options.headers;
  let prerequisites = localModelPrerequisites(host, release);
  let lease: (() => void) | null = null;
  /** The record of the shared server this session joined (null: none). */
  let sharedRecord: string | null = null;
  let launched: LlamaLaunched | null = null, endpoint: string | null = null, starting: Promise<string> | null = null;
  const stopping = new AbortController();
  let closed = false, plan: SlotPlan | null = null;
  // Loaded tuned adapters: artifact ID -> llama-server adapter index (fixed for the server's lifetime).
  const loraIndex = new Map<string, number>(), nativeStatesLoaded = new Set<string>();
  // Warm openings: each distinct system prompt and tool list is prefilled once per machine and model, then restored.
  let warming = false, inflight = 0, contended = false, sharedServer = false, modelSha256: string | null = null, runtime: string | null = null;
  let renderingIdentity: string | undefined;
  const openings = new Map<string, Promise<WarmPrefix | undefined>>(), warmed: WarmPrefix[] = [];

  const warmFor = async (request: ModelTurnRequest): Promise<void> => {
    const opening = openingOf(request);
    if (!opening) return;
    let pending = openings.get(opening.key);
    if (!pending) {
      if (inflight > 0) return; // every slot must be idle to receive a state; a later idle moment warms it
      pending = (async () => {
        const base = await start();
        if (!warming) return undefined;
        // A server that also serves other processes is warmed only while none of its slots is working.
        if (contended && !await serverIdle(host, base, headers)) {
          openings.delete(opening.key);
          log.write('natlang: prompt warming skipped: the server is serving other requests; a later idle moment retries\n');
          return undefined;
        }
        const sha = modelSha256 ?? await managedModelSha256(host, release);
        const state = await warmOpening(host, { endpoint: base, ...(headers ? { headers } : {}) }, host.directories.warmPrefixes, opening,
          warmTag(sha, runtime ?? runtimeLabel(prerequisites.runtime.selected), plan!, renderingIdentity), plan?.slots ?? 1);
        if (state) {
          warmed.push(state);
          log.write(state.created ? `natlang: prefilled the ${state.tokens}-token prompt opening once for this model${state.base && state.prefilled !== undefined ? ` (${state.prefilled} new tokens on its saved shared base)` : ''}; later calls and runs restore it\n` :
            `natlang: restored the warm ${state.tokens}-token prompt opening into ${state.restoredSlots} slot${state.restoredSlots === 1 ? '' : 's'}\n`);
          pruneWarmStates(host.directories.warmPrefixes);
        }
        return state;
      })().catch(failure => { log.write(`natlang: prompt warming skipped: ${(failure as Error).message.split('\n')[0]!.slice(0, 200)}\n`); return undefined; });
      openings.set(opening.key, pending);
    }
    await pending;
  };

  const startServer = async (): Promise<string> => {
    const { attach } = options;
    if (attach) {
      if (attach.warm === true && (typeof attach.renderingIdentity !== 'string' || !attach.renderingIdentity.trim()))
        throw new Error('warm-rendering-identity-required: an attached server with warm:true needs its exact renderingIdentity; ' +
          'declare the template, template arguments and cache settings identity, or use warm:false.');
      renderingIdentity = attach.warm === true ? sharedServerKey({ rendering: attach.renderingIdentity }) : undefined;
      plan = { budgetSource: 'configured-parallel', slots: attach.slots, contextPerSlot: attach.contextPerSlot,
        totalContext: attach.slots * attach.contextPerSlot, source: 'configured', budgetBytes: null, modelBytes: 0, kvBytesPerToken: 0,
        formula: 'server supervised by the host' };
      warming = environment.NATLANG_WARM_PREFIXES !== 'off' && attach.warm === true;
      contended = true; modelSha256 = attach.modelSha256; runtime = attach.runtime;
      return attach.endpoint;
    }
    // Refuse an undeclared custom capacity before installing a runtime, downloading or starting anything.
    localModelContextTokens(host, options.local, release);
    if (!prerequisites.executable && options.ensureRuntime) {
      const installed = await options.ensureRuntime(prerequisites.runtime);
      if (installed?.compatible) prerequisites = { ...localModelPrerequisites(host, release), executable: installed.path };
    }
    if (!prerequisites.executable) {
      const explicit = prerequisites.runtime.candidates.find(candidate => candidate.source === 'explicit');
      if (explicit) throw new Error(`NATLANG_LLAMA_SERVER is incompatible: ${describeLlamaRuntime(prerequisites.runtime)}`);
      throw new Error(`managed model server is unavailable: ${describeLlamaRuntime(prerequisites.runtime)}; run natlang setup --yes to install it, or select a hosted model with --provider ID`);
    }
    // The model file: installed, being downloaded by another process, or downloaded now with the host's consent.
    const modelFile = async (): Promise<string> => {
      if (!environment.NATLANG_MODEL_PATH && !prerequisites.modelPath && !localModelPrerequisites(host, release).modelPath && !stockModelDownload(host, release) &&
          !(options.ensureModel && await options.ensureModel(release)))
        throw new Error(`model-unavailable: the ${release.label} model (${Math.ceil(release.bytes / 1_000_000)} MB) is not downloaded; ` +
          'run natlang setup --yes to download it, or select a hosted model with --provider ID');
      return ensureModel(host, release);
    };
    // Adapters and states in a fixed order: the adapter index each request's scales name follows it, so every process
    // sharing a server agrees on it.
    const byId = (a: { id: string }, b: { id: string }) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    const adapters = [...options.loraAdapters?.() ?? []].sort(byId), states = [...options.nativeStates?.() ?? []].sort(byId);
    const sharedBasisFiles = resolveSharedBasisFiles(options, environment);
    const positionMemory = resolvePositionMemoryOptions(options, environment);
    const mmprojPath = resolveMmprojPath(options, environment);
    const visualLoraPath = resolveVisualLoraPath(options, environment);
    const tuned = adapters.length > 0 || states.length > 0 || sharedBasisFiles.length > 0 || positionMemory !== null;
    const executable = prerequisites.executable;
    if (states.length && !supportsNativeStates(host, executable))
      throw new Error(`weights-unavailable: ${executable} cannot import native state spans (tuned soft states need the llama.cpp fork's --native-state)`);
    if (sharedBasisFiles.length && !supportsSharedBasis(host, executable))
      throw new Error(`weights-unavailable: ${executable} cannot load Shared-Basis LoRA (--shared-basis needs llama.cpp fork natlang-b12102+)`);
    if (positionMemory && !supportsPositionMemory(host, executable))
      throw new Error(`weights-unavailable: ${executable} cannot load Position-Memory (--position-memory-dir needs llama.cpp fork natlang-b12102+)`);
    if (mmprojPath && !supportsMmproj(host, executable))
      throw new Error(`weights-unavailable: ${executable} cannot load multimodal projector (--mmproj)`);
    if (visualLoraPath && !supportsVisualLora(host, executable))
      throw new Error(`weights-unavailable: ${executable} cannot load visual-presence-gated LoRA (--visual-lora needs llama.cpp fork 9cbf65e47+)`);
    // Warm openings are saved and restored under --slot-save-path (llama/warm.ts); not with adapters, states, visual LoRA, or Position-Memory, whose KV differs.
    const warmAllowed = environment.NATLANG_WARM_PREFIXES !== 'off' && !tuned && !visualLoraPath;
    // Scoring renders with server defaults. Generation, shared servers and warm states must name those same effective
    // switches, including explicit profile overrides; a custom file never inherits another model's switches.
    const kwargs = options.chatTemplateKwargs !== undefined ? templateKwargs({ request: { chat_template_kwargs: options.chatTemplateKwargs } }) :
      environment.NATLANG_MODEL_PATH ? null : templateKwargs(release);
    const template = templatePath(host, release);
    const rendering = { template: template ? createHash('sha256').update(readFileSync(template)).digest('hex') : null,
      templateKwargs: kwargs, swaFull: !!release.fullSlidingWindowCache && !environment.NATLANG_MODEL_PATH,
      args: options.local?.args ?? [] };
    renderingIdentity = sharedServerKey(rendering);
    // The llama-server command for a model file, port and slot plan.
    const command = (modelPath: string, port: number, slotPlan: SlotPlan) => {
      const args = ['-m', modelPath, '--host', '127.0.0.1', '--port', String(port), '--parallel', String(slotPlan.slots),
        '-c', String(slotPlan.totalContext), '-ngl', String(options.local?.gpuLayers ?? 99), '--cache-ram', String(options.local?.cacheRamMiB ?? 256),
        '--no-webui', '--jinja', ...(template ? ['--chat-template-file', template] : []),
        ...(kwargs ? ['--chat-template-kwargs', JSON.stringify(kwargs)] : []),
        // The stock file's sliding-window layers need the full cache for a warm opening or earlier prompt to be reused.
        ...(rendering.swaFull ? ['--swa-full'] : []), ...rendering.args,
        ...(warmAllowed ? ['--slot-save-path', host.directories.warmPrefixes] : [])];
      args.push(...buildLlamaAdapterAndMemoryArgs({
        adapters,
        sharedBasisFiles,
        nativeStates: states,
        positionMemory,
        mmprojPath,
        visualLoraPath,
        supportsPerSequenceLora: supportsPerSequenceLora(host, executable),
        supportsMmproj: mmprojPath ? true : undefined,
        supportsVisualLora: visualLoraPath ? true : undefined,
      }));
      return args;
    };
    const loaded = () => {
      loraIndex.clear(); nativeStatesLoaded.clear();
      for (const adapter of adapters) loraIndex.set(adapter.id, loraIndex.size);
      for (const state of states) nativeStatesLoaded.add(state.id);
    };
    // The server is shared by every natlang process that needs the same model file, build, settings, adapters and
    // states (llama/shared.ts): the running one, or one this process starts for all of them. A host with its own
    // launcher supervises its own servers.
    if (!options.launch && options.useSharedServer !== false && sharingEnabled(environment)) {
      const sha = await managedModelSha256(host, release), label = runtimeLabel(prerequisites.runtime.selected);
      const local = options.local ?? {};
      // A tuned file is identified by its artifact ID and the file's path, size and modification time.
      const file = (item: { id: string; path: string }) => {
        try { const stat = statSync(item.path); return [item.id, item.path, stat.size, stat.mtimeMs]; } catch { return [item.id, item.path]; }
      };
      const pathIdentity = (filePath: string) => {
        try { const stat = statSync(filePath); return [filePath, stat.size, stat.mtimeMs]; } catch { return [filePath]; }
      };
      const key = sharedServerKey({ model: sha, runtime: label, template: rendering.template, templateKwargs: rendering.templateKwargs,
        swaFull: rendering.swaFull, gpuLayers: local.gpuLayers ?? null, cacheRamMiB: local.cacheRamMiB ?? null,
        args: rendering.args, parallel: local.parallel ?? null, contextTokens: configuredContextTokens(local, environment) ?? null, memoryBudgetMiB: local.memoryBudgetMiB ?? null,
        kvBytesPerToken: local.kvBytesPerToken ?? null, budgetEnv: environment.NATLANG_MODEL_MEMORY_BUDGET_MIB ?? null,
        warm: warmAllowed ? host.directories.warmPrefixes : null, adapters: adapters.map(file), states: states.map(file),
        ...(sharedBasisFiles.length ? { sharedBasisFiles: sharedBasisFiles.map(pathIdentity) } : {}),
        ...(positionMemory ? { positionMemory: { dir: pathIdentity(positionMemory.dir), scope: positionMemory.scope ?? null,
          topK: positionMemory.topK ?? null, threshold: positionMemory.threshold ?? null } } : {}),
        ...(mmprojPath ? { mmproj: pathIdentity(mmprojPath) } : {}),
        ...(visualLoraPath ? { visualLora: pathIdentity(visualLoraPath) } : {}) });
      const startTimeoutMs = Number(environment.NATLANG_MODEL_START_TIMEOUT_MS ?? 120000);
      // A tuned server serves one release's adapters, which later runs rarely ask for again once the next release is
      // made: it stops soon after its last run (at most 30 s) rather than holding memory for the full idle time.
      const idleSeconds = tuned ? Math.min(30, sharedIdleSeconds(environment)) : sharedIdleSeconds(environment);
      const spec = async (): Promise<SupervisedServer> => {
        const modelPath = await modelFile(), port = await host.processes.freePort();
        const slotPlan = localSlotPlan(host, options.local, modelPath, release);
        if (warmAllowed) mkdirSync(host.directories.warmPrefixes, { recursive: true });
        const cpuOnly = cpuOnlyNotice(host, executable);
        if (cpuOnly) log.write(cpuOnly);
        log.write(`natlang: starting managed model ${basename(modelPath)}${tuned ? ` with ${adapters.length} adapter${adapters.length === 1 ? '' : 's'} and ${states.length} native state${states.length === 1 ? '' : 's'}` : ''}, ${slotPlan.slots} slot${slotPlan.slots === 1 ? '' : 's'} (${slotPlan.contextPerSlot} tokens each), shared by natlang runs on this machine\n`);
        return { command: executable, args: command(modelPath, port, slotPlan), endpoint: `http://127.0.0.1:${port}`,
          directory: sharedServersDirectory(host), key, startTimeoutMs,
          record: { endpoint: `http://127.0.0.1:${port}`, modelSha256: sha, runtimeBuild: prerequisites.runtime.selected?.build ?? null, runtime: label,
            slots: slotPlan.slots, contextPerSlot: slotPlan.contextPerSlot, model: basename(modelPath), warm: warmAllowed, idleSeconds,
            adapters: adapters.map(adapter => adapter.id), states: states.map(state => state.id) } };
      };
      const startedAt = Date.now();
      const leased = await acquireSharedServer(host, key, spec, { signal: stopping.signal });
      if (leased) {
        if (closed) { leased.release(); throw new Error('model session is closed'); }
        lease = leased.release;
        sharedRecord = sharedPaths(sharedServersDirectory(host), key).record;
        const shared = leased.server;
        plan = { budgetSource: 'configured-parallel', slots: shared.slots, contextPerSlot: shared.contextPerSlot,
          totalContext: shared.slots * shared.contextPerSlot, source: 'configured', budgetBytes: null, modelBytes: 0, kvBytesPerToken: 0,
          formula: `shared model server (pid ${shared.serverPid})` };
        contended = true; sharedServer = true; modelSha256 = sha; runtime = label;
        warming = warmAllowed && shared.warm;
        loaded();
        log.write(leased.started ? `natlang: model ready in ${((Date.now() - startedAt) / 1000).toFixed(1)} s at ${shared.endpoint}; it stops after ${shared.idleSeconds} s unused\n` :
          `natlang: using the ${shared.model} model already loaded at ${shared.endpoint} (${shared.slots} slots)\n`);
        return shared.endpoint;
      }
    }
    const modelPath = await modelFile();
    if (closed) throw new Error('model session is closed');
    const port = await host.processes.freePort();
    const base = `http://127.0.0.1:${port}`;
    // `-c` is shared among the slots, so it is the per-slot context times the slot count.
    plan = localSlotPlan(host, options.local, modelPath, release);
    warming = warmAllowed;
    if (warming) mkdirSync(host.directories.warmPrefixes, { recursive: true });
    const args = command(modelPath, port, plan);
    loaded();
    const cpuOnly = cpuOnlyNotice(host, executable);
    if (cpuOnly) log.write(cpuOnly);
    log.write(`natlang: starting managed model ${basename(modelPath)} with ${plan.slots} slot${plan.slots === 1 ? '' : 's'} (${plan.contextPerSlot} tokens each; ${plan.budgetSource === 'configured-parallel' ? 'local.parallel' : `${plan.budgetSource === 'default' ? 'default' : plan.budgetSource} KV budget ${Math.round((plan.budgetBytes ?? 0) / 2 ** 20)} MiB`})\n`);
    stopping.signal.throwIfAborted();
    const startedAt = Date.now();
    launched = await (options.launch ?? spawnLauncher(host))({ command: executable, args, port, endpoint: base }, stopping.signal);
    log.write(`natlang: model ready in ${((Date.now() - startedAt) / 1000).toFixed(1)} s\n`);
    return base;
  };

  const start = async (): Promise<string> => {
    if (closed) throw new Error('model session is closed');
    // A shared server this session joined can go away (stopped, crashed, or ended with the service unit of the process
    // that started it); its record then names no server or another one, and the session joins or starts the next.
    if (endpoint && sharedRecord && readSharedServerAt(sharedRecord)?.endpoint !== endpoint) {
      lease?.(); lease = null; sharedRecord = null; sharedServer = false; endpoint = null; warmed.length = 0; openings.clear();
    }
    if (endpoint) return endpoint;
    if (starting) return starting;
    starting = startServer();
    try { return endpoint = await starting; }
    finally { starting = null; }
  };

  return {
    start,
    async admit(request, signal) {
      signal?.throwIfAborted();
      const base = await start(); signal?.throwIfAborted();
      await warmFor(request); signal?.throwIfAborted();
      inflight++;
      let released = false;
      return { endpoint: base, release() { if (!released) { released = true; inflight--; } } };
    },
    plan: () => plan,
    loraIndex, nativeStatesLoaded,
    status: () => ({ endpoint, executable: prerequisites.executable, running: Boolean(launched || sharedServer || options.attach && endpoint),
      shared: sharedServer, runtimeBuild: prerequisites.runtime.selected?.build ?? null,
      runtime: runtime ?? (prerequisites.runtime.selected ? runtimeLabel(prerequisites.runtime.selected) : null), warm: [...warmed] }),
    async close() {
      closed = true;
      stopping.abort();
      if (starting) await starting.catch(() => undefined);
      await launched?.stop();
      lease?.(); lease = null; sharedRecord = null;
      launched = null; endpoint = null;
    },
  };
}

/** A resolved profile or release's chat-template keyword arguments, or null when it declares none. */
export function templateKwargs(configuration: { readonly request?: Readonly<Record<string, unknown>> }): Record<string, unknown> | null {
  const kwargs = configuration.request?.chat_template_kwargs;
  return kwargs && typeof kwargs === 'object' && !Array.isArray(kwargs) && Object.keys(kwargs).length ? { ...kwargs as Record<string, unknown> } : null;
}
