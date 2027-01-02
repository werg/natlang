// Tinker API inference backend for NatLang games.
// Prefers the local Tinker OpenAI/scoring proxies (tinker-inkling on :18710, tinker-inkling-architect on :18711)
// which provide fast chat completions plus real logprob decision scoring (/v1/natlang/score).
// Falls back cleanly to the direct Thinking Machines Tinker OpenAI API using TINKER_API_KEY or ~/tinker.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createNatlangRuntime, openAICompatibleModelTurn } from '@natlang/node'

export const TINKER_DIRECT_ENDPOINT = 'https://tinker.thinkingmachines.dev/services/tinker-prod/oai/api/v1'
export const TINKER_DIRECT_MODEL = 'thinkingmachines/Inkling-2-Mini:peft:65536:free'
export const TINKER_FAST_PROXY = 'http://127.0.0.1:18710'
export const TINKER_ARCH_PROXY = 'http://127.0.0.1:18711'
export const TINKER_FAST_MODEL = 'inkling2-mini-evolve-rl-v13-step63'
export const TINKER_ARCH_MODEL = 'inkling2-mini-evolve-rl-v13-step63-arch'
export const DEFAULT_FAST_TIMEOUT_MS = Number(process.env.TINKER_FAST_TIMEOUT_MS || 20_000)
export const DEFAULT_ARCHITECT_TIMEOUT_MS = Number(process.env.TINKER_ARCHITECT_TIMEOUT_MS || 45_000)

export function createTimeoutError(label, timeoutMs, endpoint = '') {
  const where = endpoint ? ` (${endpoint})` : ''
  const err = new Error(
    `${label} timed out after ${timeoutMs}ms${where}. Retry or verify the Tinker proxy / API key is reachable.`,
  )
  err.name = 'TinkerTimeoutError'
  err.code = 'TINKER_TIMEOUT'
  err.timeoutMs = timeoutMs
  return err
}

/** Run an async operation with a hard timeout and linked AbortSignal so stalled requests never hang UI buttons. */
export async function withRequestTimeout(workFn, { timeoutMs, label = 'Tinker request', endpoint = '', signal } = {}) {
  const ms = Number(timeoutMs)
  if (!Number.isFinite(ms) || ms <= 0) return workFn(signal)
  const controller = new AbortController()
  const onParentAbort = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason)
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = createTimeoutError(label, ms, endpoint)
      controller.abort(err)
      reject(err)
    }, ms)
    timer.unref?.()
  })
  try {
    return await Promise.race([Promise.resolve().then(() => workFn(controller.signal)), timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onParentAbort)
  }
}

