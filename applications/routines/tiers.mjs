// The model tiers a game's scheduler runs on, and the one way a finite choice is asked of a tier.
//   local:    a natlang profile (default lfm-latest-gguf), served by natlang's shared server for its model file
//   frontier: the Codex CLI transport
// A game passes its own config directory (a machine's own model files) and an environment prefix for overrides.
import { existsSync } from 'node:fs'
import { createNatlangRuntime, chatCompletionModelTurn, codexCliTransport, natlangRuntime } from '@natlang/node'

const MODEL_KEYS = ['NATLANG_MODEL', 'NATLANG_PROFILE', 'NATLANG_SERVER', 'NATLANG_PROVIDER', 'NATLANG_MODEL_PATH', 'NATLANG_DECISION_MODEL']

/** The environment of a game's local tier: its .save/config when present and no profile is named. */
export function localEnvironment(configDir, profileOverride, environment = { ...process.env }) {
  if (!profileOverride && configDir && existsSync(configDir + '/config.json')) environment.NATLANG_CONFIG_HOME = configDir
  for (const key of MODEL_KEYS) delete environment[key]
  // Share the machine's server: a private one (off) is dropped; attach (use only a server natlang serve holds) is kept.
  if (environment.NATLANG_SHARED_SERVER !== 'attach') delete environment.NATLANG_SHARED_SERVER
  return environment
}

export async function localTier({ configDir, profile, options = {} } = {}) {
  const { runtime, close } = await natlangRuntime({
    profile: profile || 'lfm-latest-gguf',
    escalate: false,
    weights: false,
    environment: localEnvironment(configDir, profile),
    runtime: { calls: false },
    ...options,
  })
  return { name: 'local', runtime, scored: true, close }
}

export function frontierTier({ model = 'gpt-6.3-astra', effort = 'low', transport } = {}) {
  const t = transport ?? codexCliTransport({ model, effort })
  return { name: 'frontier', runtime: createNatlangRuntime({ model: { driver: chatCompletionModelTurn(t) }, calls: false }), scored: false }
}

/**
 * A finite choice: a scored tier returns the whole distribution, an unscored one generates the value.
 * `fn` is a decision function, usually narrowed with fn.among(options).
 */
export async function decided(tier, fn, args) {
  if (tier.scored)
    try {
      const d = await tier.runtime.run(() => tier.runtime.decide(fn, ...args))
      return { value: d.value, probabilities: d.probabilities }
    } catch (error) {
      if (!String(error?.message).startsWith('decision-model-required')) throw error
      tier.scored = false
    }
  return { value: await tier.runtime.run(() => fn(...args)), probabilities: null }
}
