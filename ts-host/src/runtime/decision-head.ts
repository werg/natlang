/**
 * Automatic System-1 Decision Head discovery & config parsing (`plans/neuralese/MODERN_DECISION_HEAD_20261129.md`).
 *
 * Portable across Node, Workerd, and Browser (no Node built-ins; local file reads are injected by Node hosts).
 * Mirrors `runtime/jit.ts`: auto-enables when the connected model server advertises
 * `GET /v1/natlang/decision-head` (or when `--decision-head` / `NATLANG_DECISION_HEAD_PATH` is set),
 * with explicit opt-out via `NATLANG_DECISION_HEAD=0|off|false`.
 */
import type { DecisionCalibration } from '../adaptation/weights/manifest.js';

export interface ResolveDecisionHeadOptions {
  /** Explicit file path, run directory, or HTTP(S) URL (e.g. CLI `--decision-head`). */
  source?: string;
  /** Connected model server URL to probe `GET ${base}/v1/natlang/decision-head` automatically. */
  fallbackEndpoint?: string;
  /** Optional Node/host loader for reading a local `decision_head.json` file or directory. */
  loadLocalFile?: (pathOrDir: string) => unknown;
  /** Optional custom `fetch` implementation (tests / non-standard runtimes). */
  fetchImpl?: typeof fetch;
  /** Probe timeout in milliseconds (default 1500). */
  timeoutMs?: number;
}

export interface ResolvedDecisionHead {
  policy: DecisionCalibration;
  source: string;
}

function normalizeServerBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '').replace(/\/v1$/i, '');
}

/** Whether `NATLANG_DECISION_HEAD` explicitly disables automatic Decision Head discovery and routing. */
export function isDecisionHeadOptedOut(env: Readonly<Record<string, string | undefined>>): boolean {
  const toggle = env.NATLANG_DECISION_HEAD?.trim().toLowerCase();
  return toggle === '0' || toggle === 'off' || toggle === 'false';
}

function finitePositive(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Validate and normalize a `natlang.decision-head/1` (or `DecisionCalibration`) JSON payload. */
export function parseDecisionHeadPolicy(raw: unknown): DecisionCalibration | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const calMetrics = obj.calibration_metrics as { temperatures?: { global?: { temperature?: unknown } } } | undefined;
  const tempsRaw = obj.temperaturesByOptions;
  let temperaturesByOptions: Record<string, number> | undefined;
  if (tempsRaw && typeof tempsRaw === 'object' && !Array.isArray(tempsRaw)) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(tempsRaw as Record<string, unknown>)) {
      const n = finitePositive(v);
      if (n !== undefined) out[k] = n;
    }
    if (Object.keys(out).length) temperaturesByOptions = out;
  }
  const temperature =
    finitePositive(obj.temperature)
    ?? finitePositive(calMetrics?.temperatures?.global?.temperature)
    ?? (temperaturesByOptions ? Object.values(temperaturesByOptions)[0] : undefined)
    ?? 1.0;
  const fastThreshold = finiteNumber(obj.fastThreshold) ?? 0.85;
  const marginThreshold = finiteNumber(obj.marginThreshold);
  const logitMarginThreshold = finiteNumber(obj.logitMarginThreshold);
  const mode = obj.mode === 'label' || obj.mode === 'continuation' ? obj.mode : undefined;
  const adapter = typeof obj.adapter === 'string' && obj.adapter.trim() ? obj.adapter.trim() : undefined;
  const orderSymmetric = typeof obj.orderSymmetric === 'boolean' ? obj.orderSymmetric : undefined;
  const labels = Array.isArray(obj.labels) && obj.labels.every(x => typeof x === 'string' && x.length > 0)
    ? [...(obj.labels as string[])] : undefined;
  let riskThresholds: Record<string, number> | undefined;
  if (obj.riskThresholds && typeof obj.riskThresholds === 'object' && !Array.isArray(obj.riskThresholds)) {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj.riskThresholds as Record<string, unknown>)) {
      const n = finiteNumber(v);
      if (n !== undefined) out[k] = n;
    }
    if (Object.keys(out).length) riskThresholds = out;
  }
  // Require at least one explicit calibration/head signal so arbitrary unrelated JSON objects do not match.
  if (
    obj.schema !== 'natlang.decision-head/1'
    && mode === undefined
    && marginThreshold === undefined
    && temperaturesByOptions === undefined
    && finitePositive(obj.temperature) === undefined
  ) {
    return undefined;
  }
  return {
    temperature,
    fastThreshold,
    ...(mode !== undefined ? { mode } : {}),
    ...(adapter !== undefined ? { adapter } : {}),
    ...(marginThreshold !== undefined ? { marginThreshold } : {}),
    ...(logitMarginThreshold !== undefined ? { logitMarginThreshold } : {}),
    ...(temperaturesByOptions ? { temperaturesByOptions } : {}),
    ...(orderSymmetric !== undefined ? { orderSymmetric } : {}),
    ...(labels ? { labels } : {}),
    ...(riskThresholds ? { riskThresholds } : {}),
  };
}

/** Probe a single HTTP(S) Decision Head endpoint; returns `undefined` on 404, network error, or invalid payload. */
export async function probeDecisionHeadEndpoint(
  url: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = 1_500,
): Promise<DecisionCalibration | undefined> {
  if (typeof fetchImpl !== 'function') return undefined;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!response.ok) return undefined;
    const payload = await response.json();
    return parseDecisionHeadPolicy(payload);
  } catch {
    return undefined;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

/**
 * Resolve a System-1 Decision Head calibration policy from explicit CLI/env sources or automatic discovery on the
 * connected model server (`GET ${fallbackEndpoint}/v1/natlang/decision-head`).
 */
export async function resolveDecisionHeadFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: ResolveDecisionHeadOptions = {},
): Promise<ResolvedDecisionHead | undefined> {
  if (isDecisionHeadOptedOut(env)) return undefined;
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 1_500;

  const explicit =
    options.source?.trim()
    || env.NATLANG_DECISION_HEAD_URL?.trim()
    || env.NATLANG_DECISION_HEAD_PATH?.trim();

  if (explicit) {
    if (isHttpUrl(explicit)) {
      const url = explicit.endsWith('/decision-head') ? explicit : `${normalizeServerBaseUrl(explicit)}/v1/natlang/decision-head`;
      const policy = await probeDecisionHeadEndpoint(url, doFetch, Math.max(timeoutMs, 5_000));
      if (!policy) throw new Error(`Decision Head discovery at ${url} did not return a valid natlang.decision-head/1 config`);
      return { policy, source: url };
    }
    if (!options.loadLocalFile) {
      throw new Error(`Cannot load local Decision Head path ${JSON.stringify(explicit)} without a local file loader`);
    }
    const raw = options.loadLocalFile(explicit);
    const policy = parseDecisionHeadPolicy(raw);
    if (!policy) throw new Error(`Invalid Decision Head config at ${explicit}`);
    return { policy, source: explicit };
  }

  const candidate = options.fallbackEndpoint?.trim();
  if (!candidate || !isHttpUrl(candidate)) return undefined;
  const url = `${normalizeServerBaseUrl(candidate)}/v1/natlang/decision-head`;
  const policy = await probeDecisionHeadEndpoint(url, doFetch, timeoutMs);
  if (!policy) return undefined;
  return { policy, source: url };
}