/** Resolve TINKER_API_KEY from env or standard key files without ever logging the secret. */
export function loadTinkerApiKey(keyFile) {
  const candidates = keyFile
    ? [keyFile]
    : [
        join(homedir(), '.config', 'natlang', 'tinker_api_key'),
        join(homedir(), 'tinker'),
        join(homedir(), '.tinker'),
        join(homedir(), '.config', 'tinker', 'api_key'),
      ]
  if (!keyFile && process.env.TINKER_API_KEY?.trim()) return process.env.TINKER_API_KEY.trim()
  for (const path of candidates) {
    if (!path || !existsSync(path)) continue
    try {
      const lines = readFileSync(path, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith('#'))
      for (const line of lines) {
        if (line.includes('=')) {
          const [k, ...rest] = line.split('=')
          const keyName = k.replace(/^export\s+/, '').trim()
          if (keyName === 'TINKER_API_KEY') return rest.join('=').trim().replace(/^['"]|['"]$/g, '')
        } else {
          return line.replace(/^['"]|['"]$/g, '')
        }
      }
    } catch {
      // keep searching
    }
  }
  return null
}

/** Probe a local Tinker proxy's /health endpoint with a short timeout. */
export async function probeProxy(endpoint, timeoutMs = 1500) {
  const root = String(endpoint).replace(/\/v1\/?$/, '').replace(/\/+$/, '')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const t0 = Date.now()
    const res = await fetch(root + '/health', { signal: controller.signal })
    if (!res.ok) return { ok: false, endpoint: root, status: res.status }
    const data = await res.json().catch(() => ({}))
    return {
      ok: true,
      endpoint: root,
      model: data.model || null,
      contextLength: data.context_length || null,
      latencyMs: Date.now() - t0,
    }
  } catch (err) {
    return { ok: false, endpoint: root, error: err?.name === 'AbortError' ? 'timeout' : String(err?.message || err) }
  } finally {
    clearTimeout(timer)
  }
}

/** Check health of both Tinker proxy tiers and direct API key availability. */
export async function probeTinkerHealth() {
  const fastEndpoint = process.env.TINKER_PROXY_URL || TINKER_FAST_PROXY
  const archEndpoint = process.env.TINKER_ARCHITECT_URL || TINKER_ARCH_PROXY
  const [fast, architect] = await Promise.all([probeProxy(fastEndpoint), probeProxy(archEndpoint)])
  const hasKey = Boolean(loadTinkerApiKey())
  return {
    provider: 'tinker',
    ok: fast.ok || architect.ok || hasKey,
    mode: fast.ok ? 'proxy' : hasKey ? 'direct' : 'unavailable',
    fast,
    architect,
    directConfigured: hasKey,
    directEndpoint: TINKER_DIRECT_ENDPOINT,
    directModel: process.env.TINKER_DIRECT_MODEL || TINKER_DIRECT_MODEL,
  }
}

export function createTelemetry(name, meta = {}) {
  const stats = {
    name,
    provider: 'tinker',
    endpoint: meta.endpoint || '',
    model: meta.model || '',
    mode: meta.mode || 'proxy',
    scored: Boolean(meta.scored),
    calls: 0,
    decisions: 0,
    exchanges: 0,
    exchangeTotalMs: 0,
    exchangeAvgMs: 0,
    errors: 0,
    timeouts: 0,
    inFlight: 0,
    totalMs: 0,
    avgMs: 0,
    lastCallAt: null,
    lastLatencyMs: null,
    lastExchangeAt: null,
    lastExchangeMs: null,
    recent: [],
  }
  return {
    stats,
    begin(label = 'call') {
      stats.inFlight++
      return { label, startedAt: Date.now() }
    },
    end(token, { ok = true, kind = 'call', detail = null, error = null, timedOut = false } = {}) {
      const ms = Math.max(0, Date.now() - (token?.startedAt ?? Date.now()))
      stats.inFlight = Math.max(0, stats.inFlight - 1)
      stats.calls++
      if (kind === 'decision') stats.decisions++
      if (!ok) stats.errors++
      if (timedOut) stats.timeouts++
      stats.totalMs += ms
      stats.avgMs = Math.round(stats.totalMs / stats.calls)
      stats.lastCallAt = Date.now()
      stats.lastLatencyMs = ms
      stats.recent.unshift({
        at: stats.lastCallAt,
        kind,
        label: token?.label || kind,
        ms,
        ok,
        timedOut: Boolean(timedOut),
        detail,
        error: error ? String(error) : null,
      })
      if (stats.recent.length > 24) stats.recent.length = 24
    },
    /** Record a low-level HTTP model exchange separately so callers using begin/end never double-count calls/totalMs. */
    recordExchange(durationMs = 0) {
      const ms = Math.max(0, Number(durationMs || 0))
      const now = Date.now()
      stats.exchanges++
      stats.exchangeTotalMs += ms
      stats.exchangeAvgMs = Math.round(stats.exchangeTotalMs / stats.exchanges)
      stats.lastExchangeAt = now
      stats.lastExchangeMs = ms
      if (stats.inFlight === 0) {
        stats.lastCallAt = now
        stats.lastLatencyMs = ms
      }
    },
    snapshot() {
      return { ...stats, recent: stats.recent.slice(0, 12) }
    },
  }
}

/**
 * Create a Tinker-backed NatLang tier.
 * `role` is 'fast' (default: tactical judgments, dialogue, routing) or 'architect' (code authoring, planning).
 */
export async function createTinkerTier({
  role = 'fast',
  endpoint,
  model,
  temperature,
  topP = 0.95,
  concurrency = 6,
  requestTimeoutMs,
  decisionSamples = Number(process.env.NATLANG_DECISION_SAMPLES || 1),
  directOnly = process.env.TINKER_DIRECT === '1',
  runtimeOptions = {},
} = {}) {
  const isArch = role === 'architect'
  const effectiveTimeoutMs =
    requestTimeoutMs !== undefined
      ? Number(requestTimeoutMs)
      : isArch
        ? DEFAULT_ARCHITECT_TIMEOUT_MS
        : DEFAULT_FAST_TIMEOUT_MS
  const proxyUrl = endpoint || (isArch ? process.env.TINKER_ARCHITECT_URL || TINKER_ARCH_PROXY : process.env.TINKER_PROXY_URL || TINKER_FAST_PROXY)
  const fallbackProxyUrl = isArch ? process.env.TINKER_PROXY_URL || TINKER_FAST_PROXY : null

  let resolvedEndpoint = null
  let resolvedModel = model || null
  let apiKey = null
  let mode = 'proxy'
  let scored = false

  if (!directOnly) {
    let probe = await probeProxy(proxyUrl)
    if (!probe.ok && fallbackProxyUrl && fallbackProxyUrl !== proxyUrl) {
      probe = await probeProxy(fallbackProxyUrl)
    }
    if (probe.ok) {
      resolvedEndpoint = probe.endpoint
      resolvedModel = resolvedModel || probe.model || (isArch ? TINKER_ARCH_MODEL : TINKER_FAST_MODEL)
      scored = true
      mode = 'proxy'
    }
  }

  if (!resolvedEndpoint) {
    apiKey = loadTinkerApiKey()
    if (!apiKey) {
      throw new Error(
        `Tinker API unavailable: local proxy ${proxyUrl} is not reachable and no TINKER_API_KEY or ~/tinker key file was found.`,
      )
    }
    resolvedEndpoint = process.env.TINKER_DIRECT_ENDPOINT || TINKER_DIRECT_ENDPOINT
    resolvedModel = model || process.env.TINKER_DIRECT_MODEL || TINKER_DIRECT_MODEL
    mode = 'direct'
    scored = false
  }

  const effTemp = temperature ?? (isArch ? 0.35 : 0.25)
  const telemetry = createTelemetry(isArch ? 'tinker-architect' : 'tinker-fast', {
    endpoint: resolvedEndpoint,
    model: resolvedModel,
    mode,
    scored,
  })

  const rawDriver = openAICompatibleModelTurn({
    endpoint: resolvedEndpoint,
    model: resolvedModel,
    ...(apiKey ? { apiKey } : {}),
    concurrency,
    request: { temperature: effTemp, top_p: topP },
    ...(scored ? { scoreEndpoint: true, scoreAll: true } : {}),
    onExchange(ex) {
      telemetry.recordExchange(ex?.durationMs)
    },
  })

  const label = isArch ? 'Tinker architect request' : 'Tinker fast request'
  const driver = (request, options = {}) =>
    withRequestTimeout(
      (signal) => rawDriver(request, { ...options, signal }),
      { timeoutMs: effectiveTimeoutMs, label, endpoint: resolvedEndpoint, signal: options?.signal },
    )
  if (typeof rawDriver.decide === 'function') {
    driver.decide = (request, options = {}) =>
      withRequestTimeout(
        (signal) => rawDriver.decide(request, { ...options, signal }),
        { timeoutMs: effectiveTimeoutMs, label: `${label} (score)`, endpoint: resolvedEndpoint, signal: options?.signal },
      )
  }
  if (typeof rawDriver.contextWindow === 'function') {
    driver.contextWindow = (...args) => rawDriver.contextWindow(...args)
  }

  const runtime = createNatlangRuntime({
    model: scored ? { driver, decide: driver.decide } : { driver },
    ...(scored ? { decisionModel: { id: `${resolvedModel}-score`, decide: driver.decide } } : {}),
    decisionSamples: Math.max(1, decisionSamples),
    calls: false,
    ...runtimeOptions,
  })

  return {
    name: isArch ? 'frontier' : 'local',
    role,
    provider: 'tinker',
    mode,
    endpoint: resolvedEndpoint,
    model: resolvedModel,
    requestTimeoutMs: effectiveTimeoutMs,
    runtime,
    scored,
    telemetry,
    async close() {
      runtime.close?.()
    },
  }
}

export const tinkerFastTier = (opts = {}) => createTinkerTier({ role: 'fast', ...opts })
export const tinkerArchitectTier = (opts = {}) => createTinkerTier({ role: 'architect', ...opts })
