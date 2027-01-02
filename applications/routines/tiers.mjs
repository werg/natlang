// The model tiers a game's scheduler runs on, and the one way a finite choice is asked of a tier.
// Across the board, games default to the Tinker API (fast Tinker proxy with real logprob decision scoring
// for tactical/resident choices, and architect Tinker proxy for code-authoring/planning, with automatic
// fallback to the direct Tinker OpenAI endpoint).
// Opt-out: set NATLANG_GAME_BACKEND=local (or pass an explicit non-tinker profile) to use a local GGUF profile.
import { existsSync } from 'node:fs'
import { createNatlangRuntime, chatCompletionModelTurn, codexCliTransport, natlangRuntime } from '@natlang/node'
import { tinkerFastTier, tinkerArchitectTier, probeTinkerHealth, withRequestTimeout } from './tinker.mjs'

export { tinkerFastTier, tinkerArchitectTier, probeTinkerHealth }

const MODEL_KEYS = ['NATLANG_MODEL', 'NATLANG_PROFILE', 'NATLANG_SERVER', 'NATLANG_PROVIDER', 'NATLANG_MODEL_PATH', 'NATLANG_DECISION_MODEL']

/** The environment of a game's local tier: its .save/config when present and no profile is named. */
export function localEnvironment(configDir, profileOverride, environment = { ...process.env }) {
  if (!profileOverride && configDir && existsSync(configDir + '/config.json')) environment.NATLANG_CONFIG_HOME = configDir
  for (const key of MODEL_KEYS) delete environment[key]
  // Share the machine's server: a private one (off) is dropped; attach (use only a server natlang serve holds) is kept.
  if (environment.NATLANG_SHARED_SERVER !== 'attach') delete environment.NATLANG_SHARED_SERVER
  return environment
}

function wantsLegacyLocal(profile) {
  if (process.env.NATLANG_GAME_BACKEND === 'local') return true
  if (profile && !profile.startsWith('tinker')) return true
  return false
}

export async function localTier({ configDir, profile, options = {}, ...tinkerOpts } = {}) {
  if (!wantsLegacyLocal(profile)) {
    return tinkerFastTier({ ...tinkerOpts, runtimeOptions: options.runtime || {} })
  }
  const { runtime, close } = await natlangRuntime({
    profile: profile || 'lfm-latest-gguf',
    escalate: false,
    weights: false,
    environment: localEnvironment(configDir, profile),
    runtime: { calls: false },
    ...options,
  })
  return { name: 'local', provider: 'local', runtime, scored: true, close }
}

export async function frontierTier({ model, effort = 'low', transport, ...tinkerOpts } = {}) {
  if (transport) {
    return { name: 'frontier', provider: 'custom', runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(transport) }, calls: false }), scored: false }
  }
  if (process.env.NATLANG_GAME_BACKEND === 'codex') {
    const t = codexCliTransport({ model: model || 'gpt-6.3-astra', effort })
    return { name: 'frontier', provider: 'codex', runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(t) }, calls: false }), scored: false }
  }
  return tinkerArchitectTier({ ...(model && model.includes('tinker') ? { model } : {}), ...tinkerOpts })
}

/**
 * A finite choice: a scored tier returns the whole distribution, an unscored one generates the value.
 * `fn` is a decision function, usually narrowed with fn.among(options).
 */
export async function decided(tier, fn, args, { timeoutMs } = {}) {
  const token = tier?.telemetry?.begin('decide')
  const effectiveTimeout = timeoutMs ?? tier?.requestTimeoutMs
  const runGuarded = (work) =>
    Number.isFinite(Number(effectiveTimeout)) && Number(effectiveTimeout) > 0
      ? withRequestTimeout(() => work(), {
          timeoutMs: effectiveTimeout,
          label: `Tier decision (${tier?.name || 'model'})`,
          endpoint: tier?.endpoint || '',
        })
      : work()
  try {
    if (tier.scored) {
      try {
        const d = await runGuarded(() => tier.runtime.run(() => tier.runtime.decide(fn, ...args)))
        tier?.telemetry?.end(token, {
          ok: true,
          kind: 'decision',
          detail: { value: d.value, confidence: d.confidence ?? null, scored: true },
        })
        return { value: d.value, probabilities: d.probabilities }
      } catch (error) {
        const msg = String(error?.message || '')
        if (!msg.startsWith('decision-model-required') && !msg.includes('decision-unsupported')) throw error
        tier.scored = false
      }
    }
    const value = await runGuarded(() => tier.runtime.run(() => fn(...args)))
    tier?.telemetry?.end(token, { ok: true, kind: 'decision', detail: { value, scored: false } })
    return { value, probabilities: null }
  } catch (error) {
    tier?.telemetry?.end(token, {
      ok: false,
      kind: 'decision',
      timedOut: error?.code === 'TINKER_TIMEOUT',
      error: error?.message || String(error),
    })
    throw error
  }
}
