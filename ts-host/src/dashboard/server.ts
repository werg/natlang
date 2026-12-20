/**
 * `natlang dashboard`: a local web UI for running natlang programs and supervising them. It serves ts-host/dashboard/
 * and a JSON API over the same machine state the CLI uses: model profiles (~/.config/natlang/config.json), stock
 * models, provider credentials, the call record store (traces), compiled programs and their build locks, and jobs
 * (CLI commands it starts and watches, jobs.ts). It binds to loopback and every API request carries the session token
 * printed at startup (a cookie set by the startup URL and a header), so other web pages cannot drive it.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { cpus, freemem, totalmem } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CallStore } from '../calls/store.js';
import { machineStoreRoot, openMachineStore } from '../platform/machine-store.js';
import { expandedRecord } from '../calls/expanded.js';
import { programFunctions, readProgramManifest } from '../build-lock.js';
import { createFunction, createProgram } from '../package/authoring.js';
import { readExamples, saveExample, type SavedExample } from '../calls/examples.js';
import { currentRelease } from '../adaptation/weights/release.js';
import { loadModelConfiguration, resolveModelChoice, type ModelProfile } from '../model/config.js';
import { recommendedProviderModel } from '../model/provider-recommendations.js';
import { DEFAULT_LOCAL_MODEL, STOCK_MODELS, stockModel, type LocalModelRelease } from '../llama/model-catalog.js';
import { createResolvedModelSession, ensureStockModel, profileEnvironment, stockModelDownload, stockModelPath, localModelPrerequisites, supportsNativeStates,
  type ManagedModelSession } from '../model/local-server.js';
import { listSharedServers, sharedServerLeases, stopSharedServer } from '../model/shared-server.js';
import { discoverLlamaRuntime, LLAMA_RUNTIME_RELEASE } from '../model/llama-runtime.js';
import { LLAMA_FORK_SOURCE } from '../llama/fork-source.js';
import { discoverLocalApplications } from '../package/discover.js';
import { defaultNatlangCacheDirectory, defaultNatlangConfigDirectory, defaultNatlangStateDirectory } from '../package/store.js';
import { readBuildLock } from '../package/warm.js';
import { describeArguments, readTargetArguments } from '../runtime/target-arguments.js';
import type { NatlangPackageManifest } from '../package/manifest.js';
import { loadProjectKb } from '../memory/project-kb.js';
import { inspectProjectCompiledArtifacts } from '../runtime/compiled-artifacts.js';
import { discoverDomainPackages, loadCapabilityGraph, rankWeakCapabilities } from '../package/domain-packages.js';
import { JobSupervisor, type JobSpec } from './jobs.js';

/** CLI job kinds supported by `POST /api/jobs` and surfaced in `GET /api/status`. */
export const DASHBOARD_JOB_KINDS = [
  'run',
  'call',
  'ask',
  'test',
  'build',
  'setup',
  'runtime-build',
  'tune',
  'adopt-call',
  'specialize',
  'evolve',
  'kb',
  'compile',
  'supervise',
] as const;
export type DashboardJobKind = (typeof DASHBOARD_JOB_KINDS)[number];

const EVOLVE_SUBCOMMANDS = new Set(['inspect', 'route', 'preflight', 'consolidate', 'run', 'promote', 'salvage']);
const KB_SUBCOMMANDS = new Set(['list', 'retrieve', 'add', 'curate', 'merge', 'remove', 'rollback', 'graduate']);
const COMPILE_SUBCOMMANDS = new Set(['status', 'decisions', 'crisp', 'clear']);

export type DashboardOptions = { host?: string; port?: number; root?: string; version: string; environment?: NodeJS.ProcessEnv;
  log?: NodeJS.WritableStream };
type Handler = (request: IncomingMessage, params: Record<string, string>, query: URLSearchParams, body: unknown) => Promise<unknown> | unknown;
/** An API failure: its status, its message and, for the page to act on, `detail` fields sent beside `error`. */
class HttpError extends Error { constructor(readonly status: number, message: string, readonly detail?: Record<string, unknown>) { super(message); } }

const STATIC = fileURLToPath(new URL('../../dashboard/', import.meta.url));
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

type ConfigFile = { defaultProfile?: string; profiles?: Record<string, ModelProfile>; nativeSources?: Record<string, string> } & Record<string, unknown>;

