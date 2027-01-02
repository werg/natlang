// Multi-Agent Swarm Match Runner & Weak-Model Delegation Harness for Self-Play Arenas.
// Runs deterministic competitive matches between N factions where each faction executes its own
// TypeScript doctrine codebase in a clean native `node:vm` realm (with shared `ctx.lib` tactical
// helpers), delegates micro-decisions via native `async ctx.delegate(...)` to a weaker tactical
// worker model with specialist-only local intel & conditional playbooks, and scores latent world
// regimes (synergies, endgame pivot, spam decay, intel lift).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import ts from 'typescript'
import { typecheck } from '../../routines/typecheck.mjs'
import { decided, tinkerFastTier } from '../../routines/tiers.mjs'
import { loadVirtualNatlang } from '@natlang/node'
import { FACTION_DOCTRINE_CONTRACT, hashString, makeRng } from './contract.mjs'
import {
  applyRegimeScoreAdjustments,
  createRegimeTracker,
  deriveWorldRegime,
  engineSupportsGenericRegimes,
  getPhase,
  scoreRegimeTick,
  synthesizeSpecialistIntel,
} from './world-regimes.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
export const DEFAULT_SHARED_LIB_DIR = resolve(HERE, '../../../domains/game-arenas/lib')

// Optional sibling module providing strict per-engine TypeScript .d.ts contracts
let buildEngineContractDtsFn = null
let checkTypedDoctrineFn = null
let normalizeDoctrineSourceFn = (src) => String(src ?? '')
const ENGINE_TYPES_PATH = join(HERE, 'engine-types.mjs')
if (existsSync(ENGINE_TYPES_PATH)) {
  try {
    const mod = await import('./engine-types.mjs')
    if (typeof mod?.buildEngineContractDts === 'function') {
      buildEngineContractDtsFn = mod.buildEngineContractDts
    }
    if (typeof mod?.checkTypedDoctrine === 'function') {
      checkTypedDoctrineFn = mod.checkTypedDoctrine
    }
    if (typeof mod?.normalizeDoctrineSource === 'function') {
      normalizeDoctrineSourceFn = mod.normalizeDoctrineSource
    }
  } catch {
    buildEngineContractDtsFn = null
    checkTypedDoctrineFn = null
  }
}

// Augment shared FactionCtx contract via TS interface declaration merging for teamNotes scratchpad
const EXTENDED_DOCTRINE_CONTRACT = `${FACTION_DOCTRINE_CONTRACT}
interface FactionCtx {
  teamNotes?: Record<string, any>;
  note?(key: string, value: any): void;
}
`

const POSITIVE_VERBS = new Set(['prioritize', 'prefer', 'always', 'focus', 'first', 'must', 'favor'])
const NEGATIVE_VERBS = new Set(['avoid', 'never', 'dont', "don't", 'skip', 'ban'])

const COND_COMPARE_RE =
  /\b(?:if|when)\s+([a-z][a-z0-9_]*)\s*(>=|<=|==|!=|>|<|=)\s*(-?\d+(?:\.\d+)?|[a-z][a-z0-9_-]*)\s+(?:then\s+)?(prioritize|prefer|always|focus|first|must|favor|avoid|never|dont|don't|skip|ban)\s+([a-z0-9_]{2,})(?:\s+(?:or|and)\s+([a-z0-9_]{2,}))?/gi

const COND_FLAG_RE =
  /\b(?:if|when)\s+(!|not\s+)?([a-z][a-z0-9_]{2,})\s+(?:then\s+)?(prioritize|prefer|always|focus|first|must|favor|avoid|never|dont|don't|skip|ban)\s+([a-z0-9_]{2,})(?:\s+(?:or|and)\s+([a-z0-9_]{2,}))?/gi

const INTEL_CUE_WORDS = new Set([
  'hazard',
  'hazard_imminent',
  'pivot',
  'pivot_soon',
  'leader_gap',
  'rival_posture',
  'spam_risk',
  'regime',
  'regime_hint',
  'opportunity_tag',
  'specialist',
  'intel',
  'scout',
  'combined_arms',
  'counter_intel',
  'infra_compound',
  'diplomacy_surge',
  'scarcity_eff',
  'crisis_prep',
])

let weakWorkerFn = null
function getWeakWorkerFn() {
  if (!weakWorkerFn) {
    weakWorkerFn = loadVirtualNatlang(
      {
        'worker_decide.nl': `---
description: Execute a tactical micro-decision as a subordinate specialist following your commander's standing directive.
args:
  role: string
  directive: string
  question: string
  evidence: unknown
returns: string
readout: instant
---
You are a subordinate specialist (role) in a multi-agent competitive game.
Follow your commander's standing directive strictly while weighing question, evidence, and your local specialist briefing.
Pick the single best option from the allowed choices.
`,
      },
      'worker_decide.nl',
    )
  }
  return weakWorkerFn
}

function parseConditionalRules(focusedText) {
  const rules = []
  const occupied = []

  const overlaps = (start, end) => occupied.some(([a, b]) => start < b && end > a)

  COND_COMPARE_RE.lastIndex = 0
  let m
  while ((m = COND_COMPARE_RE.exec(focusedText)) !== null) {
    const start = m.index
    const end = start + m[0].length
    occupied.push([start, end])
    const key = m[1].toLowerCase()
    const op = m[2]
    const rawVal = m[3].toLowerCase()
    const parsedNum = Number(rawVal)
    const numVal = Number.isFinite(parsedNum) && /^-?\d+(?:\.\d+)?$/.test(rawVal) ? parsedNum : null
    const verb = m[4].toLowerCase()
    const polarity = POSITIVE_VERBS.has(verb) ? 'positive' : 'negative'
    const targets = [m[5].toLowerCase()]
    if (m[6]) targets.push(m[6].toLowerCase())
    rules.push({
      kind: 'compare',
      raw: m[0].trim(),
      key,
      op,
      rawVal,
      numVal,
      verb,
      polarity,
      targets,
      start,
      end,
    })
  }

  COND_FLAG_RE.lastIndex = 0
  while ((m = COND_FLAG_RE.exec(focusedText)) !== null) {
    const start = m.index
    const end = start + m[0].length
    if (overlaps(start, end)) continue
    occupied.push([start, end])
    const negated = Boolean(m[1])
    const key = m[2].toLowerCase()
    const verb = m[3].toLowerCase()
    const polarity = POSITIVE_VERBS.has(verb) ? 'positive' : 'negative'
    const targets = [m[4].toLowerCase()]
    if (m[5]) targets.push(m[5].toLowerCase())
    rules.push({
      kind: 'flag',
      raw: m[0].trim(),
      negated,
      key,
      verb,
      polarity,
      targets,
      start,
      end,
    })
  }

  // Strip conditional spans so unmatched conditional branches do not leak unconditional token bonuses
  occupied.sort((a, b) => a[0] - b[0])
  let unconditionalText = ''
  let cursor = 0
  for (const [a, b] of occupied) {
    if (a > cursor) unconditionalText += focusedText.slice(cursor, a) + ' '
    cursor = Math.max(cursor, b)
  }
  if (cursor < focusedText.length) unconditionalText += focusedText.slice(cursor)

  return { rules, unconditionalText }
}

function buildMergedSignals(evidence, specialistIntel) {
  const flat = {}
  const ingest = (obj, overwrite = true) => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
    for (const [k, v] of Object.entries(obj)) {
      const low = String(k).toLowerCase()
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        // Flatten 1 level of nested scalar metrics without overwriting top-level keys
        for (const [nk, nv] of Object.entries(v)) {
          const nlow = String(nk).toLowerCase()
          if (
            (overwrite || !(nlow in flat)) &&
            (typeof nv === 'number' || typeof nv === 'boolean' || typeof nv === 'string')
          ) {
            flat[nlow] = nv
          }
        }
      } else if (overwrite || !(low in flat)) {
        flat[low] = v
      }
    }
  }
  ingest(evidence, true)
  ingest(specialistIntel?.signals, true)
  return flat
}

function evaluateConditionalRule(rule, mergedSignals, specialistIntel) {
  const intelKeys = new Set(Object.keys(specialistIntel?.signals || {}).map((k) => k.toLowerCase()))
  const cueLow = String(specialistIntel?.cueText || '').toLowerCase()
  const recTags = Array.isArray(specialistIntel?.recommendedTags)
    ? specialistIntel.recommendedTags.map((t) => String(t).toLowerCase())
    : []

  if (rule.kind === 'compare') {
    if (!(rule.key in mergedSignals)) return { matched: false, fromIntel: false }
    const actual = mergedSignals[rule.key]
    if (actual === undefined || actual === null) return { matched: false, fromIntel: false }
    const fromIntel = intelKeys.has(rule.key)

    if (rule.numVal !== null) {
      const actualNum = typeof actual === 'number' ? actual : Number(actual)
      if (!Number.isFinite(actualNum)) return { matched: false, fromIntel }
      let matched = false
      switch (rule.op) {
        case '>=':
          matched = actualNum >= rule.numVal
          break
        case '<=':
          matched = actualNum <= rule.numVal
          break
        case '>':
          matched = actualNum > rule.numVal
          break
        case '<':
          matched = actualNum < rule.numVal
          break
        case '==':
        case '=':
          matched = Math.abs(actualNum - rule.numVal) < 1e-9
          break
        case '!=':
          matched = Math.abs(actualNum - rule.numVal) >= 1e-9
          break
        default:
          matched = false
      }
      return { matched, fromIntel }
    }

    const actualStr = String(actual).toLowerCase()
    let matched = false
    if (rule.op === '==' || rule.op === '=') matched = actualStr === rule.rawVal
    else if (rule.op === '!=') matched = actualStr !== rule.rawVal
    return { matched, fromIntel }
  }

  // Flag / tag rule
  let truthy = false
  let fromIntel = false
  if (rule.key in mergedSignals) {
    const val = mergedSignals[rule.key]
    fromIntel = intelKeys.has(rule.key)
    if (typeof val === 'boolean') truthy = val
    else if (typeof val === 'number') truthy = val > 0
    else if (typeof val === 'string') {
      const s = val.trim().toLowerCase()
      truthy = s.length > 0 && s !== 'false' && s !== '0' && s !== 'none' && s !== 'null'
    } else {
      truthy = Boolean(val)
    }
  } else {
    // Match against signal string values, specialist cueText, or recommendedTags
    for (const [sk, sv] of Object.entries(mergedSignals)) {
      if (typeof sv === 'string' && sv.toLowerCase() === rule.key) {
        truthy = true
        if (intelKeys.has(sk)) fromIntel = true
        break
      }
    }
    if (!truthy && specialistIntel) {
      if (recTags.includes(rule.key) || (rule.key.length >= 3 && cueLow.includes(rule.key))) {
        truthy = true
        fromIntel = true
      }
    }
  }

  const matched = rule.negated ? !truthy : truthy
  return { matched, fromIntel }
}

function optionMatchesToken(optLow, optTokens, target) {
  if (!target) return false
  const t = String(target).toLowerCase()
  if (!t) return false
  if (optLow === t || optTokens.includes(t)) return true
  if (t.length >= 3 && optLow.includes(t)) return true
  if (t.length >= 4 && optTokens.some((tok) => tok.length >= 4 && (tok.startsWith(t) || t.startsWith(tok)))) {
    return true
  }
  return false
}

/**
 * Evaluate the structural clarity and weak-worker efficiency of a standing directive.
 * Rewards crisp conditional (`if`/`when ...`) and priority/prohibition rules within
 * the 360-char weak-worker attention window, and penalizes bloated directives (>360 chars).
 */