export async function startDashboard(options: DashboardOptions): Promise<{ url: string; close(): Promise<void> }> {
  const environment = options.environment ?? process.env, log = options.log ?? process.stderr;
  const root = realpathSync(resolve(options.root ?? '.'));
  const token = randomBytes(18).toString('base64url');
  const jobs = new JobSupervisor(join(defaultNatlangStateDirectory(environment), 'dashboard', 'jobs'), environment);
  const configPath = join(defaultNatlangConfigDirectory(environment), 'config.json');
  const readConfig = (): ConfigFile => existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) as ConfigFile : {};
  const writeConfig = (config: ConfigFile) => {
    mkdirSync(dirname(configPath), { recursive: true });
    const temporary = `${configPath}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify(config, null, 1) + '\n'); renameSync(temporary, configPath);
  };
  const downloads = new Map<string, { received: number; total: number; error?: string; done?: boolean }>();
  const store = (): CallStore => {
    const path = machineStoreRoot(environment);
    if (!path) throw new HttpError(409, 'the call store is off on this machine (NATLANG_CALL_STORE=off)');
    return openMachineStore(path, environment);
  };
  const withStore = <T>(fn: (store: CallStore) => T): T => { const opened = store(); try { return fn(opened); } finally { opened.close(); } };
  const inside = (path: string) => {
    const absolute = resolve(root, path);
    if (absolute !== root && !absolute.startsWith(root + sep)) throw new HttpError(400, `${path} is outside the dashboard's root ${root}`);
    let parent = absolute;
    while (!existsSync(parent)) parent = dirname(parent);
    const actual = realpathSync(parent);
    if (actual !== root && !actual.startsWith(root + sep)) throw new HttpError(400, 'The path points outside the dashboard root.');
    return absolute;
  };
  const stock = (release: LocalModelRelease) => {
    const path = [resolve('models', release.file), stockModelPath(release, environment)].find(existsSync);
    // This dashboard's own download, else one another process (a setup job, a terminal run) is making.
    const own = downloads.get(release.id), other = path || (own && !own.done && !own.error) ? null : stockModelDownload(release, environment);
    return { ...release, installed: !!path, path: path ?? null, download: other ? { received: other.received, total: other.total } : own ?? null,
      default: release.id === DEFAULT_LOCAL_MODEL.id };
  };
  const pi = async () => import('../model/pi-provider.js');
  const selection = (body: Record<string, unknown>) => [
    ...(typeof body.profile === 'string' && body.profile ? ['--profile', body.profile] : []),
    ...(typeof body.provider === 'string' && body.provider ? ['--provider', body.provider] : []),
    ...(typeof body.model === 'string' && body.model ? ['--model', body.model] : [])];
  const string = (value: unknown, label: string): string => {
    if (typeof value !== 'string' || !value.trim()) throw new HttpError(400, `${label} is required`);
    return value;
  };
  const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
  /**
   * The model a run with this selection would use (the program's model unless the selection names one) and, for the
   * managed local model, what its first run would install: `setup` is null once the runtime and model are present.
   */
  const localSetup = (body: Record<string, unknown>, directory?: string) => {
    let program;
    try { program = directory ? readProgramManifest(directory)?.model : undefined; } catch { program = undefined; }
    const { choice } = loadModelConfiguration(text(body.profile), { provider: text(body.provider), model: text(body.model) }, environment, program);
    if (choice.kind !== 'managed-local') return { choice, local: null, setup: null };
    const local = localModelPrerequisites(profileEnvironment(choice, environment), choice.release);
    const setup = local.executable && local.modelPath ? null : { bytes: local.modelPath ? 0 : local.downloadBytes ?? 0, runtime: !local.executable };
    return { choice, local, setup };
  };
  const gigabytes = (bytes: number) => `${(Math.floor(bytes / 1e8) / 10).toFixed(1)} GB`;
  /**
   * `--yes` for a job only after the person confirmed the download (`download: true`); otherwise a job whose model is
   * not installed is refused with what it would install, so the page can ask first (`setup` in the response).
   */
  const confirmed = (input: Record<string, unknown>, directory?: string): string[] => {
    if (input.download === true) return ['--yes'];
    const { setup } = localSetup(input, directory);
    if (setup) throw new HttpError(409, setup.bytes ?
      `This run downloads the local model (${gigabytes(setup.bytes)}) first. Confirm the download, or choose a hosted model on the Models page.` :
      'This run installs the local llama.cpp runtime first. Confirm the install, or choose a hosted model on the Models page.', { setup });
    return [];
  };

  const routes: [string, RegExp, Handler][] = [];
  const route = (method: string, pattern: string, handler: Handler) =>
    routes.push([method, new RegExp('^' + pattern.replace(/:([a-z]+)/g, '(?<$1>[^/]+)') + '$'), handler]);

  route('GET', '/api/status', () => {
    const runtime = discoverLlamaRuntime(environment), config = readConfig();
    let calls: Record<string, unknown> | null = null;
    try { calls = withStore(s => ({ root: s.root, calls: (s.db.prepare('SELECT COUNT(*) AS n FROM calls').get() as { n: number }).n,
      bytes: s.diskBytes(), settings: s.settings() })); } catch { /* store off */ }
    let model: Record<string, unknown>;
    const name = config.defaultProfile ?? 'default';
    try {
      const selected = loadModelConfiguration(undefined, {}, environment), choice = selected.choice;
      model = { profile: selected.name, kind: choice.kind, model: choice.model,
        ...(choice.kind === 'managed-local' && choice.release ? { release: stock(choice.release) } : {}),
        ...(choice.kind === 'external' ? { endpoint: choice.endpoint } : {}), ...(choice.kind === 'pi-provider' ? { provider: choice.provider } : {}) };
    } catch (error) { model = { profile: name, error: (error as Error).message }; }
    let kbStatus: { entryCount: number; updatedAt: string | null } = { entryCount: 0, updatedAt: null };
    try {
      const kbFile = loadProjectKb(root);
      if (kbFile) kbStatus = { entryCount: kbFile.entries.length, updatedAt: kbFile.updatedAt };
    } catch { /* ignore unreadable KB */ }
    let compiledStatus: { decisions: number; crispFastPaths: number; kbEntries: number } = { decisions: 0, crispFastPaths: 0, kbEntries: 0 };
    try {
      const inv = inspectProjectCompiledArtifacts(root);
      compiledStatus = { decisions: inv.decisions.length, crispFastPaths: inv.crispFastPaths.length, kbEntries: inv.kb.entryCount };
    } catch { /* ignore unreadable compiled inventory */ }
    let evolveStatus: { packageCount: number; packages: string[]; capabilityCount: number } = { packageCount: 0, packages: [], capabilityCount: 0 };
    try {
      const pkgs = discoverDomainPackages(root);
      const capGraph = loadCapabilityGraph(root);
      evolveStatus = {
        packageCount: pkgs.length,
        packages: pkgs.map(pkg => pkg.id),
        capabilityCount: Object.keys(capGraph.capabilities).length,
      };
    } catch { /* ignore unreadable domain workspace */ }
    return { version: options.version, node: process.version, root, configPath, model, calls,
      supportedCommands: [...DASHBOARD_JOB_KINDS],
      kb: kbStatus,
      compiled: compiledStatus,
      evolve: evolveStatus,
      runtime: { selected: runtime.selected ? { ...runtime.selected, fork: supportsNativeStates(runtime.selected.path) } : null, recommended: { version: LLAMA_RUNTIME_RELEASE.version, build: LLAMA_RUNTIME_RELEASE.build },
        fork: { repository: LLAMA_FORK_SOURCE.repository, commit: LLAMA_FORK_SOURCE.commit },
        candidates: runtime.candidates.map(item => ({ path: item.path, source: item.source, compatible: item.compatible, reason: item.reason })) },
      machine: { cpus: cpus().length, cpu: cpus()[0]?.model ?? null, memory: totalmem(), free: freemem(), platform: `${process.platform}-${process.arch}` },
      jobs: { running: jobs.running(), total: jobs.list().length } };
  });

  route('GET', '/api/kb', (_request, _params, query) => {
    const directory = inside(query.get('path') || '.');
    const kbFile = loadProjectKb(directory);
    return {
      path: relative(root, directory) || '.',
      entryCount: kbFile?.entries.length ?? 0,
      updatedAt: kbFile?.updatedAt ?? null,
      entries: kbFile?.entries ?? [],
    };
  });
  route('GET', '/api/compile', (_request, _params, query) => {
    const directory = inside(query.get('path') || '.');
    return { path: relative(root, directory) || '.', ...inspectProjectCompiledArtifacts(directory) };
  });
  route('GET', '/api/evolve', (_request, _params, query) => {
    const directory = inside(query.get('path') || '.');
    const packages = discoverDomainPackages(directory);
    const graph = loadCapabilityGraph(directory);
    return {
      path: relative(root, directory) || '.',
      packageCount: packages.length,
      packages: packages.map(pkg => ({
        id: pkg.id,
        name: pkg.name,
        version: pkg.version,
        domain: pkg.meta.domain ?? null,
        provides: pkg.meta.provides ?? [],
        hasSkill: Boolean(pkg.skillText),
        nlFiles: pkg.nlFiles.length,
        tsFiles: pkg.tsFiles.length,
        kbEntries: pkg.kbEntries.length,
      })),
      capabilityCount: Object.keys(graph.capabilities).length,
      weakCapabilities: rankWeakCapabilities(graph).slice(0, 10),
    };
  });

  // Warm prompt openings the managed server saved (package/warm.ts).
  const warmDirectory = join(defaultNatlangCacheDirectory(environment), 'warm-prefixes');
  route('GET', '/api/warm', () => existsSync(warmDirectory) ? readdirSync(warmDirectory).filter(name => name.endsWith('.slot')).map(name => {
    const stat = statSync(join(warmDirectory, name));
    let meta: { tokens?: number; chars?: number } = {};
    try { meta = JSON.parse(readFileSync(join(warmDirectory, `${name}.json`), 'utf8')) as typeof meta; } catch { /* no sidecar */ }
    const [, model, build, layout] = /^[0-9a-f]{16}-([0-9a-f]{12})-b(\w+?)(?:-p(\d+x\d+))?\.slot$/.exec(name) ?? [];
    return { file: name, bytes: stat.size, usedAt: stat.mtime.toISOString(), tokens: meta.tokens ?? null, model: model ?? null, build: build ?? null,
      layout: layout ?? null };
  }).sort((a, b) => b.usedAt.localeCompare(a.usedAt)) : []);
  route('DELETE', '/api/warm', () => { rmSync(warmDirectory, { recursive: true, force: true }); return { ok: true }; });

  // Shared model servers (llama/shared.ts): every managed-local run uses one per model and stops it when unused.
  // "Keep loaded" holds a lease from the dashboard, so the server stays loaded while the dashboard runs.
  let kept: { session: ManagedModelSession; profile: string; log: string[] } | undefined;
  const keptStatus = () => {
    const keptEndpoint = kept?.session.status().endpoint;
    return { servers: listSharedServers(environment).map(server => ({ ...server, users: sharedServerLeases(server, environment),
      kept: !!kept && server.endpoint === keptEndpoint })), ...(kept ? { kept: { profile: kept.profile, log: kept.log.slice(-20) } } : {}) };
  };
  const stopKept = async () => {
    if (!kept) return;
    const { session } = kept; kept = undefined;
    await session.close();
  };
  route('GET', '/api/model-server', keptStatus);
  route('POST', '/api/model-server', async (_request, _params, _query, body) => {
    await stopKept();
    const requested = (body as { profile?: string } | undefined)?.profile || undefined;
    const selection = loadModelConfiguration(requested, {}, environment);
    if (selection.choice.kind !== 'managed-local') throw new HttpError(400, `profile ${selection.name} is not a local model; only the managed llama.cpp server can be kept loaded`);
    const log: string[] = [];
    const session = createResolvedModelSession(selection.choice, environment, { write: (text: string) => { log.push(...String(text).trim().split('\n')); return true; } } as unknown as NodeJS.WritableStream);
    kept = { session, profile: selection.name, log };
    try {
      const status = await session.prepare();
      if (!status.shared) throw new Error('this profile\'s server cannot be shared (NATLANG_SHARED_SERVER=off, or tuned adapters or native states)');
      return keptStatus();
    } catch (error) { await stopKept(); throw new HttpError(500, `${(error as Error).message}\n${log.slice(-6).join('\n')}`); }
  });
  route('DELETE', '/api/model-server', async () => { await stopKept(); return keptStatus(); });
  // Stop a shared server now, whoever uses it (its runs fail their next model call).
  route('POST', '/api/model-server/stop', async (_request, _params, _query, body) => {
    const key = (body as { key?: string } | undefined)?.key;
    const server = listSharedServers(environment).find(candidate => candidate.key === key);
    if (!server) throw new HttpError(404, `no shared model server ${key}`);
    if (kept?.session.status().endpoint === server.endpoint) await stopKept();
    stopSharedServer(server);
    return keptStatus();
  });

  // Model configuration.
  route('GET', '/api/config', async () => {
    const config = readConfig(), credentials = await (await pi()).piCredentials(environment).list();
    const profiles = Object.fromEntries(Object.entries(config.profiles ?? {}).map(([name, profile]) => {
      try { const choice = resolveModelChoice(profile); return [name, { profile, kind: choice.kind, model: choice.model }]; }
      catch (error) { return [name, { profile, error: (error as Error).message }]; }
    }));
    return { path: configPath, defaultProfile: config.defaultProfile ?? null, profiles,
      credentials: credentials.map(item => ({ id: item.providerId, type: item.type })), stock: STOCK_MODELS.map(stock),
      builtinDefault: { kind: 'managed-local', model: DEFAULT_LOCAL_MODEL.id } };
  });
  route('PUT', '/api/profiles/:name', (_request, params, _query, body) => {
    const name = decodeURIComponent(params.name!);
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)) throw new HttpError(400, 'profile names are letters, digits, . _ and -');
    const { profile, makeDefault } = (body ?? {}) as { profile?: ModelProfile; makeDefault?: boolean };
    if (!profile || typeof profile !== 'object') throw new HttpError(400, 'profile is required');
    try { resolveModelChoice(profile); } catch (error) { throw new HttpError(400, (error as Error).message); }
    const config = readConfig();
    config.profiles = { ...config.profiles, [name]: profile };
    if (makeDefault) config.defaultProfile = name;
    writeConfig(config); return { ok: true };
  });
  route('DELETE', '/api/profiles/:name', (_request, params) => {
    const name = decodeURIComponent(params.name!), config = readConfig();
    if (!config.profiles?.[name]) throw new HttpError(404, `no profile ${name}`);
    delete config.profiles[name];
    if (config.defaultProfile === name) delete config.defaultProfile;
    writeConfig(config); return { ok: true };
  });
  route('POST', '/api/default', (_request, _params, _query, body) => {
    const name = (body as { profile?: string | null })?.profile, config = readConfig();
    if (name && !config.profiles?.[name]) throw new HttpError(404, `no profile ${name}`);
    if (name) config.defaultProfile = name; else delete config.defaultProfile;
    writeConfig(config); return { ok: true };
  });
  route('GET', '/api/stock', () => STOCK_MODELS.map(stock));
  route('POST', '/api/stock/:id/download', (_request, params) => {
    const release = (() => { try { return stockModel(decodeURIComponent(params.id!)); } catch (error) { throw new HttpError(404, (error as Error).message); } })();
    const current = downloads.get(release.id);
    if (current && !current.done && !current.error) return { started: false, download: current };
    const other = stockModelDownload(release, environment);
    if (other) return { started: false, download: { received: other.received, total: other.total } };
    const state = { received: 0, total: release.bytes } as { received: number; total: number; error?: string; done?: boolean };
    downloads.set(release.id, state);
    void ensureStockModel(release, environment, { write: () => true } as unknown as NodeJS.WritableStream, (received, total) => {
      state.received = received; state.total = total;
    }).then(() => { state.done = true; state.received = state.total; }, error => { state.error = (error as Error).message; });
    return { started: true, download: state };
  });
  // Providers come from Pi's catalog. Connection status is what a request would use (a stored key or subscription, or
  // the provider's documented environment variables); the recommended model is the newest Luna or Haiku it serves.
  route('GET', '/api/providers', async () => {
    const module = await pi(), models = module.piModels(environment), stored = new Map((await module.piCredentials(environment).list()).map(item => [item.providerId, item.type]));
    return Promise.all(models.getProviders().map(async item => {
      let connected: { type: string; source: string | null } | null = null, problem: string | null = null;
      try { const check = await models.checkAuth(item.id); if (check) connected = { type: check.type, source: check.source ?? null }; }
      catch (error) { problem = (error as Error).message; }
      const oauth = item.auth.oauth;
      return { id: item.id, name: item.name, stored: stored.get(item.id) ?? null, connected, problem,
        apiKey: item.auth.apiKey ? { name: item.auth.apiKey.name, prompts: Boolean(item.auth.apiKey.login) } : null,
        oauth: oauth ? { name: oauth.name, subscription: oauth.isSubscription ?? false, label: oauth.loginLabel ?? null } : null,
        models: item.getModels().length, recommended: recommendedProviderModel(item.id, item.getModels().map(model => model.id)) };
    }));
  });
  route('GET', '/api/providers/:id/models', async (_request, params, query) => {
    const models = (await pi()).piModels(environment), id = decodeURIComponent(params.id!);
    if (!models.getProvider(id)) throw new HttpError(404, `unknown provider ${id}`);
    if (query.get('refresh')) {
      const refreshed = await models.refresh({ force: true, providers: [id] }), failure = refreshed.errors.get(id);
      if (failure) throw new HttpError(502, `could not refresh ${id} models: ${failure.message}`);
    }
    const list = models.getModels(id), recommended = recommendedProviderModel(id, list.map(item => item.id));
    const rank = (model: string) => model === recommended.model ? 0 : model === recommended.luna || model === recommended.haiku ? 1 : 2;
    return list.map(item => ({ id: item.id, name: item.name, reasoning: (item as { reasoning?: boolean }).reasoning ?? null,
      contextWindow: (item as { contextWindow?: number }).contextWindow ?? null,
      recommended: item.id === recommended.model, family: item.id === recommended.luna ? 'luna' : item.id === recommended.haiku ? 'haiku' : null }))
      .sort((a, b) => rank(a.id) - rank(b.id));
  });
  // A provider's own login flow (Pi's ProviderAuth): a subscription sign-in (OAuth, with its browser URL or device code)
  // or the provider's API-key prompts (a key and any account settings it needs). The flow runs in this process, so
  // OAuth callbacks to localhost reach it; its prompts are answered from the page. Secret answers are never kept.
  type LoginPrompt = { id: number; type: string; message: string; placeholder?: string; options?: readonly { id: string; label: string; description?: string }[] };
  type Login = { id: string; provider: string; type: 'oauth' | 'api_key'; state: 'running' | 'done' | 'failed' | 'cancelled'; events: unknown[];
    prompt: LoginPrompt | null; error: string | null; answer?: (value: string) => void; reject?: (error: Error) => void; abort: AbortController; startedAt: string };
  const logins = new Map<string, Login>();
  let promptCounter = 0;
  route('POST', '/api/providers/:id/login', async (_request, params, _query, body) => {
    const provider = decodeURIComponent(params.id!), type = (body as { type?: string } | undefined)?.type ?? 'oauth';
    if (type !== 'oauth' && type !== 'api_key') throw new HttpError(400, 'type is oauth or api_key');
    const models = (await pi()).piModels(environment), item = models.getProvider(provider);
    if (!item) throw new HttpError(404, `unknown provider ${provider}`);
    if (type === 'oauth' && !item.auth.oauth) throw new HttpError(400, `${item.name} has no subscription sign-in; add an API key instead`);
    if (type === 'api_key' && !item.auth.apiKey?.login) throw new HttpError(400, `${item.name} reads its credentials from the environment (${item.auth.apiKey?.name ?? 'ambient'}); set them before starting the dashboard`);
    for (const other of logins.values()) if (other.provider === provider && other.state === 'running') { other.abort.abort(); other.state = 'cancelled'; }
    const login: Login = { id: randomBytes(8).toString('hex'), provider, type, state: 'running', events: [], prompt: null, error: null,
      abort: new AbortController(), startedAt: new Date().toISOString() };
    logins.set(login.id, login);
    void models.login(provider, type, {
      signal: login.abort.signal,
      prompt: prompt => new Promise<string>((resolveAnswer, rejectAnswer) => {
        const { signal: promptSignal, ...shown } = prompt as typeof prompt & { signal?: AbortSignal };
        const current = { id: ++promptCounter, ...shown } as LoginPrompt;
        const clear = () => { if (login.prompt?.id === current.id) { login.prompt = null; login.answer = undefined; login.reject = undefined; } };
        login.prompt = current;
        login.answer = value => { clear(); resolveAnswer(value); };
        login.reject = error => { clear(); rejectAnswer(error); };
        promptSignal?.addEventListener('abort', () => login.reject?.(new Error('prompt no longer needed')), { once: true });
      }),
      notify: event => { login.events.push({ ...event, at: new Date().toISOString() }); },
    }).then(() => { login.state = 'done'; login.prompt = null; },
      error => { if (login.state === 'running') { login.state = login.abort.signal.aborted ? 'cancelled' : 'failed'; login.error = (error as Error).message; } login.prompt = null; });
    return loginView(login);
  });
  const loginView = (login: Login) => ({ id: login.id, provider: login.provider, type: login.type, state: login.state, events: login.events,
    prompt: login.prompt, error: login.error, startedAt: login.startedAt });
  const findLogin = (id: string) => { const login = logins.get(id); if (!login) throw new HttpError(404, 'no such sign-in; start it again'); return login; };
  route('GET', '/api/logins/:id', (_request, params) => loginView(findLogin(params.id!)));
  route('POST', '/api/logins/:id/answer', (_request, params, _query, body) => {
    const login = findLogin(params.id!), { prompt, value } = (body ?? {}) as { prompt?: number; value?: unknown };
    if (!login.prompt || login.prompt.id !== prompt) throw new HttpError(409, 'that question is no longer open');
    if (typeof value !== 'string') throw new HttpError(400, 'value must be text');
    login.answer!(value.trim());
    return loginView(login);
  });
  route('DELETE', '/api/logins/:id', (_request, params) => {
    const login = findLogin(params.id!);
    if (login.state === 'running') { login.state = 'cancelled'; login.abort.abort(); login.reject?.(new Error('cancelled')); }
    return loginView(login);
  });
  route('DELETE', '/api/providers/:id/credential', async (_request, params) => {
    const models = (await pi()).piModels(environment), provider = decodeURIComponent(params.id!);
    if (!models.getProvider(provider)) throw new HttpError(404, `unknown provider ${provider}`);
    await models.logout(provider); return { ok: true };
  });
  route('PUT', '/api/credentials/:id', async (_request, params, _query, body) => {
    const id = decodeURIComponent(params.id!), key = string((body as { key?: unknown })?.key, 'key');
    if (!/^(?:env:[A-Z_][A-Z0-9_]*|[a-z0-9][a-z0-9._-]*)$/.test(id)) throw new HttpError(400, 'a credential is a provider ID or env:VARIABLE');
    await (await pi()).piCredentials(environment).modify(id, async () => ({ type: 'api_key', key: key.trim() }));
    return { ok: true };
  });
  route('DELETE', '/api/credentials/:id', async (_request, params) => {
    await (await pi()).piCredentials(environment).delete(decodeURIComponent(params.id!)); return { ok: true };
  });

  // Programs.
  route('POST', '/api/programs', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, name = string(input.name, 'directory name');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(name)) throw new HttpError(400, 'Use a directory name made of letters, numbers, dots, dashes or underscores.');
    for (const key of ['instruction', 'input', 'returns', 'profile']) if (input[key] !== undefined && typeof input[key] !== 'string') throw new HttpError(400, `${key} must be text`);
    const path = inside(name);
    if (existsSync(path) && (!statSync(path).isDirectory() || readdirSync(path).length)) throw new HttpError(409, 'That directory already contains files. Choose a new name.');
    // The dashboard's program page and Playground edit one text-input function: they create the classifier program.
    const directory = createProgram(path, { template: 'classifier', instruction: input.instruction as string | undefined, input: input.input as string | undefined, returns: input.returns as string | undefined, profile: input.profile as string | undefined });
    return { directory: relative(root, directory) };
  });
  route('GET', '/api/programs/model', (_request, _params, query) => {
    const { choice, local, setup } = localSetup({ profile: query.get('profile') }, inside(string(query.get('path'), 'path')));
    return { model: choice.model, kind: choice.kind, setup, detail: local ?
      `${local.modelPath ? 'model downloaded' : `first run downloads ${gigabytes(setup!.bytes)}`}; ${local.executable ? 'runtime installed' : 'runtime setup required'}. First runs on a CPU may take several minutes.` :
      'Uses the selected endpoint or provider. Use Models → Test to verify an actual request.' };
  });
  route('GET', '/api/programs', () => discoverLocalApplications(root, { libraries: true }).map(item => {
    const directory = dirname(item.path), lock = readBuildLock(join(directory, '.natlang', 'build'));
    return { ...item, directory: relative(root, directory) || '.', functions: programFunctions(directory).length,
      warm: lock?.warm ? { at: lock.warm.at, prefixes: lock.warm.prefixes.length, cases: lock.warm.cases.length,
        done: lock.warm.cases.filter(item => item.outcome === 'done').length } : null, builtAt: lock?.builtAt ?? null };
  }));
  route('GET', '/api/programs/detail', (_request, _params, query) => {
    const directory = inside(string(query.get('path'), 'path'));
    if (!existsSync(join(directory, 'natlang.json'))) throw new HttpError(404, `${query.get('path')} has no natlang.json`);
    let manifest: unknown, problem: string | null = null;
    try { manifest = readProgramManifest(directory); } catch (error) { problem = (error as Error).message; manifest = JSON.parse(readFileSync(join(directory, 'natlang.json'), 'utf8')); }
    const release = currentRelease(directory);
    const readme = ['README.md', 'DECOMPOSITION.md'].map(name => join(directory, name)).find(existsSync);
    const recent = (() => { try { return withStore(s => s.calls({ program: directory, limit: 20, audits: false })); } catch { return []; } })();
    const lastRuns = jobs.list().filter(job => job.kind === 'run' && job.status === 'done' && job.meta?.path === (relative(root, directory) || '.'));
    const lastCalls = jobs.list().filter(job => job.kind === 'call' && job.status === 'done' && job.meta?.program === (relative(root, directory) || '.'));
    let examples = 0, examplesProblem: string | null = null;
    try { examples = readExamples(directory).length; } catch (error) { examplesProblem = (error as Error).message; }
    const describe = (name: string, type: string, required = true) => {
      try { return describeArguments([{ name, type, required }], directory)[0]!; }
      catch (error) { return { name, type, text: type, required, tree: { kind: 'prim', name: 'unknown' }, problem: (error as Error).message }; }
    };
    const functions = programFunctions(directory).map(fn => ({ ...fn,
      fields: fn.params.map(param => { const colon = param.indexOf(':'); const name = param.slice(0, colon).trim();
        return describe(name.replace(/\?$/, ''), param.slice(colon + 1).trim(), !name.endsWith('?')); }),
      result: describe('expected result', fn.returns) }));
    return { directory: relative(root, directory) || '.', manifest, problem, functions,
      lastRuns: Object.fromEntries(lastRuns.slice().reverse().map(job => [String(job.meta?.target ?? ''), job.meta])), examples, examplesProblem,
      lastCalls: Object.fromEntries(lastCalls.slice().reverse().map(job => [String(job.meta?.path), job.meta])),
      lock: readBuildLock(join(directory, '.natlang', 'build')) ?? null,
      tuning: release ? { release: release.manifest.digest, base: release.manifest.base.checkpoint_sha256 } : null,
      readme: readme ? { name: basename(readme), text: readFileSync(readme, 'utf8').slice(0, 20000) } : null, recent,
      // Each target's run form: its declared arguments with their types expanded through the program's types.ts.
      forms: problem ? {} : Object.fromEntries(Object.entries((manifest as NatlangPackageManifest).targets ?? {}).map(([name, target]) =>
        [name, { arguments: describeArguments(target.arguments, directory), declared: target.arguments !== undefined }])) };
  });
  // A draft of a target's arguments, read exactly as `natlang run` will (the job's workspace is the dashboard root).
  route('POST', '/api/programs/arguments', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, directory = inside(string(input.path, 'program path'));
    const manifest = readProgramManifest(directory), target = manifest?.targets?.[string(input.target, 'target')];
    if (!target) throw new HttpError(404, `no target ${String(input.target)}`);
    if (!Array.isArray(input.args) || input.args.some(arg => typeof arg !== 'string')) throw new HttpError(400, 'args must be a list of strings');
    const { problems } = readTargetArguments(target.arguments, input.args as string[], directory, root);
    return { problems };
  });
  // The entries of a folder under the root, for path arguments.
  route('GET', '/api/files', (_request, _params, query) => {
    const directory = inside(query.get('dir') || '.');
    if (!existsSync(directory) || !statSync(directory).isDirectory()) return { dir: relative(root, directory), entries: [], missing: true };
    const entries = readdirSync(directory, { withFileTypes: true }).filter(entry => !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .map(entry => ({ name: entry.name, kind: entry.isDirectory() ? 'folder' : 'file' }))
      .sort((a, b) => a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1).slice(0, 500);
    return { dir: relative(root, directory), entries };
  });
  route('GET', '/api/programs/source', (_request, _params, query) => {
    const path = inside(string(query.get('path'), 'path'));
    if (!existsSync(path) || !statSync(path).isFile() || statSync(path).size > 512_000) throw new HttpError(404, 'no such source file');
    return { path: relative(root, path), text: readFileSync(path, 'utf8') };
  });
  route('PUT', '/api/programs/source', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, path = inside(string(input.path, 'path'));
    if (!/\.(nl|ts|json)$/.test(path) || !existsSync(path) || statSync(path).size > 512_000) throw new HttpError(400, 'Choose an existing .nl, .ts or .json source file.');
    if (typeof input.text !== 'string' || input.text.length > 512_000) throw new HttpError(400, 'Source text must be at most 512 KB.');
    if (typeof input.previous !== 'string' || readFileSync(path, 'utf8') !== input.previous) throw new HttpError(409, 'This file changed on disk. Reload its source before saving.');
    const temporary = `${path}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(temporary, input.text); renameSync(temporary, path);
    return { path: relative(root, path) };
  });
  route('POST', '/api/programs/function', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, directory = inside(string(input.path, 'program path'));
    if (!readProgramManifest(directory)) throw new HttpError(400, 'Choose a program with natlang.json first.');
    const file = string(input.file, 'file name');
    inside(join(directory, file));
    try { return { path: relative(root, createFunction(directory, file)) }; }
    catch (error) { throw new HttpError(existsSync(join(directory, file)) ? 409 : 400, (error as Error).message); }
  });
  route('POST', '/api/programs/example', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, directory = inside(string(input.path, 'program path'));
    if (!readProgramManifest(directory)) throw new HttpError(400, 'Choose a program with natlang.json first.');
    const example = input.example as SavedExample;
    if (typeof example?.function !== 'string') throw new HttpError(400, 'Choose a function.');
    inside(join(directory, example.function));
    if (!existsSync(join(directory, example.function))) throw new HttpError(404, 'The function does not exist.');
    saveExample(directory, example);
    return { examples: readExamples(directory).length };
  });

  // Jobs: the CLI commands the dashboard starts.
  route('GET', '/api/jobs', () => jobs.list().slice(0, 200));
  route('POST', '/api/jobs', (_request, _params, _query, body) => {
    const input = (body ?? {}) as Record<string, unknown>, kind = string(input.kind, 'kind');
    let spec: JobSpec;
    if (kind === 'run') {
      const path = inside(string(input.path, 'path'));
      const args = Array.isArray(input.args) ? input.args.map(String) : [];
      spec = { kind, title: `run ${relative(root, path) || '.'}${input.target ? `#${input.target}` : ''}${args.length ? ' ' + args.join(' ') : ''}`, cwd: root,
        argv: ['run', path, '--plain', ...(typeof input.target === 'string' && input.target ? ['--target', input.target] : []), ...selection(input),
          ...confirmed(input, path), ...(args.length ? ['--', ...args] : [])], interactive: input.interactive !== false,
        ...(typeof input.stdin === 'string' ? { stdin: input.stdin } : {}), meta: { path: relative(root, path) || '.', target: input.target ?? '', args, profile: input.profile } };
    } else if (kind === 'call') {
      const path = inside(string(input.function, 'function'));
      if (!path.endsWith('.nl')) throw new HttpError(400, 'function must be a .nl file');
      const inputs = input.inputs && typeof input.inputs === 'object' ? input.inputs : {};
      spec = { kind, title: `call ${relative(root, path)}`, cwd: dirname(path), argv: ['call', path, ...selection(input), ...confirmed(input, typeof input.program === 'string' ? inside(input.program) : dirname(path)), '--json'],
        stdin: JSON.stringify(inputs), meta: { path: relative(root, path), inputs, profile: input.profile, program: typeof input.program === 'string' ? relative(root, inside(input.program)) || '.' : undefined } };
    } else if (kind === 'ask') {
      const instruction = string(input.instruction, 'instruction');
      spec = { kind, title: `ask ${instruction.slice(0, 60)}`, cwd: typeof input.cwd === 'string' ? inside(input.cwd) : root,
        argv: ['ask', instruction, ...(typeof input.returns === 'string' && input.returns ? ['--returns', input.returns] : []), ...selection(input), ...confirmed(input)],
        stdin: typeof input.input === 'string' ? input.input : '', meta: { instruction, input: input.input ?? '', returns: input.returns ?? null, profile: input.profile } };
    } else if (kind === 'test') {
      const path = inside(string(input.path, 'path'));
      spec = { kind, title: `test ${relative(root, path) || '.'}`, cwd: root, argv: ['test', path, ...selection(input), ...confirmed(input, path)], meta: { path: relative(root, path) || '.' } };
    } else if (kind === 'build') {
      const path = inside(string(input.path, 'path'));
      spec = { kind, title: `build ${relative(root, path) || '.'}${input.warm ? ' --warm' : ''}`, cwd: root,
        argv: ['build', path, ...(input.warm ? ['--warm', ...confirmed(input, path)] : []), ...selection(input)], meta: { path: relative(root, path) } };
    } else if (kind === 'setup') {
      spec = { kind, title: 'setup', cwd: root, argv: ['setup', '--yes', ...selection(input)] };
    } else if (kind === 'runtime-build') {
      spec = { kind, title: 'build natlang llama.cpp fork', cwd: root, argv: ['runtime', 'build', ...(input.cuda === true ? ['--cuda'] : input.cuda === false ? ['--no-cuda'] : [])] };
    } else if (kind === 'tune') {
      const path = inside(string(input.path, 'path'));
      spec = { kind, title: `tune ${relative(root, path) || '.'}`, cwd: root, argv: ['tune', path], meta: { path: relative(root, path) } };
    } else if (kind === 'adopt-call') {
      // A call's code fix becomes the program's source only through adopt-call's check, test and install (WS1 L3).
      const call = string(input.call, 'call'), record = withStore(s => s.call(call));
      if (!record?.code_revisions?.length) throw new HttpError(400, `call ${call} changed no code`);
      if (!record.program_root) throw new HttpError(400, `call ${call} did not record its program directory`);
      const directory = inside(record.program_root);
      spec = { kind, title: `adopt fix from ${record.definition.name}`, cwd: root,
        argv: ['improve', 'adopt-call', call, '--into', directory, ...(input.untested === true ? ['--untested'] : []), ...selection(input), ...confirmed(input, directory)],
        meta: { call, path: relative(root, directory) || '.' } };
    } else if (kind === 'specialize') {
      spec = { kind, title: 'specialize', cwd: root, argv: ['specialize'] };
    } else if (kind === 'evolve') {
      const sub = typeof input.subcommand === 'string' && input.subcommand.trim() ? input.subcommand.trim() : 'inspect';
      if (!EVOLVE_SUBCOMMANDS.has(sub)) throw new HttpError(400, `unknown evolve subcommand ${sub}`);
      const path = typeof input.path === 'string' && input.path.trim() ? inside(input.path) : root;
      const extraArgs = Array.isArray(input.args) ? input.args.map(String) : [];
      const tasksArg = typeof input.tasks === 'string' && input.tasks.trim() ? ['--tasks', inside(input.tasks)] : [];
      const strategyArg = typeof input.strategy === 'string' && (input.strategy === 'greedy' || input.strategy === 'pareto')
        ? ['--strategy', input.strategy]
        : [];
      const needsModel = sub === 'run' || sub === 'salvage';
      spec = {
        kind,
        title: `evolve ${sub} ${relative(root, path) || '.'}`,
        cwd: root,
        argv: [
          'evolve',
          sub,
          path,
          ...tasksArg,
          ...strategyArg,
          ...(needsModel ? [...selection(input), ...confirmed(input, path)] : []),
          ...extraArgs,
        ],
        meta: { subcommand: sub, path: relative(root, path) || '.' },
      };
    } else if (kind === 'kb') {
      const sub = typeof input.subcommand === 'string' && input.subcommand.trim() ? input.subcommand.trim() : 'list';
      if (!KB_SUBCOMMANDS.has(sub)) throw new HttpError(400, `unknown kb subcommand ${sub}`);
      const path = typeof input.path === 'string' && input.path.trim() ? inside(input.path) : root;
      const extraArgs = Array.isArray(input.args) ? input.args.map(String) : [];
      spec = {
        kind,
        title: `kb ${sub} ${relative(root, path) || '.'}`,
        cwd: root,
        argv: ['kb', sub, '--dir', path, ...extraArgs],
        meta: { subcommand: sub, path: relative(root, path) || '.' },
      };
    } else if (kind === 'compile') {
      const sub = typeof input.subcommand === 'string' && input.subcommand.trim() ? input.subcommand.trim() : 'status';
      if (!COMPILE_SUBCOMMANDS.has(sub)) throw new HttpError(400, `unknown compile subcommand ${sub}`);
      const path = typeof input.path === 'string' && input.path.trim() ? inside(input.path) : root;
      const extraArgs = Array.isArray(input.args) ? input.args.map(String) : [];
      spec = {
        kind,
        title: `compile ${sub} ${relative(root, path) || '.'}`,
        cwd: root,
        argv: ['compile', sub, '--dir', path, ...extraArgs],
        meta: { subcommand: sub, path: relative(root, path) || '.' },
      };
    } else if (kind === 'supervise') {
      const path = typeof input.path === 'string' && input.path.trim() ? inside(input.path) : root;
      const extraArgs = Array.isArray(input.args) ? input.args.map(String) : [];
      spec = {
        kind,
        title: `supervise ${relative(root, path) || '.'}`,
        cwd: root,
        argv: [
          'supervise',
          path,
          ...(input.campaign === true ? ['--campaign'] : []),
          ...selection(input),
          ...extraArgs,
        ],
        meta: { path: relative(root, path) || '.' },
      };
    } else throw new HttpError(400, `unknown job kind ${kind}`);
    return jobs.start(spec);
  });
  route('GET', '/api/jobs/:id', (_request, params, query) => {
    const job = jobs.get(params.id!);
    if (!job) throw new HttpError(404, `no job ${params.id}`);
    const offset = (name: string) => Number(query.get(name) ?? 0) || 0;
    return { job, stdout: jobs.read(job.id, 'stdout.log', offset('stdout')), stderr: jobs.read(job.id, 'stderr.log', offset('stderr')),
      live: jobs.read(job.id, 'live.jsonl', offset('live')) };
  });
  route('POST', '/api/jobs/:id/input', (_request, params, _query, body) => { jobs.input(params.id!, string((body as { text?: unknown })?.text, 'text')); return { ok: true }; });
  route('POST', '/api/jobs/:id/stop', (_request, params) => jobs.stop(params.id!));
  route('DELETE', '/api/jobs/:id', (_request, params) => { jobs.remove(params.id!); return { ok: true }; });

  // Traces: the machine's call record store.
  route('GET', '/api/traces', (_request, _params, query) => withStore(s => s.calls({
    definition: query.get('definition') || undefined, outcome: query.get('outcome') || undefined, executor: query.get('executor') || undefined,
    program: query.get('program') ? inside(query.get('program')!) : undefined, since: query.get('since') || undefined,
    after: query.get('after') || undefined, limit: Math.min(500, Number(query.get('limit') ?? 100) || 100), audits: query.get('all') === '1' })));
  route('GET', '/api/traces/hot', (_request, _params, query) => withStore(s => s.hot({ by: (query.get('by') as 'calls' | 'tokens' | 'wall_ms' | null) ?? 'calls', limit: 30 })));
  route('GET', '/api/traces/:id', (_request, params) => withStore(s => {
    const id = decodeURIComponent(params.id!), record = s.call(id);
    if (!record) {
      const running = s.db.prepare("SELECT call_id, definition_name, outcome, started_at FROM calls WHERE call_id = ?").get(id);
      if (!running) throw new HttpError(404, `no call ${id}`);
      return { running, children: s.children(id), events: s.events(id) ?? [] };
    }
    return { record: expandedRecord(s, record), annotations: s.annotations(id), children: s.children(id), cases: s.callCases(id) };
  }));
  route('GET', '/api/traces/:id/events', (_request, params) => withStore(s => s.events(decodeURIComponent(params.id!)) ?? []));
  route('POST', '/api/traces/:id/feedback', async (_request, params, _query, body) => {
    const { verdict, expected } = (body ?? {}) as { verdict?: string; expected?: unknown };
    if (!['good', 'bad', 'fix'].includes(String(verdict))) throw new HttpError(400, 'verdict is good, bad or fix');
    const { recordFeedback } = await import('../calls/feedback.js');
    return { message: withStore(s => recordFeedback(s, { verdict: verdict as 'good' | 'bad' | 'fix', call: decodeURIComponent(params.id!), dryRun: false,
      ...(expected === undefined ? {} : { expected: JSON.stringify(expected) }) })) };
  });
  route('POST', '/api/traces/:id/pin', (_request, params, _query, body) => withStore(s => {
    s.pin(decodeURIComponent(params.id!), (body as { pinned?: boolean })?.pinned !== false); return { ok: true };
  }));
  route('GET', '/api/compilations', () => withStore(s => s.compilations({ limit: 200 })));
  route('PUT', '/api/store/settings', (_request, _params, _query, body) => withStore(s => s.writeSettings((body ?? {}) as never)));

  const send = (response: ServerResponse, status: number, value: unknown) => {
    const text = JSON.stringify(value);
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    response.end(text);
  };
  const authorized = (request: IncomingMessage) => {
    const given = String(request.headers['x-natlang-token'] ?? ''), cookie = /(?:^|;\s*)natlang_dashboard=([^;]+)/.exec(request.headers.cookie ?? '')?.[1] ?? '';
    const equal = (a: string) => a.length === token.length && timingSafeEqual(Buffer.from(a), Buffer.from(token));
    return equal(given) && equal(cookie);
  };
  let port = options.port ?? 8780;
  const host = options.host ?? '127.0.0.1';
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      // Only this machine's names: a page on another origin that rebinds a hostname to 127.0.0.1 is refused.
      const hostHeader = String(request.headers.host ?? '').replace(/:\d+$/, '');
      if (!['127.0.0.1', 'localhost', '[::1]', host].includes(hostHeader)) { send(response, 403, { error: 'unexpected Host header' }); return; }
      if (url.pathname.startsWith('/api/')) {
        if (!authorized(request)) { send(response, 401, { error: 'open the dashboard from the URL natlang dashboard printed' }); return; }
        const match = routes.map(([method, pattern, handler]) => ({ method, handler, found: pattern.exec(url.pathname) }))
          .find(item => item.found && item.method === request.method);
        if (!match) { send(response, 404, { error: `no route ${request.method} ${url.pathname}` }); return; }
        let body: unknown;
        if (request.method !== 'GET') {
          const chunks: Buffer[] = [];
          for await (const chunk of request) chunks.push(chunk as Buffer);
          const text = Buffer.concat(chunks).toString('utf8');
          body = text ? JSON.parse(text) : undefined;
        }
        send(response, 200, await match.handler(request, match.found!.groups ?? {}, url.searchParams, body));
        return;
      }
      if (url.searchParams.get('token') === token) {
        response.writeHead(302, { location: url.pathname, 'set-cookie': `natlang_dashboard=${token}; HttpOnly; SameSite=Strict; Path=/` });
        response.end(); return;
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const path = resolve(STATIC, file);
      if (!path.startsWith(STATIC) || !existsSync(path) || !statSync(path).isFile()) { response.writeHead(404); response.end('not found'); return; }
      let text = readFileSync(path);
      if (file === 'index.html') text = Buffer.from(text.toString('utf8').replace('__NATLANG_TOKEN__', authorizedCookie(request) ? token : ''));
      response.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      response.end(text);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : error instanceof SyntaxError ? 400 : 500;
      send(response, status, { error: (error as Error).message, ...(error instanceof HttpError ? error.detail : {}) });
    }
  });
  const authorizedCookie = (request: IncomingMessage) => (/(?:^|;\s*)natlang_dashboard=([^;]+)/.exec(request.headers.cookie ?? '')?.[1] ?? '') === token;
  await new Promise<void>((resolveListen, reject) => {
    const attempt = () => {
      server.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EADDRINUSE' && options.port === undefined && port < 8800) { port++; attempt(); } else reject(error);
      });
      server.listen(port, host, () => resolveListen());
    };
    attempt();
  });
  const address = server.address();
  if (address && typeof address === 'object') port = address.port;
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}/?token=${token}`;
  log.write(`natlang dashboard on ${url}\n`);
  return { url, close: async () => { await jobs.close(); await stopKept(); await new Promise<void>(resolveClose => server.close(() => resolveClose())); } };
}