export function evaluateDirective(directive = '') {
  const text = String(directive || '').trim()
  const chars = text.length
  if (chars === 0) {
    return { score: 0, chars: 0, bloated: false, priorityRules: 0, avoidRules: 0, conditionalRules: 0 }
  }
  const focused = text.slice(0, 360).toLowerCase()
  const { rules: condRules } = parseConditionalRules(focused)
  const conditionalRules = condRules.length
  const priorityRules = [...focused.matchAll(/\b(?:prioritize|prefer|always|focus|first|must|favor)\s+[a-z0-9_]{2,}/g)].length
  const avoidRules = [...focused.matchAll(/\b(?:avoid|never|dont|don't|skip|ban)\s+[a-z0-9_]{2,}/g)].length
  const base = chars >= 24 ? 0.42 : 0.18 + 0.24 * (chars / 24)
  const prioBonus = Math.min(0.32, priorityRules * 0.16)
  const avoidBonus = Math.min(0.26, avoidRules * 0.13)
  const condBonus = Math.min(0.2, conditionalRules * 0.1)
  const bloated = chars > 360
  const bloatPenalty = bloated ? Math.min(0.55, 0.12 + ((chars - 360) / 480) * 0.43) : 0
  const score = Number(Math.max(0, Math.min(1, base + prioBonus + avoidBonus + condBonus - bloatPenalty)).toFixed(3))
  return { score, chars, bloated, priorityRules, avoidRules, conditionalRules }
}

/** Numeric directive efficiency score in [0, 1]. */
export function scoreDirectiveQuality(directive = '') {
  return evaluateDirective(directive).score
}

/**
 * Deterministic weak-model simulator used for fast, reproducible self-play matches & CI verification
 * when live Tinker inference is disabled or budgeted.
 * Supports conditional playbook rules evaluated against merged `evidence` + `specialistIntel.signals`,
 * and translates `specialistIntel.recommendedTags` accurately ONLY when the directive has relevant
 * structured rules/tags within the 360-char weak-worker attention window.
 */
export function simulateWeakWorker({
  role,
  directive = '',
  question = '',
  options = [],
  evidence = null,
  specialistIntel = null,
  seed = 1,
}) {
  if (!options.length) {
    return { option: '', confidence: 0, mode: 'sim-weak', matchedRules: [], intelAligned: false }
  }
  const dirText = String(directive || '').toLowerCase()
  const qText = String(question || '').toLowerCase()
  const evText = JSON.stringify(evidence ?? {}).toLowerCase()
  const rng = makeRng(seed ^ hashString(role + '|' + question + '|' + options.join(',')))

  // Weak model has limited attention (only reads first 360 chars of directive cleanly!)
  const focusedDir = dirText.slice(0, 360)
  const bloated = dirText.length > 360
  const { rules: conditionalRules, unconditionalText } = parseConditionalRules(focusedDir)
  const mergedSignals = buildMergedSignals(evidence, specialistIntel)

  // Evaluate conditional rules against merged evidence + specialist signals
  const matchedRules = []
  for (const rule of conditionalRules) {
    const res = evaluateConditionalRule(rule, mergedSignals, specialistIntel)
    if (res.matched) {
      matchedRules.push({
        rule: rule.raw,
        targets: rule.targets,
        polarity: rule.polarity,
        fromIntel: res.fromIntel,
      })
    }
  }

  // Extract unconditional priorities / prohibitions from non-conditional spans only
  const dirTokens = new Set(unconditionalText.split(/[^a-z0-9_]+/).filter((t) => t.length >= 3))
  const allFocusedTokens = new Set(focusedDir.split(/[^a-z0-9_]+/).filter((t) => t.length >= 3))
  const negTokens = new Set()
  for (const m of unconditionalText.matchAll(/\b(?:avoid|never|dont|don't|skip|ban)\s+([a-z0-9_]{2,})/g)) {
    negTokens.add(m[1])
  }
  const prioTokens = new Set()
  for (const m of unconditionalText.matchAll(/\b(?:prioritize|prefer|always|focus|first|must|favor)\s+([a-z0-9_]{2,})/g)) {
    prioTokens.add(m[1])
  }

  const recTags = Array.isArray(specialistIntel?.recommendedTags)
    ? specialistIntel.recommendedTags.map((t) => String(t).toLowerCase()).filter((t) => t.length >= 3)
    : []
  const regimeHint = String(specialistIntel?.regimeHint || '').toLowerCase()

  // Specialist recommendedTags lift only fires when the commander wrote a crisp, relevant directive
  const mentionsIntelCue =
    (regimeHint && focusedDir.includes(regimeHint)) ||
    recTags.some((tag) => allFocusedTokens.has(tag) || focusedDir.includes(tag)) ||
    [...allFocusedTokens].some((tok) => INTEL_CUE_WORDS.has(tok))
  const hasRelevantDirective =
    Boolean(specialistIntel) &&
    !bloated &&
    focusedDir.trim().length > 0 &&
    (matchedRules.length > 0 ||
      (conditionalRules.length > 0 && mentionsIntelCue) ||
      (prioTokens.size + negTokens.size > 0 && mentionsIntelCue))

  let bestIdx = 0
  let bestScore = -Infinity
  const scores = options.map((opt, idx) => {
    const low = String(opt).toLowerCase()
    const optTokens = low.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2)
    let s = (rng() - 0.5) * 0.65 // Weak model noise! Clear directives overcome noise.

    for (const tok of optTokens) {
      if (prioTokens.has(tok)) s += 2.2
      else if (dirTokens.has(tok)) s += 0.9
      if (negTokens.has(tok)) s -= 2.4
      if (evText.includes(tok)) s += 0.35
      if (qText.includes(tok)) s += 0.15
    }

    // Bonus if unconditional directive explicitly names the exact option string
    if (low.length >= 2 && unconditionalText.includes(low)) s += 1.5

    // Apply matched conditional playbook rules (+3.4 positive / -3.6 negative)
    for (const mr of matchedRules) {
      if (mr.targets.some((t) => optionMatchesToken(low, optTokens, t))) {
        s += mr.polarity === 'positive' ? 3.4 : -3.6
      }
    }

    // Specialist intel alignment bonus (+1.8) only when directive has relevant rules/tags
    if (hasRelevantDirective && recTags.length > 0) {
      if (recTags.some((tag) => optionMatchesToken(low, optTokens, tag))) {
        s += 1.8
      }
    }

    // Bloat confuses weak workers
    if (dirText.length > 600) s += (rng() - 0.5) * 0.9
    else if (bloated) s += (rng() - 0.5) * 0.35

    if (s > bestScore) {
      bestScore = s
      bestIdx = idx
    }
    return s
  })

  const maxS = Math.max(...scores)
  const exps = scores.map((v) => Math.exp(Math.max(-10, v - maxS)))
  const sum = exps.reduce((a, b) => a + b, 0)
  const chosenOption = options[bestIdx]
  const chosenLow = String(chosenOption).toLowerCase()
  const chosenTokens = chosenLow.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2)

  const intelAligned = Boolean(
    specialistIntel &&
      (recTags.some((tag) => optionMatchesToken(chosenLow, chosenTokens, tag)) ||
        matchedRules.some(
          (mr) => mr.fromIntel && mr.polarity === 'positive' && mr.targets.some((t) => optionMatchesToken(chosenLow, chosenTokens, t)),
        )),
  )

  return {
    option: chosenOption,
    confidence: Number((exps[bestIdx] / sum).toFixed(3)),
    mode: 'sim-weak',
    matchedRules: matchedRules.map((mr) => mr.rule),
    intelAligned,
  }
}

// Cache compiled TypeScript doctrine bodies as reusable `vm.Script` instances
const compiledDoctrineCache = new Map()
const DOCTRINE_CACHE_MAX = 512

function compileDoctrineScript(body) {
  const normalized = normalizeDoctrineSourceFn(body)
  const hit = compiledDoctrineCache.get(normalized)
  if (hit) return hit
  const out = ts.transpileModule(`async function planTurn(ctx) {\n${normalized}\n}\nplanTurn`, {
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
    },
  })
  if (out.diagnostics?.length) {
    throw new Error('Syntax · ' + ts.flattenDiagnosticMessageText(out.diagnostics[0].messageText, ' '))
  }
  const script = new vm.Script(`"use strict";\n${out.outputText}`, { filename: 'doctrine.ts' })
  if (compiledDoctrineCache.size >= DOCTRINE_CACHE_MAX) {
    compiledDoctrineCache.delete(compiledDoctrineCache.keys().next().value)
  }
  compiledDoctrineCache.set(normalized, script)
  return script
}

// Cache compiled shared domain libraries by directory + file mtime/size signature
const sharedLibCache = new Map()

/**
 * Load and compile reusable TypeScript/JavaScript helpers from `libDir` (defaults to
 * `domains/game-arenas/lib`) into a pure-JS `vm.Script` bundle injected onto `ctx.lib`
 * inside each faction's `node:vm` realm.
 */
export function loadSharedDoctrineLib(libDir = undefined) {
  if (libDir === null || libDir === false) {
    return { libDir: null, files: [], helperNames: [], compiledSource: '', script: null, diagnostics: [] }
  }
  const targetDir = libDir === undefined ? DEFAULT_SHARED_LIB_DIR : resolve(String(libDir))
  if (!existsSync(targetDir)) {
    return { libDir: targetDir, files: [], helperNames: [], compiledSource: '', script: null, diagnostics: [] }
  }

  let entries = []
  try {
    entries = readdirSync(targetDir)
      .filter((f) => /\.(?:ts|js|mjs)$/.test(f) && !f.endsWith('.d.ts') && !f.includes('.test.'))
      .sort((a, b) => {
        const aShared = a === 'shared.ts' || a === 'shared.js' ? 0 : 1
        const bShared = b === 'shared.ts' || b === 'shared.js' ? 0 : 1
        return aShared - bShared || a.localeCompare(b)
      })
  } catch {
    return { libDir: targetDir, files: [], helperNames: [], compiledSource: '', script: null, diagnostics: [] }
  }

  if (entries.length === 0) {
    return { libDir: targetDir, files: [], helperNames: [], compiledSource: '', script: null, diagnostics: [] }
  }

  const sigParts = []
  for (const name of entries) {
    try {
      const st = statSync(join(targetDir, name))
      sigParts.push(`${name}:${st.size}:${Math.floor(st.mtimeMs)}`)
    } catch {
      sigParts.push(`${name}:err`)
    }
  }
  const cacheKey = `${targetDir}|${sigParts.join(',')}`
  const cached = sharedLibCache.get(cacheKey)
  if (cached) return cached

  const moduleSnippets = []
  const helperNameSet = new Set()
  const diagnostics = []

  for (const name of entries) {
    const fullPath = join(targetDir, name)
    const raw = readFileSync(fullPath, 'utf8')
    const out = ts.transpileModule(raw, {
      fileName: name,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        removeComments: true,
      },
    })
    if (out.diagnostics?.length) {
      for (const d of out.diagnostics) {
        diagnostics.push(`${name}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`)
      }
      continue
    }
    const js = out.outputText
    for (const em of js.matchAll(/\bexports\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)) {
      if (em[1] !== '__esModule') helperNameSet.add(em[1])
    }
    moduleSnippets.push(
      `(function() {\nconst __m = {};\nconst __mod = { exports: __m };\n(function(exports, module) {\n${js}\n})(__m, __mod);\nconst __src = __mod.exports && typeof __mod.exports === 'object' ? __mod.exports : __m;\nfor (const __k of Object.keys(__src)) { if (__k !== '__esModule') __lib[__k] = __src[__k]; }\n})();`,
    )
  }

  const compiledSource = moduleSnippets.length
    ? `"use strict";\n(function() {\nconst __lib = {};\n${moduleSnippets.join('\n')}\nreturn __lib;\n})()`
    : `({})`
  const script = new vm.Script(compiledSource, { filename: 'shared-lib.js' })

  const bundle = {
    libDir: targetDir,
    files: entries,
    helperNames: [...helperNameSet],
    compiledSource,
    script,
    diagnostics,
  }
  if (sharedLibCache.size >= 32) sharedLibCache.delete(sharedLibCache.keys().next().value)
  sharedLibCache.set(cacheKey, bundle)
  return bundle
}

/**
 * Create a clean, fast native `node:vm` execution realm for one faction's doctrine.
 * Exposes standard JS built-ins + deterministic seeded `Math.random`, tick-pinned `Date.now`,
 * quiet `console`, and compiled `ctx.lib`, without `process.exit`/`fs`/`child_process`.
 */
function createFactionVmRealm(doctrineBody, sharedLib) {
  let activeRng = makeRng(1)
  let activeTick = 0
  const quietConsole = Object.freeze({
    log() {},
    info() {},
    warn() {},
    error() {},
    debug() {},
  })

  const sandbox = {
    console: quietConsole,
    __hostRng: () => activeRng(),
    __hostNow: () => activeTick,
  }
  const vmCtx = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  })

  // Patch realm Math.random and Date.now cleanly to stay 100% deterministic
  vm.runInContext(
    `"use strict";
    Math.random = () => __hostRng();
    Date.now = () => __hostNow();
    `,
    vmCtx,
    { timeout: 250 },
  )

  const libObj = sharedLib?.script ? sharedLib.script.runInContext(vmCtx, { timeout: 250 }) : {}
  const planTurnFn = compileDoctrineScript(doctrineBody).runInContext(vmCtx, { timeout: 250 })

  return {
    vmCtx,
    libObj,
    async invokeTurn(ctx, { seed, tick, syncTimeoutMs = 500, asyncTimeoutMs = 25000 }) {
      activeRng = makeRng(seed)
      activeTick = tick
      ctx.lib = libObj
      vmCtx.__activePlanTurn = planTurnFn
      vmCtx.__activeCtx = ctx
      let promise
      try {
        promise = vm.runInContext('__activePlanTurn(__activeCtx)', vmCtx, { timeout: syncTimeoutMs })
      } finally {
        vmCtx.__activePlanTurn = undefined
        vmCtx.__activeCtx = undefined
      }
      return await withTimeout(Promise.resolve(promise), asyncTimeoutMs)
    },
  }
}

function safeClonePlain(value, fallback = {}) {
  try {
    return JSON.parse(JSON.stringify(value ?? fallback))
  } catch {
    return fallback
  }
}

/** Load a faction codebase from a workspace directory (`doctrine.ts`, `worker_directives.json`, `strategy.md`). */
export function loadFactionWorkspace(dir, fallbackCodebase) {
  const doctrinePath = join(dir, 'doctrine.ts')
  const directivesPath = join(dir, 'worker_directives.json')
  const strategyPath = join(dir, 'strategy.md')
  const doctrine = existsSync(doctrinePath) ? readFileSync(doctrinePath, 'utf8') : fallbackCodebase.doctrine
  let directives = fallbackCodebase.directives || {}
  if (existsSync(directivesPath)) {
    try {
      const parsed = JSON.parse(readFileSync(directivesPath, 'utf8'))
      if (parsed && typeof parsed === 'object') directives = parsed
    } catch {
      // keep fallback if malformed; reported by verify-match
    }
  }
  const strategy = existsSync(strategyPath) ? readFileSync(strategyPath, 'utf8') : fallbackCodebase.strategy || ''
  return { doctrine, directives, strategy }
}

// Cache TypeScript doctrine check results per (contractKey, doctrine) to avoid redundant tsc runs across seeds
const doctrineTypecheckCache = new Map()
const DOCTRINE_TYPECHECK_CACHE_MAX = 512

/**
 * Type-check a faction's `doctrine.ts` against either a strict per-engine `.d.ts` contract
 * (via `engine-types.mjs`'s `checkTypedDoctrine` / `buildEngineContractDts(engine, worldSpec)`
 * when `engine` is passed, or an explicit `.d.ts` string) or the shared `FactionCtx` contract when omitted.
 */
export function checkFactionDoctrine(doctrine, engineOrContract = null, worldSpec = null) {
  const src = String(doctrine ?? '')
  let cacheKey = `default\0${src}`
  if (typeof engineOrContract === 'string' && engineOrContract.trim()) {
    cacheKey = `custom:${hashString(engineOrContract)}\0${src}`
  } else if (engineOrContract && typeof engineOrContract === 'object' && engineOrContract.FAMILY_ID) {
    cacheKey = `engine:${engineOrContract.FAMILY_ID}\0${src}`
  }

  const hit = doctrineTypecheckCache.get(cacheKey)
  if (hit) return [...hit]

  let problems
  if (typeof engineOrContract === 'string' && engineOrContract.trim()) {
    problems = typecheck(src, engineOrContract, {
      ctx: 'FactionCtx',
      result: 'ActionProposal[] | ActionProposal | void',
      name: 'planTurn',
    })
  } else if (engineOrContract && typeof engineOrContract === 'object' && checkTypedDoctrineFn) {
    problems = checkTypedDoctrineFn(src, engineOrContract, worldSpec)
  } else if (engineOrContract && typeof engineOrContract === 'object' && buildEngineContractDtsFn) {
    let contract = EXTENDED_DOCTRINE_CONTRACT
    try {
      const generated = buildEngineContractDtsFn(engineOrContract, worldSpec)
      if (typeof generated === 'string' && generated.trim()) {
        contract = /\bteamNotes\b/.test(generated)
          ? generated
          : `${generated}\ninterface FactionCtx { teamNotes?: Record<string, any>; note?(key: string, value: any): void; }\n`
      }
    } catch {
      contract = EXTENDED_DOCTRINE_CONTRACT
    }
    problems = typecheck(src, contract, {
      ctx: 'FactionCtx',
      result: 'ActionProposal[] | ActionProposal | void',
      name: 'planTurn',
    })
  } else {
    problems = typecheck(src, EXTENDED_DOCTRINE_CONTRACT, {
      ctx: 'FactionCtx',
      result: 'ActionProposal[] | ActionProposal | void',
      name: 'planTurn',
    })
  }

  if (doctrineTypecheckCache.size >= DOCTRINE_TYPECHECK_CACHE_MAX) {
    doctrineTypecheckCache.delete(doctrineTypecheckCache.keys().next().value)
  }
  doctrineTypecheckCache.set(cacheKey, problems)
  return [...problems]
}

function sanitizeTeamNotes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  const keys = Object.keys(raw).slice(0, 24)
  for (const k of keys) {
    const safeKey = String(k).slice(0, 48)
    const v = raw[k]
    if (v === undefined) continue
    if (typeof v === 'string') {
      out[safeKey] = v.slice(0, 240)
    } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
      out[safeKey] = v
    } else {
      try {
        const encoded = JSON.stringify(v)
        if (encoded && encoded.length <= 600) out[safeKey] = JSON.parse(encoded)
        else if (encoded) out[safeKey] = encoded.slice(0, 240)
      } catch {
        // ignore unserializable values
      }
    }
  }
  return out
}

async function withTimeout(promise, timeoutMs) {
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Worker delegation timed out after ${timeoutMs}ms`)
      err.code = 'ETIMEDOUT'
      reject(err)
    }, timeoutMs)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function extractTinkerConfidence(decision) {
  const probs = decision?.probabilities
  if (!probs) return 0.72
  if (probs instanceof Map) {
    const p = probs.get(decision.value)
    if (typeof p === 'number' && Number.isFinite(p)) return Number(Math.max(0, Math.min(1, p)).toFixed(3))
    const vals = [...probs.values()].filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (vals.length) return Number(Math.max(0, Math.min(1, Math.max(...vals))).toFixed(3))
  } else if (Array.isArray(probs)) {
    const match = probs.find((item) => item && (item.value === decision.value || item.option === decision.value))
    if (match && typeof match.probability === 'number') {
      return Number(Math.max(0, Math.min(1, match.probability)).toFixed(3))
    }
  } else if (typeof probs === 'object') {
    const p = probs[decision.value]
    if (typeof p === 'number' && Number.isFinite(p)) return Number(Math.max(0, Math.min(1, p)).toFixed(3))
    const vals = Object.values(probs).filter((v) => typeof v === 'number' && Number.isFinite(v))
    if (vals.length) return Number(Math.max(0, Math.min(1, Math.max(...vals))).toFixed(3))
  }
  return 0.72
}

async function resolveWorkerDelegation({
  workerMode,
  workerTier,
  workerTimeoutMs,
  role,
  directive,
  question,
  options,
  evidence,
  specialistIntel = null,
  delegatePerturb = 'none',
  seed,
}) {
  const maybePerturb = (res) => {
    if (delegatePerturb === 'invert' && Array.isArray(options) && options.length >= 2) {
      const idx = options.indexOf(res.option)
      const altIdx = idx >= 0 ? (idx + 1) % options.length : 1
      return { ...res, option: options[altIdx], perturbed: true }
    }
    return res
  }
  if (workerMode === 'tinker' && workerTier) {
    try {
      const fn = getWeakWorkerFn().among(options)
      const workerEvidence = specialistIntel
        ? {
            ...(evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence : { input: evidence }),
            specialistBrief: specialistIntel.cueText,
            specialistSignals: specialistIntel.signals,
          }
        : evidence
      const d = await withTimeout(
        decided(workerTier, fn, [role, directive, question, workerEvidence]),
        workerTimeoutMs,
      )
      if (d && options.includes(d.value)) {
        const chosenLow = String(d.value).toLowerCase()
        const chosenTokens = chosenLow.split(/[^a-z0-9_]+/).filter((t) => t.length >= 2)
        const recTags = Array.isArray(specialistIntel?.recommendedTags) ? specialistIntel.recommendedTags : []
        const intelAligned = Boolean(recTags.some((tag) => optionMatchesToken(chosenLow, chosenTokens, tag)))
        return maybePerturb({
          option: d.value,
          confidence: extractTinkerConfidence(d),
          mode: 'tinker',
          matchedRules: [],
          intelAligned,
          fallback: false,
          timedOut: false,
          warning: null,
        })
      }
      throw new Error(`Tinker worker returned invalid choice: ${String(d?.value)}`)
    } catch (err) {
      const timedOut = err?.code === 'ETIMEDOUT' || /timed out|timeout|abort/i.test(String(err?.message || ''))
      const sim = simulateWeakWorker({ role, directive, question, options, evidence, specialistIntel, seed })
      return maybePerturb({
        option: sim.option,
        confidence: sim.confidence,
        mode: 'tinker-fallback',
        matchedRules: sim.matchedRules,
        intelAligned: sim.intelAligned,
        fallback: true,
        timedOut,
        warning: `${role}: ${timedOut ? 'Tinker timeout' : 'Tinker error'} (${err?.message || String(err)}); fell back to sim worker.`,
      })
    }
  }
  const sim = simulateWeakWorker({ role, directive, question, options, evidence, specialistIntel, seed })
  return maybePerturb({
    option: sim.option,
    confidence: sim.confidence,
    mode: sim.mode,
    matchedRules: sim.matchedRules,
    intelAligned: sim.intelAligned,
    fallback: false,
    timedOut: false,
    warning: null,
  })
}

function createWorkerTracker(directives = {}) {
  const configuredScores = Object.values(directives || {})
    .filter((v) => typeof v === 'string')
    .map((v) => scoreDirectiveQuality(v))
  const baselineDirEff = configuredScores.length
    ? Number((configuredScores.reduce((a, b) => a + b, 0) / configuredScores.length).toFixed(3))
    : 0
  return {
    totalDelegations: 0,
    confidenceSum: 0,
    dirEfficiencySum: 0,
    fallbacks: 0,
    timeouts: 0,
    baselineDirEff,
    byRole: {},
  }
}

function recordWorkerCall(
  tracker,
  { role, directive, confidence, fallback, timedOut, intelAligned = false, matchedRulesCount = 0 },
) {
  const evalDir = evaluateDirective(directive)
  tracker.totalDelegations++
  tracker.confidenceSum += confidence
  tracker.dirEfficiencySum += evalDir.score
  if (fallback) tracker.fallbacks++
  if (timedOut) tracker.timeouts++

  if (!tracker.byRole[role]) {
    tracker.byRole[role] = {
      count: 0,
      confidenceSum: 0,
      dirEfficiencySum: 0,
      directiveChars: evalDir.chars,
      bloated: evalDir.bloated,
      conditionalRules: evalDir.conditionalRules,
      intelAlignedHits: 0,
      matchedRulesTotal: 0,
      fallbacks: 0,
      timeouts: 0,
    }
  }
  const r = tracker.byRole[role]
  r.count++
  r.confidenceSum += confidence
  r.dirEfficiencySum += evalDir.score
  r.directiveChars = evalDir.chars
  r.bloated = evalDir.bloated
  r.conditionalRules = evalDir.conditionalRules
  if (intelAligned) r.intelAlignedHits++
  r.matchedRulesTotal += matchedRulesCount
  if (fallback) r.fallbacks++
  if (timedOut) r.timeouts++
}

function finalizeWorkerStats(tracker) {
  const byRole = {}
  for (const [role, r] of Object.entries(tracker.byRole)) {
    byRole[role] = {
      count: r.count,
      avgConfidence: r.count ? Number((r.confidenceSum / r.count).toFixed(3)) : 0,
      directiveEfficiency: r.count ? Number((r.dirEfficiencySum / r.count).toFixed(3)) : 0,
      directiveChars: r.directiveChars,
      bloated: r.bloated,
      conditionalRules: r.conditionalRules ?? 0,
      intelAlignedHits: r.intelAlignedHits ?? 0,
      matchedRulesTotal: r.matchedRulesTotal ?? 0,
      fallbacks: r.fallbacks,
      timeouts: r.timeouts,
    }
  }
  const total = tracker.totalDelegations
  return {
    totalDelegations: total,
    byRole,
    avgConfidence: total ? Number((tracker.confidenceSum / total).toFixed(3)) : 0,
    directiveEfficiency: total
      ? Number((tracker.dirEfficiencySum / total).toFixed(3))
      : tracker.baselineDirEff,
    fallbacks: tracker.fallbacks,
    timeouts: tracker.timeouts,
  }
}

function recordRejectionReasons(bucket, acts, res) {
  const rejectedCount = Math.max(0, Number(res?.rejected) || 0)
  if (rejectedCount === 0) return

  let attributed = 0
  if (res?.rejectionReasons && typeof res.rejectionReasons === 'object' && !Array.isArray(res.rejectionReasons)) {
    for (const [reason, count] of Object.entries(res.rejectionReasons)) {
      const n = Number(count) || 0
      if (n > 0) {
        const key = String(reason).slice(0, 64)
        bucket[key] = (bucket[key] || 0) + n
        attributed += n
      }
    }
  }
  if (Array.isArray(res?.rejections)) {
    for (const item of res.rejections) {
      const key = String(item?.reason || item?.type || item || 'rejected_action').slice(0, 64)
      bucket[key] = (bucket[key] || 0) + 1
      attributed += 1
    }
  }
  if (attributed < rejectedCount && Array.isArray(res?.events)) {
    for (const ev of res.events) {
      if (attributed >= rejectedCount) break
      if (!ev || typeof ev !== 'object') continue
      const evType = String(ev.type || ev.kind || '').toLowerCase()
      const evReason = String(ev.reason || ev.error || '').trim()
      if (ev.rejected || evReason || /reject|fail|invalid|denied|insufficient|illegal/.test(evType)) {
        const key = (evReason || evType || 'rejected_event').slice(0, 64)
        bucket[key] = (bucket[key] || 0) + 1
        attributed += 1
      }
    }
  }

  // Fallback attribution from proposed actions when engine only returns numeric `rejected`
  const remaining = rejectedCount - attributed
  if (remaining > 0) {
    const validActs = Array.isArray(acts) ? acts : []
    if (Array.isArray(res?.appliedIndices) && validActs.length > 0) {
      const appliedSet = new Set(res.appliedIndices.filter((i) => Number.isInteger(i)))
      const rejectedActs = validActs.filter((_, i) => !appliedSet.has(i))
      const pool = rejectedActs.length > 0 ? rejectedActs : validActs
      for (let i = 0; i < remaining; i++) {
        const a = pool[i % pool.length]
        const key = `rejected:${String(a?.type || 'unknown').slice(0, 48)}`
        bucket[key] = (bucket[key] || 0) + 1
      }
    } else if ((res?.applied ?? 0) === 0 && validActs.length > 0) {
      for (let i = 0; i < remaining; i++) {
        const a = validActs[i % validActs.length]
        const key = `rejected:${String(a?.type || 'unknown').slice(0, 48)}`
        bucket[key] = (bucket[key] || 0) + 1
      }
    } else if (validActs.length > 0) {
      const appliedApprox = Math.max(0, Number(res?.applied) || 0)
      const candidateActs = validActs.slice(appliedApprox)
      const pool = candidateActs.length > 0 ? candidateActs : validActs
      for (let i = 0; i < remaining; i++) {
        const a = pool[i % pool.length]
        const key = `rejected:${String(a?.type || 'unknown').slice(0, 48)}`
        bucket[key] = (bucket[key] || 0) + 1
      }
    } else {
      bucket.rejected_action = (bucket.rejected_action || 0) + remaining
    }
  }
}

/**
 * Execute one full competitive multi-agent match on a given engine + worldSpec.
 *
 * Options:
 * - `codebases`: Map or Record of `{ [factionId]: { doctrine, directives, strategy } }`
 * - `seed`: deterministic match seed
 * - `workerMode`: `'sim'` (default, fast deterministic weak-model) | `'tinker'` (live Tinker API weak worker)
 * - `workerTier`: optional pre-created Tinker tier when `workerMode === 'tinker'`
 * - `maxDelegationsPerTick`: cap delegations per faction per tick (default 2)
 * - `concurrentPlanning`: plan all factions' turns concurrently per tick while keeping deterministic tick action ordering (defaults to `workerMode === 'tinker'`)
 * - `workerTimeoutMs`: per-delegation timeout in ms for live Tinker calls before graceful fallback (default 8000)
 * - `libDir`: directory of shared TS/JS tactical helpers injected into `ctx.lib` (defaults to `domains/game-arenas/lib`)
 * - `enableRegimes`: enable hidden latent world regimes & specialist intel channel (default `true`)
 */
export async function runMatch(
  engine,
  worldSpec,
  {
    codebases = {},
    seed = 42,
    workerMode = 'sim',
    workerTier = null,
    maxDelegationsPerTick = 2,
    concurrentPlanning = workerMode === 'tinker',
    workerTimeoutMs = 8000,
    libDir = undefined,
    enableRegimes = undefined,
    delegatePerturb = 'none',
    delegatePerturbFactionId = null,
  } = {},
) {
  const state = engine.createWorld(worldSpec, seed)
  const factionIds = worldSpec.factions.map((f) => f.id)
  const sharedLib = loadSharedDoctrineLib(libDir)
  const regimesActive = enableRegimes === undefined ? engineSupportsGenericRegimes(engine) : Boolean(enableRegimes)
  const worldRegime = regimesActive ? deriveWorldRegime(engine, worldSpec, seed) : null

  const activeCodebases = {}
  const factionRealms = {}
  const factionState = {}
  const factionTeamNotes = {}
  const workerTrackers = {}
  const regimeTrackers = {}
  const telemetry = {}

  let ownedTier = null
  if (workerMode === 'tinker' && !workerTier) {
    ownedTier = await tinkerFastTier()
    workerTier = ownedTier
  }

  for (const f of worldSpec.factions) {
    const base = engine.baselineCodebase(worldSpec, f.id, f.style || 'balanced')
    const cb = codebases[f.id] || base
    const typeErrors = checkFactionDoctrine(cb.doctrine, engine, worldSpec)
    const activeDoctrine = typeErrors.length ? base.doctrine : cb.doctrine
    activeCodebases[f.id] = {
      doctrine: activeDoctrine,
      directives: cb.directives || base.directives || {},
      strategy: cb.strategy || base.strategy || '',
      typeErrors,
      fellBackToBaseline: typeErrors.length > 0,
    }
    factionState[f.id] = {}
    factionTeamNotes[f.id] = {}
    workerTrackers[f.id] = createWorkerTracker(activeCodebases[f.id].directives)
    regimeTrackers[f.id] = worldRegime ? createRegimeTracker(worldRegime) : null
    telemetry[f.id] = {
      actionsApplied: 0,
      actionsRejected: 0,
      rejectionReasons: {},
      actionCounts: {},
      actionCountsByPhase: { early: {}, mid: {}, late: {} },
      runtimeErrors: [],
      typeErrors,
      fellBackToBaseline: typeErrors.length > 0,
      delegations: 0,
      messagesSent: 0,
      workerWarnings: [],
      workerStats: finalizeWorkerStats(workerTrackers[f.id]),
      specialistIntelStats: { calls: 0, alignedHits: 0, conditionalRulesMatched: 0 },
      regimeDiagnostics: null,
      teamNotes: {},
    }
    try {
      factionRealms[f.id] = createFactionVmRealm(activeDoctrine, sharedLib)
    } catch (err) {
      telemetry[f.id].runtimeErrors.push(`Init: ${err?.message || String(err)}`)
      factionRealms[f.id] = createFactionVmRealm(base.doctrine, sharedLib)
    }
  }

  const planFactionTick = async (fid, t, obs) => {
    const cb = activeCodebases[fid]
    const realm = factionRealms[fid]
    const notesSnapshot = sanitizeTeamNotes(factionTeamNotes[fid])
    const stateClone = safeClonePlain(factionState[fid], {})
    const teamNotesLive = safeClonePlain(notesSnapshot, {})
    const tickSpecialists = {}
    const tickDelegations = []
    let delCount = 0

    const ctx = {
      ...safeClonePlain(obs, {}),
      worldId: worldSpec.id,
      family: engine.FAMILY_ID,
      factionId: fid,
      directives: safeClonePlain(cb.directives, {}),
      teamNotes: teamNotesLive,
      state: stateClone,
      note(key, value) {
        if (typeof key === 'string' && key.trim()) {
          ctx.teamNotes[key.trim().slice(0, 48)] = value
        }
      },
      act(type, params = {}) {
        return { type: String(type), ...(params && typeof params === 'object' ? params : {}) }
      },
      send(toFactionId, text, kind = 'diplomacy') {
        return {
          type: 'message',
          target: String(toFactionId),
          message: String(text).slice(0, 280),
          meta: { kind: String(kind) },
        }
      },
      async delegate(role, question, options, evidence) {
        if (typeof role !== 'string' || typeof question !== 'string') {
          throw new Error('Call ctx.delegate(role, question, options, evidence) with a string role and question.')
        }
        if (!Array.isArray(options) || options.length < 2 || !options.every((o) => typeof o === 'string' && o.trim())) {
          throw new Error('Give ctx.delegate at least two options, each a non-empty string.')
        }
        if (delCount >= maxDelegationsPerTick) {
          throw new Error(`exceeded delegation cap (${maxDelegationsPerTick})`)
        }
        delCount++
        telemetry[fid].delegations++
        const roleStr = role || 'specialist'
        const directive = cb.directives?.[roleStr] || cb.directives?.default || ''
        const specialistIntel = worldRegime
          ? synthesizeSpecialistIntel(engine, worldSpec, state, fid, roleStr, t, seed, worldRegime, regimeTrackers[fid])
          : null
        const perturbMode =
          delegatePerturb !== 'none' && (!delegatePerturbFactionId || delegatePerturbFactionId === fid)
            ? delegatePerturb
            : 'none'
        const resolved = await resolveWorkerDelegation({
          workerMode,
          workerTier,
          workerTimeoutMs,
          role: roleStr,
          directive,
          question,
          options: options.map((o) => String(o)),
          evidence: evidence === undefined ? null : safeClonePlain(evidence, null),
          specialistIntel,
          delegatePerturb: perturbMode,
          seed: seed + t * 977 + delCount * 31 + hashString(fid),
        })
        const matchedRulesCount = Array.isArray(resolved.matchedRules) ? resolved.matchedRules.length : 0
        recordWorkerCall(workerTrackers[fid], {
          role: roleStr,
          directive,
          confidence: resolved.confidence,
          fallback: resolved.fallback,
          timedOut: resolved.timedOut,
          intelAligned: Boolean(resolved.intelAligned),
          matchedRulesCount,
        })
        telemetry[fid].specialistIntelStats.calls++
        if (resolved.intelAligned) telemetry[fid].specialistIntelStats.alignedHits++
        telemetry[fid].specialistIntelStats.conditionalRulesMatched += matchedRulesCount
        if (resolved.warning && telemetry[fid].workerWarnings.length < 8) {
          telemetry[fid].workerWarnings.push(`Tick ${t}: ${resolved.warning}`)
        }
        tickSpecialists[roleStr] = {
          tick: t,
          choice: String(resolved.option).slice(0, 64),
          confidence: resolved.confidence,
          mode: resolved.mode,
          intelAligned: Boolean(resolved.intelAligned),
        }
        tickDelegations.push({
          role: roleStr,
          option: resolved.option,
          intelAligned: Boolean(resolved.intelAligned),
          matchedRules: resolved.matchedRules || [],
          recommendedTags: specialistIntel?.recommendedTags || [],
        })
        return resolved.option
      },
      async decide(_key, question, options, evidenceObj) {
        const role = evidenceObj && typeof evidenceObj === 'object' && evidenceObj.role ? String(evidenceObj.role) : 'specialist'
        const ev = evidenceObj && typeof evidenceObj === 'object' && 'evidence' in evidenceObj ? evidenceObj.evidence : evidenceObj
        return ctx.delegate(role, question, options, ev)
      },
    }

    try {
      const result = await realm.invokeTurn(ctx, {
        seed: seed + t * 131 + hashString(fid),
        tick: t,
        syncTimeoutMs: 500,
        asyncTimeoutMs: Math.max(2000, workerTimeoutMs * (maxDelegationsPerTick + 1)),
      })

      const prevStateJson = JSON.stringify(factionState[fid] || {})
      const prevNotesJson = JSON.stringify(notesSnapshot || {})
      const nextState = ctx.state && typeof ctx.state === 'object' ? safeClonePlain(ctx.state, factionState[fid]) : { ...factionState[fid] }
      const updatedNotes = sanitizeTeamNotes(ctx.teamNotes ?? notesSnapshot)
      const userNotesJson = JSON.stringify(updatedNotes || {})
      const stateDeltaText = (
        (JSON.stringify(nextState) !== prevStateJson ? JSON.stringify(nextState) : '') +
        ' ' +
        (userNotesJson !== prevNotesJson ? userNotesJson : '')
      ).toLowerCase()
      if (Object.keys(tickSpecialists).length) {
        const prevSpecs =
          updatedNotes._specialists && typeof updatedNotes._specialists === 'object' && !Array.isArray(updatedNotes._specialists)
            ? updatedNotes._specialists
            : {}
        updatedNotes._specialists = { ...prevSpecs, ...tickSpecialists }
      }
      factionState[fid] = nextState
      factionTeamNotes[fid] = sanitizeTeamNotes(updatedNotes)

      const rawActs = Array.isArray(result) ? result : result && typeof result === 'object' ? [result] : []
      return { acts: safeClonePlain(rawActs.slice(0, 12), []), tickDelegations, stateDeltaText }
    } catch (err) {
      if (telemetry[fid].runtimeErrors.length < 8) {
        telemetry[fid].runtimeErrors.push(`Tick ${t}: ${err?.message || String(err)}`)
      }
      return { acts: [], tickDelegations, stateDeltaText: '' }
    }
  }

  const timeline = []
  try {
    for (let t = 0; t < worldSpec.maxTicks; t++) {
      // Simultaneous observation snapshot per faction (strict fog of war)
      const snapshots = factionIds.map((fid) => [fid, engine.observeFaction(state, fid)])
      const plannedByFaction = new Map()

      if (concurrentPlanning) {
        const planned = await Promise.all(snapshots.map(async ([fid, obs]) => [fid, await planFactionTick(fid, t, obs)]))
        for (const [fid, plan] of planned) plannedByFaction.set(fid, plan)
      } else {
        for (const [fid, obs] of snapshots) {
          plannedByFaction.set(fid, await planFactionTick(fid, t, obs))
        }
      }

      const phase = getPhase(t, worldSpec.maxTicks)
      // Apply actions in deterministic rotated order per tick (fair tie-breaking!)
      const order = factionIds.map((_, i) => factionIds[(i + t) % factionIds.length])
      const tickEvents = []
      for (const fid of order) {
        const plan = plannedByFaction.get(fid) || { acts: [], tickDelegations: [], stateDeltaText: '' }
        const acts = plan.acts || []
        const tickDelegations = plan.tickDelegations || []
        const res = engine.applyFactionActions(state, fid, acts)
        const appliedCount = Math.max(0, Number(res?.applied) || 0)
        const rejectedCount = Math.max(0, Number(res?.rejected) || 0)
        telemetry[fid].actionsApplied += appliedCount
        telemetry[fid].actionsRejected += rejectedCount
        telemetry[fid].messagesSent += acts.filter((a) => a?.type === 'message').length
        recordRejectionReasons(telemetry[fid].rejectionReasons, acts, res)

        let appliedList
        if (Array.isArray(res?.appliedIndices)) {
          appliedList = res.appliedIndices
            .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < acts.length)
            .map((idx) => acts[idx])
        } else if (Array.isArray(res?.rejections) && res.rejections.some((r) => r && Number.isInteger(r.index))) {
          const rejIdxSet = new Set(res.rejections.filter((r) => r && Number.isInteger(r.index)).map((r) => r.index))
          appliedList = acts.filter((_, idx) => !rejIdxSet.has(idx)).slice(0, appliedCount)
        } else {
          appliedList = appliedCount >= acts.length ? acts : acts.slice(0, appliedCount)
        }

        for (const a of appliedList) {
          const type = String(a?.type || 'unknown')
          telemetry[fid].actionCounts[type] = (telemetry[fid].actionCounts[type] || 0) + 1
          telemetry[fid].actionCountsByPhase[phase][type] = (telemetry[fid].actionCountsByPhase[phase][type] || 0) + 1
        }

        if (worldRegime && regimeTrackers[fid]) {
          const allRecTags = tickDelegations.flatMap((d) => d.recommendedTags || [])
          const actionMatchesIntel =
            allRecTags.length > 0 &&
            appliedList.some((a) => {
              const typeLow = String(a?.type || '').toLowerCase()
              const typeTokens = typeLow.split(/[^a-z0-9_]+/).filter((x) => x.length >= 2)
              return allRecTags.some((tag) => optionMatchesToken(typeLow, typeTokens, tag))
            })
          const actionMatchesOption =
            tickDelegations.length > 0 &&
            appliedList.some((a) => {
              const actStr = `${a?.type || ''} ${a?.target || ''} ${a?.item || ''}`.toLowerCase()
              const actTokens = actStr.split(/[^a-z0-9_]+/).filter((x) => x.length >= 2)
              return tickDelegations.some((d) => {
                const optLow = String(d.option || '').toLowerCase()
                const optTokens = optLow.split(/[^a-z0-9_]+/).filter((x) => x.length >= 2)
                return optTokens.some((tok) => optionMatchesToken(actStr, actTokens, tok))
              })
            })
          const stateReflectedOption =
            Boolean(plan.stateDeltaText) &&
            tickDelegations.some((d) => {
              const optLow = String(d.option || '').toLowerCase()
              return optLow.length >= 2 && plan.stateDeltaText.includes(optLow)
            })
          const doctrineReflectedDelegation = actionMatchesIntel || actionMatchesOption || stateReflectedOption
          const specialistAligned = Boolean(
            tickDelegations.some((d) => d.intelAligned) && doctrineReflectedDelegation,
          )
          scoreRegimeTick({
            actionsAppliedList: appliedList,
            delegations: tickDelegations,
            specialistAligned,
            tick: t,
            maxTicks: worldSpec.maxTicks,
            regime: worldRegime,
            tracker: regimeTrackers[fid],
          })
        }

        if (Array.isArray(res?.events)) tickEvents.push(...res.events)
      }

      const stepped = engine.stepWorld(state)
      if (Array.isArray(stepped?.tickEvents)) tickEvents.push(...stepped.tickEvents)
      if (tickEvents.length && timeline.length < 80) {
        timeline.push({ tick: t, events: tickEvents.slice(0, 6) })
      }
      if (stepped?.done) break
    }
  } finally {
    if (ownedTier) await ownedTier.close?.()
  }

  const rawFinalScore = engine.scoreWorld(state)
  let finalStandings = rawFinalScore.standings
  let finalWinnerId = rawFinalScore.winnerId

  if (worldRegime) {
    const adjusted = applyRegimeScoreAdjustments(rawFinalScore.standings, regimeTrackers)
    finalStandings = adjusted.standings
    finalWinnerId = adjusted.winnerId
  }

  for (const fid of factionIds) {
    telemetry[fid].workerStats = finalizeWorkerStats(workerTrackers[fid])
    telemetry[fid].teamNotes = sanitizeTeamNotes(factionTeamNotes[fid])
    if (worldRegime && regimeTrackers[fid]) {
      const rt = regimeTrackers[fid]
      telemetry[fid].regimeDiagnostics = {
        regimeId: rt.regimeId,
        regimeName: rt.regimeName,
        hintTag: rt.hintTag,
        synergyCategories: rt.synergyCategories,
        latePivotTick: rt.latePivotTick,
        latePivotCategory: rt.latePivotCategory,
        synergiesTriggered: rt.synergiesTriggered,
        spamPenalties: rt.spamPenalties,
        specialistIntelHits: rt.specialistIntelHits,
        latePivotHits: rt.latePivotHits,
        regimeScoreDelta: rt.regimeScoreDelta,
        categoryCounts: { ...rt.categoryCounts },
      }
    }
  }

  return {
    worldId: worldSpec.id,
    family: engine.FAMILY_ID,
    seed,
    ticksPlayed: state.tick ?? worldSpec.maxTicks,
    standings: finalStandings,
    winnerId: finalWinnerId,
    summary: rawFinalScore.summary,
    regime: worldRegime
      ? {
          id: worldRegime.id,
          name: worldRegime.name,
          hintTag: worldRegime.hintTag,
          synergyCategories: worldRegime.synergyCategories,
          latePivotTick: worldRegime.latePivotTick,
          latePivotCategory: worldRegime.latePivotCategory,
        }
      : null,
    sharedLibHelpers: sharedLib.helperNames,
    telemetry,
    timeline: timeline.slice(-24),
  }
}

/**
 * Export a compact, high-signal JSON replay summary from a `runMatch` result,
 * tailored for feeding directly to an evolving Commander Architect in `natlang evolve`.
 *
 * @param {object} matchResult - Output of `runMatch`.
 * @param {object} [options]
 * @param {object|null} [options.worldSpec=null] - Optional WorldSpec to include title, objective, mutators, twist.
 * @param {string|null} [options.targetFactionId=null] - Focus diagnostics on one faction (defaults to all factions).
 * @param {number} [options.maxEvents=16] - Max timeline ticks to retain in compact trace.
 * @returns {object} Compact replay object ready for JSON serialization.
 */
export function exportMatchReplay(matchResult, { worldSpec = null, targetFactionId = null, maxEvents = 16 } = {}) {
  if (!matchResult || typeof matchResult !== 'object') {
    throw new Error('exportMatchReplay requires a runMatch result object.')
  }
  const standings = Array.isArray(matchResult.standings) ? matchResult.standings : []
  const topScore = standings.length ? Math.max(...standings.map((s) => Number(s.score) || 0)) : 0
  const compactStandings = standings.map((s, idx) => {
    const score = Number(s.score) || 0
    return {
      rank: s.rank ?? idx + 1,
      factionId: s.factionId,
      score: Number(score.toFixed(2)),
      baseScore: s.baseScore !== undefined ? Number(Number(s.baseScore).toFixed(2)) : undefined,
      regimeScoreDelta: s.regimeScoreDelta !== undefined ? Number(Number(s.regimeScoreDelta).toFixed(2)) : undefined,
      gapToWinner: Number((score - topScore).toFixed(2)),
      isWinner: s.factionId === matchResult.winnerId,
    }
  })

  const factions = {}
  const diagnostics = []
  const diagTargets = targetFactionId ? [targetFactionId] : Object.keys(matchResult.telemetry || {})

  for (const [fid, tel] of Object.entries(matchResult.telemetry || {})) {
    const applied = tel.actionsApplied ?? 0
    const rejected = tel.actionsRejected ?? 0
    const totalActs = applied + rejected
    const legalityRate = totalActs > 0 ? Number((applied / totalActs).toFixed(3)) : 0
    const ws = tel.workerStats || {
      totalDelegations: tel.delegations ?? 0,
      byRole: {},
      avgConfidence: 0,
      directiveEfficiency: 0,
      fallbacks: 0,
      timeouts: 0,
    }
    const notes = tel.teamNotes || {}
    const customNoteKeys = Object.keys(notes).filter((k) => k !== '_specialists')

    factions[fid] = {
      actionsApplied: applied,
      actionsRejected: rejected,
      rejectionReasons: tel.rejectionReasons || {},
      actionCounts: tel.actionCounts || {},
      actionCountsByPhase: tel.actionCountsByPhase || { early: {}, mid: {}, late: {} },
      legalityRate,
      messagesSent: tel.messagesSent ?? 0,
      errorCount: (tel.runtimeErrors?.length ?? 0) + (tel.typeErrors?.length ?? 0),
      sampleErrors: [...(tel.typeErrors || []).slice(0, 2), ...(tel.runtimeErrors || []).slice(0, 3)],
      fellBackToBaseline: Boolean(tel.fellBackToBaseline),
      workerStats: {
        totalDelegations: ws.totalDelegations,
        avgConfidence: ws.avgConfidence,
        directiveEfficiency: ws.directiveEfficiency,
        fallbacks: ws.fallbacks ?? 0,
        timeouts: ws.timeouts ?? 0,
        byRole: ws.byRole,
      },
      specialistIntelStats: tel.specialistIntelStats || { calls: 0, alignedHits: 0, conditionalRulesMatched: 0 },
      regimeDiagnostics: tel.regimeDiagnostics || null,
      teamNotes: {
        customKeys: customNoteKeys,
        specialists: notes._specialists || {},
      },
    }

    if (diagTargets.includes(fid)) {
      if (tel.typeErrors?.length) {
        diagnostics.push(`[${fid}] Doctrine failed TypeScript check (${tel.typeErrors.length} error(s)) and fell back to baseline.`)
      }
      if (tel.runtimeErrors?.length) {
        diagnostics.push(`[${fid}] ${tel.runtimeErrors.length} runtime error(s); first: ${tel.runtimeErrors[0]}`)
      }
      if (totalActs > 0 && legalityRate < 0.8) {
        const topRej = Object.entries(tel.rejectionReasons || {})
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([k, v]) => `${k} (${v})`)
          .join(', ')
        diagnostics.push(
          `[${fid}] Action legality is ${(legalityRate * 100).toFixed(0)}% (${rejected} rejected${topRej ? `: ${topRej}` : ''}); validate targets, ownership, and costs before acting.`,
        )
      }
      if (ws.totalDelegations === 0) {
        diagnostics.push(`[${fid}] Made 0 worker delegations; use ctx.delegate(role, question, options, evidence) for tactical choices.`)
      } else {
        if (ws.directiveEfficiency < 0.55) {
          diagnostics.push(`[${fid}] Low directiveEfficiency (${ws.directiveEfficiency}); keep each role directive under 360 chars with explicit conditional "if <signal> prioritize ..." and "avoid ..." rules.`)
        }
        for (const [role, rs] of Object.entries(ws.byRole || {})) {
          if (rs.bloated) {
            diagnostics.push(`[${fid}] Role "${role}" directive is ${rs.directiveChars} chars (>360 char weak-worker attention window); trim bloat.`)
          }
        }
        if ((ws.timeouts ?? 0) > 0) {
          diagnostics.push(`[${fid}] ${ws.timeouts} Tinker worker timeout(s) gracefully fell back to sim worker.`)
        }
      }
      if (tel.regimeDiagnostics) {
        const rd = tel.regimeDiagnostics
        if (rd.spamPenalties > 0) {
          diagnostics.push(`[${fid}] Triggered ${rd.spamPenalties} regime spam-decay penalties; diversify action categories or use ctx.lib.chooseDiverseAction.`)
        }
        if (rd.synergiesTriggered === 0 && applied > 4) {
          diagnostics.push(`[${fid}] Triggered 0 multi-category synergies under latent regime; coordinate >=2 action categories per tick.`)
        }
      }
      const row = compactStandings.find((r) => r.factionId === fid)
      if (row && !row.isWinner) {
        diagnostics.push(`[${fid}] Finished rank #${row.rank} (${row.score}, gap ${row.gapToWinner} vs winner ${matchResult.winnerId}).`)
      }
    }
  }

  const rawTimeline = Array.isArray(matchResult.timeline) ? matchResult.timeline : []
  const step = Math.max(1, Math.ceil(rawTimeline.length / Math.max(1, maxEvents)))
  const keyEvents = []
  for (let i = 0; i < rawTimeline.length && keyEvents.length < maxEvents; i += step) {
    const entry = rawTimeline[i]
    keyEvents.push({
      tick: entry.tick,
      events: (entry.events || []).slice(0, 3),
    })
  }
  if (rawTimeline.length && keyEvents.length && keyEvents[keyEvents.length - 1].tick !== rawTimeline[rawTimeline.length - 1].tick) {
    const last = rawTimeline[rawTimeline.length - 1]
    keyEvents[keyEvents.length - 1] = { tick: last.tick, events: (last.events || []).slice(0, 3) }
  }

  return {
    schema: 'natlang.selfplay-replay/v1',
    world: {
      id: matchResult.worldId,
      family: matchResult.family,
      title: worldSpec?.title ?? null,
      objective: worldSpec?.objective ?? null,
      mutators: Array.isArray(worldSpec?.mutators) ? worldSpec.mutators : [],
      twist: worldSpec?.twist?.id ?? (typeof worldSpec?.twist === 'string' ? worldSpec.twist : null),
      regime: matchResult.regime || null,
    },
    match: {
      seed: matchResult.seed,
      ticksPlayed: matchResult.ticksPlayed,
      winnerId: matchResult.winnerId,
      summary: matchResult.summary,
    },
    standings: compactStandings,
    factions,
    keyEvents,
    diagnostics,
  }
}
